import { expect, test, vi } from "vitest";
import type { ActivityKind } from "../shared/names.js";
import { MILESTONES, trophyKeysOf, trophyProgress } from "../shared/trophies.js";
import type { DirectoryView } from "./hub.js";
import { TROPHY_SEEN_MAX, createTrophies, type TrophyFile } from "./trophies.js";

interface Shown {
  id: string;
  status?: string;
  asks?: number;
  parent?: string | null;
}
const view = (agents: Shown[]) =>
  ({
    agents: agents.map(({ id, status = "running", asks = 0, parent = null }) => ({
      id,
      status,
      parentAgentId: parent,
      permissions: Array.from({ length: asks }, (_, index) => ({ id: `p${index}` })),
    })),
    workspaces: [],
  }) as unknown as DirectoryView;

function shelf(kept: TrophyFile | null = null, start = Date.parse("2026-12-03T10:00:00")) {
  let at = start;
  const save = vi.fn();
  const earned = vi.fn();
  const trophies = createTrophies({ now: () => at, save, earned }, kept);
  return { trophies, save, earned, later: (ms: number) => (at += ms), at: () => at };
}

const step = (kind: ActivityKind, key: string) => ({ kind, key }) as never;
const kept = (totals: Record<string, number>, earned: Record<string, number> = {}): TrophyFile => ({
  version: 1,
  since: 1000,
  totals,
  lastDay: "2026-12-03",
  seen: [],
  earned: { open: 1000, ...earned },
});

test("each total's milestones rise, a metal each, and every id is its own", () => {
  expect(new Set(MILESTONES.map((one) => one.id)).size).toBe(MILESTONES.length);
  const totals = [...new Set(MILESTONES.map((one) => one.k))];
  // Web searches are counted and have no trophy, as in my-office.
  expect(totals).toEqual(["open", "prompts", "edit", "cmd", "read", "deploy", "sessions", "days"]);
  for (const total of totals.filter((one) => one !== "open")) {
    const list = MILESTONES.filter((one) => one.k === total);
    expect(
      list.map((one) => one.tier),
      total,
    ).toEqual([1, 2, 3]);
    const numbers = list.map((one) => one.n);
    expect(numbers, total).toEqual(numbers.toSorted((a, b) => a - b));
  }
});

test("the first run opens the office: the plaque is earned without a party, and the file is written", () => {
  const { trophies, save, earned, at } = shelf();
  expect(trophies.pub()).toEqual({
    since: at(),
    totals: { prompts: 0, edit: 0, read: 0, cmd: 0, web: 0, deploy: 0, sessions: 0, days: 0 },
    earned: { open: at() },
  });
  expect(save).toHaveBeenCalledTimes(1);
  expect(earned).not.toHaveBeenCalled();
});

test("an agent's first work seen counts its session and a prompt; a turn after a rest counts a prompt", () => {
  const { trophies } = shelf();
  const totals = () => {
    const { prompts, sessions, days } = trophies.pub().totals;
    return { prompts, sessions, days };
  };
  // Found resting: nothing yet.
  trophies.view(view([{ id: "a1", status: "idle" }]));
  expect(totals()).toEqual({ prompts: 0, sessions: 0, days: 0 });
  trophies.view(view([{ id: "a1" }]));
  expect(totals()).toEqual({ prompts: 1, sessions: 1, days: 1 });
  // Waiting on the user and going on is the same turn.
  trophies.view(view([{ id: "a1", asks: 1 }]));
  trophies.view(view([{ id: "a1" }]));
  expect(totals()).toEqual({ prompts: 1, sessions: 1, days: 1 });
  trophies.view(view([{ id: "a1", status: "idle" }]));
  trophies.view(view([{ id: "a1" }]));
  expect(totals()).toEqual({ prompts: 2, sessions: 1, days: 1 });
  // An error is a rest: the next turn is a prompt.
  trophies.view(view([{ id: "a1", status: "error" }]));
  trophies.view(view([{ id: "a1" }]));
  expect(totals()).toEqual({ prompts: 3, sessions: 1, days: 1 });
});

test("an agent that only starts up has no turn: a session opened to be read is no prompt", () => {
  const { trophies } = shelf();
  const totals = () => {
    const { prompts, sessions } = trophies.pub().totals;
    return { prompts, sessions };
  };
  // Made without a prompt, and loaded again later to be read.
  trophies.view(view([{ id: "a1", status: "initializing" }]));
  trophies.view(view([{ id: "a1", status: "idle" }]));
  trophies.view(view([{ id: "a1", status: "initializing" }]));
  trophies.view(view([{ id: "a1", status: "idle" }]));
  expect(totals()).toEqual({ prompts: 0, sessions: 0 });
  // Its first turn is its session; starting up before a turn is the one prompt.
  trophies.view(view([{ id: "a1", status: "initializing" }]));
  trophies.view(view([{ id: "a1" }]));
  expect(totals()).toEqual({ prompts: 1, sessions: 1 });
  trophies.view(view([{ id: "a1", status: "idle" }]));
  trophies.view(view([{ id: "a1", status: "initializing" }]));
  trophies.view(view([{ id: "a1", status: "idle" }]));
  expect(totals()).toEqual({ prompts: 1, sessions: 1 });
  // A request found on an agent that rested is its turn begun.
  trophies.view(view([{ id: "a1", status: "idle", asks: 1 }]));
  trophies.view(view([{ id: "a1" }]));
  expect(totals()).toEqual({ prompts: 2, sessions: 1 });
});

test("an agent found at work when the office opens again is not counted twice, and a sub-agent is no session", () => {
  const { trophies } = shelf();
  trophies.view(view([{ id: "a1" }, { id: "sub", parent: "a1" }]));
  expect(trophies.pub().totals).toMatchObject({ prompts: 1, sessions: 1 });
  // The office closes and opens while the turn runs on.
  trophies.view(null);
  trophies.view(view([{ id: "a1" }, { id: "sub", parent: "a1" }]));
  expect(trophies.pub().totals).toMatchObject({ prompts: 1, sessions: 1 });
  // An archived agent is not looked at.
  trophies.view(view([{ id: "a1" }, { id: "old", status: "closed" }]));
  expect(trophies.pub().totals).toMatchObject({ prompts: 1, sessions: 1 });
});

test("each tool call counts once, by what it was for", () => {
  const { trophies } = shelf();
  trophies.view(view([{ id: "a1" }, { id: "sub", parent: "a1" }]));
  trophies.steps({ a1: step("edit", "1") });
  trophies.steps({ a1: step("edit", "1") });
  trophies.steps({ a1: step("write", "2"), sub: step("read", "1") });
  trophies.steps({ a1: step("search", "3") });
  trophies.steps({ a1: step("command", "4") });
  trophies.steps({ a1: step("test", "5") });
  trophies.steps({ a1: step("deploy", "6") });
  trophies.steps({ a1: step("web", "7") });
  trophies.steps({ a1: step("skill", "8") });
  trophies.steps({ a1: step("plan", "9") });
  // An agent the directory does not show is not counted.
  trophies.steps({ ghost: step("edit", "1") });
  expect(trophies.pub().totals).toEqual({
    prompts: 1,
    edit: 2,
    read: 2,
    cmd: 3,
    web: 1,
    deploy: 1,
    sessions: 1,
    days: 1,
  });
  expect((["subagent", "tool", "commit", "push"] as const).map(trophyKeysOf)).toEqual([
    [],
    [],
    ["cmd"],
    ["cmd"],
  ]);
});

test("the call an agent is still at when the office opens again is not counted twice", () => {
  const { trophies } = shelf();
  trophies.view(view([{ id: "a1" }, { id: "a2" }]));
  trophies.steps({ a1: step("command", "1"), a2: step("edit", "1") });
  trophies.view(null);
  // Nothing is counted while nobody watches, and a read that comes before the office is seen waits.
  trophies.steps({ a1: step("command", "2") });
  expect(trophies.pub().totals).toMatchObject({ cmd: 1, edit: 1 });
  trophies.view(view([{ id: "a1" }]));
  trophies.steps({ a1: step("command", "1") });
  expect(trophies.pub().totals).toMatchObject({ cmd: 1, edit: 1 });
  trophies.steps({ a1: step("command", "2") });
  expect(trophies.pub().totals).toMatchObject({ cmd: 2, edit: 1 });
  // An agent that left while the office was shut is forgotten: its id may come back as another's.
  trophies.view(view([{ id: "a1" }, { id: "a2" }]));
  trophies.steps({ a2: step("edit", "1") });
  expect(trophies.pub().totals).toMatchObject({ cmd: 2, edit: 2 });
});

test("a day is counted once, the first time something is counted in it", () => {
  const { trophies, later } = shelf();
  trophies.view(view([{ id: "a1" }]));
  trophies.steps({ a1: step("edit", "1") });
  expect(trophies.pub().totals.days).toBe(1);
  later(24 * 3_600_000);
  // A day with nothing counted is no working day.
  trophies.view(view([{ id: "a1" }]));
  expect(trophies.pub().totals.days).toBe(1);
  trophies.steps({ a1: step("edit", "2") });
  expect(trophies.pub().totals.days).toBe(2);
});

test("a milestone is reached once, with the time, and told for the party", () => {
  const { trophies, earned, save, at } = shelf(kept({ deploy: 0, prompts: 99, sessions: 9 }));
  expect(save).not.toHaveBeenCalled();
  trophies.view(view([{ id: "a1" }]));
  expect(earned.mock.calls).toEqual([[["p100", "s10"]]]);
  expect(trophies.pub().earned).toEqual({ open: 1000, p100: at(), s10: at() });
  trophies.steps({ a1: step("deploy", "1") });
  expect(earned.mock.calls.at(-1)).toEqual([["d1"]]);
  trophies.steps({ a1: step("deploy", "2") });
  expect(earned).toHaveBeenCalledTimes(2);
  expect(save.mock.lastCall?.[0].totals).toMatchObject({ deploy: 2, cmd: 2, prompts: 100 });
});

test("what an earlier run reached and never marked is marked at the start, without a party", () => {
  const { trophies, earned, save } = shelf(kept({ cmd: 1200 }));
  expect(trophies.pub().earned).toMatchObject({ c1k: expect.any(Number) });
  expect(earned).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledTimes(1);
});

test("the agents counted are remembered, the newest two thousand", () => {
  const file = kept({ sessions: TROPHY_SEEN_MAX });
  file.seen = Array.from({ length: TROPHY_SEEN_MAX }, (_, index) => `old-${index}`);
  const { trophies, save } = shelf(file);
  trophies.view(view([{ id: "old-5" }]));
  expect(trophies.pub().totals.sessions).toBe(TROPHY_SEEN_MAX);
  trophies.view(view([{ id: "old-5" }, { id: "new" }]));
  expect(trophies.pub().totals.sessions).toBe(TROPHY_SEEN_MAX + 1);
  const seen = (save.mock.lastCall?.[0] as TrophyFile | undefined)?.seen ?? [];
  expect(seen).toHaveLength(TROPHY_SEEN_MAX);
  expect(seen.at(-1)).toBe("new");
  expect(seen[0]).toBe("old-1");
});

test("the floor is told of the totals again by twentieths of the way to the next milestone", () => {
  const trophies = { since: 0, totals: { prompts: 4, cmd: 49, deploy: 0 }, earned: { open: 0 } };
  const at = (totals: Record<string, number>, earned: Record<string, number> = {}) =>
    trophyProgress({ ...trophies, totals, earned: { open: 0, ...earned } });
  // prompts, edit, read, cmd, web, deploy, sessions, days
  expect(at({ prompts: 4, cmd: 49 })).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  expect(at({ prompts: 5, cmd: 50 })).toEqual([1, 0, 0, 1, 0, 0, 0, 0]);
  // Past the first cup, the next is at a thousand.
  expect(at({ prompts: 150 }, { p100: 1 })).toEqual([3, 0, 0, 0, 0, 0, 0, 0]);
  // Nothing left to reach, and a total with no milestone: no steps.
  expect(at({ prompts: 20000, web: 900 }, { p100: 1, p1k: 1, p10k: 1 })).toEqual([
    0, 0, 0, 0, 0, 0, 0, 0,
  ]);
});

test("a prompt helper's turns and calls earn nothing", () => {
  const { trophies } = shelf();
  const seen = view([{ id: "h1" }]);
  Object.assign(seen.agents[0], { helper: true });
  trophies.view(seen);
  trophies.steps({ h1: step("read", "k1") });
  expect(trophies.pub().totals).toMatchObject({ sessions: 0, prompts: 0, read: 0 });
});
