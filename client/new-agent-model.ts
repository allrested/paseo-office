import { distinctLabels } from "../shared/distinct-labels.js";
import type { Appearance } from "../shared/appearance.js";
import type { AgentModelDefinition, ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import type { PluginPaseoApi } from "@getpaseo/plugin/client";

// A Git install has no @getpaseo/client: the workspace type is read off the SDK the host supplies.
type PaseoWorkspace = Awaited<ReturnType<PluginPaseoApi["workspaces"]["list"]>>["entries"][number];

export interface NewAgentChoice {
  appearance?: Appearance;
  workspaceId: string | null;
  provider: string | null;
  model: string | null;
  prompt: string;
}

export interface WorkspaceOption {
  id: string;
  name: string;
  projectId: string;
  projectName: string;
  /** The folder an agent started in this workspace runs in. */
  directory: string;
  /** Its branch, where the host says one. */
  branch?: string;
}

export interface WorkspaceGroup {
  projectId: string;
  projectName: string;
  workspaces: WorkspaceOption[];
}

export interface ModelOption {
  id: string;
  label: string;
  isDefault: boolean;
}

export interface ProviderOption {
  id: string;
  label: string;
  models: ModelOption[];
}

/** The provider, model and workspace kept on the device from the last agent started here. */
export interface LastAgent {
  provider: string;
  model: string;
  /** Absent on a device whose last agent was started before the workspace was kept. */
  workspaceId?: string;
}

/** A provider that is enabled but still loading: not yet offered, and not gone. */
export interface StartingProvider {
  id: string;
  label: string;
}

/** Why Create is not offered yet; null when the form can be sent. */
export function newAgentProblem(
  choice: NewAgentChoice,
  starting: readonly StartingProvider[] = [],
): string | null {
  if (choice.workspaceId === null) return "Choose a workspace.";
  if (choice.provider === null) return "Choose a provider.";
  const slow = starting.find((entry) => entry.id === choice.provider);
  if (slow !== undefined) return `${slow.label} is still starting.`;
  if (choice.model === null) return "Choose a model.";
  if (choice.prompt.trim() === "") return "Write the first prompt.";
  return null;
}

const byName = (a: string, b: string): number =>
  a.toLowerCase().localeCompare(b.toLowerCase()) || a.localeCompare(b);

/** Workspaces grouped by project, each group and each list in name order, filtered by a search. */
export function workspaceGroups(
  workspaces: readonly WorkspaceOption[],
  query: string,
): WorkspaceGroup[] {
  const labels = distinctLabels(
    workspaces.map((workspace) => ({
      id: workspace.id,
      label: workspace.name,
      // The folder is drawn under the name, so only the same one reads the same.
      group: JSON.stringify([workspace.projectId, workspace.directory]),
      facts: [workspace.branch],
    })),
  );
  const needle = query.trim().toLowerCase();
  const groups = new Map<string, WorkspaceGroup>();
  for (const workspace of workspaces) {
    // The drawn name: the workspace's own, and what tells it from one of the same name.
    const name = labels.get(workspace.id) ?? workspace.name;
    const matches =
      needle === "" ||
      name.toLowerCase().includes(needle) ||
      workspace.projectName.toLowerCase().includes(needle);
    if (!matches) continue;
    const group = groups.get(workspace.projectId) ?? {
      projectId: workspace.projectId,
      projectName: workspace.projectName,
      workspaces: [],
    };
    group.workspaces.push(name === workspace.name ? workspace : { ...workspace, name });
    groups.set(workspace.projectId, group);
  }
  const sorted = [...groups.values()].sort((a, b) => byName(a.projectName, b.projectName));
  // The groups are this function's own: their lists are sorted where they are.
  for (const group of sorted) group.workspaces.sort((a, b) => byName(a.name, b.name));
  return sorted;
}

function defaultModel(models: readonly ModelOption[]): string | null {
  return (models.find((model) => model.isDefault) ?? models[0])?.id ?? null;
}

/**
 * The provider and model to start with: the last choice if it is still offered, else the first
 * provider that has a model and the model the host's setting names for it while it is offered,
 * else its default model. A provider with no model is never the start. A last choice that is
 * still loading is kept rather than replaced.
 */
export function startingAgent(
  providers: readonly ProviderOption[],
  last: LastAgent | null,
  starting: readonly StartingProvider[] = [],
  /** The host's model per provider id; it counts only while that provider still offers it. */
  preferred: Readonly<Record<string, string>> = {},
): { provider: string | null; model: string | null } {
  const kept = providers.find((entry) => entry.id === last?.provider);
  if (kept !== undefined && kept.models.some((model) => model.id === last?.model)) {
    return { provider: kept.id, model: last?.model ?? null };
  }
  // A remembered provider that is only still loading stays the choice: Create names the wait.
  if (last !== null && starting.some((entry) => entry.id === last.provider)) {
    return { provider: last.provider, model: last.model };
  }
  const first = providers.find((entry) => entry.models.length > 0);
  if (first === undefined) return { provider: null, model: null };
  const wanted = Object.hasOwn(preferred, first.id) ? preferred[first.id] : undefined;
  const model = first.models.some((candidate) => candidate.id === wanted)
    ? (wanted ?? null)
    : defaultModel(first.models);
  return { provider: first.id, model };
}

/**
 * The workspace to start with: the last agent's while the host still lists it, else the only one
 * the host has. With several and none remembered it is nobody's guess: the form asks.
 */
export function startingWorkspace(
  workspaces: readonly WorkspaceOption[],
  last: LastAgent | null,
): string | null {
  const kept = workspaces.find((entry) => entry.id === last?.workspaceId);
  if (kept !== undefined) return kept.id;
  return workspaces.length === 1 ? (workspaces[0]?.id ?? null) : null;
}

/**
 * Where Create starts the agent, said beside the button: a workspace chosen for somebody is in a
 * list that may have scrolled away. Null while no listed workspace is chosen.
 */
export function startsIn(
  workspaces: readonly WorkspaceOption[],
  workspaceId: string | null,
): string | null {
  const workspace = workspaces.find((entry) => entry.id === workspaceId);
  if (workspace === undefined) return null;
  const { name, projectName } = workspace;
  return `Starts in ${name === projectName ? name : `${projectName} / ${name}`}.`;
}

function modelOption(model: AgentModelDefinition): ModelOption {
  return { id: model.id, label: model.label, isDefault: model.isDefault === true };
}

/** The providers a new agent can run on: ready and enabled, with the models that can be chosen. */
export function providerOptions(entries: readonly ProviderSnapshotEntry[]): ProviderOption[] {
  return entries
    .filter((entry) => entry.status === "ready" && entry.enabled)
    .map((entry) => ({
      id: entry.provider,
      label: entry.label ?? entry.provider,
      models: (entry.models ?? []).filter((model) => model.isSelectable !== false).map(modelOption),
    }));
}

/** The enabled providers the snapshot shows still loading. */
export function providersStarting(entries: readonly ProviderSnapshotEntry[]): StartingProvider[] {
  return entries
    .filter((entry) => entry.status === "loading" && entry.enabled)
    .map((entry) => ({ id: entry.provider, label: entry.label ?? entry.provider }));
}

/** The workspaces an agent can start in: not being archived, each with the folder it runs in. */
export function workspaceOptions(workspaces: readonly PaseoWorkspace[]): WorkspaceOption[] {
  return workspaces
    .filter((workspace) => !workspace.archivingAt)
    .map((workspace) => {
      const option: WorkspaceOption = {
        id: workspace.id,
        name: workspace.name,
        projectId: workspace.projectId,
        projectName: workspace.projectDisplayName,
        directory: workspace.workspaceDirectory ?? workspace.projectRootPath,
      };
      const branch = workspace.gitRuntime?.currentBranch;
      if (branch) option.branch = branch;
      return option;
    });
}

/** A form with nothing chosen. */
export const EMPTY_CHOICE: NewAgentChoice = {
  workspaceId: null,
  provider: null,
  model: null,
  prompt: "",
};
