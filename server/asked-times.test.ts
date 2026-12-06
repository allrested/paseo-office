import { expect, test } from "vitest";
import type { OfficeAgent } from "../shared/contracts.js";
import { ASKED_KEPT, createAskedTimes } from "./asked-times.js";

const T0 = Date.UTC(2026, 11, 6, 2, 0);
const MINUTE = 60_000;

function iso(at: number): string {
  return new Date(at).toISOString();
}

/** An agent that waits on `requests`, timed by the directory from its last change at `changed`. */
function waiting(id: string, requests: readonly string[], changed: number): OfficeAgent {
  return {
    id,
    title: `Agent ${id}`,
    provider: "claude",
    model: null,
    status: "running",
    workspaceId: "w1",
    parentAgentId: null,
    permissions: requests.map((request) => ({ id: request, kind: "tool", title: "Bash" })),
    createdAt: "2026-11-23T00:00:00.000Z",
    permissionSince: iso(changed),
  };
}

test("a waiting agent is timed from the request the office heard, not from its last change", () => {
  const times = createAskedTimes();
  times.heard("a", "r1", T0);
  // A new title 40 minutes into the wait moved the agent's last change.
  const [agent] = times.settle([waiting("a", ["r1"], T0 + 40 * MINUTE)]);
  expect(agent.permissionSince).toBe(iso(T0));
});

test("with several requests waiting, the oldest one heard counts", () => {
  const times = createAskedTimes();
  times.heard("a", "r1", T0);
  times.heard("a", "r2", T0 + 5 * MINUTE);
  const [both] = times.settle([waiting("a", ["r1", "r2"], T0 + 5 * MINUTE)]);
  expect(both.permissionSince).toBe(iso(T0));
  // The first is answered: the wait is the second one's now.
  const [second] = times.settle([waiting("a", ["r2"], T0 + 9 * MINUTE)]);
  expect(second.permissionSince).toBe(iso(T0 + 5 * MINUTE));
});

test("a request nobody heard leaves the agent as the directory timed it", () => {
  const times = createAskedTimes();
  times.heard("a", "r1", T0);
  const fromBefore = waiting("a", ["r0"], T0 + MINUTE);
  const other = waiting("b", ["r1"], T0 + MINUTE);
  expect(times.settle([fromBefore, other])).toEqual([fromBefore, other]);
});

test("a request id asked again is timed from the later asking", () => {
  const times = createAskedTimes();
  times.heard("a", "1", T0);
  times.heard("a", "1", T0 + 30 * MINUTE);
  const [agent] = times.settle([waiting("a", ["1"], T0 + 31 * MINUTE)]);
  expect(agent.permissionSince).toBe(iso(T0 + 30 * MINUTE));
});

test("an agent that left the list takes its times with it", () => {
  const times = createAskedTimes();
  times.heard("a", "r1", T0);
  times.settle([]);
  const back = waiting("a", ["r1"], T0 + MINUTE);
  expect(times.settle([back])).toEqual([back]);
});

test("the newest requests of an agent are kept, and an older one reads as never heard", () => {
  const times = createAskedTimes();
  for (let index = 0; index <= ASKED_KEPT; index += 1) times.heard("a", `r${index}`, T0 + index);
  const oldest = waiting("a", ["r0"], T0 + MINUTE);
  expect(times.settle([oldest])).toEqual([oldest]);
  const [next] = times.settle([waiting("a", ["r1"], T0 + MINUTE)]);
  expect(next.permissionSince).toBe(iso(T0 + 1));
});

test("the times of an agent's pending requests are told by request, for whoever stores them", () => {
  const times = createAskedTimes();
  times.heard("a", "r1", T0);
  times.heard("a", "r2", T0 + MINUTE);
  // r1 is answered and r9 was never heard: only what still waits and has a time is told.
  expect(times.pending(waiting("a", ["r2", "r9"], T0))).toEqual({ r2: T0 + MINUTE });
  expect(times.pending(waiting("b", ["r1"], T0))).toEqual({});
});

test("a time stored on the agent stands for a request the office did not hear, as after a restart", () => {
  const times = createAskedTimes();
  const stored: OfficeAgent = {
    ...waiting("a", ["r1", "r2"], T0 + 9 * MINUTE),
    facts: { asked: { r1: T0, answered: 5 } },
  };
  expect(times.pending(stored)).toEqual({ r1: T0 });
  // Heard since: the oldest of what is stored and what was heard is the wait's start.
  times.heard("a", "r2", T0 + 5 * MINUTE);
  expect(times.pending(stored)).toEqual({ r1: T0, r2: T0 + 5 * MINUTE });
  expect(times.settle([stored])[0]?.permissionSince).toBe(iso(T0));
  // The same id asked again and heard: the office's own hearing is the newer word.
  times.heard("a", "r1", T0 + 7 * MINUTE);
  expect(times.pending(stored).r1).toBe(T0 + 7 * MINUTE);
  expect(times.settle([stored])[0]?.permissionSince).toBe(iso(T0 + 5 * MINUTE));
});

test("every time kept for an agent is told, answered ones too, for a store that cannot ask who waits", () => {
  const times = createAskedTimes();
  expect(times.kept("a")).toEqual({});
  times.heard("a", "r1", T0);
  times.heard("a", "r2", T0 + MINUTE);
  times.heard("b", "r1", T0 + 2 * MINUTE);
  expect(times.kept("a")).toEqual({ r1: T0, r2: T0 + MINUTE });
});
