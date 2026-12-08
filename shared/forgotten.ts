import { z } from "zod";
import type { OfficeAgent } from "./contracts.js";
import { agentTitle } from "./model.js";

/** A checkout with work nobody has finished: files not committed, commits on no remote, a stash. */
export const ForgottenSchema = z.object({
  /** Issued by the server for this check, random: it says nothing of the folder or the branch. */
  id: z.string(),
  /** The team's name, or the folder's for a worktree no workspace has. */
  name: z.string(),
  /** Null for a worktree no workspace has. */
  workspaceId: z.string().nullable(),
  /** Null while Streamer mode is on: the server holds the folder back, so no client ever has it. */
  folder: z.string().nullable(),
  /** Null for a detached HEAD, a repository with no commit yet, and while Streamer mode is on. */
  branch: z.string().nullable(),
  /** "linked" is a worktree made with `git worktree add`; "main" is the repository's own checkout. */
  kind: z.enum(["main", "linked"]),
  /** A linked worktree git was told to keep (`git worktree lock`). */
  locked: z.boolean(),
  /** Some read of git failed, so `kind`, `locked`, `branch` and the counts are not to be trusted: no Remove. */
  unread: z.boolean(),
  /** The workspace's own kind: Paseo made it as a worktree, or not; null with no workspace. */
  workspaceKind: z.enum(["worktree", "other"]).nullable(),
  changed: z.number(),
  unpushed: z.number(),
  stashes: z.number(),
});
export type Forgotten = z.output<typeof ForgottenSchema>;

function count(n: number, one: string, many: string): string | null {
  if (n === 0) return null;
  return `${n} ${n === 1 ? one : many}`;
}

/** "3 changed files, 2 unpushed commits, 1 stash". */
export function forgottenText(item: Forgotten): string {
  return [
    count(item.changed, "changed file", "changed files"),
    count(item.unpushed, "unpushed commit", "unpushed commits"),
    count(item.stashes, "stash", "stashes"),
  ]
    .filter((part) => part !== null)
    .join(", ");
}

/**
 * What an agent is told about a checkout. The branch is named when the item carries one; the
 * server drops it from the item while Streamer mode is on.
 */
export function forgottenPrompt(item: Forgotten): string {
  const where = item.branch === null ? "this checkout" : `this checkout (branch ${item.branch})`;
  return `Office notice: ${where} has unfinished work: ${forgottenText(item)}. Commit it, push it, or report why not. Change nothing else.`;
}

/**
 * Why a worktree is not removed, or null when nothing stands in the way. `agentsIn` is how many
 * agents, of any state, have the folder or a folder inside it as their working folder. Each
 * reason has its own words, and the unread row comes first: nothing else about it is believed.
 * Only a worktree no Paseo workspace has is removed from here: archiving a workspace does more.
 */
export function removalRefusal(item: Forgotten, agentsIn: number): string | null {
  if (item.unread) return "This place could not be read, so it is left alone. Check again.";
  if (item.kind !== "linked") {
    return "This is the repository's own checkout, not a linked worktree: it is never removed.";
  }
  if (item.workspaceId !== null) {
    return "A Paseo workspace has this worktree. Archive the workspace in Paseo to remove it.";
  }
  if (item.locked) return "This worktree is locked (git worktree lock). Unlock it first.";
  if (item.changed > 0) {
    return `${count(item.changed, "file is", "files are")} not committed. Commit or discard them first.`;
  }
  if (item.unpushed > 0) {
    return `${count(item.unpushed, "commit is", "commits are")} on no remote. Push them first.`;
  }
  if (item.stashes > 0) {
    return `The repository has ${count(item.stashes, "stash", "stashes")}. Apply or drop them first.`;
  }
  if (agentsIn > 0) {
    return `${count(agentsIn, "agent has", "agents have")} this folder as its working folder (running, resting, closed or archived agents all count).`;
  }
  return null;
}

export interface CoordinatorModels {
  id: string;
  name: string;
  /** Null when its provider names no model. */
  model: string | null;
  /** Its sub-agents by model, the most used first. */
  subs: { model: string; count: number }[];
}

/** Each agent that has sub-agents, with its model and the models they run on. */
export function coordinatorModels(agents: readonly OfficeAgent[]): CoordinatorModels[] {
  const byParent = new Map<string, Map<string, number>>();
  for (const agent of agents) {
    if (agent.parentAgentId === null || agent.status === "closed") continue;
    const models = byParent.get(agent.parentAgentId) ?? new Map<string, number>();
    const model = agent.model ?? "an unnamed model";
    models.set(model, (models.get(model) ?? 0) + 1);
    byParent.set(agent.parentAgentId, models);
  }
  const coordinators: CoordinatorModels[] = [];
  for (const agent of agents) {
    const models = byParent.get(agent.id);
    if (models === undefined) continue;
    coordinators.push({
      id: agent.id,
      name: agentTitle(agent),
      model: agent.model,
      subs: [...models]
        .map(([model, n]) => ({ model, count: n }))
        .sort((a, b) => b.count - a.count || a.model.localeCompare(b.model)),
    });
  }
  return coordinators;
}

/** "2 on sonnet, 1 on haiku". */
export function subModelsText(subs: CoordinatorModels["subs"]): string {
  return subs.map((sub) => `${sub.count} on ${sub.model}`).join(", ");
}
