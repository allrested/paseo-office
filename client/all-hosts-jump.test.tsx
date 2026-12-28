/**
 * @vitest-environment jsdom
 */
// A row of the page of every host: what it opens, and when the wish is dropped.
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useAllHostsJump } from "./office-floors.js";
import type { FloorChoice } from "./use-floor.js";

vi.mock("@getpaseo/plugin/client", () => ({}));
vi.mock("@getpaseo/plugin/client/ui", () => ({}));
vi.mock("./all-hosts.js", () => ({ AllHostsList: () => null }));
vi.mock("./use-floor-activity.js", () => ({ useFloorActivity: () => [] }));
vi.mock("./use-floor.js", () => ({}));
vi.mock("./use-office.js", () => ({}));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const HOME = { id: "desk", label: "desk", number: 1, home: true, online: true };
const BOX = { id: "box", label: "build-box", number: 2, home: false, online: true };
// As in the app, choosing a floor and wishing for the agent land in the same render.
let shown: (floorId: string) => void = () => undefined;
const select = vi.fn();

let jump: (floorId: string, agentId: string) => void = () => undefined;

/** A floor's list: the agents on it, and whether it has come. */
interface List {
  ids: string[];
  ready: boolean;
}
const list = (...ids: string[]): List => ({ ids, ready: true });
const COMING: List = { ids: [], ready: false };

function Probe({ lists }: { lists: Record<string, List> }) {
  const [floorId, show] = useState("desk");
  shown = show;
  const choice: FloorChoice = {
    floors: [HOME, BOX],
    floor: floorId === BOX.id ? BOX : HOME,
    choose: show,
    overview: false,
    showOverview: () => undefined,
  };
  const { ids, ready } = lists[floorId] ?? COMING;
  jump = useAllHostsJump(
    choice,
    new Set(ids),
    { loaded: true, subscription: { status: ready ? "live" : "connecting" } },
    select,
  );
  return null;
}

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
  select.mockClear();
});
afterEach(() => act(() => root.unmount()));

const draw = (box: List) =>
  act(async () => {
    root.render(createElement(Probe, { lists: { desk: list(), box } }));
  });
const press = (agentId: string) =>
  act(async () => {
    jump("box", agentId);
  });

test("an agent is selected once its floor is shown and knows it", async () => {
  await draw(COMING);
  await press("helper");
  expect(select).not.toHaveBeenCalled();
  await draw(list("helper"));
  expect(select.mock.calls).toEqual([["helper"]]);
});

test("the wish is dropped when the floor has its list and the agent is not on it", async () => {
  await draw(list());
  await press("gone");
  await draw(list("gone"));
  expect(select).not.toHaveBeenCalled();
});

test("the wish is dropped when another floor is shown", async () => {
  await draw(COMING);
  await press("helper");
  await act(async () => {
    shown("desk");
  });
  await act(async () => {
    shown("box");
  });
  await draw(list("helper"));
  expect(select).not.toHaveBeenCalled();
});
