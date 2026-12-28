import type { OfficeAgent, OfficeSnapshot } from "../shared/contracts.js";
import type { DirectoryView } from "../shared/paseo-directory.js";
import { agentTitle, attentionReason, dotTone } from "../shared/model.js";
import { officeNames } from "../shared/subagent-names.js";
import { EMPTY_OFFICE } from "./office-state.js";
import { listedInOffice } from "../shared/helper-text.js";

/** A host the app is connected to, as the SDK's `useHosts` lists it. */
export interface FloorHost {
  serverId: string;
  label: string;
  status: "idle" | "connecting" | "online" | "offline" | "error";
}

/** One floor of the office: the agents of one host. The office's own host is the ground floor. */
export interface Floor {
  /** The host's id. */
  id: string;
  label: string;
  /** 1 for the office's own host, then the other hosts in the app's order. */
  number: number;
  /** The host this office's server runs on: boards, chat and readings are this floor's only. */
  home: boolean;
  /** False for a host the app is not connected to now: its floor cannot be opened. */
  online: boolean;
}

/**
 * The floors: the office's own host first, then every other host the app has. One floor only
 * (an app with a single host, or one that lists none) means there is nothing to switch between.
 */
export function floorsOf(
  home: { id: string; label: string },
  hosts: readonly FloorHost[],
): Floor[] {
  const own = hosts.find((host) => host.serverId === home.id);
  const first: Floor = {
    id: home.id,
    label: own?.label || home.label,
    number: 1,
    home: true,
    online: true,
  };
  const others = hosts
    .filter((host) => host.serverId !== home.id)
    .map((host, index) => ({
      id: host.serverId,
      label: host.label || host.serverId,
      number: index + 2,
      home: false,
      online: host.status === "online",
    }));
  return [first, ...others];
}

/** The floor shown: the chosen one while it is listed and online, else the office's own. */
export function shownFloor(floors: readonly Floor[], chosen: string | null): Floor {
  const found = floors.find((floor) => floor.id === chosen && floor.online);
  return found ?? floors[0];
}

/** One host in the overview of every host: its floor, what is known of it, and its agents. */
export interface HostGroup {
  floor: Floor;
  /** `reading` until the host has answered; `lost` when its list ended or it cannot be read. */
  state: "known" | "reading" | "lost" | "offline";
  /** Who waits on the person first, then who works, then the rest; by name within each. */
  agents: OfficeAgent[];
  waiting: number;
}

const RANK: Record<string, number> = { warning: 0, danger: 0, running: 1, starting: 1, idle: 2 };

const STATE_OF: Record<string, HostGroup["state"]> = { live: "known", error: "lost" };

function inOrder(agents: readonly OfficeAgent[]): OfficeAgent[] {
  // (a copy sorted in place: the phone's engine has no toSorted)
  return [...agents].sort(
    (a, b) => RANK[dotTone(a)] - RANK[dotTone(b)] || agentTitle(a).localeCompare(agentTitle(b)),
  );
}

/**
 * Every host's agents, floor by floor: the office's own from its server, the others as the app
 * reads them (`known`: a host's state and whether its list has come, by host id).
 */
export function hostGroups(
  floors: readonly Floor[],
  home: OfficeSnapshot,
  known: ReadonlyMap<string, { state: OfficeSnapshot; status: string }>,
): HostGroup[] {
  return floors.map((floor) => {
    if (floor.home) {
      return {
        floor,
        state: "known",
        agents: inOrder(home.agents.filter(listedInOffice)),
        waiting: waitingOn(home),
      };
    }
    const other = known.get(floor.id);
    if (!floor.online || other === undefined) {
      return { floor, state: floor.online ? "reading" : "offline", agents: [], waiting: 0 };
    }
    const state = STATE_OF[other.status] ?? "reading";
    return {
      floor,
      state,
      agents: inOrder(other.state.agents.filter(listedInOffice)),
      waiting: waitingOn(other.state),
    };
  });
}

/** A host's line in the overview: how many agents it has and how many wait, or why none show. */
export function hostGroupNote(group: HostGroup): string {
  if (group.state === "offline") return "Offline";
  if (group.state === "reading") return "Reading its agents...";
  const count = group.agents.length;
  const agents = count === 0 ? "No agents" : `${count} ${count === 1 ? "agent" : "agents"}`;
  const waits =
    group.waiting === 0 ? "" : ` · ${group.waiting} ${group.waiting === 1 ? "needs" : "need"} you`;
  return group.state === "lost" ? `${agents}${waits} · not updating` : `${agents}${waits}`;
}

/** The hosts the app is not connected to, in one line; null when every host is online. */
export function offlineLine(groups: readonly HostGroup[]): string | null {
  const lost = groups.filter((group) => group.state === "offline").map((group) => group.floor);
  if (lost.length === 0) return null;
  const names = lost.map((floor) => `${floor.number} · ${floor.label}`).join(", ");
  return `Offline: ${names}`;
}

/** What an agent is at, in a word, as the overview's row says it. */
export function agentStateWord(agent: OfficeAgent): string {
  const reason = attentionReason(agent);
  if (reason === "permission") return "Needs permission";
  if (reason === "error") return "Error";
  if (agent.status === "running") return "Working";
  return agent.status === "initializing" ? "Starting" : "Resting";
}

/** How many of a floor's agents wait on the person: on a permission, or stopped on an error. */
export function waitingOn(state: OfficeSnapshot): number {
  return state.agents.filter((agent) => listedInOffice(agent) && attentionReason(agent) !== null)
    .length;
}

/** A floor's button, read out: its name, that it is offline, how many wait there. */
export function floorButtonLabel(floor: Floor, waiting: number): string {
  if (!floor.online) return `${floorName(floor)}, offline`;
  if (waiting === 0) return floorName(floor);
  return `${floorName(floor)}, ${waiting} ${waiting === 1 ? "needs" : "need"} you`;
}

/** "Floor 2 · build-box", as the picker and the header name a floor. */
export function floorName(floor: Floor): string {
  return `Floor ${floor.number} · ${floor.label}`;
}

/** What a floor of another host cannot show, said once under the picker. */
export const OTHER_FLOOR_NOTE =
  "Another host's floor shows its agents and what the running ones are at. You can open, answer " +
  "and reply to them. Boards, team chat and host readings belong to each host's own office.";

/**
 * Another host's floor as the office's state: its agents and workspaces, and nothing of what
 * this host's server keeps. An agent goes by the name that host's roster gives it and is of its
 * roster team, where that host's office stored them on the agent (`facts`); a sub-agent goes by
 * the name the office gives one.
 */
export function floorSnapshot(view: DirectoryView): OfficeSnapshot {
  const given = new Map<string, string>();
  for (const agent of view.agents) {
    if (agent.facts?.name !== undefined) given.set(agent.id, agent.facts.name);
  }
  const names = officeNames(view.agents, given);
  return {
    ...EMPTY_OFFICE,
    agents: view.agents.map(({ facts, ...agent }) => {
      const name = names.get(agent.id);
      return {
        ...agent,
        ...(name === undefined ? {} : { name }),
        ...(facts?.team === undefined ? {} : { team: facts.team }),
      };
    }),
    workspaces: [...view.workspaces],
  };
}
