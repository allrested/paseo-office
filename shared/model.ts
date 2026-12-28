import type {
  ActivityStep,
  ChecklistStep,
  Checklists,
  Duty,
  OfficeAgent,
  OfficeSnapshot,
  OfficeWorkspace,
  Post,
  SubagentCall,
  SubagentCalls,
} from "./contracts.js";
import { distinctLabels } from "./distinct-labels.js";
import { dutyRows, type DutyRow } from "./duties.js";
import { isHelperAgent, listedInOffice } from "./helper-text.js";
import { DUTY, LOBBY } from "./names.js";

export const LOBBY_NAME = "Lobby";

export interface OfficeRow {
  agent: OfficeAgent;
  /** 1 for an agent whose parent is in the same room. */
  depth: 0 | 1;
  /** The "doing now" line; running agents only. */
  activity: string | null;
  /** The tool call a running agent is at, or made since the host's read before; null at none. */
  step: ActivityStep | null;
  /**
   * How many agents this one started are still at work, when its own turn has ended: it waits on
   * them, so it is not idle. 0 for everyone else.
   */
  waitingOn: number;
  /**
   * The provider's own sub-agents a running agent has at work, inside its session. They are no
   * agents of the office: only the 3D floor draws them. Absent for an agent with none.
   */
  subagents?: readonly SubagentCall[];
}

export interface OfficeRoom {
  /** A workspace id, or "lobby". */
  id: string;
  /** As it is drawn: with what sets it apart where another room of its project reads the same. */
  name: string;
  /** The team's name as it is: what the scene seats it under, and what a rename starts from. */
  baseName: string;
  /** The project name of a workspace room. */
  subtitle: string | null;
  lobby: boolean;
  /** The room's workspace: its branch, its ticket and its pull request. Null for the lobby. */
  workspace: OfficeWorkspace | null;
  rows: OfficeRow[];
  /** Open and claimed tasks and notes. */
  posts: Post[];
  /** The lobby's task posts, done ones included, in to-do order; [] for every other room. */
  todos: Post[];
  /** A workspace room's done tasks, oldest first, which `posts` leaves out; [] for the lobby. */
  done: Post[];
}

export type AttentionReason = "permission" | "error";

export interface AttentionEntry {
  agentId: string;
  roomId: string;
  title: string;
  reason: AttentionReason;
}

/** An agent's unfinished checklist steps, in the agent's order. */
export interface AgentTaskGroup {
  agentId: string;
  steps: ChecklistStep[];
}

export interface OfficeModel {
  rooms: OfficeRoom[];
  attention: AttentionEntry[];
  /** Every agent with an unfinished step, room by room and in each room's row order. */
  agentTasks: AgentTaskGroup[];
  agents: ReadonlyMap<string, OfficeAgent>;
  /**
   * The agents at home: their runtime is closed and they are not archived. They have no desk and
   * are in no room's rows; a task or a reply brings one back, and it is then among `agents`.
   */
  home: ReadonlyMap<string, OfficeAgent>;
  /**
   * The prompt helpers, open or closed. They are no members of the office: they are in no other
   * list here (but Attention, while one asks for an approval), and are kept to be opened.
   */
  helpers: ReadonlyMap<string, OfficeAgent>;
  roomOfAgent: ReadonlyMap<string, string>;
  /** The agents that wait on sub-agents, each with how many (`waitingOnOf`). */
  waitingOn: ReadonlyMap<string, number>;
  /** The owner's duty list; null until the host has sent it. */
  dutyList: readonly Duty[] | null;
  /** The duty board's posts as the day's duties: today's, and the owed ones, each with its replies. */
  duties: DutyRow[];
  /** The office as the timeline saw it at a past moment, not as it is: a replay's model. */
  replayed?: true;
}

export type DotTone = "running" | "idle" | "starting" | "warning" | "danger";

const ANSWERABLE_KINDS: ReadonlySet<string> = new Set(["tool", "mode", "other"]);

/** The office's name for a numbered sub-agent, else its own title. */
export function agentTitle(agent: OfficeAgent): string {
  if (agent.name) return agent.name;
  const title = agent.title?.trim();
  return title ? title : `Agent ${agent.id.slice(0, 8)}`;
}

/** A named sub-agent's own title, its task, when it says more than the name; else null. */
export function agentTask(agent: OfficeAgent): string | null {
  const title = agent.title?.trim();
  return agent.name && title && title !== agent.name ? title : null;
}

export function agentMeta(agent: OfficeAgent): string {
  return agent.model ? `${agent.provider} · ${agent.model}` : agent.provider;
}

export function attentionReason(agent: OfficeAgent): AttentionReason | null {
  if (agent.permissions.length > 0) return "permission";
  if (agent.status === "error") return "error";
  return null;
}

export function dotTone(agent: OfficeAgent): DotTone {
  const reason = attentionReason(agent);
  if (reason === "permission") return "warning";
  if (reason === "error") return "danger";
  if (agent.status === "running") return "running";
  if (agent.status === "initializing") return "starting";
  return "idle";
}

/** Approve and Deny answer these kinds; a plan or a question needs the session. */
export function answerableInOffice(kind: string): boolean {
  return ANSWERABLE_KINDS.has(kind);
}

/** At work, as far as a parent that waits is concerned: running, starting, or asking the user. */
function atWork(agent: OfficeAgent): boolean {
  return (
    agent.status === "running" || agent.status === "initializing" || agent.permissions.length > 0
  );
}

/**
 * Who waits on sub-agents, and on how many. An agent whose own turn has ended (idle, with no
 * question open) is busy while an agent it started, or one those started, runs, starts or waits
 * for the user. Only the agents given count: the directory drops the ones the office does not
 * show before they get here. This is the one place the rule is worked out; the floors, the
 * stand-up, the cards that ask an agent and the janitor read its answer.
 */
export function waitingOnOf(agents: Iterable<OfficeAgent>): Map<string, number> {
  const all = [...agents];
  const started = new Map<string, OfficeAgent[]>();
  for (const agent of all) {
    const parent = agent.parentAgentId;
    if (parent === null || parent === agent.id) continue;
    started.set(parent, [...(started.get(parent) ?? []), agent]);
  }
  const waiting = new Map<string, number>();
  for (const agent of all) {
    if (agent.status !== "idle" || agent.permissions.length > 0) continue;
    const seen = new Set([agent.id]);
    const below = [...(started.get(agent.id) ?? [])];
    let count = 0;
    // (the list grows as it is walked: each one's own sub-agents are added behind it)
    for (const one of below) {
      if (seen.has(one.id)) continue;
      seen.add(one.id);
      if (atWork(one)) count += 1;
      below.push(...(started.get(one.id) ?? []));
    }
    if (count > 0) waiting.set(agent.id, count);
  }
  return waiting;
}

/** What a waiting agent is at, in words: "Waiting on 2 sub-agents". */
export function waitingOnText(count: number): string {
  return count === 1 ? "Waiting on 1 sub-agent" : `Waiting on ${count} sub-agents`;
}

// Same order as server/directory.ts sortAgents; the fake office (Task 16) is not pre-sorted.
function byCreation(left: OfficeAgent, right: OfficeAgent): number {
  return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);
}

function orderRows(
  agents: readonly OfficeAgent[],
  activity: Readonly<Record<string, string>>,
  doing: Readonly<Record<string, ActivityStep>>,
  waitingOn: ReadonlyMap<string, number>,
  subagents: Readonly<SubagentCalls> = {},
): OfficeRow[] {
  const sorted = [...agents].sort(byCreation);
  const ids = new Set(sorted.map((agent) => agent.id));
  const children = new Map<string, OfficeAgent[]>();
  const roots: OfficeAgent[] = [];
  for (const agent of sorted) {
    const parent = agent.parentAgentId;
    if (parent !== null && parent !== agent.id && ids.has(parent)) {
      children.set(parent, [...(children.get(parent) ?? []), agent]);
    } else {
      roots.push(agent);
    }
  }
  const rows: OfficeRow[] = [];
  const seen = new Set<string>();
  function visit(agent: OfficeAgent, depth: 0 | 1): void {
    if (seen.has(agent.id)) return;
    seen.add(agent.id);
    const running = agent.status === "running";
    rows.push({
      agent,
      depth,
      activity: running ? (activity[agent.id] ?? null) : null,
      step: running ? (doing[agent.id] ?? null) : null,
      waitingOn: waitingOn.get(agent.id) ?? 0,
      ...(running && subagents[agent.id]?.length ? { subagents: subagents[agent.id] } : {}),
    });
    for (const child of children.get(agent.id) ?? []) visit(child, 1);
  }
  for (const root of roots) visit(root, 0);
  // A parent chain that loops has no root; show what is left from its oldest agent.
  for (const agent of sorted) visit(agent, 0);
  return rows;
}

function byAge(left: Post, right: Post): number {
  return left.createdAt.localeCompare(right.createdAt) || left.seq - right.seq;
}

function visiblePosts(posts: readonly Post[]): Post[] {
  return posts.filter((post) => !(post.kind === "task" && post.state === "done")).sort(byAge);
}

/** Open and claimed first, then done; oldest first within each. */
export function orderTodos(posts: readonly Post[]): Post[] {
  const rank = (post: Post) => (post.state === "done" ? 1 : 0);
  return [...posts].sort((left, right) => rank(left) - rank(right) || byAge(left, right));
}

function attentionList(
  agents: Iterable<OfficeAgent>,
  roomOfAgent: ReadonlyMap<string, string>,
): AttentionEntry[] {
  const entries: AttentionEntry[] = [];
  for (const agent of agents) {
    const reason = attentionReason(agent);
    if (reason === null) continue;
    entries.push({
      agentId: agent.id,
      roomId: roomOfAgent.get(agent.id) ?? LOBBY,
      title: agentTitle(agent),
      reason,
    });
  }
  const rank = (reason: AttentionReason) => (reason === "permission" ? 0 : 1);
  return entries.sort(
    (left, right) =>
      rank(left.reason) - rank(right.reason) || left.title.localeCompare(right.title),
  );
}

function agentTaskGroups(rooms: readonly OfficeRoom[], checklists: Checklists): AgentTaskGroup[] {
  const groups: AgentTaskGroup[] = [];
  for (const room of rooms) {
    for (const row of room.rows) {
      const steps = checklists[row.agent.id] ?? [];
      if (steps.length > 0) groups.push({ agentId: row.agent.id, steps });
    }
  }
  return groups;
}

export function buildOfficeModel(state: OfficeSnapshot): OfficeModel {
  const workspaceIds = new Set(state.workspaces.map((workspace) => workspace.id));
  const agents = new Map<string, OfficeAgent>();
  const home = new Map<string, OfficeAgent>();
  const helpers = new Map<string, OfficeAgent>();
  for (const agent of state.agents) {
    if (isHelperAgent(agent)) helpers.set(agent.id, agent);
    else (agent.status === "closed" ? home : agents).set(agent.id, agent);
  }
  const waitingOn = waitingOnOf(agents.values());
  const byRoom = new Map<string, OfficeAgent[]>();
  const roomOfAgent = new Map<string, string>();
  for (const agent of [...agents.values(), ...home.values()]) {
    const known = agent.workspaceId !== null && workspaceIds.has(agent.workspaceId);
    const roomId = known && agent.workspaceId !== null ? agent.workspaceId : LOBBY;
    roomOfAgent.set(agent.id, roomId);
    if (agent.status !== "closed") byRoom.set(roomId, [...(byRoom.get(roomId) ?? []), agent]);
  }
  const labels = distinctLabels(
    state.workspaces.map((workspace) => ({
      id: workspace.id,
      label: workspace.name,
      group: workspace.projectName,
      facts: [workspace.workspaceName, workspace.branch],
    })),
  );
  function room(
    id: string,
    name: string,
    subtitle: string | null,
    workspace: OfficeWorkspace | null,
  ): OfficeRoom {
    const lobby = workspace === null;
    const posts = state.boards[id] ?? [];
    const tasks = posts.filter((post) => post.kind === "task");
    const todos = lobby ? orderTodos(tasks) : [];
    return {
      id,
      name: labels.get(id) ?? name,
      baseName: name,
      subtitle,
      lobby,
      workspace,
      rows: orderRows(
        byRoom.get(id) ?? [],
        state.activity,
        state.doing ?? {},
        waitingOn,
        state.subagents,
      ),
      posts: visiblePosts(posts),
      todos,
      done: lobby ? [] : tasks.filter((post) => post.state === "done").sort(byAge),
    };
  }
  const rooms = [
    room(LOBBY, LOBBY_NAME, null, null),
    ...state.workspaces.map((workspace) =>
      room(workspace.id, workspace.name, workspace.projectName, workspace),
    ),
  ];
  // A helper's request is the owner's to answer, so it is listed with the others.
  const asking = [...helpers.values()].filter(listedInOffice);
  for (const agent of asking) roomOfAgent.set(agent.id, agent.workspaceId ?? LOBBY);
  return {
    rooms,
    attention: attentionList([...agents.values(), ...asking], roomOfAgent),
    agentTasks: agentTaskGroups(rooms, state.checklists ?? {}),
    agents,
    home,
    helpers,
    roomOfAgent,
    waitingOn,
    dutyList: state.duties?.duties ?? null,
    duties: dutyRows(state.duties, state.boards[DUTY] ?? []),
  };
}

/** A workspace tab shows its own room first, then the lobby, then the rest in order. */
export function orderRoomsForFocus(
  rooms: readonly OfficeRoom[],
  focusRoomId: string | null,
): OfficeRoom[] {
  const focus = rooms.find((candidate) => candidate.id === focusRoomId && !candidate.lobby);
  if (!focus) return [...rooms];
  return [focus, ...rooms.filter((candidate) => candidate !== focus)];
}
