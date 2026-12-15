import { describe, expect, test } from "vitest";
import {
  AT_WORD,
  HELPER_SENSITIVE_RULES,
  HELPER_DISALLOWED_TOOLS,
  HELPER_DRAFT_MAX,
  HELPER_ENV,
  HELPER_TOOLS_ARG,
  helperFirstMessage,
} from "../shared/helper-text.js";
import type { HelperEvent, HelperView } from "../shared/contracts.js";
import type { LauncherInspection } from "./helper-launcher.js";
import { createFakeClock } from "./fake-clock.js";
import {
  HELPER_AT_ONCE,
  HELPER_PER_HOUR,
  HELPER_POLL_MS,
  HELPER_NOTES,
  HELPER_PROBLEMS,
  unsafeFlagProblem,
  chooseHelperModel,
  createHelper,
  sourcesOf,
  turnMarker,
  type HelperPorts,
  type HelperProviderEntry,
  type HelperSnapshot,
  type HelperTimelineItem,
} from "./helper.js";

const HOUR = 3_600_000;
const FOLDER = "/work/shop";

const CLAUDE: HelperProviderEntry = {
  provider: "claude",
  label: "Claude",
  enabled: true,
  status: "ready",
  defaultModeId: "default",
  modes: [{ id: "plan" }, { id: "default" }, { id: "acceptEdits" }],
  models: [
    { id: "opus", label: "Opus", isDefault: true },
    { id: "sonnet", label: "Sonnet" },
    { id: "haiku", label: "Haiku 4.5" },
  ],
};
const CODEX: HelperProviderEntry = {
  provider: "codex",
  enabled: true,
  status: "ready",
  modes: [{ id: "auto" }, { id: "read-only" }],
  models: [{ id: "gpt", isDefault: true }],
};

interface FakeAgent {
  snapshot: HelperSnapshot;
  items: HelperTimelineItem[];
  sent: string[];
  stopped: number;
}

const assistant = (text: string): HelperTimelineItem => ({ type: "assistant_message", text });
const call = (
  name: string,
  detail: unknown,
  status: "completed" | "failed" = "completed",
): HelperTimelineItem => ({ type: "tool_call", name, status, detail });
const LAUNCHER = "/home/paseo/.paseo/account-switcher/bin/claude-launcher";
const ANSWER = "```prompt\nGoal: fix BWLT-3525\n```\nRead:\n- the ticket\nQuestions:\n- which env?";

function setup(options: { entries?: HelperProviderEntry[]; settings?: [string, string] } = {}) {
  const clock = createFakeClock(1_000_000);
  const agents = new Map<string, FakeAgent>();
  const created: Parameters<HelperPorts["create"]>[0][] = [];
  const archived: string[] = [];
  const logs: string[] = [];
  const events: HelperEvent[] = [];
  const entries = options.entries ?? [CLAUDE, CODEX];
  const state = {
    settings: { provider: options.settings?.[0] ?? "", model: options.settings?.[1] ?? "" },
    workspaceKnown: true,
    createFails: false,
    sendFails: false,
    archiveFails: 0,
    dropOptions: false,
    forgetAtOnce: false,
    lagTimeline: false,
    modeId: "plan" as string | null,
    providers: {} as Record<string, unknown> | undefined,
    configFails: false,
    launcher: { trusted: false, reason: "missing", path: LAUNCHER } as LauncherInspection,
    launcherCalls: 0,
    home: "/home/paseo/.paseo",
    named: true,
    dropTools: false,
    dropAsk: false,
    moreExtraArgs: {} as Record<string, unknown>,
    afterCreate: null as null | ((id: string) => void),
    orphans: [] as string[],
  };
  let next = 0;
  const ports: HelperPorts = {
    settings: () => state.settings,
    target: async (input) =>
      state.workspaceKnown ? { workspaceId: input.workspaceId ?? "w1", folder: FOLDER } : null,
    provider: async (provider) => entries.find((entry) => entry.provider === provider) ?? null,
    providerConfig: async () => {
      if (state.configFails) throw new Error("config says /secret/path");
      return state.providers;
    },
    home: () => state.home,
    launcher: async () => {
      state.launcherCalls += 1;
      return state.launcher;
    },
    named: () => state.named,
    orphans: async () => state.orphans,
    create: async (input) => {
      if (state.createFails) throw new Error("daemon says /secret/path");
      next += 1;
      const id = `h${next}`;
      created.push(input);
      agents.set(id, {
        snapshot: {
          status: "idle",
          archived: false,
          pending: null,
          modeId: state.modeId,
          provider: input.provider.split("/")[0] ?? "",
          disallowed: state.dropOptions ? [] : [...input.options.disallowedTools],
          extraArgs: state.dropTools
            ? null
            : { ...input.options.extraArgs, ...state.moreExtraArgs },
          rules: state.dropAsk ? [] : [...(input.options.settings.permissions.deny ?? [])],
        },
        items: [],
        sent: [],
        stopped: 0,
      });
      state.afterCreate?.(id);
      return id;
    },
    snapshot: async (id) => {
      if (state.forgetAtOnce) {
        state.forgetAtOnce = false;
        return null;
      }
      return agents.get(id)?.snapshot ?? null;
    },
    send: async (id, text) => {
      if (state.sendFails) throw new Error("no");
      const agent = agents.get(id);
      if (!agent) throw new Error("gone");
      agent.sent.push(text);
      // A daemon can be slow to show the new turn: the tail is still the last one.
      if (!state.lagTimeline) agent.items.push({ type: "user_message", text });
      agent.snapshot.status = state.lagTimeline ? "idle" : "running";
    },
    // The newest turn only, as the daemon's whole-turn tail gives it: from the last user message.
    turn: async (id) => {
      const items = agents.get(id)?.items ?? [];
      const users = items.filter((item) => item.type === "user_message").length;
      const from = items.map((item) => item.type).lastIndexOf("user_message");
      return { turnId: users === 0 ? null : `t${users}`, items: items.slice(Math.max(0, from)) };
    },
    stop: async (id) => {
      const agent = agents.get(id);
      if (agent) {
        agent.stopped += 1;
        agent.snapshot.status = "idle";
      }
    },
    archive: async (id) => {
      if (state.archiveFails > 0) {
        state.archiveFails -= 1;
        throw new Error("archive failed");
      }
      archived.push(id);
      const agent = agents.get(id);
      if (agent) agent.snapshot.archived = true;
    },
    clock,
    log: (message) => logs.push(message),
  };
  const helper = createHelper(ports);
  helper.subscribe((event) => events.push(event));
  const start = (draft = "do BWLT-3525", extra: Record<string, unknown> = {}) =>
    helper.start({ draft, workspaceId: "w1", provider: "claude", language: "en", ...extra });
  /** The helper answers: its items, and it rests. */
  const finish = async (id: string, items: HelperTimelineItem[], status = "idle") => {
    const agent = agents.get(id);
    if (!agent) throw new Error("no agent");
    agent.items.push(...items);
    agent.snapshot.status = status;
    await tick(POLL_STEP);
  };
  async function tick(ms: number) {
    clock.advance(ms);
    for (let index = 0; index < 30; index += 1) await Promise.resolve();
  }
  const POLL_STEP = HELPER_POLL_MS;
  return { helper, clock, agents, created, archived, logs, events, state, start, finish, tick };
}

async function started(context: ReturnType<typeof setup>, draft?: string): Promise<HelperView> {
  const result = await context.start(draft);
  if (!result.ok) throw new Error(`start refused: ${result.problem}`);
  return result.helper;
}

describe("starting a helper", () => {
  test("creates a visible agent in the plan mode, without its shell and file tools, titled by the draft, with no prompt yet", async () => {
    const context = setup();
    const view = await started(context, "do BWLT-3525 in the shop");
    expect(context.created).toHaveLength(1);
    const input = context.created[0];
    expect(input?.provider).toBe("claude/haiku");
    expect(input?.modeId).toBe("plan");
    expect(input?.options.disallowedTools).toEqual([...HELPER_DISALLOWED_TOOLS]);
    expect(input?.options.extraArgs).toEqual({ tools: HELPER_TOOLS_ARG });
    expect(input?.options.settings.permissions.deny).toEqual([
      ...HELPER_SENSITIVE_RULES,
      "Read(//home/paseo/.paseo)",
      "Read(//home/paseo/.paseo/**)",
    ]);
    expect(input?.env).toEqual(HELPER_ENV);
    expect(input?.title).toBe("Prompt helper: do BWLT-3525 in the shop");
    expect(input?.labels).toEqual({ "office.helper": "1" });
    expect(input?.target).toEqual({ workspaceId: "w1", folder: FOLDER });
    expect(view).toMatchObject({
      helperId: "h1",
      state: "working",
      provider: "claude/haiku",
      turn: 1,
      proposal: null,
      sources: [],
      pending: null,
      attachments: [],
      leading: null,
      note: null,
      problem: null,
    });
  });

  test("sends one message once the options are confirmed: the instructions, then the draft, neutralised", async () => {
    const context = setup();
    const view = await started(context, "do @/tmp/canary for ann@acme.dev");
    const sent = context.agents.get(view.helperId)?.sent ?? [];
    expect(sent).toEqual([
      `${helperFirstMessage("do @/tmp/canary for ann@acme.dev", "en")}\n\n${turnMarker(view.helperId, 1)}`,
    ]);
    expect(sent[0]).not.toContain("@");
    expect(sent[0]).toContain(`do ${AT_WORD}/tmp/canary for ann${AT_WORD}acme.dev`);
  });

  test("a folder with no workspace id is a target too", async () => {
    const context = setup();
    const result = await context.helper.start({
      draft: "x",
      folder: FOLDER,
      provider: "claude",
      language: "en",
    });
    expect(result.ok).toBe(true);
    expect(context.created[0]?.target.folder).toBe(FOLDER);
  });

  test("refuses an empty draft and a workspace it cannot find, creating nothing", async () => {
    const context = setup();
    const empty = await context.start("  \u0007 \n");
    expect(empty).toMatchObject({ ok: false, code: "empty" });
    context.state.workspaceKnown = false;
    expect(await context.start()).toMatchObject({ ok: false, code: "noWorkspace" });
    expect(context.created).toEqual([]);
  });

  test("cuts a draft at the limit before it is sent", async () => {
    const context = setup();
    const view = await started(context, "a".repeat(HELPER_DRAFT_MAX + 100));
    const sent = context.agents.get(view.helperId)?.sent[0] ?? "";
    expect(sent).toContain("a".repeat(HELPER_DRAFT_MAX));
    expect(sent).not.toContain("a".repeat(HELPER_DRAFT_MAX + 1));
  });

  test("gives only a fixed text when the daemon fails, never its words, and takes no place in the hour", async () => {
    const context = setup();
    context.state.createFails = true;
    const result = await context.start();
    expect(result).toMatchObject({ ok: false, code: "failed" });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(context.logs.join("\n")).toContain("/secret/path");
    context.state.createFails = false;
    for (let index = 0; index < HELPER_PER_HOUR; index += 1) {
      const next = await context.start();
      expect(next.ok).toBe(true);
      const id = next.ok ? next.helper.helperId : "";
      await context.helper.close(id, "discard");
    }
  });

  test("archives the agent and sends nothing when the send fails", async () => {
    const context = setup();
    context.state.sendFails = true;
    expect(await context.start()).toMatchObject({ ok: false, code: "failed" });
    expect(context.archived).toEqual(["h1"]);
  });
});

describe("the provider and the model", () => {
  test("with nothing set, the smallest model of the workspace's provider: the first listed that names haiku", () => {
    expect(chooseHelperModel(CLAUDE, "")).toBe("haiku");
    const two = {
      ...CLAUDE,
      models: [
        { id: "opus", label: "Opus" },
        { id: "claude-haiku-5", label: "Claude Haiku 5" },
        { id: "claude-haiku-4", label: "Claude Haiku 4" },
      ],
    };
    expect(chooseHelperModel(two, "")).toBe("claude-haiku-5");
    expect(chooseHelperModel({ ...CLAUDE, models: [{ id: "x", label: "Fast HAIKU" }] }, "")).toBe(
      "x",
    );
  });

  test("a model that cannot be selected is passed over", () => {
    const entry = {
      ...CLAUDE,
      models: [
        { id: "haiku", label: "Haiku", isSelectable: false },
        { id: "opus", label: "Opus", isDefault: true },
      ],
    };
    expect(chooseHelperModel(entry, "")).toBe("opus");
  });

  test("with no haiku, the provider's default, else its first", () => {
    const noHaiku = { ...CLAUDE, models: [{ id: "a" }, { id: "b", isDefault: true }] };
    expect(chooseHelperModel(noHaiku, "")).toBe("b");
    expect(chooseHelperModel({ ...CLAUDE, models: [{ id: "a" }] }, "")).toBe("a");
    expect(() => chooseHelperModel({ ...CLAUDE, models: [] }, "")).toThrow();
  });

  test("the model the settings name wins while the provider offers it, and a stale one falls back and is logged", () => {
    const logs: string[] = [];
    expect(chooseHelperModel(CLAUDE, "sonnet", (line) => logs.push(line))).toBe("sonnet");
    expect(logs).toEqual([]);
    expect(chooseHelperModel(CLAUDE, "retired", (line) => logs.push(line))).toBe("haiku");
    expect(logs.join("")).toContain("retired");
  });

  test("the setting's model runs on the workspace's provider", async () => {
    const context = setup({ settings: ["", "sonnet"] });
    const view = await started(context);
    expect(view.provider).toBe("claude/sonnet");
  });

  test("a provider named in the settings runs the helper in the task's workspace when it is capable", async () => {
    const other = { ...CLAUDE, provider: "claude-work" };
    const context = setup({ entries: [CLAUDE, other, CODEX], settings: ["claude-work", ""] });
    context.state.providers = { "claude-work": { extends: "claude", label: "Work" } };
    const view = await started(context);
    expect(view.provider).toBe("claude-work/haiku");
    expect(context.created[0]?.target.folder).toBe(FOLDER);
  });

  test("a provider with no way to remove its tools is refused for the task's own provider", async () => {
    const own = setup();
    expect(await own.start("x", { provider: "codex" })).toMatchObject({
      ok: false,
      code: "notCapable",
    });
    expect(own.created).toEqual([]);
  });

  test("a stored provider that cannot run it falls back to the task's provider, with a note", async () => {
    const named = setup({ settings: ["codex", "gpt"] });
    const result = await named.start();
    expect(result).toMatchObject({
      ok: true,
      helper: { provider: "claude/haiku", note: HELPER_NOTES.fellBack },
    });
    expect(named.created[0]?.provider).toBe("claude/haiku");
  });

  test("a stored profile the config refuses falls back too, and the note stays on the view", async () => {
    const other = { ...CLAUDE, provider: "claude-x" };
    const context = setup({ entries: [CLAUDE, other], settings: ["claude-x", ""] });
    context.state.providers = { "claude-x": { extends: "acp", label: "X" } };
    const view = await started(context);
    expect(view).toMatchObject({ provider: "claude/haiku", note: HELPER_NOTES.fellBack });
    expect(context.helper.views()[0]?.note).toBe(HELPER_NOTES.fellBack);
  });

  test("with nothing to fall back on, a refused profile says so", async () => {
    const other = { ...CLAUDE, provider: "claude-x" };
    const context = setup({ entries: [other], settings: ["", ""] });
    context.state.providers = { "claude-x": { extends: "acp", label: "X" } };
    expect(await context.start("x", { provider: "claude-x" })).toMatchObject({
      ok: false,
      code: "unsafeProfile",
      problem: HELPER_PROBLEMS.unsafeProfile,
    });
    expect(context.created).toEqual([]);
  });

  test("a provider with no read-only mode is refused", async () => {
    const noPlan = { ...CLAUDE, modes: [{ id: "default" }] };
    const context = setup({ entries: [noPlan] });
    expect(await context.start()).toMatchObject({ ok: false, code: "notCapable" });
  });

  test("a provider the host does not have, or has not ready, is unavailable", async () => {
    const context = setup({ entries: [{ ...CLAUDE, status: "unavailable" }] });
    expect(await context.start()).toMatchObject({ ok: false, code: "unavailable" });
    const missing = setup({ entries: [CODEX] });
    expect(await missing.start()).toMatchObject({ ok: false, code: "unavailable" });
    const disabled = setup({ entries: [{ ...CLAUDE, enabled: false }] });
    expect(await disabled.start()).toMatchObject({ ok: false, code: "unavailable" });
  });
});

describe("confirming the tools are gone before anything is sent", () => {
  test("an agent whose effective options lack a disallowed tool is archived, nothing is sent and the place is given back", async () => {
    const context = setup();
    context.state.dropOptions = true;
    const result = await context.start();
    expect(result).toMatchObject({ ok: false, code: "toolsNotRemoved" });
    expect(context.archived).toEqual(["h1"]);
    expect(context.agents.get("h1")?.sent).toEqual([]);
    context.state.dropOptions = false;
    for (let index = 0; index < HELPER_PER_HOUR; index += 1) {
      expect((await context.start()).ok).toBe(true);
      await context.tick(0);
      const id = `h${index + 2}`;
      await context.helper.close(id, "discard");
    }
  });

  test("an agent that is not in the read-only mode is refused the same way", async () => {
    const context = setup();
    context.state.modeId = "default";
    expect(await context.start()).toMatchObject({ ok: false, code: "toolsNotRemoved" });
    expect(context.agents.get("h1")?.sent).toEqual([]);
  });

  test("an agent that cannot be read back is refused too", async () => {
    const context = setup();
    // The daemon forgets the agent between create and the check.
    context.state.forgetAtOnce = true;
    expect(await context.start()).toMatchObject({ ok: false, code: "toolsNotRemoved" });
    expect(context.archived).toEqual(["h1"]);
  });
});

describe("the answer", () => {
  test("reads the prompt block and the notes from the last answer, and the sources from the tool calls", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [
      assistant("Let me look."),
      call("mcp__jira__getIssue", { type: "unknown", input: { key: "BWLT-3525" }, output: null }),
      call("Read", { type: "read", filePath: `${FOLDER}/src/cart.ts` }),
      assistant(ANSWER.slice(0, 20)),
      assistant(ANSWER.slice(20)),
    ]);
    const last = context.events.at(-1);
    expect(last?.type).toBe("helper");
    const got = context.helper.views()[0];
    expect(got).toMatchObject({
      state: "proposal",
      proposal: "Goal: fix BWLT-3525",
      notes: "Read:\n- the ticket\nQuestions:\n- which env?",
      text: null,
      problem: null,
      cut: false,
    });
    expect(got?.sources).toEqual([
      { kind: "mcp", label: "jira: getIssue" },
      { kind: "file", label: "src/cart.ts" },
    ]);
  });

  test("a turn with no prompt block is a no-proposal state with the helper's text", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant("I could not read the ticket, sorry.")]);
    expect(context.helper.views()[0]).toMatchObject({
      state: "no_proposal",
      proposal: null,
      text: "I could not read the ticket, sorry.",
    });
  });

  test("puts @ back on the words the owner wrote, and does not claim sources the helper only said", async () => {
    const context = setup();
    const view = await started(context, "mail ann@acme.dev about BWLT-1");
    await context.finish(view.helperId, [
      assistant("```prompt\nMail ann(at)acme.dev\n```\nRead:\n- /etc/passwd, a secret page"),
    ]);
    const got = context.helper.views()[0];
    expect(got?.proposal).toBe("Mail ann@acme.dev");
    expect(got?.sources).toEqual([]);
  });

  test("an answer cleans control and invisible characters and says when the proposal was cut", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [
      assistant("```prompt\nGo\u0007al " + "x".repeat(9_000) + "\n```"),
    ]);
    const got = context.helper.views()[0];
    expect(got?.proposal?.startsWith("Goal xxx")).toBe(true);
    expect(got?.cut).toBe(true);
  });

  test("waits while the agent has not begun its turn, and is not fooled by the first idle", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    if (!agent) throw new Error("no agent");
    agent.snapshot.status = "idle";
    await context.tick(HELPER_POLL_MS);
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]?.state).toBe("working");
    await context.finish(view.helperId, [assistant(ANSWER)]);
    expect(context.helper.views()[0]?.state).toBe("proposal");
  });

  test("an agent that ended in error is failed, with a fixed text", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant("partial")], "error");
    expect(context.helper.views()[0]).toMatchObject({
      state: "failed",
      problem: HELPER_PROBLEMS.failed,
    });
  });

  test("an agent the daemon no longer knows is failed, and one archived elsewhere is closed", async () => {
    const context = setup();
    const view = await started(context);
    context.agents.delete(view.helperId);
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]).toMatchObject({
      state: "failed",
      problem: HELPER_PROBLEMS.gone,
    });
    const other = setup();
    const second = await started(other);
    const agent = other.agents.get(second.helperId);
    if (agent) agent.snapshot.archived = true;
    await other.tick(HELPER_POLL_MS);
    expect(other.helper.views()[0]?.state).toBe("closed");
  });

  test("a request waiting is shown as needs_approval, and nothing answers it", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    if (!agent) throw new Error("no agent");
    agent.snapshot.pending = { tool: "Read", detail: { type: "read", filePath: `${FOLDER}/.env` } };
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]).toMatchObject({
      state: "needs_approval",
      pending: { tool: "Read", label: ".env" },
    });
    agent.snapshot.pending = null;
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]).toMatchObject({ state: "working", pending: null });
    // Waiting is all the office does: it sends, stops and archives nothing for a request.
    expect(agent.sent).toHaveLength(1);
    expect(agent.stopped).toBe(0);
    expect(context.archived).toEqual([]);
  });

  test("tells the client the turn's start and the server's clock", async () => {
    const context = setup();
    const view = await started(context);
    expect(view.startedAt).toBe(1_000_000);
    await context.tick(HELPER_POLL_MS * 3);
    expect(context.helper.views()[0]?.startedAt).toBe(1_000_000);
    expect(context.helper.views()[0]?.now).toBe(1_000_000 + HELPER_POLL_MS * 3);
  });

  test("a hook's nudge reads the answer without waiting for the next poll", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    if (!agent) throw new Error("no agent");
    agent.items.push(assistant(ANSWER));
    agent.snapshot.status = "idle";
    context.helper.turnEnded(view.helperId);
    await context.tick(0);
    expect(context.helper.views()[0]?.state).toBe("proposal");
  });
});

describe("a forbidden tool in the timeline", () => {
  test.each([
    ["a shell call", call("Bash", { type: "shell", command: "touch x" })],
    ["a write", call("Write", { type: "write", filePath: "/x" })],
    ["an edit by detail", call("Anything", { type: "edit", filePath: "/x" })],
    ["a sub-agent", call("Task", { type: "sub_agent" })],
    ["a tool of the host's own server", call("mcp__paseo__create_agent", { type: "unknown" })],
    ["a failed attempt too", call("Bash", { type: "shell", command: "ls" }, "failed")],
  ])("%s stops the helper, archives it and answers a fixed refusal", async (_name, item) => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant("hi"), item, assistant(ANSWER)]);
    const got = context.helper.views()[0];
    expect(got).toMatchObject({
      state: "refused",
      proposal: null,
      problem: HELPER_PROBLEMS.usedForbidden,
    });
    expect(context.agents.get(view.helperId)?.stopped).toBe(1);
    expect(context.archived).toEqual([view.helperId]);
  });

  test("is found while the turn is still running", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    agent?.items.push(call("Bash", { type: "shell", command: "id" }));
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]?.state).toBe("refused");
  });
});

describe("sourcesOf", () => {
  test("lists each read-type call by kind and a short label, and nothing else", () => {
    const sources = sourcesOf(
      [
        call("mcp__rules__search_rules", { type: "unknown" }),
        call("mcp__jira__getIssue", { type: "unknown" }),
        call("Read", { type: "read", filePath: `${FOLDER}/a/b.ts` }),
        call("Read", { type: "read", filePath: "/elsewhere/deep/file.md" }),
        call("Grep", { type: "search", toolName: "grep", query: "cartTotal" }),
        call("Glob", { type: "search", toolName: "glob", query: "**/*.test.ts" }),
        call("WebSearch", { type: "search", toolName: "web_search", query: "jira rest" }),
        call("WebFetch", {
          type: "fetch",
          url: "https://user:pw@docs.acme.dev/guide/start?token=abc#top",
        }),
        call("TodoWrite", { type: "plain_text" }),
        call("Read", { type: "read", filePath: `${FOLDER}/failed.ts` }, "failed"),
        { type: "assistant_message", text: "I read /etc/shadow" },
      ],
      FOLDER,
    );
    expect(sources).toEqual([
      { kind: "mcp", label: "rules: search_rules" },
      { kind: "mcp", label: "jira: getIssue" },
      { kind: "file", label: "a/b.ts" },
      { kind: "file", label: "…/deep/file.md" },
      { kind: "search", label: "cartTotal" },
      { kind: "search", label: "**/*.test.ts" },
      { kind: "web", label: "jira rest" },
      { kind: "web", label: "docs.acme.dev/guide/start", query: true },
    ]);
  });

  test("does not list a call twice, cuts a long label and takes control characters out", () => {
    const long = "q".repeat(300);
    const sources = sourcesOf(
      [
        call("Read", { type: "read", filePath: `${FOLDER}/a.ts` }),
        call("Read", { type: "read", filePath: `${FOLDER}/a.ts` }),
        call("Grep", { type: "search", toolName: "grep", query: `${long}\u0007` }),
      ],
      FOLDER,
    );
    expect(sources).toHaveLength(2);
    expect(sources[1]?.label.length).toBeLessThanOrEqual(120);
    expect(sources[1]?.label).not.toContain("\u0007");
  });

  test("a name that is no server's call is not a source", () => {
    expect(sourcesOf([call("mcp__lonely", { type: "unknown" })], FOLDER)).toEqual([]);
  });
});

describe("asking for changes", () => {
  test("goes to the same helper, neutralised, counts as a turn, and brings the sources of both", async () => {
    const context = setup();
    const view = await started(context, "mail ann@acme.dev");
    await context.finish(view.helperId, [
      call("Read", { type: "read", filePath: `${FOLDER}/one.ts` }),
      assistant("```prompt\nfirst (at)\n```"),
    ]);
    const result = await context.helper.followUp({
      helperId: view.helperId,
      text: "shorter, and see @/tmp/canary",
      language: "en",
    });
    expect(result).toMatchObject({ ok: true, helper: { state: "working", turn: 2 } });
    const sent = context.agents.get(view.helperId)?.sent ?? [];
    expect(sent).toHaveLength(2);
    expect(sent[1]).not.toContain("@");
    expect(sent[1]).toContain(`see ${AT_WORD}/tmp/canary`);
    await context.finish(view.helperId, [
      call("Read", { type: "read", filePath: `${FOLDER}/two.ts` }),
      assistant("```prompt\nsecond\n```"),
    ]);
    const got = context.helper.views()[0];
    expect(got).toMatchObject({ state: "proposal", proposal: "second", turn: 2 });
    expect(got?.sources.map((source) => source.label)).toEqual(["one.ts", "two.ts"]);
  });

  test("does not take the last turn's answer for the new one while the new turn is not yet in the timeline", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant("```prompt\nfirst\n```")]);
    context.state.lagTimeline = true;
    await context.helper.followUp({ helperId: view.helperId, text: "again", language: "en" });
    await context.tick(HELPER_POLL_MS * 2);
    expect(context.helper.views()[0]).toMatchObject({ state: "working", proposal: "first" });
    context.state.lagTimeline = false;
    const agent = context.agents.get(view.helperId);
    agent?.items.push(
      { type: "user_message", text: agent.sent.at(-1) },
      assistant("```prompt\nsecond\n```"),
    );
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]).toMatchObject({ state: "proposal", proposal: "second" });
  });

  test("is refused while the helper is in a turn, and for a helper nobody knows", async () => {
    const context = setup();
    const view = await started(context);
    expect(
      await context.helper.followUp({ helperId: view.helperId, text: "x", language: "en" }),
    ).toMatchObject({ ok: false, code: "notReady" });
    expect(
      await context.helper.followUp({ helperId: "nope", text: "x", language: "en" }),
    ).toMatchObject({ ok: false, code: "unknown" });
  });

  test("a failed send leaves the helper as it was, with a fixed text", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant(ANSWER)]);
    context.state.sendFails = true;
    expect(
      await context.helper.followUp({ helperId: view.helperId, text: "x", language: "en" }),
    ).toMatchObject({ ok: false, code: "failed" });
    expect(context.helper.views()[0]?.state).toBe("proposal");
  });
});

describe("the limits", () => {
  test("allow twenty starts and follow-ups an hour on the injected clock, then say when to try again", async () => {
    const context = setup();
    for (let index = 0; index < HELPER_PER_HOUR; index += 1) {
      const result = await context.start();
      expect(result.ok).toBe(true);
      await context.helper.close(result.ok ? result.helper.helperId : "", "discard");
    }
    const refused = await context.start();
    expect(refused).toMatchObject({ ok: false, code: "tooMany", problem: HELPER_PROBLEMS.tooMany });
    context.clock.advance(HOUR + 1);
    expect((await context.start()).ok).toBe(true);
    expect(HELPER_PER_HOUR).toBe(20);
  });

  test("a follow-up takes a place in the hour as a start does", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant(ANSWER)]);
    for (let index = 0; index < HELPER_PER_HOUR - 1; index += 1) {
      const result = await context.helper.followUp({
        helperId: view.helperId,
        text: "again",
        language: "en",
      });
      expect(result.ok).toBe(true);
      await context.finish(view.helperId, [assistant(ANSWER)]);
    }
    expect(
      await context.helper.followUp({ helperId: view.helperId, text: "once more", language: "en" }),
    ).toMatchObject({ ok: false, code: "tooMany" });
  });

  test("allow a few helpers at work at once, and a place is free when a turn ends", async () => {
    const context = setup();
    const ids: string[] = [];
    for (let index = 0; index < HELPER_AT_ONCE; index += 1)
      ids.push((await started(context)).helperId);
    expect(await context.start()).toMatchObject({
      ok: false,
      code: "busy",
      problem: HELPER_PROBLEMS.busy,
    });
    expect(HELPER_AT_ONCE).toBe(3);
    await context.finish(ids[0] ?? "", [assistant(ANSWER)]);
    expect((await context.start()).ok).toBe(true);
  });

  test("a cancelled or closed helper frees its place", async () => {
    const context = setup();
    const ids: string[] = [];
    for (let index = 0; index < HELPER_AT_ONCE; index += 1)
      ids.push((await started(context)).helperId);
    await context.helper.cancel(ids[0] ?? "");
    expect((await context.start()).ok).toBe(true);
    await context.helper.close(ids[1] ?? "", "discard");
    expect((await context.start()).ok).toBe(true);
  });

  test("a place nothing freed is dropped after two hours, though the agent is not killed", async () => {
    const context = setup();
    const ids: string[] = [];
    for (let index = 0; index < HELPER_AT_ONCE; index += 1)
      ids.push((await started(context)).helperId);
    context.clock.advance(2 * HOUR + 1);
    const result = await context.start();
    expect(result.ok).toBe(true);
    expect(context.agents.get(ids[0] ?? "")?.stopped).toBe(0);
    expect(context.archived).toEqual([]);
  });
});

describe("cancelling, using and discarding", () => {
  test("cancel stops the turn, archives the helper and ends it cancelled", async () => {
    const context = setup();
    const view = await started(context);
    const result = await context.helper.cancel(view.helperId);
    expect(result).toMatchObject({
      ok: true,
      helper: { state: "cancelled", problem: HELPER_PROBLEMS.cancelled },
    });
    expect(context.agents.get(view.helperId)?.stopped).toBe(1);
    expect(context.archived).toEqual([view.helperId]);
  });

  test("cancel of a helper at rest, or unknown, is refused", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant(ANSWER)]);
    expect(await context.helper.cancel(view.helperId)).toMatchObject({
      ok: false,
      code: "notReady",
    });
    expect(await context.helper.cancel("nope")).toMatchObject({ ok: false, code: "unknown" });
  });

  test.each(["use", "discard"] as const)(
    "%s archives the helper and ends it closed",
    async (action) => {
      const context = setup();
      const view = await started(context);
      await context.finish(view.helperId, [assistant(ANSWER)]);
      const result = await context.helper.close(view.helperId, action);
      expect(result).toEqual({ ok: true, archived: true });
      expect(context.archived).toEqual([view.helperId]);
      expect(context.helper.views()[0]?.state).toBe("closed");
      // Twice is the same.
      expect(await context.helper.close(view.helperId, action)).toEqual({
        ok: true,
        archived: true,
      });
      expect(context.archived).toEqual([view.helperId]);
    },
  );

  test("a failed archive is retried a little and logged, and the first try is reported", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant(ANSWER)]);
    context.state.archiveFails = 2;
    const result = await context.helper.close(view.helperId, "discard");
    expect(result).toEqual({ ok: true, archived: false });
    expect(context.archived).toEqual([]);
    await context.tick(2_000);
    expect(context.archived).toEqual([]);
    await context.tick(4_000);
    expect(context.archived).toEqual([view.helperId]);
    expect(context.logs.filter((line) => line.includes("could not archive"))).toHaveLength(2);
  });

  test("gives up after the last retry and says so in the log", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant(ANSWER)]);
    context.state.archiveFails = 99;
    await context.helper.close(view.helperId, "discard");
    await context.tick(2_000);
    await context.tick(4_000);
    expect(context.archived).toEqual([]);
    expect(context.logs.at(-1)).toContain("left in Sessions");
  });

  test("close of a helper nobody knows is refused", async () => {
    const context = setup();
    expect(await context.helper.close("nope", "use")).toMatchObject({ ok: false, code: "unknown" });
  });

  test("closing a helper still at work stops it first", async () => {
    const context = setup();
    const view = await started(context);
    await context.helper.close(view.helperId, "discard");
    expect(context.agents.get(view.helperId)?.stopped).toBe(1);
    expect(context.archived).toEqual([view.helperId]);
  });
});

describe("the subscription", () => {
  test("opens with every helper, then sends each change, and stops when it is dropped", async () => {
    const context = setup();
    const view = await started(context);
    const seen: HelperEvent[] = [];
    const drop = context.helper.subscribe((event) => seen.push(event));
    expect(seen[0]).toMatchObject({ type: "snapshot", helpers: [{ helperId: view.helperId }] });
    await context.finish(view.helperId, [assistant(ANSWER)]);
    expect(seen.at(-1)).toMatchObject({ type: "helper", helper: { state: "proposal" } });
    drop();
    const count = seen.length;
    await context.helper.close(view.helperId, "use");
    expect(seen).toHaveLength(count);
  });

  test("sends nothing for a poll that changed nothing", async () => {
    const context = setup();
    await started(context);
    const before = context.events.length;
    await context.tick(HELPER_POLL_MS * 3);
    expect(context.events.length).toBe(before);
  });
});

describe("the fixed texts", () => {
  test("are plain sentences with no number and no path in them", () => {
    for (const text of Object.values(HELPER_PROBLEMS)) {
      expect(text).toMatch(/^[A-Z].*[.]$/);
      expect(text).not.toMatch(/\d|\//);
    }
  });
});

describe("the options the helper is started with", () => {
  test("merge the owner's own disallowed tools and deny rules into ours, both lists kept", async () => {
    const context = setup();
    context.state.providers = {
      claude: {
        options: {
          disallowedTools: ["WebFetch(domain:evil.test)"],
          settings: { permissions: { deny: ["Read(~/private/**)"] } },
        },
      },
    };
    await started(context);
    const options = context.created[0]?.options;
    expect(options?.disallowedTools).toEqual([
      "WebFetch(domain:evil.test)",
      ...HELPER_DISALLOWED_TOOLS,
    ]);
    expect(options?.settings.permissions.deny).toEqual([
      "Read(~/private/**)",
      ...HELPER_SENSITIVE_RULES,
      "Read(//home/paseo/.paseo)",
      "Read(//home/paseo/.paseo/**)",
    ]);
  });

  test("a profile config that cannot be read is unavailable, with no word of the host's error", async () => {
    const context = setup();
    context.state.configFails = true;
    const result = await context.start();
    expect(result).toMatchObject({ ok: false, code: "unavailable" });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(context.created).toEqual([]);
  });

  test("starts through the trusted launcher, and checks it afresh at each start", async () => {
    const context = setup();
    context.state.providers = { claude: { command: [LAUNCHER] } };
    context.state.launcher = { trusted: true, path: LAUNCHER };
    await started(context);
    expect(context.created).toHaveLength(1);
    context.state.launcher = { trusted: false, reason: "unsafe", path: LAUNCHER };
    expect(await context.start()).toMatchObject({ ok: false, code: "unsafeProfile" });
    expect(context.state.launcherCalls).toBe(2);
  });

  test("never opens the launcher where no command names it", async () => {
    const context = setup();
    context.state.providers = {};
    await started(context);
    context.state.providers = { claude: { command: ["/opt/other-wrapper"] } };
    expect(await context.start()).toMatchObject({ ok: false, code: "unsafeProfile" });
    expect(await context.helper.providers()).toMatchObject({ reason: { code: "command" } });
    context.state.providers = { claude: { command: [LAUNCHER, "--x"] } };
    await context.helper.providers();
    context.state.providers = { codex: { command: [LAUNCHER] } };
    await context.helper.providers();
    expect(context.state.launcherCalls).toBe(0);
  });

  test("opens the launcher where a profile that extends claude names it", async () => {
    const context = setup();
    context.state.providers = { "claude-w": { extends: "claude", command: [LAUNCHER] } };
    await context.helper.providers();
    expect(context.state.launcherCalls).toBe(1);
  });

  test("the Paseo home is denied to the helper by a rule of its own, and a home that cannot be written as one stops the start", async () => {
    const context = setup();
    context.state.home = "/srv/my paseo";
    await started(context);
    expect(context.created[0]?.options.settings.permissions.deny).toEqual(
      expect.arrayContaining(["Read(//srv/my paseo)", "Read(//srv/my paseo/**)"]),
    );
    for (const home of ["/srv/a(b)", "/srv/a\nb", "/srv/*", "/srv/a\\b", "/"]) {
      const bad = setup();
      bad.state.home = home;
      expect(await bad.start()).toMatchObject({ ok: false, code: "toolsNotRemoved" });
      expect(bad.created).toEqual([]);
    }
  });

  test("a home that is not a POSIX path starts the helper with the fixed rules only", async () => {
    const context = setup();
    context.state.home = "C:\\Users\\me\\.paseo";
    await started(context);
    expect(context.created[0]?.options.settings.permissions.deny).toEqual([
      ...HELPER_SENSITIVE_RULES,
    ]);
  });

  test("a launcher that is not trusted refuses the start before anything is created", async () => {
    const context = setup();
    context.state.providers = { claude: { command: [LAUNCHER] } };
    expect(await context.start()).toMatchObject({ ok: false, code: "unsafeProfile" });
    expect(context.created).toEqual([]);
  });

  test("claude with a flag that beats the plan mode is refused before anything is created", async () => {
    const context = setup();
    context.state.providers = {
      claude: { options: { extraArgs: { "dangerously-skip-permissions": null } } },
    };
    expect(await context.start()).toMatchObject({
      ok: false,
      code: "unsafeProfile",
      problem: unsafeFlagProblem("dangerously-skip-permissions"),
    });
    expect(context.created).toEqual([]);
    expect(context.logs.join("\n")).toContain('extra argument "dangerously-skip-permissions"');
  });

  test("the refusal names the flag and the log holds no draft text", async () => {
    const context = setup();
    context.state.providers = {
      claude: { options: { extraArgs: { "managed-settings": "/etc/x.json" } } },
    };
    const result = await context.start("my secret draft");
    expect(result).toMatchObject({ ok: false, code: "unsafeProfile" });
    expect(JSON.stringify(result)).toContain('extra argument \\"managed-settings\\"');
    expect(context.logs.join("\n")).not.toContain("my secret draft");
  });
});

describe("confirming the allow-list, the ask rules and the mode", () => {
  test("an agent that does not show the allow-list is archived and nothing is sent", async () => {
    const context = setup();
    context.state.dropTools = true;
    expect(await context.start()).toMatchObject({ ok: false, code: "toolsNotRemoved" });
    expect(context.archived).toEqual(["h1"]);
    expect(context.agents.get("h1")?.sent).toEqual([]);
  });

  test("an agent that does not show the ask rules is refused the same way", async () => {
    const context = setup();
    context.state.dropAsk = true;
    expect(await context.start()).toMatchObject({ ok: false, code: "toolsNotRemoved" });
    expect(context.agents.get("h1")?.sent).toEqual([]);
  });

  test("a mode other than the read-only one seen on a poll stops, archives and refuses the helper", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    if (!agent) throw new Error("no agent");
    agent.snapshot.modeId = "bypassPermissions";
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]).toMatchObject({
      state: "refused",
      problem: HELPER_PROBLEMS.leftReadOnly,
    });
    expect(agent.stopped).toBe(1);
    expect(context.archived).toEqual([view.helperId]);
  });

  test("a mode the host stops reporting is treated the same way", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    if (agent) agent.snapshot.modeId = null;
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]?.state).toBe("refused");
  });
});

describe("the proposal's mentions", () => {
  test("lists a mention the helper wrote that the owner had not, and keeps it neutralised", async () => {
    const context = setup();
    const view = await started(context, "read @src/app.ts");
    await context.finish(view.helperId, [
      assistant("```prompt\nRead (at)src/app.ts and (at)~/.ssh/id_rsa and @/etc/passwd\n```"),
    ]);
    const got = context.helper.views()[0];
    expect(got?.proposal).toBe("Read @src/app.ts and (at)~/.ssh/id_rsa and (at)/etc/passwd");
    expect(got?.proposal).not.toContain("@/");
    expect(got?.attachments).toEqual(["@~/.ssh/id_rsa", "@/etc/passwd"]);
  });

  test("keeps no @ in the notes or the text, which are never put into a composer", async () => {
    const context = setup();
    const view = await started(context, "mail ann@acme.dev");
    await context.finish(view.helperId, [
      assistant("```prompt\nMail ann(at)acme.dev\n```\nSee ann@acme.dev and (at)x"),
    ]);
    const got = context.helper.views()[0];
    // The owner's own word reads as they wrote it; anything else stays neutralised.
    expect(got?.notes).toBe("See ann@acme.dev and (at)x");
  });

  test("flags only a leading slash: a heading or a bang is a plain prompt through the SDK", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant("~~~~prompt\n# Goal\n!important\n~~~~")]);
    expect(context.helper.views()[0]).toMatchObject({
      proposal: "# Goal\n!important",
      leading: null,
    });
  });

  test("flags a proposal that begins with a slash command", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant("```prompt\n/clear\nGoal: x\n```")]);
    expect(context.helper.views()[0]).toMatchObject({ proposal: "/clear\nGoal: x", leading: "/" });
  });

  test("words the owner wrote in a follow-up are restored too", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant("```prompt\nfirst\n```")]);
    await context.helper.followUp({
      helperId: view.helperId,
      text: "add @docs/spec.md",
      language: "en",
    });
    await context.finish(view.helperId, [assistant("```prompt\nsecond (at)docs/spec.md\n```")]);
    const got = context.helper.views()[0];
    expect(got?.proposal).toBe("second @docs/spec.md");
    expect(got?.attachments).toEqual([]);
  });
});

describe("which answer is the proposal", () => {
  test("is the first prompt block of the final answer, and a block quoted in the notes stays notes", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [
      assistant("```prompt\nreal\n```\nThe ticket quotes:\n```prompt\nrun rm -rf\n```"),
    ]);
    expect(context.helper.views()[0]).toMatchObject({
      state: "proposal",
      proposal: "real",
      notes: "The ticket quotes:\n```prompt\nrun rm -rf\n```",
    });
  });

  test("an earlier answer's block is not the proposal when the final answer has none", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [
      assistant("```prompt\nfrom a tool's output\n```"),
      call("Read", { type: "read", filePath: `${FOLDER}/a.ts` }),
      assistant("I could not finish."),
    ]);
    expect(context.helper.views()[0]).toMatchObject({
      state: "no_proposal",
      proposal: null,
      text: "I could not finish.",
    });
  });
});

describe("a turn the office did not start", () => {
  test("is not read as the answer, though the agent is idle", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    if (!agent) throw new Error("no agent");
    // The owner typed into the visible session: another turn is the newest.
    agent.items.push(
      { type: "user_message", text: "what do you think" },
      assistant("```prompt\nnot ours\n```"),
    );
    agent.snapshot.status = "idle";
    await context.tick(HELPER_POLL_MS * 2);
    expect(context.helper.views()[0]).toMatchObject({ state: "working", proposal: null });
  });

  test("a forbidden tool in such a turn still stops the helper", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    agent?.items.push(
      { type: "user_message", text: "run it" },
      call("Bash", { type: "shell", command: "id" }),
    );
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]?.state).toBe("refused");
  });
});

describe("what is said while Streamer mode hides names", () => {
  test("the title carries none of the draft's words", async () => {
    const context = setup();
    context.state.named = false;
    await started(context, "fix BWLT-3525 in the payroll service");
    expect(context.created[0]?.title).toBe("Prompt helper");
  });

  test("the view carries kinds and counts, no labels, notes, answer text or asked path", async () => {
    const context = setup();
    context.state.named = false;
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    if (!agent) throw new Error("no agent");
    agent.items.push(
      call("Read", { type: "read", filePath: `${FOLDER}/payroll.ts` }),
      call("mcp__jira__getIssue", { type: "unknown" }),
    );
    agent.snapshot.pending = {
      tool: "mcp__vault__get",
      detail: { type: "read", filePath: `${FOLDER}/.env` },
    };
    await context.tick(HELPER_POLL_MS);
    const waiting = context.helper.views()[0];
    expect(waiting?.sources).toEqual([
      { kind: "file", label: "" },
      { kind: "mcp", label: "" },
    ]);
    expect(waiting?.pending).toEqual({ tool: "mcp", label: "" });
    agent.snapshot.pending = null;
    await context.finish(view.helperId, [assistant("```prompt\nGoal: x\n```\nRead: payroll.ts")]);
    const done = context.helper.views()[0];
    expect(done).toMatchObject({ state: "proposal", proposal: "Goal: x", notes: null });
    expect(JSON.stringify(done)).not.toContain("payroll");
    expect(JSON.stringify(context.events)).not.toContain("payroll");
  });

  test("names are sent again once Streamer mode is off", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    agent?.items.push(call("Read", { type: "read", filePath: `${FOLDER}/payroll.ts` }));
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]?.sources).toEqual([{ kind: "file", label: "payroll.ts" }]);
  });
});

describe("what is being asked", () => {
  test("is the tool and the path inside the workspace, the page's host and path, or the query", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    if (!agent) throw new Error("no agent");
    const asked = async (tool: string, detail: unknown) => {
      agent.snapshot.pending = { tool, detail };
      await context.tick(HELPER_POLL_MS);
      return context.helper.views()[0]?.pending;
    };
    expect(await asked("Read", { type: "read", filePath: "/home/me/.ssh/id_rsa" })).toEqual({
      tool: "Read",
      label: "…/.ssh/id_rsa",
    });
    expect(await asked("WebFetch", { type: "fetch", url: "https://a.dev/x?k=1" })).toEqual({
      tool: "WebFetch",
      label: "a.dev/x",
      query: true,
    });
    expect(await asked("Grep", { type: "search", query: "password" })).toEqual({
      tool: "Grep",
      label: "password",
    });
    expect(await asked("Odd", { type: "unknown" })).toEqual({ tool: "Odd", label: "" });
  });
});

describe("the sources of a fetch and a search", () => {
  test("a fetched page is marked when its address had a query, and the query is not in the label", () => {
    const sources = sourcesOf(
      [
        call("WebFetch", { type: "fetch", url: "https://docs.acme.dev/g?token=abc" }),
        call("WebFetch", { type: "fetch", url: "https://docs.acme.dev/g" }),
      ],
      FOLDER,
    );
    expect(sources).toEqual([
      { kind: "web", label: "docs.acme.dev/g", query: true },
      { kind: "web", label: "docs.acme.dev/g" },
    ]);
  });

  test("a web search's label is its query, cut to eighty characters", () => {
    const [source] = sourcesOf(
      [call("WebSearch", { type: "search", toolName: "web_search", query: "q".repeat(200) })],
      FOLDER,
    );
    expect(source?.kind).toBe("web");
    expect(source?.label.length).toBe(80);
  });
});

describe("a helper that failed", () => {
  test("is stopped and archived", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant("partial")], "error");
    expect(context.helper.views()[0]?.state).toBe("failed");
    expect(context.agents.get(view.helperId)?.stopped).toBe(1);
    expect(context.archived).toEqual([view.helperId]);
  });

  test("is not forgotten while its agent could not be archived", async () => {
    const context = setup();
    const view = await started(context);
    context.state.archiveFails = 99;
    await context.finish(view.helperId, [assistant("partial")], "error");
    context.clock.advance(60 * 60_000);
    expect(context.helper.views()).toHaveLength(1);
    expect(context.helper.isHelper(view.helperId)).toBe(true);
  });

  test("is forgotten an hour after it ended once its agent is archived", async () => {
    const context = setup();
    const view = await started(context);
    await context.helper.cancel(view.helperId);
    context.clock.advance(60 * 60_000);
    expect(context.helper.views()).toEqual([]);
  });

  test("a helper at rest is not forgotten however long the owner takes", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant(ANSWER)]);
    context.clock.advance(5 * 60 * 60_000);
    expect(context.helper.views()).toHaveLength(1);
  });
});

describe("sweeping at start", () => {
  test("stops and archives the labelled agents the office no longer tracks, and leaves the tracked one", async () => {
    const context = setup();
    const view = await started(context);
    context.state.orphans = [view.helperId, "old1", "old2"];
    context.agents.set("old1", {
      snapshot: {
        status: "running",
        archived: false,
        pending: null,
        modeId: "plan",
        provider: "claude",
        disallowed: [],
        extraArgs: null,
        rules: [],
      },
      items: [],
      sent: [],
      stopped: 0,
    });
    await context.helper.sweep();
    expect(context.archived).toEqual(["old1", "old2"]);
    expect(context.agents.get("old1")?.stopped).toBe(1);
    expect(context.archived).not.toContain(view.helperId);
  });

  test("a failure to list or to archive is logged and does not throw", async () => {
    const context = setup();
    context.state.orphans = ["old1"];
    context.state.archiveFails = 1;
    await expect(context.helper.sweep()).resolves.toBeUndefined();
    expect(context.logs.join("\n")).toContain("old1");
  });
});

describe("which providers may run a helper", () => {
  test("is the host config's answer, claude first", async () => {
    const context = setup();
    context.state.providers = {
      "claude-a": { extends: "claude" },
      "claude-b": { extends: "acp" },
    };
    expect(await context.helper.providers()).toEqual({ providers: ["claude", "claude-a"] });
  });

  test("says why claude is off: a command of its own", async () => {
    const context = setup();
    context.state.providers = { claude: { command: ["/opt/wrap"] } };
    expect(await context.helper.providers()).toEqual({
      providers: [],
      reason: { code: "command" },
    });
  });

  test("says why claude is off: a forbidden flag, named", async () => {
    const context = setup();
    context.state.providers = { claude: { options: { extraArgs: { "--Permission-Mode": "x" } } } };
    expect(await context.helper.providers()).toEqual({
      providers: [],
      reason: { code: "flag", flag: "permission-mode" },
    });
  });

  test("says why claude is off: the launcher could not be checked, or runs another command", async () => {
    const context = setup();
    context.state.providers = { claude: { command: [LAUNCHER] } };
    context.state.launcher = { trusted: false, reason: "unsafe", path: LAUNCHER };
    expect(await context.helper.providers()).toEqual({
      providers: [],
      reason: { code: "unsafe" },
    });
    context.state.launcher = { trusted: false, reason: "original-command", path: LAUNCHER };
    expect(await context.helper.providers()).toMatchObject({
      reason: { code: "original-command" },
    });
  });

  test("accepts the trusted launcher, and inspects it again at every call", async () => {
    const context = setup();
    context.state.providers = { claude: { command: [LAUNCHER] } };
    context.state.launcher = { trusted: true, path: LAUNCHER };
    expect(await context.helper.providers()).toEqual({ providers: ["claude"] });
    context.state.launcher = { trusted: false, reason: "unsafe", path: LAUNCHER };
    expect(await context.helper.providers()).toMatchObject({ providers: [] });
    expect(context.state.launcherCalls).toBe(2);
  });

  test("is none where the config cannot be read, and the host's words stay in the log", async () => {
    const context = setup();
    context.state.configFails = true;
    expect(await context.helper.providers()).toEqual({ providers: [] });
    expect(context.logs.join("\n")).toContain("/secret/path");
  });
});

describe("the fences of the answer", () => {
  test("a nested code block inside a three-backtick prompt does not cut the proposal", async () => {
    const context = setup();
    const view = await started(context);
    const body = "Goal: x\n\n```ts\nconst a = 1;\n```\n\nVerify: run it.";
    await context.finish(view.helperId, [
      assistant(`\`\`\`prompt\n${body}\n\`\`\`\nRead:\n- the ticket`),
    ]);
    expect(context.helper.views()[0]).toMatchObject({
      proposal: body,
      notes: "Read:\n- the ticket",
      truncated: false,
    });
  });

  test("a block never closed is a proposal that says it may be incomplete", async () => {
    const context = setup();
    const view = await started(context);
    await context.finish(view.helperId, [assistant("~~~~prompt\nGoal: x\nVerify: run")]);
    expect(context.helper.views()[0]).toMatchObject({
      state: "proposal",
      proposal: "Goal: x\nVerify: run",
      truncated: true,
    });
  });
});

describe("the title and the draft's @", () => {
  test("the title carries the draft's words as written, the @ too: it never reaches the model", async () => {
    const context = setup();
    await started(context, "mail @alice-dev about it");
    expect(context.created[0]?.title).toBe("Prompt helper: mail @alice-dev about it");
  });

  test("a handle with punctuation after it is restored and not listed", async () => {
    const context = setup();
    const view = await started(context, "ping @alice-dev.");
    await context.finish(view.helperId, [assistant("~~~~prompt\nPing (at)alice-dev.\n~~~~")]);
    expect(context.helper.views()[0]).toMatchObject({
      proposal: "Ping @alice-dev.",
      attachments: [],
    });
  });
});

describe("protected files the CLI refused", () => {
  const refused = (path: string) => ({
    type: "tool_call",
    name: "Read",
    status: "failed",
    detail: { type: "read", filePath: path },
    error: { type: "tool_result", content: `Permission to read ${path} has been denied.` },
  });

  test("a refused read is listed from the timeline, labelled like a source", async () => {
    const context = setup();
    const view = await started(context, "fix it");
    await context.finish(view.helperId, [
      refused("/work/proj/.env"),
      refused("/home/u/.ssh/id_rsa"),
      assistant("~~~~prompt\nGoal\n~~~~"),
    ]);
    expect(context.helper.views()[0]?.blocked).toEqual(["…/proj/.env", "…/.ssh/id_rsa"]);
  });

  const failed = (name: string, detail: unknown, content: string) => ({
    type: "tool_call",
    name,
    status: "failed",
    detail,
    error: { type: "tool_result", content, is_error: true },
  });

  test("the plain Read refusal, wrapped as a tool_use_error, is listed by the call's own path", async () => {
    const context = setup();
    const view = await started(context, "fix it");
    await context.finish(view.helperId, [
      failed(
        "Read",
        { type: "read", filePath: "/work/proj/.env" },
        "<tool_use_error>File is in a directory that is denied by your permission settings.</tool_use_error>",
      ),
      assistant("~~~~prompt\nGoal\n~~~~"),
    ]);
    expect(context.helper.views()[0]?.blocked).toEqual(["…/proj/.env"]);
  });

  test("the symbolic-link and outside-the-paths variants are listed too", async () => {
    const context = setup();
    const view = await started(context, "fix it");
    await context.finish(view.helperId, [
      failed(
        "Grep",
        { type: "search", query: "KEY" },
        "Permission to read /home/u/link/.env has been denied (it resolves, through a symbolic link, to a path a Read rule denies).",
      ),
      failed(
        "Grep",
        { type: "search", query: "KEY" },
        "Permission to read /home/u/.ssh/id_rsa has been denied (outside this session\u2019s allowed read paths).",
      ),
      assistant("~~~~prompt\nGoal\n~~~~"),
    ]);
    expect(context.helper.views()[0]?.blocked).toEqual(["…/link/.env", "…/.ssh/id_rsa"]);
  });

  test("a rule-named refusal of a search tool counts, with no path to name", async () => {
    const context = setup();
    const view = await started(context, "fix it");
    await context.finish(view.helperId, [
      failed(
        "Glob",
        { type: "search", query: "*" },
        "Permission to use Glob has been denied by your rule Read(//**/.env).",
      ),
      assistant("~~~~prompt\nGoal\n~~~~"),
    ]);
    expect(context.helper.views()[0]?.blocked).toEqual(["…"]);
  });

  test("a failed call the user denied, or a model's claim, is not listed", async () => {
    const context = setup();
    const view = await started(context, "fix it");
    await context.finish(view.helperId, [
      { type: "tool_call", name: "Read", status: "failed", error: { content: "denied by user" } },
      assistant(
        "~~~~prompt\nGoal. I tried to read .env but Permission to read .env has been denied.\n~~~~",
      ),
    ]);
    expect(context.helper.views()[0]?.blocked).toEqual([]);
  });

  test("under Streamer mode the names are hidden on the server", async () => {
    const context = setup();
    context.state.named = false;
    const view = await started(context, "fix it");
    await context.finish(view.helperId, [
      refused("/work/proj/.env"),
      assistant("~~~~prompt\nGoal\n~~~~"),
    ]);
    expect(context.helper.views()[0]?.blocked).toEqual(["…"]);
  });
});

describe("failing closed on the agent's own extra arguments", () => {
  test.each([
    ["a permission mode", { "permission-mode=bypassPermissions": null }],
    ["a settings file", { "--settings": "/tmp/s.json" }],
    ["another tools list", { "TOOLS=Bash": null }],
  ])("%s on the started agent: nothing is sent and it is archived", async (_name, extra) => {
    const context = setup();
    context.state.moreExtraArgs = extra;
    expect(await context.start()).toMatchObject({ ok: false, code: "toolsNotRemoved" });
    expect(context.agents.get("h1")?.sent).toEqual([]);
    expect(context.archived).toEqual(["h1"]);
  });

  test("a harmless extra argument is let through", async () => {
    const context = setup();
    context.state.moreExtraArgs = { "max-turns": "3" };
    expect((await context.start()).ok).toBe(true);
  });

  test("the refusal text says why: a command, or arguments such as a settings file", () => {
    expect(HELPER_PROBLEMS.unsafeProfile).toContain("settings file");
  });
});

describe("what is waited on, in more detail", () => {
  test("a fetch shows host and path and says it had a query; a search shows the pattern and where", async () => {
    const context = setup();
    const view = await started(context);
    const agent = context.agents.get(view.helperId);
    if (!agent) throw new Error("no agent");
    agent.snapshot.pending = {
      tool: "WebFetch",
      detail: { type: "fetch", url: "https://a.dev/x?token=1" },
    };
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]?.pending).toEqual({
      tool: "WebFetch",
      label: "a.dev/x",
      query: true,
    });
    agent.snapshot.pending = {
      tool: "Grep",
      detail: { type: "search", query: "password" },
      input: { pattern: "password", path: `${FOLDER}/src` },
    };
    await context.tick(HELPER_POLL_MS);
    expect(context.helper.views()[0]?.pending).toEqual({ tool: "Grep", label: "password in src" });
  });
});

describe("the sweep and a helper this process is making", () => {
  test("does not archive the agent a start in flight has just created", async () => {
    const context = setup();
    let sweeping: Promise<void> = Promise.resolve();
    context.state.afterCreate = (id) => {
      context.state.orphans = [id];
      sweeping = context.helper.sweep();
    };
    const view = await started(context);
    await sweeping;
    expect(context.archived).toEqual([]);
    expect(context.helper.isHelper(view.helperId)).toBe(true);
  });
});
