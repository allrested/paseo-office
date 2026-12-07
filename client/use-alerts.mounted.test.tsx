/**
 * @vitest-environment jsdom
 */
// The alerts poll, mounted: who has an open loop, clash or port alert is `warned`, and a dismissal
// takes the person out of it.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Alert } from "../shared/alerts.js";
import { useAlerts, type AlertsState } from "./use-alerts.js";

const alert = (id: string, patch: Partial<Alert>): Alert => ({
  id,
  kind: "loop",
  at: 0,
  title: id,
  detail: "",
  ...patch,
});

let alerts: Alert[];
const ask = vi.fn(async () => ({ alerts }));
const drop = vi.fn(async () => {
  alerts = [];
  return { alerts };
});

vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: (rpc: { name: string }) => (rpc.name.includes("dismiss") ? drop : ask),
}));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

let state: AlertsState;
function Probe() {
  state = useAlerts(true);
  return null;
}

let root: Root;

beforeEach(() => {
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
});

test("both agents of a clash are warned, and a dismissal empties it", async () => {
  alerts = [alert("c1", { kind: "clash", agentId: "b", otherAgentId: "a" })];
  await act(async () => root.render(<Probe />));
  expect([...state.warned].sort()).toEqual(["a", "b"]);

  await act(async () => state.cards[0]?.onOpen());
  await act(async () => state.dismiss());
  expect(state.warned.size).toBe(0);
});

test("a loop and a port warn their agent, and a refusal or failing checks warn nobody", async () => {
  alerts = [
    alert("l", { kind: "loop", agentId: "x" }),
    alert("p", { kind: "port", agentId: "y", port: 5173 }),
    alert("r", { kind: "refused", agentId: "z" }),
    alert("k", { kind: "checks", agentId: "w" }),
  ];
  await act(async () => root.render(<Probe />));
  expect([...state.warned].sort()).toEqual(["x", "y"]);
});
