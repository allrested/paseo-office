import { expect, test } from "vitest";
import { UI_ID } from "../shared/ui-words-id.js";
import { UI_TH } from "../shared/ui-words-th.js";
import { UI_VI } from "../shared/ui-words-vi.js";
import { rewriteCapable } from "../shared/rewrite-text.js";
import { createFakeClock } from "./fake-clock.js";
import {
  REWRITE_AT_ONCE_PROBLEM,
  REWRITE_PER_HOUR,
  REWRITE_PROBLEMS,
  REWRITE_NOT_CAPABLE_PROBLEM,
  REWRITE_RECOGNISED_AFTER_MS,
  REWRITE_TIMEOUT_MS,
  claudeLockdown,
  createRewriter,
  type RewritePorts,
} from "./rewrite.js";

interface Item {
  type: string;
  text?: unknown;
}
const SAID: Item[] = [
  { type: "user_message", text: "Rewrite this" },
  { type: "assistant_message", text: "Goal: fix the login page" },
];

interface Over {
  provider?: string;
  prepared?: null;
  status?: "idle" | "error" | "permission" | "timeout";
  items?: Item[];
  createFails?: boolean;
  waitFails?: boolean;
  /** How many archive calls fail before one works; Infinity: all. */
  archiveFails?: number;
  timelineFails?: boolean;
  cancelFails?: boolean;
  emptyFails?: boolean;
  hold?: boolean;
  /** create never answers until the clock moves on. */
  createHangs?: boolean;
  prepareHangs?: boolean;
  mono?: boolean;
}

function setup(over: Over = {}) {
  const clock = createFakeClock(5_000_000);
  const calls: string[] = [];
  const created: Parameters<RewritePorts["create"]>[0][] = [];
  const knownAtCreate: boolean[] = [];
  const swept: string[][] = [];
  let rewriterRef: { isRewriteAgent(id: string): boolean } | null = null;
  const logs: string[] = [];
  let release: () => void = () => undefined;
  let counter = 0;
  let archiveLeft = over.archiveFails ?? 0;
  const monotonic = { value: 0 };
  const never = () => new Promise<never>(() => undefined);
  const ports: RewritePorts = {
    target: () => ({ provider: over.provider ?? "claude", model: "haiku" }),
    prepare: async () => {
      calls.push("prepare");
      if (over.prepareHangs) return never();
      return over.prepared === null ? null : { provider: "claude/haiku" };
    },
    workspace: async () => {
      calls.push("workspace");
      return { workspaceId: "wks_0123456789abcdef" };
    },
    empty: async () => {
      calls.push("empty");
      if (over.emptyFails) throw new Error("cannot remove /home/me/.paseo/office/rewrite/x");
    },
    newId: () => {
      counter += 1;
      return `rw-${counter}`;
    },
    create: async (input) => {
      calls.push("create");
      created.push(input);
      knownAtCreate.push(rewriterRef?.isRewriteAgent(input.agentId) ?? false);
      if (over.createHangs) return never();
      if (over.createFails) throw new Error("boom: the draft SECRET text");
    },
    wait: async (_id, ms) => {
      calls.push(`wait:${ms}`);
      if (over.hold) {
        over.hold = false;
        await new Promise<void>((resolve) => (release = resolve));
      }
      if (over.waitFails) throw new Error("socket closed with the draft SECRET text");
      return { status: over.status ?? "idle" };
    },
    cancel: async () => {
      calls.push("cancel");
      if (over.cancelFails) throw new Error("cannot cancel");
    },
    timeline: async () => {
      calls.push("timeline");
      if (over.timelineFails) throw new Error("no timeline");
      return over.items ?? SAID;
    },
    archive: async () => {
      calls.push("archive");
      if (archiveLeft > 0) {
        archiveLeft -= 1;
        throw new Error("archive refused: the draft SECRET text");
      }
    },
    sweep: async (keep) => {
      swept.push([...keep]);
    },
    now: () => clock.now(),
    ...(over.mono ? { mono: () => monotonic.value } : {}),
    setTimeout: (run, ms) => clock.setTimeout(run, ms),
    log: (message) => logs.push(message),
  };
  const rewriter = createRewriter(ports);
  rewriterRef = rewriter;
  return {
    rewriter,
    clock,
    calls,
    created,
    logs,
    knownAtCreate,
    swept,
    monotonic,
    release: () => release(),
  };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const input = { text: "fix login", language: "en" as const, photos: 0 };
const OK_CALLS = [
  "prepare",
  "workspace",
  "empty",
  "create",
  `wait:${REWRITE_TIMEOUT_MS}`,
  "timeline",
  "archive",
  "empty",
];

test("a rewrite answers the model's text, cleaned, and archives the agent", async () => {
  const { rewriter, calls, created } = setup({
    items: [{ type: "assistant_message", text: "```\nGoal: fix the login page\n```" }],
  });
  expect(await rewriter.rewrite(input)).toEqual({ ok: true, text: "Goal: fix the login page" });
  expect(calls).toEqual(OK_CALLS);
  expect(created).toHaveLength(1);
  const made = created[0];
  expect(made?.agentId).toBe("rw-1");
  expect(made?.workspaceId).toBe("wks_0123456789abcdef");
  expect(made?.provider).toBe("claude/haiku");
  expect(made?.prompt).toContain("<draft>\nfix login\n</draft>");
  expect(made?.systemPrompt).toContain("Goal:");
});

test("with no provider set it says off and creates nothing", async () => {
  const { rewriter, calls } = setup({ provider: "  " });
  expect(await rewriter.rewrite(input)).toMatchObject({ ok: false, code: "off" });
  expect(calls).toEqual([]);
});

test("a provider the office cannot lock down is refused with a fixed text, and nothing is made", async () => {
  for (const provider of ["codex", "opencode", "claude-custom", "claude-", "Claude", "x/claude"]) {
    const { rewriter, calls } = setup({ provider });
    expect(await rewriter.rewrite(input), provider).toEqual({
      ok: false,
      code: "failed",
      problem: REWRITE_NOT_CAPABLE_PROBLEM,
    });
    expect(calls, provider).toEqual([]);
  }
  expect(REWRITE_NOT_CAPABLE_PROBLEM).toBe("Rewrite cannot run on this provider.");
});

test("only the Claude provider is capable", () => {
  expect(rewriteCapable("claude")).toBe(true);
  for (const id of ["codex", "opencode", "claude-acp", "claude-custom", "Claude", " claude", ""]) {
    expect(rewriteCapable(id), id).toBe(false);
  }
});

test("an empty draft says empty and creates nothing", async () => {
  const { rewriter, calls } = setup();
  expect(await rewriter.rewrite({ ...input, text: "  \n " })).toMatchObject({
    ok: false,
    code: "empty",
  });
  expect(calls).toEqual([]);
});

test("a provider the host does not have fails with a fixed text and creates nothing", async () => {
  const { rewriter, calls } = setup({ prepared: null });
  const result = await rewriter.rewrite(input);
  expect(result).toMatchObject({ ok: false, code: "failed" });
  expect(calls).toEqual(["prepare"]);
});

test("the draft is cut at 2,000 characters and photos are a count in the prompt", async () => {
  const { rewriter, created } = setup();
  await rewriter.rewrite({ text: "a".repeat(2_500), language: "vi", photos: 2 });
  const prompt = created[0]?.prompt ?? "";
  expect(prompt).toContain("a".repeat(2_000));
  expect(prompt).not.toContain("a".repeat(2_001));
  expect(prompt).toContain("2 screenshots will be attached");
});

test("maxChars goes into the instruction and clamps the answer", async () => {
  const { rewriter, created } = setup({
    items: [{ type: "assistant_message", text: "Goal: " + "z".repeat(900) }],
  });
  const result = await rewriter.rewrite({ ...input, maxChars: 600 });
  expect(created[0]?.systemPrompt).toContain("600 characters");
  expect(result).toMatchObject({ ok: true });
  expect(result.ok && result.text).toHaveLength(600);
});

test("the folder is emptied before the agent starts and after it, and a folder that cannot be emptied stops the run", async () => {
  const { rewriter, calls } = setup();
  await rewriter.rewrite(input);
  expect(calls.filter((call) => call === "empty")).toHaveLength(2);
  expect(calls.indexOf("empty")).toBeLessThan(calls.indexOf("create"));
  expect(calls.lastIndexOf("empty")).toBeGreaterThan(calls.indexOf("archive"));
  const stuck = setup({ emptyFails: true });
  const result = await stuck.rewriter.rewrite(input);
  expect(result).toMatchObject({ ok: false, code: "failed" });
  expect(JSON.stringify(result)).not.toMatch(/home|office|cannot remove/);
  expect(stuck.calls).not.toContain("create");
});

test("a rewrite whose turn called a tool is thrown away, and every permission the agent asks is refused", async () => {
  for (const type of ["tool_call", "sub_agent", "todo", "plan", "plugin", "unknown", "brand_new"]) {
    const { rewriter, calls } = setup({
      items: [...SAID, { type, text: undefined }, { type: "assistant_message", text: "Done" }],
    });
    const result = await rewriter.rewrite(input);
    expect(rewriter.isRewriteAgent("rw-1")).toBe(true);
    expect(rewriter.isRewriteAgent("someone-else")).toBe(false);
    expect(result).toMatchObject({ ok: false, code: "usedTool" });
    expect(JSON.stringify(result)).not.toContain("Done");
    expect(calls).toContain("archive");
  }
});

test("a turn that stopped for a permission is thrown away too, cancelled and archived", async () => {
  const { rewriter, calls } = setup({ status: "permission" });
  expect(await rewriter.rewrite(input)).toMatchObject({ ok: false, code: "usedTool" });
  expect(calls).toEqual([
    "prepare",
    "workspace",
    "empty",
    "create",
    `wait:${REWRITE_TIMEOUT_MS}`,
    "cancel",
    "archive",
    "empty",
  ]);
});

test("the agent id is known to the hook before the agent is created", async () => {
  const { rewriter, knownAtCreate } = setup();
  await rewriter.rewrite(input);
  expect(knownAtCreate).toEqual([true]);
});

test("the id stays known a little after the archive, then is forgotten", async () => {
  const { rewriter, clock } = setup();
  await rewriter.rewrite(input);
  expect(rewriter.isRewriteAgent("rw-1")).toBe(true);
  clock.advance(REWRITE_RECOGNISED_AFTER_MS - 1);
  expect(rewriter.isRewriteAgent("rw-1")).toBe(true);
  clock.advance(2);
  expect(rewriter.isRewriteAgent("rw-1")).toBe(false);
});

test("forgotten ids do not pile up", async () => {
  const { rewriter, clock } = setup();
  for (let index = 1; index <= 5; index += 1) {
    await rewriter.rewrite(input);
    clock.advance(REWRITE_RECOGNISED_AFTER_MS + 1);
  }
  expect(rewriter.known()).toBe(0);
});

test("leftover agents are swept once, before the first rewrite, never one that is at work", async () => {
  const { rewriter, swept } = setup();
  await rewriter.sweep();
  await rewriter.rewrite(input);
  await rewriter.rewrite(input);
  expect(swept).toEqual([[]]);
});

test("a second rewrite while one is at work says busy", async () => {
  const { rewriter, release, calls } = setup({ hold: true });
  const first = rewriter.rewrite(input);
  await settle();
  const second = await rewriter.rewrite(input);
  expect(second).toEqual({ ok: false, code: "busy", problem: REWRITE_AT_ONCE_PROBLEM });
  release();
  expect((await first).ok).toBe(true);
  expect(calls.filter((call) => call === "create")).toHaveLength(1);
  // And one at a time frees up.
  expect((await rewriter.rewrite(input)).ok).toBe(true);
});

test("the 21st rewrite in an hour says tooMany, and the hour moves on", async () => {
  const { rewriter, clock } = setup();
  for (let index = 0; index < REWRITE_PER_HOUR; index += 1) {
    expect((await rewriter.rewrite(input)).ok).toBe(true);
    clock.advance(1_000);
  }
  expect(await rewriter.rewrite(input)).toMatchObject({ ok: false, code: "tooMany" });
  clock.advance(3_600_000);
  expect((await rewriter.rewrite(input)).ok).toBe(true);
});

test("the hour is counted on the monotonic clock where the ports have one, not the wall clock", async () => {
  const { rewriter, clock, monotonic } = setup({ mono: true });
  for (let index = 0; index < REWRITE_PER_HOUR; index += 1) {
    expect((await rewriter.rewrite(input)).ok).toBe(true);
  }
  // The wall clock jumps a day: nothing is freed.
  clock.advance(86_400_000);
  expect(await rewriter.rewrite(input)).toMatchObject({ ok: false, code: "tooMany" });
  monotonic.value = 3_600_001;
  expect((await rewriter.rewrite(input)).ok).toBe(true);
});

test("a rewrite that timed out is cancelled, then archived, and says timeout", async () => {
  const { rewriter, calls } = setup({ status: "timeout" });
  expect(await rewriter.rewrite(input)).toMatchObject({ ok: false, code: "timeout" });
  expect(calls).toContain("cancel");
  expect(calls.indexOf("cancel")).toBeLessThan(calls.indexOf("archive"));
  expect(REWRITE_TIMEOUT_MS).toBe(45_000);
});

test("45 seconds cover the whole call: a start that never answers is cancelled, archived and says timeout", async () => {
  const { rewriter, calls, clock } = setup({ createHangs: true });
  const pending = rewriter.rewrite(input);
  await settle();
  clock.advance(REWRITE_TIMEOUT_MS);
  expect(await pending).toMatchObject({ ok: false, code: "timeout" });
  expect(calls).toContain("cancel");
  expect(calls).toContain("archive");
  // And busy is free again.
  expect((await setup().rewriter.rewrite(input)).ok).toBe(true);
});

test("a provider check that never answers cannot hold the rewrite: timeout, nothing created", async () => {
  const { rewriter, calls, clock } = setup({ prepareHangs: true });
  const pending = rewriter.rewrite(input);
  await settle();
  clock.advance(REWRITE_TIMEOUT_MS);
  expect(await pending).toMatchObject({ ok: false, code: "timeout" });
  expect(calls).toEqual(["prepare"]);
  // Not busy for ever: the next call is let in, and times out the same way.
  const again = rewriter.rewrite(input);
  await settle();
  clock.advance(REWRITE_TIMEOUT_MS);
  expect(await again).toMatchObject({ ok: false, code: "timeout" });
});

test("a cancel that fails does not stop the archive", async () => {
  const { rewriter, calls, logs } = setup({ status: "timeout", cancelFails: true });
  expect(await rewriter.rewrite(input)).toMatchObject({ code: "timeout" });
  expect(calls).toContain("archive");
  expect(logs.join("\n")).not.toContain("SECRET");
});

test("the agent is archived when the turn errors, create throws, waiting throws or reading throws", async () => {
  const cases: Over[] = [
    { status: "error" },
    { createFails: true },
    { waitFails: true },
    { timelineFails: true },
    { items: [{ type: "user_message", text: "only me" }] },
  ];
  for (const over of cases) {
    const { rewriter, calls } = setup(over);
    const result = await rewriter.rewrite(input);
    expect(result, JSON.stringify(over)).toMatchObject({ ok: false, code: "failed" });
    expect(calls, JSON.stringify(over)).toContain("archive");
  }
});

test("a failed rewrite says a fixed text, with nothing of the provider's error or the draft", async () => {
  for (const over of [{ createFails: true }, { waitFails: true }]) {
    const { rewriter } = setup(over);
    const result = await rewriter.rewrite({ ...input, text: "SECRET draft" });
    expect(JSON.stringify(result)).not.toMatch(/SECRET|boom|socket/);
  }
});

test("an archive that fails is logged without the draft and does not hide the result", async () => {
  const { rewriter, logs } = setup({ archiveFails: 1 });
  expect(await rewriter.rewrite({ ...input, text: "SECRET draft" })).toEqual({
    ok: true,
    text: "Goal: fix the login page",
  });
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatch(/rw-1/);
  expect(logs.join("\n")).not.toMatch(/SECRET/);
});

test("a failed archive is tried again, three times in all with a longer wait each time, and the id stays known until it works", async () => {
  const { rewriter, calls, clock } = setup({ archiveFails: 2 });
  expect((await rewriter.rewrite(input)).ok).toBe(true);
  const tries = () => calls.filter((call) => call === "archive").length;
  expect(tries()).toBe(1);
  clock.advance(REWRITE_RECOGNISED_AFTER_MS + 1);
  // Not archived yet: still known, whatever the clock says.
  expect(rewriter.isRewriteAgent("rw-1")).toBe(true);
  for (let step = 0; step < 6 && tries() < 3; step += 1) {
    clock.advance(10_000);
    await settle();
  }
  expect(tries()).toBe(3);
  await settle();
  clock.advance(REWRITE_RECOGNISED_AFTER_MS + 1);
  expect(rewriter.isRewriteAgent("rw-1")).toBe(false);
});

test("an archive that never works is given up after three tries, logged each time, and the id is still held for a while", async () => {
  const { rewriter, calls, clock, logs } = setup({ archiveFails: Infinity });
  expect((await rewriter.rewrite(input)).ok).toBe(true);
  for (let step = 0; step < 10; step += 1) {
    clock.advance(10_000);
    await settle();
  }
  expect(calls.filter((call) => call === "archive")).toHaveLength(3);
  expect(logs).toHaveLength(3);
  expect(rewriter.isRewriteAgent("rw-1")).toBe(true);
  clock.advance(3_600_001);
  expect(rewriter.isRewriteAgent("rw-1")).toBe(false);
});

test("disposing the plugin mid-rewrite archives the agent", async () => {
  const { rewriter, calls, release } = setup({ hold: true });
  const pending = rewriter.rewrite(input);
  await settle();
  await rewriter.dispose();
  expect(calls).toContain("archive");
  release();
  expect(await pending).toMatchObject({ ok: false, code: "failed" });
  expect(calls.filter((call) => call === "archive")).toHaveLength(1);
  expect(await rewriter.rewrite(input)).toMatchObject({ ok: false, code: "failed" });
});

test("an agent that is created while the plugin is being disposed is archived too", async () => {
  const { rewriter, calls, clock } = setup({ createHangs: true });
  const pending = rewriter.rewrite(input);
  await settle();
  await rewriter.dispose();
  // The dispose archive came before the agent existed; the run archives it again when it ends.
  const before = calls.filter((call) => call === "archive").length;
  clock.advance(REWRITE_TIMEOUT_MS);
  await pending;
  expect(calls.filter((call) => call === "archive").length).toBeGreaterThan(before);
});

test("every fixed problem text has its words in Indonesian, Vietnamese and Thai", () => {
  for (const [language, table] of Object.entries({ id: UI_ID, vi: UI_VI, th: UI_TH })) {
    for (const problem of REWRITE_PROBLEMS) expect(table, language).toHaveProperty([problem]);
  }
});

test("the Claude lock-down switches every tool off, keeps hooks and the Paseo MCP server away, and is exactly what is passed", () => {
  const lock = claudeLockdown();
  const options = lock.options as {
    disallowedTools: string[];
    extraArgs: Record<string, string | null>;
  };
  // No built-in tool at all: `--tools ""`.
  expect(options.extraArgs.tools).toBe("");
  // Only the MCP servers passed, and none from the owner's files.
  expect(options.extraArgs["strict-mcp-config"]).toBeNull();
  const settings = JSON.parse(options.extraArgs.settings ?? "{}") as {
    disableAllHooks: boolean;
    permissions: { deny: string[] };
  };
  expect(settings.disableAllHooks).toBe(true);
  for (const name of [
    "Bash",
    "Edit",
    "Write",
    "Read",
    "WebFetch",
    "WebSearch",
    "Task",
    "mcp__paseo",
    "mcp__paseo__*",
  ]) {
    expect(options.disallowedTools, name).toContain(name);
    expect(settings.permissions.deny, name).toContain(name);
  }
  // A server named paseo that is not the real one keeps the host from adding its own.
  expect(Object.keys(lock.mcpServers)).toEqual(["paseo"]);
  expect(JSON.stringify(lock.mcpServers)).not.toContain("/mcp/agents");
  expect(Object.keys(options).sort()).toEqual(["disallowedTools", "extraArgs"]);
  // Not plan mode (it ends in a tool call).
  expect(lock).not.toHaveProperty("modeId");
});
