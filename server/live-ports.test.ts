import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { GroupSessionUnavailable } from "./chat-service.js";
import { createBranch, createBranchLedger } from "./branch.js";
import {
  liveAgentPorts,
  liveBranchPorts,
  liveChatPorts,
  liveForgottenPorts,
  liveHelperPorts,
  liveNotesPorts,
  liveVaultSession,
  sentWith,
} from "./live-ports.js";
import type { Paseo, PaseoHolder } from "./paseo-holder.js";
import { ROSTER_MEMBER_KEY, type Roster } from "../shared/roster.js";

interface FakeAgent {
  id: string;
  workspaceId?: string;
  status: string;
  archivedAt: string | null;
  pendingPermissions: unknown[];
  metadata?: Record<string, unknown>;
}

function agent(id: string, overrides: Partial<FakeAgent> = {}): FakeAgent {
  return { id, status: "idle", archivedAt: null, pendingPermissions: [], ...overrides };
}

/** The daemon finds an agent by its id or by a start of it, archived agents too. */
const KNOWN = new Map([
  ["b-full-id", agent("b-full-id", { workspaceId: "w1" })],
  ["b-fu", agent("b-full-id")],
  ["run", agent("run", { status: "running" })],
  ["old", agent("old", { archivedAt: "2026-11-10T08:00:00.000Z" })],
  ["shut", agent("shut", { status: "closed" })],
  ["seated", agent("seated", { metadata: { [ROSTER_MEMBER_KEY]: "m2" } })],
  ["passed", agent("passed", { metadata: { [ROSTER_MEMBER_KEY]: 3 } })],
]);

const GROUP = {
  group: true,
  messageId: "office-group-x",
  sentAt: Date.parse("2026-11-18T05:00:00Z"),
};

interface Sent {
  agentId: string;
  text: string;
  options: unknown;
}

/** The daemon's API as the office holds it: the agents of KNOWN, and a record of every send. */
function fakeHolder(sent: Sent[]): PaseoHolder {
  // A partial fake: only the calls the office makes, cast to the SDK's full API.
  const paseo = {
    agents: {
      ref: (agentId: string) => ({
        refresh: async () => {
          const found = KNOWN.get(agentId);
          return found ? { agent: found, project: null } : null;
        },
        send: async (text: string, options?: unknown) => {
          sent.push({ agentId, text, options });
        },
      }),
    },
  } as unknown as Paseo;
  return {
    remember: () => undefined,
    require: () => paseo,
    held: () => true,
    wait: async () => paseo,
  };
}

function setup() {
  const sent: Sent[] = [];
  return { ports: liveAgentPorts(fakeHolder(sent)), sent };
}

test("an agent's wake state is read from the daemon; one it does not know is gone", async () => {
  const { ports } = setup();
  expect(await ports.status("b-full-id")).toBe("wakeable");
  expect(await ports.status("run")).toBe("busy");
  expect(await ports.status("old")).toBe("gone");
  expect(await ports.status("nobody")).toBe("gone");
});

test("lobby pickup reads every page of idle agents, oldest idle first, then those at home, and rechecks the live state", async () => {
  const waiting = {
    ...agent("waiting"),
    labels: {},
    requiresAttention: true,
    attentionReason: "finished",
  };
  const unavailable = [
    { status: "running" },
    { status: "initializing" },
    { status: "error" },
    { archivedAt: "2026-11-18T08:00:00Z" },
    { activeTurn: { turnId: "t" } },
    { backgroundWork: { count: 1 } },
    { pendingPermissions: [{ id: "request" }] },
    { attentionReason: "permission" },
    { attentionReason: "error" },
    { requiresAttention: true, attentionReason: null },
    { background: true },
    { internal: true },
    { providerUnavailable: true },
    { labels: { "paseo.parent-agent-id": "parent" } },
    { title: "Stand-up notes" },
    { title: "Renamed by the owner", labels: { "office.helper": "1" } },
  ].map((fields, i) => Object.assign({}, waiting, fields, { id: String(i) }));
  const next = { ...waiting, id: "second", requiresAttention: false, attentionReason: null };
  const list = vi
    .fn()
    .mockResolvedValueOnce({
      entries: [waiting, ...unavailable].map((entry) => ({ agent: entry })),
      pageInfo: { nextCursor: "next" },
    })
    .mockResolvedValueOnce({
      entries: [
        { agent: next },
        // Only the label marks a helper: any agent can give itself that title.
        { agent: { ...next, id: "renamed", title: "Prompt helper: sneaky" } },
      ],
      pageInfo: { nextCursor: null },
    })
    // Those at home, asked for after the idle: one that can be called back, one archived.
    .mockResolvedValueOnce({
      entries: [
        { agent: { ...next, id: "home", status: "closed" } },
        { agent: { ...next, id: "filed", status: "closed", archivedAt: "2026-11-18T08:00:00Z" } },
      ],
      pageInfo: { nextCursor: null },
    });
  const refresh = vi
    .fn()
    .mockResolvedValueOnce({ agent: waiting })
    .mockResolvedValueOnce({ agent: { ...waiting, activeTurn: { turnId: "new" } } })
    .mockResolvedValueOnce(null);
  const holder = {
    held: () => true,
    require: () => ({ agents: { list, ref: () => ({ refresh }) } }),
  } as unknown as PaseoHolder;
  const ports = liveAgentPorts(holder);
  expect(await ports.lobbyCandidates()).toEqual(["waiting", "second", "renamed", "home"]);
  const options = {
    filter: { statuses: ["idle"] },
    sort: [{ key: "updated_at", direction: "asc" }],
  };
  expect(list.mock.calls).toEqual([
    [{ ...options, page: { limit: 200, cursor: undefined } }],
    [{ ...options, page: { limit: 200, cursor: "next" } }],
    [
      {
        filter: { statuses: ["closed"] },
        sort: [{ key: "updated_at", direction: "desc" }],
        page: { limit: 200, cursor: undefined },
      },
    ],
  ]);
  expect(await ports.lobbyEligible("waiting")).toBe(true);
  expect(await ports.lobbyEligible("waiting")).toBe(false);
  expect(await ports.lobbyEligible("gone")).toBe(false);
});

test("a cold office waits until a hook or handler has supplied its Paseo API", async () => {
  const holder = { held: () => false } as PaseoHolder;
  expect(await liveAgentPorts(holder).lobbyCandidates()).toEqual([]);
});

test("an agent's workspace is read from the daemon; an agent it does not know has none", async () => {
  const { ports } = setup();
  expect(await ports.workspaceOf("b-full-id")).toBe("w1");
  expect(await ports.workspaceOf("run")).toBeNull();
  expect(await ports.workspaceOf("nobody")).toBeNull();
});

test("an agent's team is its roster teammate's, read from its stored mark; a team is found by id or name", async () => {
  let roster: Roster = {
    on: true,
    edition: 1,
    teams: [
      { id: "t1", name: "GO-DEV", members: [{ id: "m1", name: "Rui Bin" }] },
      { id: "t2", name: "QA-GO", members: [{ id: "m2", name: "Rosalyn" }] },
    ],
  };
  const ports = liveAgentPorts(fakeHolder([]), () => roster);
  expect(await ports.teamOf("seated")).toBe("t2");
  expect(await ports.teamOf("passed")).toBeNull();
  expect(await ports.teamOf("b-full-id")).toBeNull();
  expect(await ports.teamOf("nobody")).toBeNull();
  expect(await ports.findTeam("qa-go")).toBe("t2");
  expect(await ports.findTeam("t1")).toBe("t1");
  expect(await ports.findTeam("ops")).toBeNull();
  expect(ports.teamName("t2")).toBe("QA-GO");
  expect(ports.teamName("gone")).toBeNull();
  // The roster as it is now: switched off, it seats nobody and names no team.
  roster = { ...roster, on: false };
  expect(await ports.teamOf("seated")).toBeNull();
  expect(await ports.findTeam("t2")).toBeNull();
  expect(ports.teamName("t2")).toBeNull();
  expect(await liveAgentPorts(fakeHolder([])).findTeam("t2")).toBeNull();
});

test("a start of an id resolves to the full id; an agent that can get no post resolves to none", async () => {
  const { ports } = setup();
  expect(await ports.resolve("b-fu")).toBe("b-full-id");
  expect(await ports.resolve("run")).toBe("run");
  expect(await ports.resolve("nobody")).toBeNull();
  // The queue drops posts for archived agents unsent, so a post may not name one. One that is
  // closed and not archived is at home, and a post that names it calls it back.
  expect(await ports.resolve("old")).toBeNull();
  expect(await ports.resolve("shut")).toBe("shut");
});

test("a wake names its source agent; a wake as from the user names none and never cuts a turn", async () => {
  const { ports, sent } = setup();
  await ports.send("b-full-id", "Office board: 1 post(s) for you.", "a");
  await ports.send("b-full-id", "Office board: 2 post(s) for you.", null);
  expect(sent).toEqual([
    {
      agentId: "b-full-id",
      text: "Office board: 1 post(s) for you.",
      options: { sourceAgentId: "a" },
    },
    {
      agentId: "b-full-id",
      text: "Office board: 2 post(s) for you.",
      options: { activeTurnBehavior: "steer" },
    },
  ]);
});

test("a retried lobby assignment forwards the same client message id", async () => {
  const { ports, sent } = setup();
  await ports.send("b-full-id", "Lobby task p4", null, "assignment-id");
  expect(sent[0]?.options).toEqual({ activeTurnBehavior: "steer", messageId: "assignment-id" });
});

test("a chat prompt steers a running turn", async () => {
  const sent: Sent[] = [];
  const ports = liveChatPorts(fakeHolder(sent));
  await ports.send("run", "Team chat message from you: hi");
  expect(sent).toEqual([
    {
      agentId: "run",
      text: "Team chat message from you: hi",
      options: { activeTurnBehavior: "steer" },
    },
  ]);
});

test("a group prompt goes only to a session that is still available on the daemon", async () => {
  const sent: Sent[] = [];
  const ports = liveChatPorts(fakeHolder(sent));
  for (const id of ["run", "old", "shut", "nobody"]) {
    await expect(ports.send(id, "Reply to the group", undefined, GROUP)).rejects.toBeInstanceOf(
      GroupSessionUnavailable,
    );
  }
  await ports.send("b-full-id", "Reply to the group", undefined, GROUP);
  expect(sent).toEqual([
    {
      agentId: "b-full-id",
      text: "Reply to the group",
      options: { activeTurnBehavior: "steer", messageId: GROUP.messageId },
    },
  ]);
});

test("a send error after the eligibility check keeps its original delivery error", async () => {
  const error = new Error("Disconnected after send");
  const send = vi.fn().mockRejectedValue(error);
  const ref = { refresh: async () => ({ agent: agent("session") }), send };
  const holder = { require: () => ({ agents: { ref: () => ref } }) } as unknown as PaseoHolder;
  await expect(
    liveChatPorts(holder).send("session", "Group question", undefined, GROUP),
  ).rejects.toBe(error);
  expect(send).toHaveBeenCalledTimes(1);
});

test("the answer is the last assistant message of the turn the hook names", async () => {
  let options: unknown = null;
  const entries = [
    { turnId: "t0", item: { type: "assistant_message", text: "Earlier." } },
    { turnId: "t1", item: { type: "user_message", text: "hi" } },
    { turnId: "t1", item: { type: "assistant_message", text: "Done." } },
  ];
  const paseo = {
    agents: {
      ref: () => ({
        timeline: {
          refetch: async (given: unknown) => {
            options = given;
            return { entries };
          },
        },
      }),
    },
  };
  const holder = { remember: () => undefined, require: () => paseo } as unknown as PaseoHolder;
  const ports = liveChatPorts(holder);
  expect(await ports.readTurn("a", "t1")).toEqual({ matches: true, text: "Done." });
  expect(options).toEqual({ direction: "tail", limit: 1, wholeTurns: true });
  expect((await ports.readTurn("a", null)).text).toBeNull();
  expect((await ports.readTurn("a", "t9")).text).toBeNull();
});

test.each(["messageId", "clientMessageId"])(
  "the group answer follows its %s in the hook's turn",
  async (key) => {
    const cursor = { seq: 10, epoch: "epoch" };
    const newer = {
      turnId: "new",
      timestamp: "2026-11-18T05:05:00Z",
      item: { type: "assistant_message", text: "Unrelated" },
    };
    const older = {
      turnId: "group",
      item: { type: "assistant_message", text: "Private text before the group steer" },
    };
    const user = {
      turnId: "group",
      item: { type: "user_message", text: "hi", [key]: GROUP.messageId },
    };
    const answer = { turnId: "group", item: { type: "assistant_message", text: "Hello group!" } };
    const otherUser = {
      turnId: "group",
      item: { type: "user_message", text: "An additional request", [key]: "another-id" },
    };
    const refetch = vi
      .fn()
      .mockResolvedValueOnce({ entries: [newer] })
      .mockResolvedValueOnce({ entries: [newer], hasOlder: true, startCursor: cursor })
      .mockResolvedValueOnce({ entries: [older, user, answer] })
      .mockResolvedValueOnce({ entries: [older, user] })
      .mockResolvedValueOnce({ entries: [user, otherUser, answer] })
      .mockResolvedValueOnce({ entries: [otherUser, user, answer] })
      .mockResolvedValueOnce({ entries: [user, otherUser, answer] });
    const holder = {
      require: () => ({ agents: { ref: () => ({ timeline: { refetch } }) } }),
    } as unknown as PaseoHolder;
    const ports = liveChatPorts(holder);
    expect(await ports.readTurn("a", "new", GROUP)).toEqual({ matches: false, text: null });
    expect(await ports.readTurn("a", "group", GROUP)).toEqual({
      matches: true,
      text: "Hello group!",
    });
    expect(refetch.mock.calls[2]).toEqual([
      { direction: "before", cursor, limit: 1, wholeTurns: true },
    ]);
    expect(await ports.readTurn("a", "group", GROUP)).toEqual({ matches: true, text: null });
    for (let i = 0; i < 2; i++) {
      expect(await ports.readTurn("a", "group", GROUP)).toEqual({
        matches: true,
        privateTurn: true,
        text: null,
      });
    }
    expect(await ports.readTurn("a", "group", GROUP, ["another-id"])).toEqual({
      matches: true,
      text: "Hello group!",
    });
  },
);

interface Created {
  cwd: string;
  options: unknown;
}

interface ProviderEntry {
  provider: string;
  status: string;
  enabled: boolean;
  defaultModeId?: string | null;
  modes?: { id: string; label: string }[];
  models?: { id: string; isDefault?: boolean; isSelectable?: boolean }[];
}

/** The daemon's API as the notes writer uses it: a workspace per folder, and the providers given. */
function notesHolder(entries: ProviderEntry[], created: Created[], archived: string[]) {
  const paseo = {
    providers: {
      waitForReady: async ({ cwd }: { cwd: string }) => ({ cwd, entries }),
    },
    workspaces: {
      open: async (cwd: string) => ({
        id: "wks_notes",
        directory: cwd,
        agents: {
          create: async (options: unknown) => {
            created.push({ cwd, options });
            return { id: "writer-1" };
          },
        },
      }),
    },
    agents: {
      ref: (agentId: string) => ({
        refresh: async () => {
          const found = KNOWN.get(agentId);
          return found ? { agent: found, project: null } : null;
        },
        archive: async () => {
          archived.push(agentId);
          return { archivedAt: "2026-11-17T05:10:00.000Z" };
        },
      }),
    },
  };
  return { remember: () => undefined, require: () => paseo } as unknown as PaseoHolder;
}

const NO_HUB = {
  read: async () => {
    throw new Error("not read");
  },
};

test("the writer starts in the folder's workspace, on the first ready provider with its default model and the mode that accepts edits", async () => {
  const created: Created[] = [];
  const entries: ProviderEntry[] = [
    { provider: "codex", status: "error", enabled: true, models: [{ id: "gpt" }] },
    { provider: "opencode", status: "ready", enabled: false, models: [{ id: "big" }] },
    {
      provider: "claude",
      status: "ready",
      enabled: true,
      defaultModeId: "auto",
      modes: [
        { id: "default", label: "Always Ask" },
        { id: "acceptEdits", label: "Accept File Edits" },
        { id: "auto", label: "Auto mode" },
        { id: "bypassPermissions", label: "Bypass" },
      ],
      models: [
        { id: "haiku", isSelectable: false, isDefault: true },
        { id: "opus" },
        { id: "sonnet", isDefault: true },
      ],
    },
  ];
  const ports = liveNotesPorts(notesHolder(entries, created, []), NO_HUB);
  expect(await ports.startAgent({ cwd: "/n", title: "Stand-up notes", prompt: "Write" })).toBe(
    "writer-1",
  );
  expect(created).toEqual([
    {
      cwd: "/n",
      options: {
        config: { provider: "claude/sonnet", modeId: "acceptEdits" },
        title: "Stand-up notes",
        prompt: "Write",
      },
    },
  ]);
});

const CLAUDE_MODELS: ProviderEntry[] = [
  {
    provider: "claude",
    label: "Claude",
    status: "ready",
    enabled: true,
    models: [
      { id: "opus" },
      { id: "sonnet", isDefault: true },
      { id: "haiku", isSelectable: false },
    ],
  } as ProviderEntry,
];

async function writerConfig(models: Record<string, string>, log: string[] = []) {
  const created: Created[] = [];
  await liveNotesPorts(
    notesHolder(CLAUDE_MODELS, created, []),
    NO_HUB,
    () => models,
    (line) => log.push(line),
  ).startAgent({ cwd: "/n", title: "Stand-up notes", prompt: "Write" });
  return (created[0]!.options as { config: { provider: string } }).config.provider;
}

test("the writer uses the provider's configured model while it is selectable, else its default", async () => {
  const log: string[] = [];
  expect(await writerConfig({ claude: "opus" }, log)).toBe("claude/opus");
  expect(await writerConfig({}, log)).toBe("claude/sonnet");
  expect(await writerConfig({ claude: "" }, log)).toBe("claude/sonnet");
  expect(await writerConfig({ codex: "gpt" }, log)).toBe("claude/sonnet");
  expect(log).toEqual([]);
});

test("a provider id that names an Object.prototype member takes no model from the setting", async () => {
  const created: Created[] = [];
  const entries = [
    {
      provider: "constructor",
      status: "ready",
      enabled: true,
      models: [{ id: "a", isDefault: true }],
    },
  ];
  const log: string[] = [];
  await liveNotesPorts(
    notesHolder(entries, created, []),
    NO_HUB,
    () => ({}),
    (line) => log.push(line),
  ).startAgent({ cwd: "/n", title: "Stand-up notes", prompt: "Write" });
  expect((created[0]!.options as { config: { provider: string } }).config.provider).toBe(
    "constructor/a",
  );
  expect(log).toEqual([]);
});

test("a model the provider no longer lists starts the writer on the default and says so in the log", async () => {
  for (const gone of ["retired", "haiku"]) {
    const log: string[] = [];
    expect(await writerConfig({ claude: gone }, log)).toBe("claude/sonnet");
    expect(log).toEqual([
      `[office] model ${gone} is no longer offered by Claude: starting on its default`,
    ]);
  }
});

test("a provider with no mode that accepts edits starts the writer in its default mode", async () => {
  const created: Created[] = [];
  const entries: ProviderEntry[] = [
    {
      provider: "codex",
      status: "ready",
      enabled: true,
      defaultModeId: "auto-review",
      modes: [
        { id: "auto", label: "Default Permissions" },
        { id: "auto-review", label: "Auto-review" },
        { id: "full-access", label: "Full Access" },
      ],
      models: [{ id: "gpt", isDefault: true }],
    },
  ];
  await liveNotesPorts(notesHolder(entries, created, []), NO_HUB).startAgent({
    cwd: "/n",
    title: "Stand-up notes",
    prompt: "Write",
  });
  expect(created[0]?.options).toMatchObject({
    config: { provider: "codex/gpt", modeId: "auto-review" },
  });
});

test("a provider without a default model takes its first, and no mode when it names none", async () => {
  const created: Created[] = [];
  const entries = [
    { provider: "pi", status: "ready", enabled: true, defaultModeId: null, models: [{ id: "a" }] },
  ];
  await liveNotesPorts(notesHolder(entries, created, []), NO_HUB).startAgent({
    cwd: "/n",
    title: "Stand-up notes",
    prompt: "Write",
  });
  expect(created[0]?.options).toMatchObject({ config: { provider: "pi/a" } });
  expect(created[0]?.options).not.toHaveProperty("config.modeId");
});

test("a host with no ready provider starts no writer and says so", async () => {
  const created: Created[] = [];
  const entries = [{ provider: "claude", status: "loading", enabled: true, models: [] }];
  await expect(
    liveNotesPorts(notesHolder(entries, created, []), NO_HUB).startAgent({
      cwd: "/n",
      title: "Stand-up notes",
      prompt: "Write",
    }),
  ).rejects.toThrow("No agent provider is ready on this host");
  expect(created).toEqual([]);
});

test("a writer is at its turn only while it runs, and is archived through the daemon", async () => {
  const archived: string[] = [];
  const ports = liveNotesPorts(notesHolder([], [], archived), NO_HUB);
  expect(await ports.alive("run")).toBe(true);
  expect(await ports.alive("b-full-id")).toBe(false);
  expect(await ports.alive("old")).toBe(false);
  expect(await ports.alive("shut")).toBe(false);
  expect(await ports.alive("nobody")).toBe(false);
  await ports.archive("run");
  expect(archived).toEqual(["run"]);
});

test("only a directory is a folder", async () => {
  const home = await mkdtemp(join(tmpdir(), "office-notes-folder-"));
  try {
    await writeFile(join(home, "file.md"), "", "utf8");
    const ports = liveNotesPorts(notesHolder([], [], []), NO_HUB);
    expect(await ports.isDirectory(home)).toBe(true);
    expect(await ports.isDirectory(join(home, "file.md"))).toBe(false);
    expect(await ports.isDirectory(join(home, "missing"))).toBe(false);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("an entry is in the notes when its header starts a line of its month's file directly in the folder", async () => {
  const home = await mkdtemp(join(tmpdir(), "office-notes-entry-"));
  try {
    await mkdir(join(home, "sub"));
    await writeFile(
      join(home, "daily-standup-202611.md"),
      "# Notes\n\n## Contents\n\n- [18 November 2026](#18-november-2026)\n\n---\n\n## 17 November 2026\n\nB\n",
      "utf8",
    );
    await writeFile(join(home, "sub", "daily-standup-202610.md"), "## 01 October 2026\n", "utf8");
    const ports = liveNotesPorts(notesHolder([], [], []), NO_HUB);
    const entry = (month: string, header: string) => ({ folder: home, month, header });
    expect(await ports.hasEntry(entry("202611", "17 November 2026"))).toBe(true);
    // Named only in the Contents list.
    expect(await ports.hasEntry(entry("202611", "18 November 2026"))).toBe(false);
    // A month with no file, and a file in a subfolder.
    expect(await ports.hasEntry(entry("202612", "01 December 2026"))).toBe(false);
    expect(await ports.hasEntry(entry("202610", "01 October 2026"))).toBe(false);
    await expect(
      ports.hasEntry({
        folder: join(home, "missing"),
        month: "202611",
        header: "17 November 2026",
      }),
    ).rejects.toThrow("ENOENT");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("the nearest earlier month is one with a file directly in the folder", async () => {
  const home = await mkdtemp(join(tmpdir(), "office-notes-earlier-"));
  try {
    await mkdir(join(home, "sub"));
    await writeFile(join(home, "daily-standup-202609.md"), "## 01 September 2026\n", "utf8");
    await writeFile(join(home, "daily-standup-202611.md"), "## 02 November 2026\n", "utf8");
    await writeFile(join(home, "sub", "daily-standup-202610.md"), "## 01 October 2026\n", "utf8");
    await writeFile(join(home, "notes-202610.md"), "", "utf8");
    const ports = liveNotesPorts(notesHolder([], [], []), NO_HUB);
    expect(await ports.earlierMonth({ folder: home, month: "202612" })).toBe("202611");
    // The month's own file does not count, nor one in a subfolder or of another name.
    expect(await ports.earlierMonth({ folder: home, month: "202611" })).toBe("202609");
    expect(await ports.earlierMonth({ folder: home, month: "202609" })).toBeNull();
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("an agent's cost is read from what the directory last had", () => {
  const costs = new Map([["a", 0.42]]);
  const ports = liveAgentPorts(fakeHolder([]), undefined, (id) => costs.get(id));
  expect(ports.costOf("a")).toBe(0.42);
  expect(ports.costOf("b")).toBeUndefined();
  costs.set("a", 1);
  expect(ports.costOf("a")).toBe(1);
  expect(liveAgentPorts(fakeHolder([])).costOf("a")).toBeUndefined();
});

test("an agent's provider is the daemon's, and its last answer the newest assistant text of its timeline", async () => {
  const { ports } = setup();
  expect(await ports.providerOf("nobody")).toBeNull();
  let options: unknown = null;
  const at = (time: string) => `2026-11-11T${time}:00.000Z`;
  const entries: { turnId: string; timestamp?: string; item: { type: string; text: string } }[] = [
    { turnId: "t0", timestamp: at("08:00"), item: { type: "assistant_message", text: "Earlier." } },
    { turnId: "t1", timestamp: at("08:20"), item: { type: "user_message", text: "Go on" } },
    {
      turnId: "t1",
      timestamp: at("08:40"),
      item: { type: "assistant_message", text: "Halfway: " },
    },
    {
      turnId: "t1",
      timestamp: at("08:41"),
      item: { type: "assistant_message", text: "the tests pass." },
    },
    // The turn the plan ran out in has no answer: the one before it is the last.
    { turnId: "t2", timestamp: at("08:50"), item: { type: "user_message", text: "And now?" } },
    // An entry with no time cannot be placed after the claim, so it is not read.
    { turnId: "t3", item: { type: "assistant_message", text: "Timeless." } },
  ];
  const since = (time: string) => Date.parse(at(time));
  const paseo = {
    agents: {
      ref: () => ({
        refresh: async () => ({ agent: { id: "a", provider: "codex" }, project: null }),
        timeline: {
          refetch: async (given: unknown) => {
            options = given;
            return { entries };
          },
        },
      }),
    },
  } as unknown as Paseo;
  const holder: PaseoHolder = {
    remember: () => undefined,
    require: () => paseo,
    held: () => true,
    wait: async () => paseo,
  };
  const live = liveAgentPorts(holder);
  expect(await live.providerOf("a")).toBe("codex");
  // A turn that started before the claim and ended after it is read whole.
  expect(await live.lastAnswerOf("a", since("08:30"))).toBe("Halfway: the tests pass.");
  expect(options).toMatchObject({ direction: "tail", wholeTurns: true });
  // Nothing ended after the claim: the answer before it is not this task's.
  expect(await live.lastAnswerOf("a", since("08:45"))).toBeNull();
});

const CHAT_IMAGE = {
  mimeType: "image/jpeg" as const,
  data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString("base64"),
};

test("a chat image is kept in the host's uploads folder and sent as that upload", async () => {
  const home = await mkdtemp(join(tmpdir(), "live-ports-uploads-"));
  try {
    const sent: Sent[] = [];
    const uploads = join(home, "uploads");
    await liveChatPorts(fakeHolder(sent), uploads).send("run", "1 image", [CHAT_IMAGE]);
    const options = sent[0]?.options as { attachments: { id: string; path: string }[] };
    const [upload] = options.attachments;
    expect(sent).toEqual([
      {
        agentId: "run",
        text: "1 image",
        options: {
          activeTurnBehavior: "steer",
          attachments: [
            {
              type: "uploaded_file",
              role: "image",
              id: upload!.id,
              fileName: "image-1.jpg",
              mimeType: "image/jpeg",
              size: 6,
              path: join(uploads, upload!.id, "image-1.jpg"),
            },
          ],
        },
      },
    ]);
    expect((await readFile(upload!.path)).toString("base64")).toBe(CHAT_IMAGE.data);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("a chat image goes as bytes on a host without uploads, and when it cannot be kept", async () => {
  const bytes = { activeTurnBehavior: "steer", images: [CHAT_IMAGE] };
  const sent: Sent[] = [];
  await liveChatPorts(fakeHolder(sent)).send("run", "1 image", [CHAT_IMAGE]);
  // A file where the uploads folder should be: nothing can be written under it.
  const home = await mkdtemp(join(tmpdir(), "live-ports-uploads-"));
  try {
    await writeFile(join(home, "uploads"), "");
    await liveChatPorts(fakeHolder(sent), join(home, "uploads")).send("run", "1 image", [
      CHAT_IMAGE,
    ]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
  expect(sent.map(({ options }) => options)).toEqual([bytes, bytes]);
});

test("the vault's session is read from the agent's persistence and folder; none where there is none", async () => {
  const holderOf = (daemonAgent: object | null) =>
    ({
      require: () => ({
        agents: { ref: () => ({ refresh: async () => daemonAgent && { agent: daemonAgent } }) },
      }),
    }) as unknown as PaseoHolder;
  const persistence = { provider: "codex", sessionId: "s-1", nativeHandle: "t-1" };
  expect(await liveVaultSession(holderOf({ persistence, cwd: "/work" }))("a")).toEqual({
    ...persistence,
    cwd: "/work",
  });
  expect(await liveVaultSession(holderOf({ persistence: null, cwd: "/work" }))("a")).toBeNull();
  expect(await liveVaultSession(holderOf(null))("a")).toBeNull();
  const huge = { persistence: { ...persistence, sessionId: "x".repeat(1001) }, cwd: "/work" };
  expect(await liveVaultSession(holderOf(huge))("a")).toBeNull();
});

function branchHolder(pages: unknown[]) {
  const refetch = vi.fn(async () => pages.shift());
  const create = vi.fn(async () => ({ id: "new-agent" }));
  const ref = vi.fn((agentId: string) => ({
    refresh: async () => ({
      agent: {
        id: agentId,
        title: " Ada ",
        provider: "claude",
        runtimeInfo: { model: "opus-5" },
        workspaceId: "w1",
        cwd: "/work/app",
      },
    }),
    timeline: { refetch },
  }));
  const holder = {
    require: () => ({ agents: { ref }, workspaces: { ref: () => ({ agents: { create } }) } }),
  } as unknown as PaseoHolder;
  return {
    ports: liveBranchPorts(
      holder,
      null,
      createBranchLedger(() => 0),
    ),
    refetch,
    create,
  };
}

const NEWER = [
  { item: { type: "user_message", text: "newer ask" } },
  { item: { type: "tool_call" } },
  { item: { type: "assistant_message", text: "reply" } },
];

test("a branch reads the source's text back through older pages, oldest first, without tool calls", async () => {
  const { ports, refetch } = branchHolder([
    { entries: NEWER, hasOlder: true, startCursor: "c1" },
    { entries: [{ item: { type: "user_message", text: "older" } }], hasOlder: false },
  ]);
  expect(await ports.source("a")).toEqual({
    name: "Ada",
    provider: "claude",
    model: "opus-5",
    workspaceId: "w1",
    folder: "/work/app",
    helper: false,
  });
  expect(await ports.turns("a")).toEqual([
    { role: "user", text: "older" },
    { role: "user", text: "newer ask" },
    { role: "assistant", text: "reply" },
  ]);
  expect(refetch).toHaveBeenNthCalledWith(1, { direction: "tail", limit: 200, wholeTurns: true });
  expect(refetch).toHaveBeenNthCalledWith(2, {
    direction: "before",
    cursor: "c1",
    limit: 200,
    wholeTurns: true,
  });
});

test("a branch stops reading once the newest page holds enough text", async () => {
  const big = { item: { type: "assistant_message", text: "x".repeat(12_000) } };
  const { ports, refetch } = branchHolder([{ entries: [big], hasOlder: true, startCursor: "c1" }]);
  expect(await ports.turns("a")).toHaveLength(1);
  expect(refetch).toHaveBeenCalledTimes(1);
});

test("a branch that cannot read the timeline fails with the daemon's words", async () => {
  const { ports } = branchHolder([{ entries: [], hasOlder: false, error: "No such agent" }]);
  await expect(ports.turns("a")).rejects.toThrow("No such agent");
});

test("a branch starts in its workspace with the provider and model it is given", async () => {
  const { ports, create } = branchHolder([]);
  const labels = { k: "v" };
  expect(
    await ports.start({
      workspaceId: "w1",
      provider: "claude/opus-5",
      title: "T",
      prompt: "P",
      labels,
    }),
  ).toBe("new-agent");
  expect(create).toHaveBeenCalledWith({
    config: { provider: "claude/opus-5" },
    title: "T",
    prompt: "P",
    labels,
  });
});

test("sentWith keeps no image on a host without uploads, and sends bytes when keeping fails", async () => {
  const image = { mimeType: "image/jpeg" as const, data: "AAAA" };
  expect(await sentWith(undefined, "/uploads")).toEqual({});
  expect(await sentWith([image], null)).toEqual({ images: [image] });
  // Four zero bytes are not an image, so nothing is kept and the bytes go as they are.
  expect(await sentWith([image], "/nonexistent-uploads")).toEqual({ images: [image] });
});

test("a branch only reads the source: a refresh and the timeline, nothing else", async () => {
  const reads: string[] = [];
  const strict = (name: string, target: object) =>
    new Proxy(target, {
      get(found, key) {
        if (key in found) return Reflect.get(found, key);
        throw new Error(`${name}.${String(key)} was called`);
      },
    });
  const timeline = strict("timeline", {
    refetch: async () => {
      reads.push("timeline");
      return { entries: NEWER, hasOlder: false };
    },
  });
  const source = strict("source", {
    refresh: async () => {
      reads.push("refresh");
      return {
        agent: {
          id: "a",
          title: "Ada",
          provider: "claude",
          model: "opus",
          workspaceId: "w1",
          cwd: "/w",
        },
      };
    },
    timeline,
  });
  const created: unknown[] = [];
  const holder = {
    require: () => ({
      agents: { ref: () => source },
      workspaces: {
        ref: () => ({
          agents: {
            create: async (options: unknown) => {
              created.push(options);
              return { id: "new" };
            },
          },
        }),
      },
    }),
  } as unknown as PaseoHolder;
  const ports = liveBranchPorts(
    holder,
    null,
    createBranchLedger(() => 0),
  );
  expect(await createBranch(ports, { agentId: "a", task: "Go" })).toEqual({
    ok: true,
    agentId: "new",
  });
  expect(reads).toEqual(["refresh", "timeline"]);
  expect(created).toHaveLength(1);
});

test("a branch uses the setting only where the source reports no model, and the default after that", async () => {
  const create = vi.fn(async () => ({ id: "new" }));
  const log: string[] = [];
  const holderFor = (model: string | undefined) =>
    ({
      require: () => ({
        providers: { waitForReady: async () => ({ entries: CLAUDE_MODELS }) },
        agents: {
          ref: () => ({
            refresh: async () => ({
              agent: {
                id: "a",
                title: "Ada",
                provider: "claude",
                ...(model ? { model } : {}),
                workspaceId: "w1",
                cwd: "/w",
              },
            }),
            timeline: { refetch: async () => ({ entries: NEWER, hasOlder: false }) },
          }),
        },
        workspaces: { ref: () => ({ agents: { create } }) },
      }),
    }) as unknown as PaseoHolder;
  const branchFrom = async (model: string | undefined, models: Record<string, string>) => {
    create.mockClear();
    const ports = liveBranchPorts(
      holderFor(model),
      null,
      createBranchLedger(() => 0),
      (line) => log.push(line),
      () => models,
    );
    await createBranch(ports, { agentId: "a", task: "Go" });
    return (create.mock.calls[0] as unknown as [{ config: { provider: string } }])[0].config
      .provider;
  };
  expect(await branchFrom("haiku-4", { claude: "opus" })).toBe("claude/haiku-4");
  expect(await branchFrom(undefined, { claude: "opus" })).toBe("claude/opus");
  expect(await branchFrom(undefined, {})).toBe("claude/sonnet");
  expect(await branchFrom(undefined, { claude: "retired" })).toBe("claude/sonnet");
  expect(log).toEqual([
    "[office] model retired is no longer offered by Claude: starting on its default",
  ]);
});

test("an archived prompt helper is not counted as an agent in a worktree, a live one and any other agent are", async () => {
  const list = vi.fn().mockResolvedValue({
    entries: [
      { agent: { id: "a", cwd: "/w/one", title: "Fix it" } },
      {
        agent: {
          id: "c",
          cwd: "/w/three",
          title: "Renamed",
          labels: { "office.helper": "1" },
          archivedAt: "2026-12-01T00:00:00Z",
        },
      },
      {
        agent: {
          id: "d",
          cwd: "/w/four",
          title: "Prompt helper: y",
          labels: { "office.helper": "1" },
        },
      },
      {
        // Titled like a helper, archived, no label: any agent can be renamed, so it counts.
        agent: {
          id: "e",
          cwd: "/w/five",
          title: "Prompt helper: z",
          archivedAt: "2026-12-01T00:00:00Z",
          labels: {},
        },
      },
    ],
    pageInfo: { hasMore: false, nextCursor: null },
  });
  const holder = { require: () => ({ agents: { list } }) } as unknown as PaseoHolder;
  expect(await liveForgottenPorts(holder).agentFolders()).toEqual(["/w/one", "/w/four", "/w/five"]);
});

function helperHolder(
  over: {
    page?: object;
    refreshed?: object | null;
    workspace?: object | null;
    stopped?: boolean;
    workspaces?: object[];
    providers?: object;
    agents?: object[];
  } = {},
) {
  const create = vi.fn().mockResolvedValue({ id: "h1" });
  const open = vi.fn().mockResolvedValue({ agents: { create }, id: "w9" });
  const refetch = vi.fn().mockResolvedValue(over.page ?? { entries: [], error: null });
  const send = vi.fn().mockResolvedValue(undefined);
  const archive = vi.fn().mockResolvedValue({ archivedAt: "now" });
  const refresh = vi.fn().mockResolvedValue(over.refreshed === undefined ? null : over.refreshed);
  const workspaceRefresh = vi
    .fn()
    .mockResolvedValue(
      over.workspace === undefined ? { workspaceDirectory: "/work/shop" } : over.workspace,
    );
  const waitForReady = vi.fn().mockResolvedValue({
    entries: [
      {
        provider: "claude",
        label: "Claude",
        enabled: true,
        status: "ready",
        models: [],
        modes: [],
      },
    ],
  });
  const workspaceList = vi.fn().mockResolvedValue({
    entries: over.workspaces ?? [{ id: "w1", workspaceDirectory: "/work/shop" }],
    pageInfo: { hasMore: false, nextCursor: null },
  });
  const agentList = vi.fn().mockResolvedValue({
    entries: (over.agents ?? []).map((entry) => ({ agent: entry })),
    pageInfo: { hasMore: false, nextCursor: null },
  });
  const configGet = vi.fn().mockResolvedValue({
    requestId: "r",
    config: { providers: over.providers ?? { claude: { enabled: true } } },
  });
  const holder = {
    require: () => ({
      agents: {
        ref: () => ({ refresh, send, archive, timeline: { refetch } }),
        list: agentList,
      },
      workspaces: {
        ref: () => ({ refresh: workspaceRefresh, agents: { create } }),
        list: workspaceList,
        open,
      },
      providers: { waitForReady },
      config: { get: configGet },
    }),
  } as unknown as PaseoHolder;
  const stop = vi.fn().mockResolvedValue(over.stopped ?? true);
  let named = true;
  const ports = liveHelperPorts(
    holder,
    () => ({ provider: "", model: "" }),
    stop,
    () => named,
    { now: () => 0, setTimeout: () => () => undefined },
    () => undefined,
    async () => ({ trusted: false, reason: "missing", path: "/none" }),
    () => "/home/paseo/.paseo",
  );
  return {
    ports,
    create,
    open,
    refetch,
    send,
    archive,
    refresh,
    waitForReady,
    stop,
    workspaceList,
    agentList,
    configGet,
    setNamed: (value: boolean) => {
      named = value;
    },
  };
}

test("the helper's workspace is found by id, or by the folder of a workspace the host has", async () => {
  const { ports, open } = helperHolder();
  expect(await ports.target({ workspaceId: "w1" })).toEqual({
    workspaceId: "w1",
    folder: "/work/shop",
  });
  expect(await ports.target({ folder: "/work/shop" })).toEqual({
    workspaceId: "w1",
    folder: "/work/shop",
  });
  expect(open).not.toHaveBeenCalled();
  const missing = helperHolder({ workspace: null });
  expect(await missing.ports.target({ workspaceId: "w1" })).toBeNull();
  expect(await missing.ports.target({})).toBeNull();
});

test("a folder that is no workspace's is never opened as one, whatever it is", async () => {
  const { ports, open } = helperHolder({
    workspaces: [{ id: "w1", workspaceDirectory: "/work/shop", projectRootPath: "/work/shop" }],
  });
  for (const folder of ["~", "/", "/home/me", "/work", "/work/shop/../other"]) {
    expect(await ports.target({ folder })).toBeNull();
  }
  expect(open).not.toHaveBeenCalled();
});

test("a project's root folder is a workspace's folder too", async () => {
  const { ports } = helperHolder({
    workspaces: [{ id: "w2", workspaceDirectory: "/work/shop-wt", projectRootPath: "/work/shop" }],
  });
  expect(await ports.target({ folder: "/work/shop" })).toEqual({
    workspaceId: "w2",
    folder: "/work/shop",
  });
});

test("the helper's agent is created visible, with no prompt, in the plan mode, with its options, env and label", async () => {
  const { ports, create } = helperHolder();
  const options = {
    disallowedTools: ["Bash", "Write"],
    extraArgs: { tools: "Read,Grep" },
    settings: { permissions: { deny: ["Read(.env)"] } },
  };
  expect(
    await ports.create({
      target: { workspaceId: "w1", folder: "/work/shop" },
      provider: "claude/haiku",
      modeId: "plan",
      options,
      env: { CLAUDE_CODE_DISABLE_CRON: "1" },
      title: "Prompt helper: x",
      labels: { "office.helper": "1" },
    }),
  ).toBe("h1");
  expect(create).toHaveBeenLastCalledWith({
    config: { provider: "claude/haiku", modeId: "plan", options },
    env: { CLAUDE_CODE_DISABLE_CRON: "1" },
    title: "Prompt helper: x",
    labels: { "office.helper": "1" },
  });
  expect(create.mock.calls[0]?.[0]).not.toHaveProperty("prompt");
  expect(create.mock.calls[0]?.[0]).not.toHaveProperty("background");
});

test("the host's provider config is the providers of its config", async () => {
  const { ports, configGet } = helperHolder({ providers: { "claude-x": { extends: "claude" } } });
  expect(await ports.providerConfig()).toEqual({ "claude-x": { extends: "claude" } });
  expect(configGet).toHaveBeenCalled();
});

test("the helper's port says whether names are shown by the Streamer mode it is given", () => {
  const { ports, setNamed } = helperHolder();
  expect(ports.named()).toBe(true);
  setNamed(false);
  expect(ports.named()).toBe(false);
});

test("the agents a restart left behind are the labelled ones that are not archived", async () => {
  const { ports, agentList } = helperHolder({
    agents: [
      { id: "a", title: "Prompt helper: x", labels: { "office.helper": "1" } },
      { id: "b", title: "Prompt helper: y" },
      { id: "c", labels: { "office.helper": "1" }, archivedAt: "2026-12-12T00:00:00Z" },
      { id: "d", title: "Fix it" },
    ],
  });
  expect(await ports.orphans()).toEqual(["a"]);
  expect(agentList.mock.calls[0]?.[0]).toMatchObject({ filter: { includeArchived: false } });
});

test("the helper's provider is the host's listing for its folder", async () => {
  const { ports, waitForReady } = helperHolder();
  expect(await ports.provider("claude", "/work/shop")).toMatchObject({
    provider: "claude",
    status: "ready",
  });
  expect(await ports.provider("codex", "/work/shop")).toBeNull();
  expect(waitForReady).toHaveBeenCalledWith({ cwd: "/work/shop" });
});

test("what the daemon says of the helper's agent: its mode, the first request waiting and the effective options", async () => {
  const snapshot = {
    status: "running",
    archivedAt: null,
    pendingPermissions: [
      { id: "p", name: "Read", detail: { type: "read", filePath: "/w/.env" } },
      { id: "q", name: "WebFetch" },
    ],
    currentModeId: "plan",
    provider: "claude",
    options: {
      disallowedTools: ["Bash", 3, "Write"],
      extraArgs: { tools: "Read,Grep", "max-turns": "3" },
      settings: { permissions: { deny: ["Read(.env)", 4] } },
    },
  };
  const { ports } = helperHolder({ refreshed: { agent: snapshot } });
  expect(await ports.snapshot("h1")).toEqual({
    status: "running",
    archived: false,
    pending: {
      tool: "Read",
      detail: { type: "read", filePath: "/w/.env" },
      input: undefined,
    },
    modeId: "plan",
    provider: "claude",
    disallowed: ["Bash", "Write"],
    extraArgs: { tools: "Read,Grep", "max-turns": "3" },
    rules: ["Read(.env)"],
  });
  const none = helperHolder({
    refreshed: {
      agent: {
        ...snapshot,
        pendingPermissions: [],
        archivedAt: "2026-12-12T00:00:00Z",
        options: {},
        currentModeId: null,
      },
    },
  });
  expect(await none.ports.snapshot("h1")).toMatchObject({
    archived: true,
    pending: null,
    disallowed: null,
    extraArgs: null,
    rules: null,
    modeId: null,
  });
  expect(await helperHolder().ports.snapshot("h1")).toBeNull();
});

test("the helper's newest turn is read from its tail: only the turn of the last entry, with its id", async () => {
  const page = {
    entries: [
      { turnId: "t1", item: { type: "user_message", text: "old" } },
      { turnId: "t1", item: { type: "assistant_message", text: "old answer" } },
      { turnId: "t2", item: { type: "user_message", text: "new" } },
      { turnId: "t2", item: { type: "assistant_message", text: "new answer" } },
    ],
    error: null,
  };
  const { ports, refetch } = helperHolder({ page });
  expect(await ports.turn("h1")).toEqual({
    turnId: "t2",
    items: [
      { type: "user_message", text: "new" },
      { type: "assistant_message", text: "new answer" },
    ],
  });
  expect(refetch).toHaveBeenCalledWith({ direction: "tail", limit: 400, wholeTurns: true });
  const bare = helperHolder({
    page: {
      entries: [
        { item: { type: "user_message", text: "old" } },
        { item: { type: "user_message", text: "new" } },
        { item: { type: "assistant_message", text: "yes" } },
      ],
      error: null,
    },
  });
  expect(await bare.ports.turn("h1")).toEqual({
    turnId: null,
    items: [
      { type: "user_message", text: "new" },
      { type: "assistant_message", text: "yes" },
    ],
  });
  const broken = helperHolder({ page: { entries: [], error: "gone" } });
  await expect(broken.ports.turn("h1")).rejects.toThrow("gone");
});

test("stopping a helper uses the host's way, and says plainly when the host has none", async () => {
  const { ports, stop } = helperHolder();
  await ports.stop("h1");
  expect(stop).toHaveBeenCalledWith("h1");
  const cannot = helperHolder({ stopped: false });
  await expect(cannot.ports.stop("h1")).rejects.toThrow("cannot stop");
});

test("a message goes to the helper by its agent, and archiving by its agent", async () => {
  const { ports, send, archive } = helperHolder();
  await ports.send("h1", "hello");
  expect(send).toHaveBeenCalledWith("hello");
  await ports.archive("h1");
  expect(archive).toHaveBeenCalled();
});
