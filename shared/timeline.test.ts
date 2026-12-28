import { expect, test } from "vitest";
import {
  DAY_MS,
  callCounts,
  groupLanes,
  peopleTimeline,
  recapLines,
  recapOf,
  weekRecap,
  type Timeline,
  type TimelineLane,
} from "./timeline.js";
import type { ActivityKind } from "./names.js";

function lane(id: string, team: string, provider: string, steps: [ActivityKind, string?][]) {
  return {
    id,
    name: id,
    team,
    provider,
    spans: [],
    steps: steps.map(([kind, n], at) => ({ at, kind, ...(n === undefined ? {} : { n }) })),
    edits: 0,
    commands: 0,
    costUsd: null,
  } satisfies TimelineLane;
}

const TIMELINE: Timeline = {
  from: 0,
  to: 10,
  lanes: [
    lane("a", "shop", "claude", [
      ["read"],
      ["read"],
      ["edit"],
      ["write"],
      ["command"],
      ["test"],
      ["web"],
      ["subagent"],
      ["tool", "mcp:ops"],
      ["tool", "mcp:ops"],
      ["skill", "skill:release"],
    ]),
    lane("b", "shop", "codex", [["read"], ["tool", "mcp:docs"], ["plan"], ["tool"], ["skill"]]),
    lane("c", "docs", "claude", []),
  ],
};

test("callCounts counts calls by kind and by server and skill name, most first", () => {
  expect(callCounts(TIMELINE, true)).toEqual([
    { kind: "read", count: 3 },
    { kind: "command", count: 2 },
    { kind: "edit", count: 2 },
    { kind: "mcp:ops", count: 2 },
    { kind: "mcp:docs", count: 1 },
    { kind: "skill", count: 1 },
    { kind: "skill:release", count: 1 },
    { kind: "subagent", count: 1 },
    { kind: "web", count: 1 },
  ]);
});

test("callCounts shows no name when names are not shown", () => {
  const counts = callCounts(TIMELINE, false);
  expect(counts.find((entry) => entry.kind === "mcp:a server")?.count).toBe(3);
  expect(counts.find((entry) => entry.kind === "skill:a skill")?.count).toBe(1);
  expect(JSON.stringify(counts)).not.toMatch(/ops|docs|release/);
});

test("callCounts of nothing is nothing", () => {
  expect(callCounts({ from: 0, to: 1, lanes: [] }, true)).toEqual([]);
});

test("groupLanes gathers lanes per agent, provider and team", () => {
  const keys = (by: "agent" | "provider" | "team") =>
    groupLanes(TIMELINE, by).map((group) => [group.key, group.lanes.map((l) => l.id)]);
  expect(keys("provider")).toEqual([
    ["claude", ["a", "c"]],
    ["codex", ["b"]],
  ]);
  expect(keys("team")).toEqual([
    ["shop", ["a", "b"]],
    ["docs", ["c"]],
  ]);
  expect(keys("agent")).toEqual([
    ["a", ["a"]],
    ["b", ["b"]],
    ["c", ["c"]],
  ]);
});

const HOUR_MS = 3_600_000;
const BRAND = { name: "Acme", logoUrl: "data:image/png;base64,AAAA" };
const WEEK: Timeline = {
  from: 0,
  to: 7 * DAY_MS,
  lanes: [
    {
      ...lane("a", "shop", "claude", []),
      spans: [
        { from: 2 * DAY_MS, to: 2 * DAY_MS + 3 * HOUR_MS, state: "work" },
        { from: 5 * DAY_MS, to: 5 * DAY_MS + 3 * HOUR_MS, state: "work" },
        { from: 6 * DAY_MS, to: 6 * DAY_MS + HOUR_MS, state: "work" },
      ],
      edits: 4,
      commands: 2,
      costUsd: 1.5,
    },
  ],
};

test("recapOf carries the week's figures in milliseconds, the brand and the busiest day (a tie goes to the earliest)", () => {
  const week = weekRecap(WEEK);
  const recap = recapOf(WEEK, BRAND, false);
  expect(recap).toEqual({
    name: "Acme",
    logo: "data:image/png;base64,AAAA",
    from: 0,
    to: 7 * DAY_MS,
    workMs: 7 * HOUR_MS,
    turns: 3,
    edits: 4,
    commands: 2,
    costUsd: 1.5,
    busiestDay: week.days[2]!.from,
    busiestTeam: "shop",
    days: week.days,
    streamer: false,
  });
});

test("recapOf under Streamer mode never carries the team's name", () => {
  const recap = recapOf(WEEK, BRAND, true);
  expect(recap.streamer).toBe(true);
  expect(recap.busiestTeam).toBeNull();
  expect(JSON.stringify(recap)).not.toContain("shop");
});

test("recapOf of a week with nobody at work has no busiest day or team", () => {
  const recap = recapOf(
    { from: 0, to: 7 * DAY_MS, lanes: [] },
    { name: "Acme", logoUrl: null },
    false,
  );
  expect(recap).toMatchObject({ workMs: 0, busiestDay: null, busiestTeam: null, logo: null });
});

test("recapLines gives the figures one to a line and leaves the team out in Streamer mode", () => {
  const say = (text: string) => text;
  expect(recapLines(weekRecap(WEEK), false, say)).toEqual([
    "At work: 7 h",
    "Turns: 3",
    "Edits: 4",
    "Commands: 2",
    "Cost: $1.50",
    "Busiest team: shop",
  ]);
  expect(recapLines(weekRecap(WEEK), true, say).join("\n")).not.toContain("shop");
  expect(recapLines(weekRecap({ ...WEEK, lanes: [] }), false, say)).toContain("Busiest team: None");
});

test("the lanes of people leave the prompt helpers out", () => {
  const made = (id: string, helper?: true) => ({ id, ...(helper ? { helper } : {}) });
  const timeline = { from: 0, to: 1, lanes: [made("a1"), made("h1", true)] } as never;
  expect(peopleTimeline(timeline).lanes.map((one) => one.id)).toEqual(["a1"]);
});
