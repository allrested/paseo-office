import { expect, test } from "vitest";
import type { OfficeAgent, OfficePermission } from "../shared/contracts.js";
import type { Waiting } from "../shared/notify.js";
import { createFakeClock, settle } from "./fake-clock.js";
import { WAITING_TELL_MS, createWaitingWatch } from "./waiting-watch.js";

function request(id: string, title = "Bash", detail?: string): OfficePermission {
  return { id, kind: "tool", title, ...(detail === undefined ? {} : { detail }) };
}

/** An agent as the office shows it, waiting on `permissions`. */
function agent(id: string, permissions: OfficePermission[]): OfficeAgent {
  return {
    id,
    title: "Acme billing",
    provider: "claude",
    model: null,
    status: "running",
    workspaceId: "w1",
    parentAgentId: null,
    permissions,
    createdAt: "2026-11-23T00:00:00.000Z",
  };
}

function setup() {
  const clock = createFakeClock();
  const told: Waiting[] = [];
  const logs: string[] = [];
  // What each agent waits on now; an agent not here waits on nothing.
  const open = new Map<string, OfficePermission[]>();
  const state = { on: true, named: true, reads: 0, failure: null as Error | null };
  const watch = createWaitingWatch({
    clock,
    on: () => state.on,
    named: () => state.named,
    waiting: async (agentId) => {
      state.reads += 1;
      if (state.failure) throw state.failure;
      const permissions = open.get(agentId);
      return permissions?.length ? agent(agentId, permissions) : null;
    },
    waits: (waiting) => told.push(waiting),
    log: (line) => logs.push(line),
  });
  return { clock, told, logs, open, state, watch };
}

test("a request still open a minute after it was asked is told of once, by the agent and what it asks", async () => {
  const { clock, told, open, watch } = setup();
  open.set("a", [request("r1", "Bash", "npm run deploy")]);
  watch.asked("a", "r1");
  clock.advance(WAITING_TELL_MS - 1);
  await settle();
  expect(told).toEqual([]);
  clock.advance(1);
  await settle();
  expect(told).toEqual([{ agent: "Acme billing", asks: "Bash: npm run deploy" }]);
  clock.advance(10 * WAITING_TELL_MS);
  await settle();
  expect(told).toHaveLength(1);
});

test("a request answered within the minute is not told of", async () => {
  const { clock, told, open, watch } = setup();
  open.set("a", [request("r1")]);
  watch.asked("a", "r1");
  clock.advance(WAITING_TELL_MS / 2);
  // Answered, and the agent asks for the next thing.
  open.set("a", [request("r2")]);
  watch.asked("a", "r2");
  clock.advance(WAITING_TELL_MS / 2);
  await settle();
  expect(told).toEqual([]);
  open.delete("a");
  clock.advance(WAITING_TELL_MS / 2);
  await settle();
  expect(told).toEqual([]);
});

test("with streamer mode on the request is named and its command is not", async () => {
  const { clock, told, open, state, watch } = setup();
  state.named = false;
  open.set("a", [request("r1", "Bash", "npm run deploy")]);
  watch.asked("a", "r1");
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(told).toEqual([{ agent: "Acme billing", asks: "Bash" }]);
});

test("a request with nothing beyond its title is told of by the title", async () => {
  const { clock, told, open, watch } = setup();
  open.set("a", [request("r1", "Plan approval")]);
  watch.asked("a", "r1");
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(told).toEqual([{ agent: "Acme billing", asks: "Plan approval" }]);
});

test("a wait told of is not told again for its later requests; the agent's next wait is", async () => {
  const { clock, told, open, watch } = setup();
  open.set("a", [request("r1", "Bash")]);
  watch.asked("a", "r1");
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(told).toHaveLength(1);

  // A second request joins the first, then the first is answered and a third joins the second:
  // the agent has waited the whole time.
  open.set("a", [request("r1", "Bash"), request("r2", "Edit")]);
  watch.asked("a", "r2");
  clock.advance(WAITING_TELL_MS);
  await settle();
  open.set("a", [request("r2", "Edit"), request("r3", "Read")]);
  watch.asked("a", "r3");
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(told).toHaveLength(1);

  // Everything is answered; the next request that stays open is a wait of its own.
  open.set("a", [request("r4", "Write")]);
  watch.asked("a", "r4");
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(told).toEqual([
    { agent: "Acme billing", asks: "Bash" },
    { agent: "Acme billing", asks: "Write" },
  ]);
});

test("each agent's wait is its own", async () => {
  const { clock, told, open, watch } = setup();
  open.set("a", [request("r1", "Bash")]);
  open.set("b", [request("r1", "Edit")]);
  watch.asked("a", "r1");
  watch.asked("b", "r1");
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(told.map((waiting) => waiting.asks)).toEqual(["Bash", "Edit"]);
});

test("while nobody is to be told, no agent is read", async () => {
  const { clock, told, open, state, watch } = setup();
  state.on = false;
  open.set("a", [request("r1")]);
  watch.asked("a", "r1");
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(told).toEqual([]);
  expect(state.reads).toBe(0);
});

test("a read that fails is logged, and the next request is still watched", async () => {
  const { clock, told, logs, open, state, watch } = setup();
  open.set("a", [request("r1")]);
  state.failure = new Error("daemon away");
  watch.asked("a", "r1");
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(told).toEqual([]);
  expect(logs).toEqual(["[office] waiting watch for a: daemon away"]);
  state.failure = null;
  open.set("a", [request("r2", "Edit")]);
  watch.asked("a", "r2");
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(told).toEqual([{ agent: "Acme billing", asks: "Edit" }]);
});

test("stopping the watch drops the checks not yet made", async () => {
  const { clock, told, open, watch } = setup();
  open.set("a", [request("r1")]);
  watch.asked("a", "r1");
  watch.stop();
  expect(clock.pending()).toBe(0);
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(told).toEqual([]);
});

test("a request id asked again is looked at once, a minute after the later asking", async () => {
  const { clock, told, open, watch } = setup();
  open.set("a", [request("1")]);
  watch.asked("a", "1");
  clock.advance(WAITING_TELL_MS / 2);
  // The first was answered; the provider counts its next request from one again.
  watch.asked("a", "1");
  clock.advance(WAITING_TELL_MS / 2);
  await settle();
  expect(told).toEqual([]);
  clock.advance(WAITING_TELL_MS / 2);
  await settle();
  expect(told).toHaveLength(1);
});
