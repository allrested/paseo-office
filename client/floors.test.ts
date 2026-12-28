import { expect, test } from "vitest";
import type { OfficeAgent, OfficeWorkspace } from "../shared/contracts.js";
import { EMPTY_OFFICE } from "./office-state.js";
import {
  floorButtonLabel,
  floorName,
  floorSnapshot,
  floorsOf,
  hostGroupNote,
  hostGroups,
  offlineLine,
  shownFloor,
  waitingOn,
  type FloorHost,
} from "./floors.js";

const HOME = { id: "h1", label: "workstation" };
const host = (serverId: string, label: string, status: FloorHost["status"] = "online") => ({
  serverId,
  label,
  status,
});

test("the office's own host is floor 1, and the other hosts follow in the app's order", () => {
  const floors = floorsOf(HOME, [
    host("h2", "build-box"),
    host("h1", "My Mac"),
    host("h3", "", "offline"),
  ]);
  expect(floors).toEqual([
    { id: "h1", label: "My Mac", number: 1, home: true, online: true },
    { id: "h2", label: "build-box", number: 2, home: false, online: true },
    // A host with no label goes by its id; one the app has lost cannot be opened.
    { id: "h3", label: "h3", number: 3, home: false, online: false },
  ]);
  expect(floorName(floors[1])).toBe("Floor 2 · build-box");
});

test("an app that lists no host has the office's own floor only", () => {
  expect(floorsOf(HOME, [])).toEqual([
    { id: "h1", label: "workstation", number: 1, home: true, online: true },
  ]);
});

test("the floor shown is the chosen one while it is online, else the office's own", () => {
  const floors = floorsOf(HOME, [host("h2", "build-box"), host("h3", "pi", "connecting")]);
  expect(shownFloor(floors, null).id).toBe("h1");
  expect(shownFloor(floors, "h2").id).toBe("h2");
  expect(shownFloor(floors, "h3").id).toBe("h1");
  expect(shownFloor(floors, "gone").id).toBe("h1");
});

test("another host's floor is its agents and workspaces, a sub-agent under its parent's name", () => {
  const agent = (id: string, extra: Partial<OfficeAgent> = {}): OfficeAgent => ({
    id,
    title: `Agent ${id}`,
    provider: "claude",
    model: null,
    status: "idle",
    workspaceId: "w1",
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-12-01T08:00:00.000Z",
    ...extra,
  });
  const workspaces: OfficeWorkspace[] = [{ id: "w1", name: "api", projectName: "shop" }];
  const state = floorSnapshot({
    agents: [agent("a1", { title: "Builder" }), agent("a2", { parentAgentId: "a1", number: 1 })],
    workspaces,
  });
  expect(state.workspaces).toEqual(workspaces);
  expect(state.agents.map((entry) => entry.name)).toEqual([undefined, "Builder-1"]);
  // Nothing of this host's server: no board, no activity, no chat.
  expect(state.boards).toEqual({});
  expect(state.activity).toEqual({});
  expect(state.chat).toBeUndefined();
});

test("another host's floor names its agents as that host's roster does, where its office says so", () => {
  const agent = (id: string, extra: Partial<OfficeAgent> = {}): OfficeAgent => ({
    id,
    title: `Agent ${id}`,
    provider: "claude",
    model: null,
    status: "idle",
    workspaceId: "w1",
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-12-01T08:00:00.000Z",
    ...extra,
  });
  const state = floorSnapshot({
    agents: [
      agent("a1", { facts: { name: "Ada", team: "Platform", asked: { p: 1 } } }),
      // A sub-agent goes by its parent's roster name, as on that host's own floor.
      agent("a2", { parentAgentId: "a1", number: 1 }),
      // A name typed by hand is the agent's name on every floor.
      agent("a3", { appearance: { name: "Typed" }, facts: { name: "Grace", team: "QA" } }),
      agent("a4"),
    ],
    workspaces: [],
  });
  expect(state.agents.map((entry) => entry.name)).toEqual(["Ada", "Ada-1", "Typed", undefined]);
  expect(state.agents.map((entry) => entry.team)).toEqual(["Platform", undefined, "QA", undefined]);
  // The facts stay behind: the views read the name and the team.
  expect(state.agents.some((entry) => "facts" in entry)).toBe(false);
});

test("a floor's button says who waits there, and that an offline one is offline", () => {
  const floors = floorsOf(HOME, [
    { serverId: "h1", label: "workstation", status: "online" },
    { serverId: "h2", label: "build-box", status: "online" },
  ]);
  expect(floorButtonLabel(floors[1], 0)).toBe(floorName(floors[1]));
  expect(floorButtonLabel(floors[1], 1)).toBe(`${floorName(floors[1])}, 1 needs you`);
  expect(floorButtonLabel(floors[1], 3)).toBe(`${floorName(floors[1])}, 3 need you`);
  const lost = { ...floors[1], online: false };
  expect(floorButtonLabel(lost, 3)).toBe(`${floorName(floors[1])}, offline`);
});

test("waiting counts a permission and a stop on an error, and nobody at work or at rest", () => {
  const agent = (id: string, extra: Partial<OfficeAgent>): OfficeAgent => ({
    id,
    title: id,
    provider: "claude",
    model: null,
    status: "idle",
    workspaceId: null,
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-12-01T08:00:00.000Z",
    ...extra,
  });
  const permission = { id: "p", kind: "tool" as const, title: "Shell" };
  const state = floorSnapshot({
    agents: [
      agent("asks", { permissions: [permission] }),
      agent("stopped", { status: "error" }),
      agent("works", { status: "running" }),
      agent("rests", {}),
    ],
    workspaces: [],
  });
  expect(waitingOn(state)).toBe(2);
});

test("the page of every host groups the agents by floor, who waits first, and says why a host shows none", () => {
  const agent = (id: string, extra: Partial<OfficeAgent> = {}): OfficeAgent => ({
    id,
    title: id,
    provider: "claude",
    model: null,
    status: "idle",
    workspaceId: null,
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-12-01T08:00:00.000Z",
    ...extra,
  });
  const floors = floorsOf(HOME, [
    { serverId: "h1", label: "workstation", status: "online" },
    { serverId: "h2", label: "build-box", status: "online" },
    { serverId: "h3", label: "pi", status: "offline" },
    { serverId: "h4", label: "cloud", status: "online" },
    { serverId: "h5", label: "lab", status: "online" },
  ]);
  const home = floorSnapshot({
    agents: [
      agent("rests"),
      agent("works", { status: "running" }),
      agent("asks", { permissions: [{ id: "p", kind: "tool", title: "Shell" }] }),
    ],
    workspaces: [],
  });
  const other = floorSnapshot({ agents: [agent("zed"), agent("amy")], workspaces: [] });
  const groups = hostGroups(
    floors,
    home,
    new Map([
      ["h2", { state: other, status: "live" }],
      ["h5", { state: other, status: "error" }],
    ]),
  );
  expect(groups.map((group) => [group.floor.label, group.state])).toEqual([
    ["workstation", "known"],
    ["build-box", "known"],
    ["pi", "offline"],
    ["cloud", "reading"],
    ["lab", "lost"],
  ]);
  expect(groups[0].agents.map((each) => each.id)).toEqual(["asks", "works", "rests"]);
  expect(groups[1].agents.map((each) => each.id)).toEqual(["amy", "zed"]);
  expect(groups.map(hostGroupNote)).toEqual([
    "3 agents · 1 needs you",
    "2 agents",
    "Offline",
    "Reading its agents...",
    "2 agents · not updating",
  ]);
  expect(offlineLine(groups)).toBe("Offline: 3 · pi");
  expect(offlineLine(groups.filter((group) => group.state !== "offline"))).toBeNull();
});

test("a prompt helper is on a floor's page only while it waits for an approval", () => {
  const [first] = floorsOf(HOME, []);
  const helper = (id: string, permissions: OfficeAgent["permissions"]): OfficeAgent => ({
    id,
    title: id,
    provider: "claude",
    model: null,
    status: "error",
    workspaceId: "w1",
    parentAgentId: null,
    permissions,
    createdAt: "2026-11-11T08:00:00.000Z",
    helper: true,
  });
  const home = {
    ...EMPTY_OFFICE,
    agents: [helper("h1", []), helper("h2", [{ id: "p", kind: "tool", title: "Read" }])],
  };
  expect(waitingOn(home)).toBe(1);
  expect(hostGroups([first], home, new Map())[0].agents.map((one) => one.id)).toEqual(["h2"]);
});
