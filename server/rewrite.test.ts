import { expect, test } from "vitest";
import { UI_ID } from "../shared/ui-words-id.js";
import { UI_TH } from "../shared/ui-words-th.js";
import { UI_VI } from "../shared/ui-words-vi.js";
import { createFakeClock } from "./fake-clock.js";
import {
  REWRITE_AT_ONCE_PROBLEM,
  REWRITE_PER_HOUR,
  REWRITE_PROBLEMS,
  REWRITE_RECOGNISED_AFTER_MS,
  REWRITE_TIMEOUT_MS,
  createRewriter,
  rewriteMode,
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
  archiveFails?: boolean;
  timelineFails?: boolean;
  cancelFails?: boolean;
  hold?: boolean;
}

function setup(over: Over = {}) {
  const clock = createFakeClock(5_000_000);
  const calls: string[] = [];
  const created: Parameters<RewritePorts["create"]>[0][] = [];
  const knownAtCreate: boolean[] = [];
  let rewriterRef: { isRewriteAgent(id: string): boolean } | null = null;
  const logs: string[] = [];
  let release: () => void = () => undefined;
  let counter = 0;
  const ports: RewritePorts = {
    target: () => ({ provider: over.provider ?? "claude", model: "haiku" }),
    prepare: async () =>
      over.prepared === null
        ? null
        : { folder: "/home/.paseo/office/rewrite", provider: "claude/haiku", modeId: "plan" },
    newId: () => {
      counter += 1;
      return `rw-${counter}`;
    },
    create: async (input) => {
      calls.push("create");
      created.push(input);
      knownAtCreate.push(rewriterRef?.isRewriteAgent(input.agentId) ?? false);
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
      if (over.archiveFails) throw new Error("archive refused: the draft SECRET text");
    },
    now: () => clock.now(),
    log: (message) => logs.push(message),
  };
  const rewriter = createRewriter(ports);
  rewriterRef = rewriter;
  return { rewriter, clock, calls, created, logs, knownAtCreate, release: () => release() };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const input = { text: "fix login", language: "en" as const, photos: 0 };

test("a rewrite answers the model's text, cleaned, and archives the agent", async () => {
  const { rewriter, calls, created } = setup({
    items: [{ type: "assistant_message", text: "```\nGoal: fix the login page\n```" }],
  });
  expect(await rewriter.rewrite(input)).toEqual({ ok: true, text: "Goal: fix the login page" });
  expect(calls).toEqual(["create", `wait:${REWRITE_TIMEOUT_MS}`, "timeline", "archive"]);
  expect(created).toHaveLength(1);
  const made = created[0];
  expect(made?.agentId).toBe("rw-1");
  expect(made?.modeId).toBe("plan");
  expect(made?.prompt).toContain("<draft>\nfix login\n</draft>");
  expect(made?.systemPrompt).toContain("Goal:");
});

test("with no provider set it says off and creates nothing", async () => {
  const { rewriter, calls } = setup({ provider: "  " });
  expect(await rewriter.rewrite(input)).toMatchObject({ ok: false, code: "off" });
  expect(calls).toEqual([]);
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
  expect(calls).toEqual([]);
});

test("the draft is cut at 2,000 characters and photos are a count in the prompt", async () => {
  const { rewriter, created } = setup();
  await rewriter.rewrite({ text: "a".repeat(2_500), language: "vi", photos: 2 });
  const prompt = created[0]?.prompt ?? "";
  expect(prompt).toContain("a".repeat(2_000));
  expect(prompt).not.toContain("a".repeat(2_001));
  expect(prompt).toContain("2 screenshots will be attached");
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
    expect(calls.at(-1)).toBe("archive");
  }
});

test("a turn that stopped for a permission is thrown away too, cancelled and archived", async () => {
  const { rewriter, calls } = setup({ status: "permission" });
  expect(await rewriter.rewrite(input)).toMatchObject({ ok: false, code: "usedTool" });
  expect(calls).toEqual(["create", `wait:${REWRITE_TIMEOUT_MS}`, "cancel", "archive"]);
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

test("a rewrite that timed out is cancelled, then archived, and says timeout", async () => {
  const { rewriter, calls } = setup({ status: "timeout" });
  expect(await rewriter.rewrite(input)).toMatchObject({ ok: false, code: "timeout" });
  expect(calls).toEqual(["create", `wait:${REWRITE_TIMEOUT_MS}`, "cancel", "archive"]);
  expect(REWRITE_TIMEOUT_MS).toBe(45_000);
});

test("a cancel that fails does not stop the archive", async () => {
  const { rewriter, calls, logs } = setup({ status: "timeout", cancelFails: true });
  expect(await rewriter.rewrite(input)).toMatchObject({ code: "timeout" });
  expect(calls.at(-1)).toBe("archive");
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
    expect(calls.at(-1), JSON.stringify(over)).toBe("archive");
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
  const { rewriter, logs } = setup({ archiveFails: true });
  expect(await rewriter.rewrite({ ...input, text: "SECRET draft" })).toEqual({
    ok: true,
    text: "Goal: fix the login page",
  });
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatch(/rw-1/);
  expect(logs.join("\n")).not.toMatch(/SECRET/);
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
});

test("the most restricted mode: plan or read-only where offered, never one that edits or skips asking", () => {
  const modes = (ids: string[], defaultModeId?: string) => ({
    modes: ids.map((id) => ({ id })),
    defaultModeId,
  });
  expect(
    rewriteMode(modes(["default", "acceptEdits", "plan", "bypassPermissions"], "default")),
  ).toBe("plan");
  expect(rewriteMode(modes(["build", "plan"], "build"))).toBe("plan");
  expect(rewriteMode(modes(["auto", "read-only", "full-access"], "auto"))).toBe("read-only");
  expect(rewriteMode(modes(["auto", "auto-review", "full-access"], "auto"))).toBe("auto");
  expect(rewriteMode(modes(["full-access", "bypassPermissions"], "full-access"))).toBeUndefined();
  expect(rewriteMode(modes(["acceptEdits", "default"], "acceptEdits"))).toBe("default");
  expect(rewriteMode({})).toBeUndefined();
});

test("every fixed problem text has its words in Indonesian, Vietnamese and Thai", () => {
  for (const [language, table] of Object.entries({ id: UI_ID, vi: UI_VI, th: UI_TH })) {
    for (const problem of REWRITE_PROBLEMS) expect(table, language).toHaveProperty([problem]);
  }
});
