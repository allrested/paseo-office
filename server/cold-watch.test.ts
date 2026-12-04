import { expect, test } from "vitest";
import type { OfficeAgent } from "../shared/contracts.js";
import type { ColdSoon } from "../shared/notify.js";
import type { CacheClock } from "../shared/settings.js";
import { createColdWatch } from "./cold-watch.js";
import { createFakeClock } from "./fake-clock.js";

const T0 = Date.UTC(2026, 11, 4, 1, 0);
const MINUTE = 60_000;
const ASKED = [{ id: "r1", kind: "tool" as const, title: "Bash" }];

function agent(id: string, patch: Partial<OfficeAgent> = {}): OfficeAgent {
  return {
    id,
    title: `Agent ${id}`,
    provider: "claude",
    model: null,
    status: "running",
    workspaceId: "w1",
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-11-23T00:00:00.000Z",
    ...patch,
  };
}

/** An agent that asked at `since` and still waits for the answer. */
function waiting(id: string, since: number, patch: Partial<OfficeAgent> = {}): OfficeAgent {
  return agent(id, {
    title: "Acme billing",
    permissions: ASKED,
    permissionSince: new Date(since).toISOString(),
    context: { usedTokens: 120_400, maxTokens: 200_000 },
    ...patch,
  });
}

function setup(setting: CacheClock = "1h") {
  const clock = createFakeClock(T0);
  const told: ColdSoon[] = [];
  const state = { setting };
  const watch = createColdWatch({
    clock,
    cacheClock: () => state.setting,
    soon: (soon) => told.push(soon),
  });
  const see = (...agents: OfficeAgent[]) => watch.view({ agents, workspaces: [] });
  return { clock, told, state, watch, see };
}

test("a session that waits is told of once, five minutes before an hour's cache goes cold", () => {
  const { clock, told, see } = setup();
  see(waiting("a1", T0));
  clock.advance(55 * MINUTE - 1);
  expect(told).toEqual([]);
  clock.advance(1);
  expect(told).toEqual([{ agent: "Acme billing", left: 5 * MINUTE, tokens: 120_400 }]);
  clock.advance(30 * MINUTE);
  expect(told).toHaveLength(1);
});

test("a five-minute cache is told of in its last minute", () => {
  const { clock, told, see } = setup("5m");
  see(waiting("a1", T0));
  clock.advance(4 * MINUTE - 1);
  expect(told).toEqual([]);
  clock.advance(1);
  expect(told).toEqual([{ agent: "Acme billing", left: MINUTE, tokens: 120_400 }]);
});

test("an answer before then tells nothing, and the next request is a wait of its own", () => {
  const { clock, told, see } = setup();
  see(waiting("a1", T0));
  clock.advance(30 * MINUTE);
  see(agent("a1", { title: "Acme billing" }));
  clock.advance(60 * MINUTE);
  expect(told).toEqual([]);
  expect(clock.pending()).toBe(0);

  const asked = clock.now();
  see(waiting("a1", asked));
  clock.advance(55 * MINUTE);
  expect(told).toHaveLength(1);
});

test("a view of the same wait again changes nothing: it is told once, at its time", () => {
  const { clock, told, see } = setup();
  see(waiting("a1", T0));
  clock.advance(20 * MINUTE);
  see(waiting("a1", T0), agent("a2"));
  expect(clock.pending()).toBe(1);
  clock.advance(35 * MINUTE);
  expect(told).toHaveLength(1);
  // Told, and still waiting: the views that follow tell nothing more.
  see(waiting("a1", T0));
  clock.advance(MINUTE);
  expect(told).toHaveLength(1);
  expect(clock.pending()).toBe(0);
});

test("a watch that starts in the last minutes tells at once, with what is left", () => {
  const { told, see } = setup();
  see(waiting("a1", T0 - 57 * MINUTE));
  expect(told).toEqual([{ agent: "Acme billing", left: 3 * MINUTE, tokens: 120_400 }]);
});

test("a wait that is already cold when it is first seen tells nothing", () => {
  const { clock, told, see } = setup();
  see(waiting("a1", T0 - 60 * MINUTE));
  clock.advance(60 * MINUTE);
  expect(told).toEqual([]);
  expect(clock.pending()).toBe(0);
});

test("with the setting off nothing is told; turned on, the wait counts from when it began", () => {
  const { clock, told, state, watch, see } = setup("off");
  see(waiting("a1", T0));
  expect(clock.pending()).toBe(0);
  clock.advance(10 * MINUTE);
  state.setting = "1h";
  watch.settingsChanged();
  clock.advance(45 * MINUTE - 1);
  expect(told).toEqual([]);
  clock.advance(1);
  expect(told).toHaveLength(1);
});

test("a shorter cache set while a session waits moves its time; one already past it tells nothing", () => {
  const { clock, told, state, watch, see } = setup("1h");
  see(waiting("a1", T0), waiting("a2", T0 + 8 * MINUTE, { title: "Acme search" }));
  clock.advance(10 * MINUTE);
  state.setting = "5m";
  watch.settingsChanged();
  // a1 asked ten minutes ago: cold under a five-minute cache. a2 asked two minutes ago.
  clock.advance(2 * MINUTE);
  expect(told.map((soon) => soon.agent)).toEqual(["Acme search"]);
});

test("with no directory nothing is told, and a wait told before it closed is not told again", () => {
  const { clock, told, watch, see } = setup();
  see(waiting("a1", T0));
  watch.view(null);
  expect(clock.pending()).toBe(0);
  clock.advance(56 * MINUTE);
  expect(told).toEqual([]);
  // The office opens again in the last minutes: told now, once.
  see(waiting("a1", T0));
  expect(told).toHaveLength(1);
  watch.view(null);
  see(waiting("a1", T0));
  expect(told).toHaveLength(1);
});

test("a setting saved while the directory is closed does not bring a told wait back", () => {
  const { clock, told, watch, see } = setup();
  see(waiting("a1", T0));
  clock.advance(56 * MINUTE);
  expect(told).toHaveLength(1);
  watch.view(null);
  watch.settingsChanged();
  see(waiting("a1", T0));
  expect(told).toHaveLength(1);
});

test("a wait whose time the host did not give is left alone", () => {
  const { clock, told, see } = setup();
  see(agent("a1", { permissions: ASKED }));
  see(agent("a2", { permissions: ASKED, permissionSince: "not a date" }));
  expect(clock.pending()).toBe(0);
  clock.advance(60 * MINUTE);
  expect(told).toEqual([]);
});

test("a session is named as the office names it, and one of unknown size has no tokens", () => {
  const { clock, told, see } = setup();
  see(waiting("a1", T0, { name: "Builder-2", context: undefined }));
  clock.advance(55 * MINUTE);
  expect(told).toEqual([{ agent: "Builder-2", left: 5 * MINUTE, tokens: 0 }]);
});

test("stopped, it tells nothing more", () => {
  const { clock, told, watch, see } = setup();
  see(waiting("a1", T0));
  watch.stop();
  expect(clock.pending()).toBe(0);
  clock.advance(60 * MINUTE);
  expect(told).toEqual([]);
});
