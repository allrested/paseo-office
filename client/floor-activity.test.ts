// What the running agents of another host's floor are at, as the app reads it from that host.
import { expect, test } from "vitest";
import type { ActivityItem } from "../shared/activity-line.js";
import { startFloorActivity, type FloorLines } from "./floor-activity.js";

const BASH: ActivityItem[] = [{ type: "tool_call", name: "Bash", status: "running" }];
const REPLY: ActivityItem[] = [{ type: "assistant_message" }];

function setup(start: { running?: string[]; hidden?: boolean } = {}) {
  const state = {
    running: start.running ?? ["a1"],
    hidden: start.hidden ?? false,
    tails: new Map<string, ActivityItem[] | Error>([["a1", BASH]]),
  };
  const asked: string[] = [];
  const told: FloorLines[] = [];
  const timers: { run: () => void; ms: number }[] = [];
  const activity = startFloorActivity({
    running: () => state.running,
    tail: async (agentId) => {
      asked.push(agentId);
      const tail = state.tails.get(agentId) ?? [];
      if (tail instanceof Error) throw tail;
      return tail;
    },
    hidden: () => state.hidden,
    setTimeout: (run, ms) => {
      const timer = { run, ms };
      timers.push(timer);
      return () => void timers.splice(timers.indexOf(timer), 1);
    },
    onChange: (lines) => void told.push(lines),
  });
  /** Lets the round in flight finish. */
  const settle = async () => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  };
  /** The time to the next read passes. */
  const later = async () => {
    const [timer] = timers.splice(0, 1);
    timer?.run();
    await settle();
  };
  return { state, asked, told, timers, activity, settle, later };
}

test("each running agent's newest items are read at once and told as its line", async () => {
  const { state, asked, told, settle } = setup({ running: ["a1", "a2", "a3"] });
  state.tails.set("a2", REPLY);
  await settle();
  // One after another, in the floor's order; an agent with nothing known has no line.
  expect(asked).toEqual(["a1", "a2", "a3"]);
  expect(told).toEqual([{ a1: "Running Bash", a2: "Writing a reply" }]);
});

test("the next read comes five seconds after the one before ended, and only a change is told", async () => {
  const { state, asked, told, timers, settle, later } = setup();
  await settle();
  expect(timers.map((timer) => timer.ms)).toEqual([5000]);
  await later();
  expect(asked).toEqual(["a1", "a1"]);
  expect(told).toHaveLength(1);
  state.tails.set("a1", REPLY);
  await later();
  expect(told).toEqual([{ a1: "Running Bash" }, { a1: "Writing a reply" }]);
  expect(timers).toHaveLength(1);
});

test("a read that fails leaves the agent the line it had", async () => {
  const { state, told, settle, later } = setup({ running: ["a1", "a2"] });
  state.tails.set("a2", REPLY);
  await settle();
  state.tails.set("a1", new Error("the host is gone"));
  state.tails.set("a2", BASH);
  await later();
  expect(told.at(-1)).toEqual({ a1: "Running Bash", a2: "Running Bash" });
});

test("an agent that no longer runs loses its line, and a floor at rest is not read", async () => {
  const { state, asked, told, timers, settle, later } = setup();
  await settle();
  state.running = [];
  await later();
  expect(told).toEqual([{ a1: "Running Bash" }, {}]);
  expect(asked).toEqual(["a1"]);
  // Asked again each time: an agent that starts a turn is read on the next round.
  expect(timers).toHaveLength(1);
  state.running = ["a1"];
  await later();
  expect(told.at(-1)).toEqual({ a1: "Running Bash" });
});

test("nothing is read while the page is hidden, and waking reads at once", async () => {
  const { state, asked, timers, activity, settle, later } = setup({ hidden: true });
  await settle();
  expect(asked).toEqual([]);
  expect(timers).toEqual([]);
  activity.wake();
  await settle();
  expect(asked).toEqual([]);

  state.hidden = false;
  activity.wake();
  await settle();
  expect(asked).toEqual(["a1"]);
  expect(timers).toHaveLength(1);

  // Hidden when the time comes: no read, and no time is set until it wakes.
  state.hidden = true;
  await later();
  expect(asked).toEqual(["a1"]);
  expect(timers).toEqual([]);
  state.hidden = false;
  activity.wake();
  await settle();
  expect(asked).toEqual(["a1", "a1"]);
});

test("waking never starts a second round beside the one at work or the one due", async () => {
  const { asked, timers, activity, settle } = setup();
  // Woken while the first round still reads.
  activity.wake();
  await settle();
  expect(asked).toEqual(["a1"]);
  expect(timers).toHaveLength(1);
  // Woken while the next is due: that one is read now, and one time is set after it.
  activity.wake();
  await settle();
  expect(asked).toEqual(["a1", "a1"]);
  expect(timers).toHaveLength(1);
});

test("stop ends the reads: no time is left, and a read still on its way tells nothing", async () => {
  const { told, timers, activity, settle } = setup();
  activity.stop();
  await settle();
  expect(told).toEqual([]);
  expect(timers).toEqual([]);
  activity.wake();
  await settle();
  expect(timers).toEqual([]);

  const second = setup();
  await second.settle();
  second.activity.stop();
  expect(second.timers).toEqual([]);
});
