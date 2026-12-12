import { expect, test } from "vitest";
import { BRANCH_TEXT_MAX } from "../shared/branch-text.js";
import type { ChatImage } from "../shared/contracts.js";
import {
  BRANCH_AT_ONCE,
  BRANCH_LABEL,
  BRANCH_PER_HOUR,
  branchTurnsOf,
  createBranch,
  createBranchLedger,
  type BranchPorts,
  type BranchSource,
  type BranchStart,
} from "./branch.js";
import { createFakeClock } from "./fake-clock.js";

const SOURCE: BranchSource = {
  name: "Ada",
  provider: "claude",
  model: "opus-5",
  workspaceId: "ws-1",
  folder: "/work/app",
  helper: false,
};

function setup(over: { source?: Partial<BranchSource> | null; fail?: boolean } = {}) {
  const clock = createFakeClock(1_000_000);
  const ledger = createBranchLedger(() => clock.now());
  const started: BranchStart[] = [];
  const touched: string[] = [];
  let next = 0;
  const ports: BranchPorts = {
    source: async (agentId) => {
      touched.push(`source:${agentId}`);
      return over.source === null ? null : { ...SOURCE, ...over.source };
    },
    turns: async () => [
      { role: "user", text: "Fix the bug" },
      { role: "assistant", text: "Fixed." },
    ],
    defaultModel: async (provider) => `${provider}-default`,
    sentWith: async (images) => (images ? { attachments: [] } : {}),
    start: async (input) => {
      if (over.fail) throw new Error("The daemon refused");
      started.push(input);
      next += 1;
      return `branch-${next}`;
    },
    ledger,
  };
  return { clock, ledger, ports, started, touched };
}

const ask = { agentId: "src", task: "Write the docs" };

test("the branch starts in the source's workspace on its provider and model, titled and labelled", async () => {
  const { ports, started } = setup();
  expect(await createBranch(ports, ask)).toEqual({ ok: true, agentId: "branch-1" });
  expect(started).toEqual([
    {
      workspaceId: "ws-1",
      provider: "claude/opus-5",
      title: "Ada (branch)",
      prompt: expect.stringContaining("Write the docs\n\nContext: the last turns of Ada, as text"),
      labels: { [BRANCH_LABEL]: "src" },
    },
  ]);
  expect(BRANCH_LABEL).toBe("office.branch");
  expect(started[0]?.prompt).toContain("    Fix the bug");
  expect(started[0]?.prompt).toContain("    Fixed.");
});

test("a source that reports no model gets its provider's default", async () => {
  const { ports, started } = setup({ source: { model: null } });
  await createBranch(ports, ask);
  expect(started[0]?.provider).toBe("claude/claude-default");
});

test("the source is only read, never sent to", async () => {
  const { ports, touched } = setup();
  await createBranch(ports, ask);
  expect(touched).toEqual(["source:src"]);
});

test("an unknown agent and a lobby agent are refused, and no slot is taken", async () => {
  const unknown = setup({ source: null });
  expect(await createBranch(unknown.ports, ask)).toEqual({
    ok: false,
    problem: "That agent is not known to Paseo.",
  });
  const lobby = setup({ source: { workspaceId: null } });
  expect(await createBranch(lobby.ports, ask)).toEqual({
    ok: false,
    problem: "A lobby agent has no workspace to branch in.",
  });
  expect(lobby.started).toEqual([]);
  for (let i = 0; i < BRANCH_AT_ONCE; i += 1) expect(lobby.ledger.reserve().ok).toBe(true);
});

test("images go through sentWith, and a send with none carries none", async () => {
  const { ports, started } = setup();
  const image: ChatImage = { mimeType: "image/jpeg", data: "/9j/AAAA" };
  await createBranch(ports, { ...ask, images: [image] });
  await createBranch(ports, ask);
  expect(started[0]).toHaveProperty("attachments", []);
  expect(started[1]).not.toHaveProperty("attachments");
  expect(started[1]).not.toHaveProperty("images");
});

test("a fourth branch is refused while three are at work, and a first turn's end frees one", async () => {
  const { ports, ledger } = setup();
  for (const id of ["branch-1", "branch-2", "branch-3"]) {
    expect(await createBranch(ports, ask)).toEqual({ ok: true, agentId: id });
  }
  const refused = await createBranch(ports, ask);
  expect(refused).toEqual({
    ok: false,
    problem: expect.stringContaining("3 branches are already at work"),
  });
  ledger.ended("somebody-else");
  expect((await createBranch(ports, ask)).ok).toBe(false);
  ledger.ended("branch-2");
  expect(await createBranch(ports, ask)).toEqual({ ok: true, agentId: "branch-4" });
});

test("an ended branch is only freed once", async () => {
  const { ports, ledger } = setup();
  for (let i = 0; i < 3; i += 1) await createBranch(ports, ask);
  ledger.ended("branch-1");
  ledger.ended("branch-1");
  expect((await createBranch(ports, ask)).ok).toBe(true);
  expect((await createBranch(ports, ask)).ok).toBe(false);
});

test("a turn that ends before the agent's id is known still frees its slot", async () => {
  const { ledger } = setup();
  const first = ledger.reserve();
  const second = ledger.reserve();
  const third = ledger.reserve();
  if (!first.ok || !second.ok || !third.ok) throw new Error("expected slots");
  ledger.ended("fast");
  first.slot.bind("fast");
  second.slot.bind("slow");
  third.slot.bind("slower");
  expect(ledger.reserve().ok).toBe(true);
  expect(ledger.reserve().ok).toBe(false);
});

test("twelve an hour on the clock, and the refusal says when", async () => {
  const { ports, ledger, clock } = setup();
  for (let i = 0; i < BRANCH_PER_HOUR; i += 1) {
    expect((await createBranch(ports, ask)).ok).toBe(true);
    ledger.ended(`branch-${i + 1}`);
    clock.advance(60_000);
  }
  // Twelve minutes in: the first one started 12 minutes ago.
  const refused = await createBranch(ports, ask);
  expect(refused).toEqual({
    ok: false,
    problem: "12 branches have started in the last hour. Try again in 48 minutes.",
  });
  clock.advance(48 * 60_000);
  expect((await createBranch(ports, ask)).ok).toBe(true);
  // Only the first has aged out.
  expect((await createBranch(ports, ask)).ok).toBe(false);
});

test("a failed start frees its slot and its place in the hour", async () => {
  const { ports, ledger } = setup({ fail: true });
  for (let i = 0; i < BRANCH_PER_HOUR + BRANCH_AT_ONCE; i += 1) {
    expect(await createBranch(ports, ask)).toEqual({
      ok: false,
      problem: "The branch could not be started",
    });
  }
  expect(ledger.reserve().ok).toBe(true);
});

test("a failed start gets a fixed message, and the error's text stays in the log", async () => {
  const { ports } = setup();
  const logged: string[] = [];
  ports.log = (message) => logged.push(message);
  ports.start = async () => {
    throw new Error("cwd /home/ana/secret-project is not a git folder");
  };
  expect(await createBranch(ports, ask)).toEqual({
    ok: false,
    problem: "The branch could not be started",
  });
  expect(logged).toEqual([expect.stringContaining("/home/ana/secret-project")]);
  logged.length = 0;
  ports.turns = async () => {
    throw new Error("timeline of /home/ana/secret-project failed");
  };
  expect(await createBranch(ports, ask)).toEqual({
    ok: false,
    problem: "The branch could not be started",
  });
  expect(logged).toEqual([expect.stringContaining("/home/ana/secret-project")]);
});

test("two requests at once cannot both take the last slot", async () => {
  const { ports } = setup();
  for (let i = 0; i < BRANCH_AT_ONCE - 1; i += 1) await createBranch(ports, ask);
  const results = await Promise.all([createBranch(ports, ask), createBranch(ports, ask)]);
  expect(results.filter((result) => result.ok)).toHaveLength(1);
});

test("a prompt carries at most the limit of the conversation", async () => {
  const { ports, started } = setup();
  ports.turns = async () => [{ role: "assistant", text: "z".repeat(BRANCH_TEXT_MAX * 2) }];
  await createBranch(ports, ask);
  expect(started[0]?.prompt.match(/z/g)).toHaveLength(BRANCH_TEXT_MAX - 1);
});

test("a tool call or reasoning between two pieces of text starts a new reply", () => {
  expect(
    branchTurnsOf([
      { type: "assistant_message", text: "Let me check." },
      { type: "tool_call" },
      { type: "assistant_message", text: "Found it." },
      { type: "reasoning", text: "hm" },
      { type: "assistant_message", text: "Done." },
    ]),
  ).toEqual([
    { role: "assistant", text: "Let me check." },
    { role: "assistant", text: "Found it." },
    { role: "assistant", text: "Done." },
  ]);
});

test("timeline items become turns: pieces of one reply join, tool calls and reasoning stay out", () => {
  expect(
    branchTurnsOf([
      { type: "user_message", text: "one" },
      { type: "reasoning", text: "thinking" },
      { type: "assistant_message", text: "Hel" },
      { type: "assistant_message", text: "lo" },
      { type: "assistant_message", text: " there" },
      { type: "user_message", text: "two" },
      { type: "assistant_message", text: "done" },
    ]),
  ).toEqual([
    { role: "user", text: "one" },
    { role: "assistant", text: "Hello there" },
    { role: "user", text: "two" },
    { role: "assistant", text: "done" },
  ]);
  expect(branchTurnsOf([])).toEqual([]);
});

test("a slot nothing ever frees is dropped after an hour, bound or not", () => {
  const clock = createFakeClock(0);
  const ledger = createBranchLedger(() => clock.now());
  const slots = [ledger.reserve(), ledger.reserve(), ledger.reserve()];
  for (const reserved of slots) if (!reserved.ok) throw new Error("expected slots");
  // Two are bound to agents whose hooks never fire; one never got an id.
  if (slots[0]?.ok) slots[0].slot.bind("lost-1");
  if (slots[1]?.ok) slots[1].slot.bind("lost-2");
  clock.advance(59 * 60_000);
  expect(ledger.reserve().ok).toBe(false);
  clock.advance(60_000 + 1);
  // The hour has also passed for the hourly count: all three are free.
  for (let i = 0; i < BRANCH_AT_ONCE; i += 1) expect(ledger.reserve().ok).toBe(true);
  expect(ledger.reserve().ok).toBe(false);
});

test("a source that cannot be read gets a fixed message, and the error's text stays in the log", async () => {
  const { ports } = setup();
  const logged: string[] = [];
  ports.source = async () => {
    throw new Error("No such folder /home/ana/secret-project");
  };
  ports.log = (message) => logged.push(message);
  expect(await createBranch(ports, ask)).toEqual({
    ok: false,
    problem: "The conversation could not be read",
  });
  expect(logged).toEqual([expect.stringContaining("/home/ana/secret-project")]);
});

test("a prompt helper cannot be branched: it is not a conversation of work", async () => {
  const { ports, started } = setup({ source: { helper: true } });
  expect(await createBranch(ports, ask)).toEqual({
    ok: false,
    problem: "A prompt helper cannot be branched.",
  });
  expect(started).toEqual([]);
});
