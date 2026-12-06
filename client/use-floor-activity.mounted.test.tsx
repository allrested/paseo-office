/**
 * @vitest-environment jsdom
 */
// The lines of another host's floor: the app reads that host's running agents while its floor
// is shown, and nothing of the office's own floor, which its server reads.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { OfficeAgent } from "../shared/contracts.js";
import type { FloorLines } from "./floor-activity.js";
import { useFloorActivity } from "./use-floor-activity.js";

/** What each host's agents have at the end of their timelines, by host then agent. */
let tails: Record<string, Record<string, unknown[]>>;
let asked: { host: string; agentId: string; options: unknown }[];

vi.mock("@getpaseo/plugin/client", () => ({
  getPaseoClient: (host: string) => ({
    agents: {
      ref: (agentId: string) => ({
        timeline: {
          refetch: async (options: unknown) => {
            asked.push({ host, agentId, options });
            return { entries: (tails[host]?.[agentId] ?? []).map((item) => ({ item })) };
          },
        },
      }),
    },
  }),
}));

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const BASH = [{ type: "tool_call", name: "Bash", status: "running" }];
const REPLY = [{ type: "assistant_message" }];

let container: HTMLElement;
let root: Root;
let seen: FloorLines[];
let hidden = false;

function Probe(props: { host: string | null; agents: readonly OfficeAgent[]; live: boolean }) {
  seen.push(useFloorActivity(props.host, props.agents, props.live));
  return null;
}

function agent(id: string, status: OfficeAgent["status"]): OfficeAgent {
  return {
    id,
    title: id.toUpperCase(),
    provider: "claude",
    model: "opus",
    status,
    workspaceId: "w1",
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-11-11T08:00:00.000Z",
  };
}
const running = (id: string) => agent(id, "running");
const resting = (id: string) => agent(id, "idle");

async function show(host: string | null, agents: readonly OfficeAgent[], live = true) {
  await act(async () => root.render(<Probe host={host} agents={agents} live={live} />));
}

/** Five seconds pass, and what was read is taken in. */
async function later() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  tails = { h2: { b1: BASH, b2: REPLY }, h3: { c1: REPLY } };
  asked = [];
  seen = [];
  hidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

test("the office's own floor is not read by the app", async () => {
  await show(null, [running("a1")]);
  await later();
  expect(asked).toEqual([]);
  expect(seen.at(-1)).toEqual({});
});

test("the running agents of the floor shown are read from that host, ten items from the end", async () => {
  await show("h2", [running("b1"), resting("b2")]);
  expect(asked).toEqual([{ host: "h2", agentId: "b1", options: { direction: "tail", limit: 10 } }]);
  expect(seen.at(-1)).toEqual({ b1: "Running Bash" });

  // The floor's list changes: an agent that starts a turn is read on the next round.
  tails.h2!.b1 = REPLY;
  await show("h2", [running("b1"), running("b2")]);
  await later();
  expect(asked.slice(1).map((one) => one.agentId)).toEqual(["b1", "b2"]);
  expect(seen.at(-1)).toEqual({ b1: "Writing a reply", b2: "Writing a reply" });
});

test("a floor whose list no longer updates is not read, and keeps the lines it had", async () => {
  await show("h2", [running("b1")]);
  expect(seen.at(-1)).toEqual({ b1: "Running Bash" });
  await show("h2", [running("b1")], false);
  await later();
  expect(asked).toHaveLength(1);
  expect(seen.at(-1)).toEqual({ b1: "Running Bash" });
});

test("a change of floor drops the lines of the floor left, at once", async () => {
  await show("h2", [running("b1")]);
  expect(seen.at(-1)).toEqual({ b1: "Running Bash" });
  seen = [];
  await show("h3", [running("c1")]);
  // The first draw of the new floor already has none of the old floor's lines.
  expect(seen[0]).toEqual({});
  expect(seen.at(-1)).toEqual({ c1: "Writing a reply" });
  // The floor left is read no more.
  asked = [];
  await later();
  expect(asked.map((one) => one.host)).toEqual(["h3"]);
});

test("leaving the office ends the reads", async () => {
  await show("h2", [running("b1")]);
  act(() => root.unmount());
  asked = [];
  await later();
  expect(asked).toEqual([]);
  root = createRoot(container);
});

test("a hidden page reads nothing, and reads again the moment it is seen", async () => {
  hidden = true;
  await show("h2", [running("b1")]);
  await later();
  expect(asked).toEqual([]);
  hidden = false;
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(asked).toHaveLength(1);
  expect(seen.at(-1)).toEqual({ b1: "Running Bash" });
});
