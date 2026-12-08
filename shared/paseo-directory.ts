import type { OfficeAgent, OfficeWorkspace } from "./contracts.js";
import {
  agentsFromSnapshot,
  foldersOf,
  kindsOf,
  applyAgentUpdate,
  applyWorkspaceUpdate,
  sortAgents,
  sortWorkspaces,
  workspacesFromSnapshot,
  type AgentUpdateInput,
  type DirectoryAgentInput,
  type DirectoryWorkspaceInput,
  type WorkspaceUpdateInput,
} from "./directory.js";
import { errorMessage } from "./errors.js";
/** A subscribed list of a host: its snapshot to a new observer at once, then every update. */
interface Listed<Entry> {
  subscription: {
    subscribe(observer: {
      snapshot(snapshot: { entries: readonly Entry[] }): void;
      update(message: { type: string; payload?: unknown }): void;
      error(error: unknown): void;
    }): () => void;
    release(): Promise<void>;
  };
}

interface ListOptions {
  subscribe: Record<string, never>;
  page: { limit: number };
}

/**
 * What the directory reads of a host: its agents and its workspaces. Written out, not taken from
 * `@getpaseo/client`: the host's build supplies that package to neither side. The server's
 * `context.paseo` and the app's `getPaseoClient(serverId)` both fit it.
 */
export interface DirectoryPaseo {
  agents: {
    list(
      options: ListOptions & {
        filter: { statuses: ("initializing" | "idle" | "running" | "error" | "closed")[] };
      },
    ): Promise<Listed<{ agent: DirectoryAgentInput }>>;
  };
  workspaces: { list(options: ListOptions): Promise<Listed<DirectoryWorkspaceInput>> };
}

export interface DirectoryView {
  /** Server-only workspace paths for repository history. */
  folders?: Readonly<Record<string, string>>;
  /** Server-only: whether each workspace is a worktree Paseo made, kept beside `folders`. */
  workspaceKinds?: Readonly<Record<string, "worktree" | "other">>;
  agents: readonly OfficeAgent[];
  workspaces: readonly OfficeWorkspace[];
}

// FetchAgentsRequestMessageSchema and FetchWorkspacesRequestMessageSchema cap a page at 200.
const PAGE_LIMIT = 200;

/**
 * The office shows at most one page of agents. The page caps the snapshot only; updates can add
 * more, so the view keeps the newest by creation, in the directory's order.
 */
export function newestAgents(agents: Iterable<OfficeAgent>): OfficeAgent[] {
  return sortAgents(agents).slice(-PAGE_LIMIT);
}

/**
 * Subscribed agent and workspace lists. Each subscription delivers its snapshot to a new observer
 * at once, then every update in order (packages/client/src/connection/owned.ts), and again after a
 * reconnect. When a re-request after a reconnect fails, the client drops the subscription and
 * calls only the observer's error; onEnd tells the caller this directory is dead.
 */
export async function openPaseoDirectory(
  paseo: DirectoryPaseo,
  onChange: (view: DirectoryView) => void,
  log: (message: string) => void,
  onEnd?: () => void,
): Promise<() => Promise<void>> {
  let ended = false;
  function end(list: string, error: unknown): void {
    log(`[office] directory ended: ${list}: ${errorMessage(error)}`);
    if (ended) return;
    ended = true;
    try {
      onEnd?.();
    } catch (failure) {
      log(`[office] directory end failed: ${errorMessage(failure)}`);
    }
  }
  let agents = new Map<string, OfficeAgent>();
  let workspaces = new Map<string, OfficeWorkspace>();
  let folders: Record<string, string> = {};
  let workspaceKinds: Record<string, "worktree" | "other"> = {};
  let haveAgents = false,
    haveWorkspaces = false;
  function emit(): void {
    if (!haveAgents || !haveWorkspaces) return;
    try {
      onChange({
        folders,
        workspaceKinds,
        agents: newestAgents(agents.values()),
        workspaces: sortWorkspaces(workspaces.values()),
      });
    } catch (error) {
      log(`[office] directory change failed: ${errorMessage(error)}`);
    }
  }
  const agentList = await paseo.agents.list({
    subscribe: {},
    // Closed too: a session whose runtime the daemon shut is at home until it is archived.
    filter: { statuses: ["initializing", "idle", "running", "error", "closed"] },
    page: { limit: PAGE_LIMIT },
  });
  const workspaceList = await paseo.workspaces
    .list({ subscribe: {}, page: { limit: PAGE_LIMIT } })
    .catch(async (error: unknown) => {
      await agentList.subscription.release();
      throw error;
    });
  const stopAgents = agentList.subscription.subscribe({
    snapshot: (snapshot) => {
      haveAgents = true;
      agents = agentsFromSnapshot(snapshot.entries.map((entry) => entry.agent));
      emit();
    },
    update: (message) => {
      if (message.type !== "agent_update") return;
      agents = applyAgentUpdate(agents, message.payload as AgentUpdateInput);
      emit();
    },
    error: (error) => end("agents", error),
  });
  const stopWorkspaces = workspaceList.subscription.subscribe({
    snapshot: (snapshot) => {
      haveWorkspaces = true;
      folders = foldersOf(snapshot.entries);
      workspaceKinds = kindsOf(snapshot.entries);
      workspaces = workspacesFromSnapshot(snapshot.entries);
      emit();
    },
    update: (message) => {
      if (message.type !== "workspace_update") return;
      const update = message.payload as WorkspaceUpdateInput;
      folders = { ...folders };
      const id = update.kind === "remove" ? update.id : update.workspace.id;
      delete folders[id];
      workspaceKinds = { ...workspaceKinds };
      delete workspaceKinds[id];
      if (update.kind === "upsert") {
        workspaceKinds = { ...workspaceKinds, ...kindsOf([update.workspace]) };
      }
      if (update.kind === "upsert") folders = { ...folders, ...foldersOf([update.workspace]) };
      workspaces = applyWorkspaceUpdate(workspaces, update);
      emit();
    },
    error: (error) => end("workspaces", error),
  });
  return async () => {
    ended = true;
    stopAgents();
    stopWorkspaces();
    await Promise.all([agentList.subscription.release(), workspaceList.subscription.release()]);
  };
}
