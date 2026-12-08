import { expect, test } from "vitest";
import type { CleanupResult, OfficeAgent } from "../../shared/contracts.js";
import { createFakeClock, settle, type FakeClock } from "../fake-clock.js";
import {
  CLOSES_PER_WINDOW,
  CLOSE_WINDOW_MS,
  RETRY_MS,
  createIdleCloser,
  idleCloseAllowed,
  type IdleCloseAgent,
} from "./idle-close.js";

const HOUR = 3_600_000;
const MINUTE = 60_000;
const T0 = Date.UTC(2026, 11, 8, 1, 0);

function agent(
  id: string,
  idleSince: number | string | undefined,
  patch: Partial<OfficeAgent> = {},
) {
  const since = typeof idleSince === "number" ? new Date(idleSince).toISOString() : idleSince;
  return {
    id,
    title: `Agent ${id}`,
    provider: "claude",
    model: null,
    status: "idle",
    workspaceId: "w1",
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-11-01T00:00:00.000Z",
    ...(since === undefined ? {} : { idleSince: since }),
    ...patch,
  } satisfies OfficeAgent;
}

/** Moves the clock a minute at a time, as the tick would, letting each sweep finish. */
async function forward(clock: FakeClock, ms: number) {
  for (let left = ms; left > 0; left -= MINUTE) {
    clock.advance(Math.min(MINUTE, left));
    await settle();
  }
}

function setup(options: { after?: number | null; allowed?: boolean } = {}) {
  const fake = createFakeClock(T0);
  const state = {
    // A wake from sleep: the wall clock is ahead of the timers.
    skew: 0,
    after: options.after === undefined ? 2 : options.after,
    allowed: options.allowed ?? true,
    claimed: new Set<string>(),
    // What the host says of an agent when asked fresh; absent ids read as null.
    fresh: new Map<string, IdleCloseAgent>(),
    outcome: { ok: true, error: null } as { ok: boolean; error: string | null },
  };
  const clock: FakeClock = {
    ...fake,
    now: () => fake.now() + state.skew,
  };
  const closed: string[] = [];
  const logs: string[] = [];
  const closer = createIdleCloser({
    clock,
    after: () => state.after,
    allowed: () => state.allowed,
    claimed: (id) => state.claimed.has(id),
    read: async (id) => state.fresh.get(id) ?? null,
    closeRuntime: async (id): Promise<CleanupResult> => {
      closed.push(id);
      return { agentId: id, ...state.outcome };
    },
    log: (message) => logs.push(message),
  });
  /** An agent idle since `since`, as the view and a fresh read both say. */
  function idle(id: string, since: number, patch: Partial<OfficeAgent> = {}) {
    state.fresh.set(id, {
      status: "idle",
      idleSince: new Date(since).toISOString(),
      available: true,
      closable: true,
    });
    return agent(id, since, patch);
  }
  const see = async (...agents: OfficeAgent[]) => {
    closer.view({ agents, workspaces: [] });
    await settle();
  };
  const pass = (ms: number) => forward(fake, ms);
  return { clock: fake, state, closed, logs, closer, idle, see, pass };
}

test("closes at 2 hours idle, not at 1 hour 59", async () => {
  const { idle, see, pass, closed } = setup();
  await see(idle("a", T0));
  await pass(2 * HOUR - MINUTE);
  expect(closed).toEqual([]);
  await pass(MINUTE);
  expect(closed).toEqual(["a"]);
});

test("counts the hours the setting names", async () => {
  const { idle, see, pass, closed, state } = setup({ after: 8 });
  await see(idle("a", T0));
  await pass(4 * HOUR);
  expect(closed).toEqual([]);
  state.after = 4;
  await see(idle("a", T0));
  await pass(MINUTE);
  expect(closed).toEqual(["a"]);
});

test("off does nothing, however long an agent has been idle", async () => {
  const { idle, see, pass, closed, clock } = setup({ after: null });
  await see(idle("a", T0));
  await pass(30 * HOUR);
  expect(closed).toEqual([]);
  expect(clock.pending()).toBe(0);
});

test("changing it to off stops at once, and on again counts afresh", async () => {
  const { idle, see, pass, closed, state, closer, clock } = setup();
  await see(idle("a", T0));
  await pass(HOUR + 50 * MINUTE);
  state.after = null;
  closer.settingsChanged();
  await settle();
  expect(clock.pending()).toBe(0);
  await pass(5 * HOUR);
  expect(closed).toEqual([]);
  state.after = 2;
  closer.settingsChanged();
  await pass(HOUR);
  expect(closed).toEqual([]);
  await pass(HOUR);
  expect(closed).toEqual(["a"]);
});

test("a switch turned off while a sweep waits on a read closes nothing", async () => {
  const clock = createFakeClock(T0);
  let on = true;
  const closed: string[] = [];
  let release: (value: IdleCloseAgent) => void = () => undefined;
  const closer = createIdleCloser({
    clock,
    after: () => (on ? 2 : null),
    allowed: () => true,
    claimed: () => false,
    read: () => new Promise((resolve) => (release = resolve)),
    closeRuntime: async (id) => {
      closed.push(id);
      return { agentId: id, ok: true, error: null };
    },
    log: () => undefined,
  });
  closer.view({ agents: [agent("a", T0)], workspaces: [] });
  await forward(clock, 2 * HOUR);
  on = false;
  release({
    status: "idle",
    idleSince: new Date(T0).toISOString(),
    available: true,
    closable: true,
  });
  await settle();
  expect(closed).toEqual([]);
});

test("nothing is closed while a request is pending, a task is claimed, or the agent is at work", async () => {
  const { idle, see, pass, closed, state } = setup();
  const asked = [{ id: "r1", kind: "tool" as const, title: "Bash" }];
  await see(
    idle("pending", T0, { permissions: asked }),
    idle("claimed", T0),
    idle("running", T0, { status: "running" }),
    idle("error", T0, { status: "error" }),
  );
  state.claimed.add("claimed");
  await pass(3 * HOUR);
  expect(closed).toEqual([]);
});

test("a fresh read decides: an agent that moved, or is not the office's to close, is left", async () => {
  const { idle, see, pass, closed, state } = setup();
  const view = [
    idle("working", T0),
    idle("request", T0),
    idle("helper", T0),
    idle("nosession", T0),
    idle("changed", T0),
    idle("unknown", T0),
  ];
  state.fresh.set("working", { ...state.fresh.get("working")!, status: "running" });
  // `available` is false for a pending request, a background or internal agent, the stand-up
  // writer and one with work going on.
  state.fresh.set("request", { ...state.fresh.get("request")!, available: false });
  state.fresh.set("helper", { ...state.fresh.get("helper")!, available: false });
  state.fresh.set("nosession", { ...state.fresh.get("nosession")!, closable: false });
  state.fresh.set("changed", {
    ...state.fresh.get("changed")!,
    idleSince: new Date(T0 + HOUR).toISOString(),
  });
  state.fresh.delete("unknown");
  await see(...view);
  await pass(3 * HOUR);
  expect(closed).toEqual([]);
});

test("a claim that appears after the fresh read is still honoured", async () => {
  const clock = createFakeClock(T0);
  const closed: string[] = [];
  let claim = false;
  const closer = createIdleCloser({
    clock,
    after: () => 2,
    allowed: () => true,
    claimed: () => claim,
    read: async () => {
      claim = true;
      return {
        status: "idle",
        idleSince: new Date(T0).toISOString(),
        available: true,
        closable: true,
      };
    },
    closeRuntime: async (id) => {
      closed.push(id);
      return { agentId: id, ok: true, error: null };
    },
    log: () => undefined,
  });
  closer.view({ agents: [agent("a", T0)], workspaces: [] });
  await forward(clock, 2 * HOUR);
  expect(closed).toEqual([]);
});

test("where the host cannot close a runtime, or a Mac has its switch off, nothing runs", async () => {
  const { idle, see, pass, closed, state, clock } = setup({ allowed: false });
  await see(idle("a", T0));
  await pass(5 * HOUR);
  expect(closed).toEqual([]);
  expect(clock.pending()).toBe(0);
  state.allowed = true;
  await see(idle("a", T0));
  await pass(2 * HOUR);
  expect(closed).toEqual(["a"]);
});

test("an idle time that is missing, zero, in the future or unreadable never closes", async () => {
  const { see, pass, closed, state } = setup();
  const bad = [
    agent("missing", undefined),
    agent("zero", "1970-01-01T00:00:00.000Z"),
    agent("future", new Date(T0 + HOUR).toISOString()),
    agent("junk", "yesterday"),
  ];
  for (const one of bad) {
    state.fresh.set(one.id, {
      status: "idle",
      idleSince: one.idleSince,
      available: true,
      closable: true,
    });
  }
  await see(...bad);
  // The future one reads as idle since T0 + 1 h only once that has passed: not before T0 + 3 h.
  await pass(2 * HOUR + 30 * MINUTE);
  expect(closed).toEqual([]);
});

test("after a restart an agent idle for days is counted from when this process first saw it", async () => {
  const { idle, see, pass, closed } = setup();
  await see(idle("a", T0 - 3 * 24 * HOUR));
  await pass(2 * HOUR - MINUTE);
  expect(closed).toEqual([]);
  await pass(MINUTE);
  expect(closed).toEqual(["a"]);
});

test("an agent that went idle after the process started is counted from its own idle time", async () => {
  const { idle, see, pass, closed } = setup();
  await see();
  await pass(HOUR);
  await see(idle("a", T0 + 30 * MINUTE));
  await pass(90 * MINUTE - MINUTE);
  expect(closed).toEqual([]);
  await pass(MINUTE);
  expect(closed).toEqual(["a"]);
});

test("a sleep that spans the whole time counts as idle time, on the next tick", async () => {
  const { idle, see, pass, closed, state } = setup();
  await see(idle("a", T0));
  await pass(10 * MINUTE);
  // The wall clock jumps while the timers did not run.
  state.skew = 9 * HOUR;
  await pass(MINUTE);
  expect(closed).toEqual(["a"]);
});

test("a spell closes once; one that worked and went idle again is counted afresh", async () => {
  const { idle, see, pass, closed, state } = setup();
  const first = idle("a", T0);
  await see(first);
  await pass(2 * HOUR);
  expect(closed).toEqual(["a"]);
  // The view still says idle for the same spell: nothing again.
  await see(first);
  await pass(5 * HOUR);
  expect(closed).toEqual(["a"]);
  // It worked and went idle again.
  await see({ ...first, status: "running" });
  const again = idle("a", T0 + 7 * HOUR);
  state.fresh.set("a", { ...state.fresh.get("a")!, idleSince: again.idleSince });
  await see(again);
  await pass(HOUR);
  expect(closed).toEqual(["a"]);
  await pass(HOUR);
  expect(closed).toEqual(["a", "a"]);
});

test("a failed close is not retried every tick: once an hour at most, logged once", async () => {
  const { idle, see, pass, closed, logs, state } = setup();
  state.outcome = { ok: false, error: "The runtime would not close" };
  await see(idle("a", T0));
  await pass(2 * HOUR);
  expect(closed).toEqual(["a"]);
  await pass(RETRY_MS - MINUTE);
  expect(closed).toEqual(["a"]);
  await pass(MINUTE);
  expect(closed).toEqual(["a", "a"]);
  await pass(RETRY_MS);
  expect(closed).toEqual(["a", "a", "a"]);
  expect(logs.filter((line) => line.includes("could not close"))).toHaveLength(1);
});

test("a close that throws is a failure too", async () => {
  const clock = createFakeClock(T0);
  const logs: string[] = [];
  let calls = 0;
  const closer = createIdleCloser({
    clock,
    after: () => 2,
    allowed: () => true,
    claimed: () => false,
    read: async () => ({
      status: "idle",
      idleSince: new Date(T0).toISOString(),
      available: true,
      closable: true,
    }),
    closeRuntime: async () => {
      calls += 1;
      throw new Error("host gone");
    },
    log: (line) => logs.push(line),
  });
  closer.view({ agents: [agent("a", T0)], workspaces: [] });
  await forward(clock, 2 * HOUR + 30 * MINUTE);
  expect(calls).toBe(1);
  expect(logs.join("\n")).toContain("host gone");
});

test("each close is written to the log with the agent and the hours", async () => {
  const { idle, see, pass, logs } = setup();
  await see(idle("a1", T0));
  await pass(2 * HOUR);
  expect(logs).toEqual(["[office] closed idle session a1 after 2 hours idle"]);
});

test("at most three close in a window, however many are due; the rest follow", async () => {
  const { idle, see, pass, closed } = setup();
  const view = ["a", "b", "c", "d", "e"].map((id) => idle(id, T0));
  await see(...view);
  await pass(2 * HOUR);
  expect(closed).toHaveLength(CLOSES_PER_WINDOW);
  await see(...view);
  await see(...view);
  expect(closed).toHaveLength(CLOSES_PER_WINDOW);
  await pass(CLOSE_WINDOW_MS);
  expect(closed).toHaveLength(5);
  expect(new Set(closed).size).toBe(5);
});

test("no view, no close: it runs only while the directory does", async () => {
  const { idle, see, pass, closed, closer, clock } = setup();
  await see(idle("a", T0));
  closer.view(null);
  await settle();
  expect(clock.pending()).toBe(0);
  await pass(5 * HOUR);
  expect(closed).toEqual([]);
});

test("stop cancels the tick", async () => {
  const { idle, see, closer, clock } = setup();
  await see(idle("a", T0));
  expect(clock.pending()).toBe(1);
  closer.stop();
  expect(clock.pending()).toBe(0);
});

test("a Mac's switch is not a way round: it closes nothing there until clean-up is on", () => {
  const host = { held: true, canCloseRuntime: true, platform: "linux", macCleanup: false };
  expect(idleCloseAllowed(host)).toBe(true);
  expect(idleCloseAllowed({ ...host, platform: "darwin" })).toBe(false);
  expect(idleCloseAllowed({ ...host, platform: "darwin", macCleanup: true })).toBe(true);
  expect(idleCloseAllowed({ ...host, canCloseRuntime: false })).toBe(false);
  expect(idleCloseAllowed({ ...host, held: false })).toBe(false);
});
