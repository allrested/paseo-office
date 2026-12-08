import { resolve } from "node:path";
import type { Forgotten } from "../shared/forgotten.js";
import type { Exec } from "./repo-age.js";

/** The most checkouts looked at in one read. */
export const FORGOTTEN_MAX = 40;

export interface Checkout {
  workspaceId: string | null;
  name: string;
  folder: string;
  /** The workspace descriptor's kind, from the directory; null for a worktree no workspace has. */
  workspaceKind: "worktree" | "other" | null;
}

function lines(text: string): string[] {
  return text.split("\n").filter((line) => line.trim() !== "");
}

/** The lines `git` prints for these arguments in a folder; null when git cannot say. */
async function git(exec: Exec, folder: string, args: string[]): Promise<string[] | null> {
  try {
    const { stdout } = await exec("git", args, {
      cwd: folder,
      timeout: 10_000,
      maxBuffer: 1 << 22,
      // Reading must not take a lock an agent's own git is waiting for.
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    });
    return lines(stdout);
  } catch {
    return null;
  }
}

/** A repository's other worktrees: the folders `git worktree list` names besides the ones given. */
async function otherWorktrees(
  exec: Exec,
  folder: string,
  known: ReadonlySet<string>,
): Promise<string[]> {
  const listed = await git(exec, folder, ["worktree", "list", "--porcelain"]);
  if (listed === null) return [];
  return listed
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length))
    .filter((path) => !known.has(path));
}

/** Whether `git worktree list --porcelain` marks the worktree at `folder` locked. */
function lockedIn(listed: string[] | null, folder: string): boolean {
  let inFolder = false;
  for (const line of listed ?? []) {
    if (line.startsWith("worktree "))
      inFolder = resolve(line.slice("worktree ".length)) === resolve(folder);
    else if (inFolder && (line === "locked" || line.startsWith("locked "))) return true;
  }
  return false;
}

/** A checkout's work, with the repository it belongs to so a stash is counted once. */
async function readCheckout(
  exec: Exec,
  checkout: Checkout,
): Promise<{ item: Forgotten; repo: string } | null> {
  const changed = await git(exec, checkout.folder, ["status", "--porcelain"]);
  // Not a repository, or one git cannot read: nothing to say of it.
  if (changed === null) return null;
  // Commits no remote has: also the ones of a branch that was never pushed.
  const unpushed = await git(exec, checkout.folder, [
    "log",
    "--oneline",
    "HEAD",
    "--not",
    "--remotes",
  ]);
  const stashes = await git(exec, checkout.folder, ["stash", "list"]);
  const head = await git(exec, checkout.folder, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const gitDir = await git(exec, checkout.folder, ["rev-parse", "--git-dir"]);
  const common = await git(exec, checkout.folder, ["rev-parse", "--git-common-dir"]);
  const worktrees = await git(exec, checkout.folder, ["worktree", "list", "--porcelain"]);
  const branch = head?.[0]?.trim() ?? "";
  // A linked worktree's own git dir sits inside the common one, so the two differ.
  const linked =
    gitDir?.[0] !== undefined &&
    common?.[0] !== undefined &&
    resolve(checkout.folder, gitDir[0]) !== resolve(checkout.folder, common[0]);
  const item: Forgotten = {
    name: checkout.name,
    workspaceId: checkout.workspaceId,
    folder: checkout.folder,
    // `HEAD` is what git prints when no branch is checked out.
    branch: branch === "" || branch === "HEAD" ? null : branch,
    kind: linked ? "linked" : "main",
    locked: lockedIn(worktrees, checkout.folder),
    workspaceKind: checkout.workspaceKind,
    changed: changed.length,
    unpushed: unpushed?.length ?? 0,
    stashes: stashes?.length ?? 0,
  };
  if (item.changed + item.unpushed + item.stashes === 0) return null;
  return { item, repo: common?.[0] ? resolve(checkout.folder, common[0]) : checkout.folder };
}

/**
 * The checkouts with unfinished work: each workspace's folder, and the worktrees of their
 * repositories that no workspace has. Each place's folder and branch are read; no file name or message is.
 * A stash belongs to the repository, so every worktree of it reports the same stashes; they are
 * counted on the first.
 */
export async function readForgotten(
  workspaces: readonly Checkout[],
  exec: Exec,
): Promise<Forgotten[]> {
  const known = new Set(workspaces.map((workspace) => workspace.folder));
  const checkouts: Checkout[] = workspaces.slice(0, FORGOTTEN_MAX);
  for (const workspace of workspaces) {
    if (checkouts.length >= FORGOTTEN_MAX) break;
    for (const path of await otherWorktrees(exec, workspace.folder, known)) {
      known.add(path);
      const name = path.split(/[\\/]/).at(-1) ?? path;
      checkouts.push({ workspaceId: null, name, folder: path, workspaceKind: null });
    }
  }
  const stashed = new Set<string>();
  const found: Forgotten[] = [];
  for (const checkout of checkouts.slice(0, FORGOTTEN_MAX)) {
    const read = await readCheckout(exec, checkout);
    if (read === null) continue;
    const { item, repo } = read;
    if (stashed.has(repo)) item.stashes = 0;
    if (item.stashes > 0) stashed.add(repo);
    if (item.changed + item.unpushed + item.stashes > 0) found.push(item);
  }
  return found;
}

/**
 * What a client is sent. While Streamer mode is on a row names its workspace, and the folder, the
 * branch and the folder-made name of a worktree no workspace has stay on the server.
 */
export function forgottenSent(items: readonly Forgotten[], named: boolean): Forgotten[] {
  if (named) return [...items];
  return items.map((item) => ({
    ...item,
    name: item.workspaceId === null ? "A worktree" : item.name,
    folder: null,
    branch: null,
  }));
}
