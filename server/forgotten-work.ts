import { randomUUID } from "node:crypto";
import { realpath as fsRealpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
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

/** The real path of a folder, as git prints them; injected like `exec` so tests can fake it. */
export type Realpath = (path: string) => Promise<string>;

/** One entry of `git worktree list --porcelain -z`. */
interface Worktree {
  path: string;
  locked: boolean;
  /** Its folder is gone (prunable) or it has no checkout (bare): nothing to read in it. */
  empty: boolean;
}

function lines(text: string): string[] {
  return text.split("\n").filter((line) => line.trim() !== "");
}

/** What `git` prints for these arguments in a folder; null when git cannot say. */
async function gitText(exec: Exec, folder: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await exec("git", args, {
      cwd: folder,
      timeout: 10_000,
      maxBuffer: 1 << 22,
      // Reading must not take a lock an agent's own git is waiting for.
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    });
    return stdout;
  } catch {
    return null;
  }
}

/** The lines `git` prints for these arguments in a folder; null when git cannot say. */
async function git(exec: Exec, folder: string, args: string[]): Promise<string[] | null> {
  const text = await gitText(exec, folder, args);
  return text === null ? null : lines(text);
}

/**
 * A repository's worktrees, main checkout first. Read with `-z` so a path with a newline is whole
 * and git does not quote it; a git that refuses `-z` says nothing (null), it is not guessed at.
 */
async function worktreesOf(exec: Exec, folder: string): Promise<Worktree[] | null> {
  const text = await gitText(exec, folder, ["worktree", "list", "--porcelain", "-z"]);
  if (text === null) return null;
  const found: Worktree[] = [];
  let current: Worktree | null = null;
  // Fields end with NUL, and a block ends with an empty field.
  for (const field of text.split("\0")) {
    if (field === "") {
      current = null;
    } else if (field.startsWith("worktree ")) {
      current = { path: field.slice("worktree ".length), locked: false, empty: false };
      found.push(current);
    } else if (current !== null) {
      if (field === "locked" || field.startsWith("locked ")) current.locked = true;
      if (field === "bare" || field === "prunable" || field.startsWith("prunable ")) {
        current.empty = true;
      }
    }
  }
  return found;
}

/** Which of a repository's worktrees holds `folder`: the deepest one that contains it. */
async function entryOf(
  worktrees: readonly Worktree[],
  folder: string,
  real: Realpath,
): Promise<{ at: number; entry: Worktree } | null> {
  const here = await real(folder);
  let best: { at: number; entry: Worktree; length: number } | null = null;
  for (const [at, entry] of worktrees.entries()) {
    let root: string;
    try {
      root = await real(entry.path);
    } catch {
      continue;
    }
    const inside = here === root || here.startsWith(root.endsWith(sep) ? root : root + sep);
    if (inside && (best === null || root.length > best.length)) {
      best = { at, entry, length: root.length };
    }
  }
  return best;
}

/** The worktree entry holding a folder and its repository's real common dir; either may fail. */
async function whereIs(
  real: Realpath,
  folder: string,
  worktrees: readonly Worktree[] | null,
  common: string | undefined,
): Promise<{ place: { at: number; entry: Worktree } | null; repo: string }> {
  try {
    const place = worktrees === null ? null : await entryOf(worktrees, folder, real);
    const repo = common === undefined ? folder : await real(resolve(folder, common));
    return { place, repo };
  } catch {
    // The folder cannot be resolved: the row says it was not read.
    return { place: null, repo: folder };
  }
}

/** A checkout's work; `repo` is the repository's real common dir, so a stash is counted once. */
async function readCheckout(
  exec: Exec,
  real: Realpath,
  checkout: Checkout,
  worktreesFor: (folder: string) => Promise<Worktree[] | null>,
): Promise<{ item: Omit<Forgotten, "id">; repo: string }> {
  const { folder } = checkout;
  const changed = await git(exec, folder, ["status", "--porcelain"]);
  // Commits no remote has: also the ones of a branch that was never pushed.
  const unpushed = await git(exec, folder, ["log", "--oneline", "HEAD", "--not", "--remotes"]);
  const stashes = await git(exec, folder, ["stash", "list"]);
  const head = await git(exec, folder, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const common = await git(exec, folder, ["rev-parse", "--git-common-dir"]);
  const worktrees = await worktreesFor(folder);
  const { place, repo } = await whereIs(real, folder, worktrees, common?.[0]);
  const branch = head?.[0]?.trim() ?? "";
  const unread = [changed, unpushed, stashes, head, common, worktrees, place].includes(null);
  const item = {
    name: checkout.name,
    workspaceId: checkout.workspaceId,
    folder,
    // `HEAD` is what git prints when no branch is checked out.
    branch: branch === "" || branch === "HEAD" ? null : branch,
    // The first entry of the list is the repository's own checkout.
    kind: place !== null && place.at > 0 ? ("linked" as const) : ("main" as const),
    locked: place?.entry.locked ?? false,
    unread,
    workspaceKind: checkout.workspaceKind,
    changed: changed?.length ?? 0,
    unpushed: unpushed?.length ?? 0,
    stashes: stashes?.length ?? 0,
  };
  return { item, repo };
}

/** The last check's rows by id: what Remove looks a row up in. Replaced by the next check. */
let places = new Map<string, { folder: string; workspaceId: string | null }>();

/** The folder and workspace of a row of the last check; null for an id that check did not issue. */
export function forgottenPlace(id: string): { folder: string; workspaceId: string | null } | null {
  return places.get(id) ?? null;
}

/**
 * The checkouts with unfinished work: each workspace's folder, and the worktrees of their
 * repositories that no workspace has. Each place's folder and branch are read; no file name or message is.
 * A stash belongs to the repository, so every worktree of it reports the same stashes; they are
 * counted on the first. A place git could not be read in is listed as `unread`, never as clean.
 */
export async function readForgotten(
  workspaces: readonly Checkout[],
  exec: Exec,
  real: Realpath = fsRealpath,
): Promise<Forgotten[]> {
  const cache = new Map<string, Promise<Worktree[] | null>>();
  const worktreesFor = (folder: string) => {
    let read = cache.get(folder);
    if (read === undefined) {
      read = worktreesOf(exec, folder);
      cache.set(folder, read);
    }
    return read;
  };
  const known = new Set(workspaces.map((workspace) => workspace.folder));
  const checkouts: Checkout[] = workspaces.slice(0, FORGOTTEN_MAX);
  for (const workspace of workspaces) {
    if (checkouts.length >= FORGOTTEN_MAX) break;
    for (const other of (await worktreesFor(workspace.folder)) ?? []) {
      if (other.empty || known.has(other.path)) continue;
      known.add(other.path);
      const name = other.path.split(/[\\/]/).at(-1) ?? other.path;
      checkouts.push({ workspaceId: null, name, folder: other.path, workspaceKind: null });
    }
  }
  const stashed = new Set<string>();
  const found: Forgotten[] = [];
  const issued = new Map<string, { folder: string; workspaceId: string | null }>();
  for (const checkout of checkouts.slice(0, FORGOTTEN_MAX)) {
    const { item, repo } = await readCheckout(exec, real, checkout, worktreesFor);
    if (stashed.has(repo)) item.stashes = 0;
    if (item.stashes > 0) stashed.add(repo);
    if (!item.unread && item.changed + item.unpushed + item.stashes === 0) continue;
    // Random, so it names the row and nothing about the folder or the branch.
    const id = randomUUID();
    issued.set(id, { folder: checkout.folder, workspaceId: checkout.workspaceId });
    found.push({ ...item, id });
  }
  places = issued;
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
