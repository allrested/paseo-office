import {
  AgentStatusSchema,
  PermissionKindSchema,
  type AgentContext,
  type AgentStatus,
  type OfficeAgent,
  type OfficeWorkspace,
  type PermissionKind,
  CHECK_RUNS_MAX,
  type WorkspaceCheck,
  type WorkspacePullRequest,
  type WorkspaceScript,
  type WorkspaceTicket,
} from "./contracts.js";
import { isHelperAgent } from "./helper-text.js";
import { askedSince, storedFacts } from "./agent-facts.js";
import { ROSTER_MEMBER_KEY, storedRosterMark } from "./roster.js";
import { APPEARANCE_KEY, AppearanceSchema } from "./appearance.js";
import { storedTeamName } from "./team-name.js";
import { NEXT_KEY, NUMBER_KEY, storedNumber } from "./subagent-names.js";
import { type AlwaysSaves, alwaysAnswer, commandRisk } from "./permission-answer.js";

// PARENT_AGENT_ID_LABEL in packages/protocol/src/agent-labels.ts. Server code may import the
// protocol's types, not its values.
export const PARENT_AGENT_ID_LABEL = "paseo.parent-agent-id";

export interface DirectoryPermissionInput {
  id: string;
  name: string;
  kind: string;
  title?: string;
  description?: string;
  /** The fields of a ToolCallDetail that say what is asked; every variant satisfies it. */
  detail?: { type: string; command?: string; filePath?: string; url?: string; query?: string };
  /** The provider's own rules and choices for it: whether the same can be allowed from now on. */
  suggestions?: readonly unknown[];
  actions?: readonly { id: string; label: string; behavior: string }[];
  metadata?: unknown;
}

/** A command can be a script; the card shows this much of it. */
const DETAIL_MAX = 300;

/**
 * What a request asks for beyond its title, as one line: the command, the file, the address, or
 * the provider's description. Undefined when that says no more than the title, so "Bash" alone
 * is never all there is to read before Approve when the daemon knows the command.
 */
function permissionDetail(request: DirectoryPermissionInput, title: string): string | undefined {
  const { detail } = request;
  const asked =
    detail?.command ?? detail?.filePath ?? detail?.url ?? detail?.query ?? request.description;
  const line = (asked ?? "").replace(/\s+/g, " ").trim();
  if (line === "" || line === title) return undefined;
  return line.length > DETAIL_MAX ? `${line.slice(0, DETAIL_MAX - 1)}…` : line;
}

/**
 * What a tool's request says beyond what it asks: why its command deserves a second look, or what
 * allowing it from now on would save. Never both: a risky command is allowed once at a time.
 */
function lasting(request: DirectoryPermissionInput): { risk?: string; always?: AlwaysSaves } {
  const risk = commandRisk(request.detail?.command);
  if (risk !== null) return { risk };
  const always = alwaysAnswer(request);
  return always === null ? {} : { always: always.saves };
}

/** The fields the office reads from an agent snapshot (AgentSnapshotPayload satisfies it). */
export interface DirectoryAgentInput {
  id: string;
  title: string | null;
  provider: string;
  model: string | null;
  status: string;
  workspaceId?: string;
  createdAt: string;
  /** When anything about the agent last changed on the host. */
  updatedAt?: string;
  attentionTimestamp?: string | null;
  attentionReason?: string | null;
  labels?: Readonly<Record<string, string>>;
  pendingPermissions: readonly DirectoryPermissionInput[];
  archivedAt?: string | null;
  internal?: boolean;
  background?: boolean;
  lastUsage?: {
    contextWindowMaxTokens?: number;
    contextWindowUsedTokens?: number;
    totalCostUsd?: number;
  };
  /** When the agent was last prompted; null before its first. */
  lastUserMessageAt?: string | null;
  /** Data plugins stored on the agent; the office reads its sub-agent numbers here. */
  metadata?: Readonly<Record<string, unknown>>;
}

export type AgentUpdateInput =
  | { kind: "upsert"; agent: DirectoryAgentInput }
  | { kind: "remove"; agentId: string };

/** The fields the office reads from one check of a pull request. */
export interface DirectoryCheckInput {
  name: string;
  status: WorkspaceCheck["status"];
  url: string | null;
  workflow?: string;
  duration?: string;
}

/** The fields the office reads from a workspace's script or service. */
export interface DirectoryScriptInput {
  scriptName: string;
  type?: "script" | "service";
  lifecycle: "running" | "stopped";
  health: "healthy" | "unhealthy" | null;
  exitCode?: number | null;
  port: number | null;
  terminalId?: string | null;
}

/** The fields the office reads from a workspace's pull request (the descriptor's satisfies it). */
export interface DirectoryPullRequestInput {
  number?: number;
  url: string;
  title: string;
  state: string;
  baseRefName?: string | null;
  headRefName?: string | null;
  isMerged: boolean;
  isDraft?: boolean;
  mergeable?: string;
  checks?: readonly DirectoryCheckInput[];
  checksStatus?: "none" | "pending" | "success" | "failure";
  reviewDecision?: "approved" | "changes_requested" | "pending" | null;
}

/** The fields the office reads from a workspace descriptor. */
export interface DirectoryWorkspaceInput {
  workspaceDirectory?: string | null;
  /** How the host made the workspace; an older host does not say. */
  workspaceKind?: "directory" | "local_checkout" | "checkout" | "worktree";
  projectRootPath?: string | null;
  id: string;
  name: string;
  /** When the workspace was made; an older host does not say. */
  createdAt?: string | null;
  projectDisplayName: string;
  archivingAt?: string | null;
  /** Data kept on the workspace; the office reads a ticket from it (`tasks.key`, `tasks.url`). */
  metadata?: Readonly<Record<string, unknown>>;
  gitRuntime?: { currentBranch?: string | null } | null;
  diffStat?: { additions: number; deletions: number } | null;
  scripts?: readonly DirectoryScriptInput[];
  /** The forge's facts, GitHub's or another's: the field has its first forge's name. */
  githubRuntime?: { pullRequest?: DirectoryPullRequestInput | null } | null;
}

// The workspace's ticket, from two metadata keys any plugin or script may write: `tasks.key`, a
// non-empty string such as "SHOP-123", and `tasks.url`, the ticket's page; a url that is not a
// non-empty string reads as none.
const TICKET_KEY = "tasks.key";
const TICKET_URL = "tasks.url";

function ticketOf(workspace: DirectoryWorkspaceInput): WorkspaceTicket | undefined {
  const key = workspace.metadata?.[TICKET_KEY];
  if (typeof key !== "string" || key === "") return undefined;
  const url = workspace.metadata?.[TICKET_URL];
  return { key, url: typeof url === "string" && url !== "" ? url : null };
}

function pullRequestState(request: DirectoryPullRequestInput): WorkspacePullRequest["state"] {
  const state = request.state.toLowerCase();
  if (request.isMerged || state === "merged") return "merged";
  if (state === "closed") return "closed";
  return request.isDraft === true ? "draft" : "open";
}

const RUN_ORDER: readonly WorkspaceCheck["status"][] = [
  "failure",
  "pending",
  "success",
  "skipped",
  "cancelled",
];

/** A pull request's checks, what fails and what runs first, so a cut list keeps those. */
function runsOf(checks: readonly DirectoryCheckInput[]): WorkspaceCheck[] {
  return checks
    .map((check, index) => ({ check, index }))
    .sort(
      (a, b) =>
        RUN_ORDER.indexOf(a.check.status) - RUN_ORDER.indexOf(b.check.status) || a.index - b.index,
    )
    .slice(0, CHECK_RUNS_MAX)
    .map(({ check }) => {
      const run: WorkspaceCheck = { name: check.name, status: check.status, url: check.url };
      if (check.workflow) run.workflow = check.workflow;
      if (check.duration) run.duration = check.duration;
      return run;
    });
}

function scriptOf(script: DirectoryScriptInput): WorkspaceScript {
  return {
    name: script.scriptName,
    kind: script.type ?? "service",
    running: script.lifecycle === "running",
    health: script.health,
    exitCode: script.exitCode ?? null,
    port: script.port,
    terminalId: script.terminalId ?? null,
  };
}

/**
 * A branch's name as the daemon gave it: a text that is not empty, else none. The daemon's type
 * says a string, and one of another version can send anything; what is no string would fail the
 * snapshot's schema, and with it every room.
 */
function refName(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function pullRequestOf(workspace: DirectoryWorkspaceInput): WorkspacePullRequest | undefined {
  const request = workspace.githubRuntime?.pullRequest;
  if (!request) return undefined;
  return {
    number: request.number ?? null,
    url: request.url,
    title: request.title,
    base: refName(request.baseRefName),
    ...(request.headRefName === undefined ? {} : { head: refName(request.headRefName) }),
    state: pullRequestState(request),
    checks: request.checksStatus ?? "none",
    runs: runsOf(request.checks ?? []),
    review: request.reviewDecision ?? null,
    conflicts: request.mergeable === "CONFLICTING",
  };
}

export type WorkspaceUpdateInput =
  | { kind: "upsert"; workspace: DirectoryWorkspaceInput }
  | { kind: "remove"; id: string };

function permissionKind(kind: string): PermissionKind {
  const parsed = PermissionKindSchema.safeParse(kind);
  return parsed.success ? parsed.data : "other";
}

function contextOf(agent: DirectoryAgentInput): AgentContext | undefined {
  const usedTokens = agent.lastUsage?.contextWindowUsedTokens;
  const maxTokens = agent.lastUsage?.contextWindowMaxTokens;
  if (usedTokens === undefined || maxTokens === undefined) return undefined;
  return usedTokens >= 0 && maxTokens > 0 ? { usedTokens, maxTokens } : undefined;
}

/** The cost the provider reports, when it is a real one; a negative or infinite one is not. */
function costOf(agent: DirectoryAgentInput): number | undefined {
  const cost = agent.lastUsage?.totalCostUsd;
  return cost !== undefined && Number.isFinite(cost) && cost >= 0 ? cost : undefined;
}

/** Timestamps the host has for the row's turn, rest, or pending permission. */
function stateTimes(
  agent: DirectoryAgentInput,
  status: AgentStatus,
): Pick<OfficeAgent, "promptedAt" | "idleSince" | "permissionSince"> {
  const times: Pick<OfficeAgent, "promptedAt" | "idleSince" | "permissionSince"> = {};
  if ((status === "running" || status === "initializing") && agent.lastUserMessageAt)
    times.promptedAt = agent.lastUserMessageAt;
  if (status === "idle" && agent.updatedAt) times.idleSince = agent.updatedAt;
  if (agent.pendingPermissions.length) {
    // Paseo (0.16 to 0.19) broadcasts a request and flags no attention for it, so the agent's
    // last change stands in: the request itself, or the step just before it. A change made
    // while it waits (a new title, a label) moves that time later. The host's office puts the
    // moment it heard the request in its place (server/asked-times.ts), and stores it on the
    // agent for an office elsewhere (projectAgent reads it).
    const flagged = agent.attentionReason === "permission" ? agent.attentionTimestamp : null;
    const since = flagged || agent.updatedAt;
    if (since) times.permissionSince = since;
  }
  return times;
}

/** The roster mark as a field to spread: nothing when the value is not a stored mark. */
function rosterField(value: unknown): { roster?: string | number } {
  const roster = storedRosterMark(value);
  return roster === undefined ? {} : { roster };
}

/**
 * A session whose runtime the daemon shut is at home: listed, and woken by a task or a reply. A
 * sub-agent that closed has done its work and is not coming back.
 */
function leftForGood(status: AgentStatus, parent: string): boolean {
  return status === "closed" && parent !== "";
}

/**
 * What the host's office stored on the agent, as fields to spread, with the wait's own start
 * where it is stored: the moment the office heard the request asked, in place of the host's.
 */
function factsFields(agent: DirectoryAgentInput): Pick<OfficeAgent, "facts" | "permissionSince"> {
  const facts = storedFacts(agent.metadata);
  if (facts === undefined) return {};
  const asked = askedSince(
    facts,
    agent.pendingPermissions.map((request) => request.id),
  );
  return asked === undefined ? { facts } : { facts, permissionSince: asked };
}

/** `helper: true` for a prompt helper, and nothing for any other agent. */
function helperMark(agent: DirectoryAgentInput): { helper?: true } {
  return isHelperAgent(agent) ? { helper: true } : {};
}

/** The office's view of an agent, or null when the office does not show it. */
export function projectAgent(agent: DirectoryAgentInput): OfficeAgent | null {
  if (agent.internal === true || agent.background === true || agent.archivedAt) return null;
  const status = AgentStatusSchema.safeParse(agent.status);
  const parent = agent.labels?.[PARENT_AGENT_ID_LABEL]?.trim() ?? "";
  if (!status.success || leftForGood(status.data, parent)) return null;
  const context = contextOf(agent);
  const cost = costOf(agent);
  const appearance = AppearanceSchema.safeParse(agent.metadata?.[APPEARANCE_KEY]);
  const number = storedNumber(agent.metadata?.[NUMBER_KEY]);
  const next = storedNumber(agent.metadata?.[NEXT_KEY]);
  return {
    id: agent.id,
    title: agent.title,
    provider: agent.provider,
    model: agent.model,
    status: status.data,
    workspaceId: agent.workspaceId ?? null,
    parentAgentId: parent === "" ? null : parent,
    ...helperMark(agent),
    permissions: agent.pendingPermissions.map((request) => {
      const title = request.title ?? request.name;
      const detail = permissionDetail(request, title);
      const kind = permissionKind(request.kind);
      return {
        id: request.id,
        kind,
        title,
        ...(detail === undefined ? {} : { detail }),
        ...(kind === "tool" ? lasting(request) : {}),
      };
    }),
    createdAt: agent.createdAt,
    ...stateTimes(agent, status.data),
    ...factsFields(agent),
    ...(appearance.success ? { appearance: appearance.data } : {}),
    ...(context === undefined ? {} : { context }),
    ...(number === undefined ? {} : { number }),
    ...(next === undefined ? {} : { next }),
    ...rosterField(agent.metadata?.[ROSTER_MEMBER_KEY]),
    ...(cost === undefined ? {} : { costUsd: cost }),
  };
}

/**
 * The agents, with the context of each one the office reset read as empty. A provider says how
 * full a context is when a turn ends, so after a reset the number from before stays until the
 * next turn. `resets` holds that number per agent; an entry lasts while the provider still says
 * it, and goes with its agent.
 */
export function settleResets(
  agents: readonly OfficeAgent[],
  resets: ReadonlyMap<string, number>,
): { agents: OfficeAgent[]; resets: Map<string, number> } {
  const kept = new Map<string, number>();
  const settled = agents.map((agent) => {
    const before = resets.get(agent.id);
    if (before === undefined || agent.context?.usedTokens !== before) return agent;
    kept.set(agent.id, before);
    return { ...agent, context: { ...agent.context, usedTokens: 0 } };
  });
  return { agents: settled, resets: kept };
}

export function agentsFromSnapshot(
  agents: readonly DirectoryAgentInput[],
): Map<string, OfficeAgent> {
  const map = new Map<string, OfficeAgent>();
  for (const agent of agents) {
    const projected = projectAgent(agent);
    if (projected) map.set(projected.id, projected);
  }
  return map;
}

export function applyAgentUpdate(
  agents: ReadonlyMap<string, OfficeAgent>,
  update: AgentUpdateInput,
): Map<string, OfficeAgent> {
  const next = new Map(agents);
  if (update.kind === "remove") {
    next.delete(update.agentId);
    return next;
  }
  const projected = projectAgent(update.agent);
  if (!projected) {
    next.delete(update.agent.id);
    return next;
  }
  // The host's mid-turn usage carries the context without the cost; the last cost stands.
  const lastCost = agents.get(projected.id)?.costUsd;
  if (projected.costUsd === undefined && lastCost !== undefined) projected.costUsd = lastCost;
  next.set(projected.id, projected);
  return next;
}

/** Which workspaces are worktrees Paseo made; the others (a plain folder, a checkout) are "other". */
export function kindsOf(
  workspaces: ReadonlyMap<string, DirectoryWorkspaceInput> | readonly DirectoryWorkspaceInput[],
): Record<string, "worktree" | "other"> {
  const kinds: Record<string, "worktree" | "other"> = {};
  for (const w of workspaces.values()) {
    if (!w.archivingAt) kinds[w.id] = w.workspaceKind === "worktree" ? "worktree" : "other";
  }
  return kinds;
}

export function foldersOf(
  workspaces: ReadonlyMap<string, DirectoryWorkspaceInput> | readonly DirectoryWorkspaceInput[],
): Record<string, string> {
  const folders = new Map<string, string>();
  for (const w of workspaces.values()) {
    const path = w.workspaceDirectory ?? w.projectRootPath;
    if (path && !w.archivingAt) folders.set(w.id, path);
  }
  return Object.fromEntries(folders);
}
export function projectWorkspace(workspace: DirectoryWorkspaceInput): OfficeWorkspace | null {
  if (workspace.archivingAt) return null;
  const branch = workspace.gitRuntime?.currentBranch;
  const ticket = ticketOf(workspace);
  const pullRequest = pullRequestOf(workspace);
  const { additions = 0, deletions = 0 } = workspace.diffStat ?? {};
  const scripts = (workspace.scripts ?? []).map(scriptOf);
  const teamName = storedTeamName(workspace.metadata);
  return {
    id: workspace.id,
    // The team's name is the workspace's everywhere in the office once the owner has given one.
    name: teamName ?? workspace.name,
    ...(teamName === null ? {} : { workspaceName: workspace.name }),
    ...(workspace.createdAt ? { createdAt: workspace.createdAt } : {}),
    projectName: workspace.projectDisplayName,
    ...(branch ? { branch } : {}),
    ...(ticket ? { ticket } : {}),
    ...(additions + deletions > 0 ? { changes: { additions, deletions } } : {}),
    ...(scripts.length > 0 ? { scripts } : {}),
    ...(pullRequest ? { pullRequest } : {}),
  };
}

export function workspacesFromSnapshot(
  workspaces: readonly DirectoryWorkspaceInput[],
): Map<string, OfficeWorkspace> {
  const map = new Map<string, OfficeWorkspace>();
  for (const workspace of workspaces) {
    const projected = projectWorkspace(workspace);
    if (projected) map.set(projected.id, projected);
  }
  return map;
}

export function applyWorkspaceUpdate(
  workspaces: ReadonlyMap<string, OfficeWorkspace>,
  update: WorkspaceUpdateInput,
): Map<string, OfficeWorkspace> {
  const next = new Map(workspaces);
  if (update.kind === "remove") {
    next.delete(update.id);
    return next;
  }
  const projected = projectWorkspace(update.workspace);
  if (projected) next.set(projected.id, projected);
  else next.delete(update.workspace.id);
  return next;
}

export function sortAgents(agents: Iterable<OfficeAgent>): OfficeAgent[] {
  return [...agents].sort(
    (left, right) =>
      left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  );
}

export function sortWorkspaces(workspaces: Iterable<OfficeWorkspace>): OfficeWorkspace[] {
  return [...workspaces].sort(
    (left, right) =>
      left.name.localeCompare(right.name) ||
      left.projectName.localeCompare(right.projectName) ||
      left.id.localeCompare(right.id),
  );
}
