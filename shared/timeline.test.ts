import { expect, test } from "vitest";
import { callCounts, groupLanes, type Timeline, type TimelineLane } from "./timeline.js";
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
