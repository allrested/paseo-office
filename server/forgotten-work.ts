import { randomUUID } from "node:crypto";
import { readdir, realpath as fsRealpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { forgottenPrompt, removalRefusal, type Forgotten } from "../shared/forgotten.js";
import type { Exec } from "./repo-age.js";

/** The most checkouts looked at in one read. */
export const FORGOTTEN_MAX = 40;

export interface Checkout {
  workspaceId: string | null;
  name: string;
  folder: string;
  /** The workspace descriptor's kind, from the directory; null for a worktree no workspace has. */
  workspaceKind: "worktree" | "other" | null;
  /** Whether a workspace might own it, which could not be ruled out: it is then read as unread. */
  doubtful?: boolean;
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

/** The repository's own checkout (listed first) and the folder's worktree root, where git said. */
function rootsOf(worktrees: readonly Worktree[] | null, entry: Worktree | undefined) {
  return {
    main: worktrees?.[0]?.path ?? null,
    root: entry?.path ?? null,
    others: (worktrees ?? []).filter((other) => other !== entry).map((other) => other.path),
  };
}

const STATUS = ["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"];

/** A checkout's work; `repo` is the repository's real common dir, so a stash is counted once. */
async function readCheckout(
  exec: Exec,
  real: Realpath,
  checkout: Checkout,
  worktreesFor: (folder: string) => Promise<Worktree[] | null>,
): Promise<{
  item: Omit<Forgotten, "id">;
  repo: string;
  /** The repository's own checkout and this folder's worktree root, as git lists them. */
  main: string | null;
  root: string | null;
  /** The paths of the repository's other worktrees. */
  others: string[];
}> {
  const { folder } = checkout;
  // The repository's own `status.showUntrackedFiles` and submodule settings must not hide a file.
  const changed = await git(exec, folder, STATUS);
  // Commits no remote has: also the ones of a branch that was never pushed.
  const unpushed = await git(exec, folder, ["log", "--oneline", "HEAD", "--not", "--remotes"]);
  const stashes = await git(exec, folder, ["stash", "list"]);
  const head = await git(exec, folder, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const common = await git(exec, folder, ["rev-parse", "--git-common-dir"]);
  const worktrees = await worktreesFor(folder);
  const { place, repo } = await whereIs(real, folder, worktrees, common?.[0]);
  const branch = head?.[0]?.trim() ?? "";
  const unread =
    checkout.doubtful === true ||
    [changed, unpushed, stashes, head, common, worktrees, place].includes(null);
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
  return {
    item,
    repo,
    ...rootsOf(worktrees, place?.entry),
  };
}

/** The last check's rows by id: what Remove looks a row up in. Replaced by the next check. */
let places = new Map<string, Place>();

/** What the server keeps of a row, which a client is never sent. */
export interface Place {
  folder: string;
  workspaceId: string | null;
  name: string;
  workspaceKind: "worktree" | "other" | null;
}

/** The place of a row of the last check; null for an id that check did not issue. */
export function forgottenPlace(id: string): Place | null {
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
  // Git lists real paths, a workspace may be recorded under a link: known by both forms.
  const known = new Set<string>();
  const unsure = new Set<string>();
  for (const workspace of workspaces) {
    known.add(workspace.folder);
    try {
      known.add(await real(workspace.folder));
    } catch {
      unsure.add(workspace.folder);
    }
  }
  const checkouts: Checkout[] = workspaces.slice(0, FORGOTTEN_MAX);
  for (const workspace of workspaces) {
    if (checkouts.length >= FORGOTTEN_MAX) break;
    for (const other of (await worktreesFor(workspace.folder)) ?? []) {
      if (other.empty || known.has(other.path)) continue;
      const own = await forms(other.path, real);
      if (own.some((form) => known.has(form))) continue;
      for (const form of own) known.add(form);
      const name = other.path.split(/[\\/]/).at(-1) ?? other.path;
      const doubtful = unsure.has(workspace.folder);
      checkouts.push({
        workspaceId: null,
        name,
        folder: other.path,
        workspaceKind: null,
        doubtful,
      });
    }
  }
  const stashed = new Set<string>();
  const found: Forgotten[] = [];
  const issued = new Map<string, Place>();
  for (const checkout of checkouts.slice(0, FORGOTTEN_MAX)) {
    const { item, repo } = await readCheckout(exec, real, checkout, worktreesFor);
    if (stashed.has(repo)) item.stashes = 0;
    if (item.stashes > 0) stashed.add(repo);
    // A clean linked worktree no workspace has is listed too: it is what Remove is for.
    const removable = item.kind === "linked" && item.workspaceId === null;
    if (!item.unread && item.changed + item.unpushed + item.stashes === 0 && !removable) continue;
    // Random, so it names the row and nothing about the folder or the branch.
    const id = randomUUID();
    issued.set(id, {
      folder: checkout.folder,
      workspaceId: checkout.workspaceId,
      name: checkout.name,
      workspaceKind: checkout.workspaceKind,
    });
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

/** What an action on a row needs of the daemon and the disk. */
export interface ForgottenActPorts {
  exec: Exec;
  real?: Realpath;
  /** Whether Streamer mode is off: the folder and branch may then be named. */
  named: boolean;
  /** The working folder of every agent of any state, archived and background ones included. Rejects when it cannot say. */
  agentFolders(): Promise<string[]>;
  /** Whether an agent of the workspace is at work now (running or starting). */
  busyAgent(workspaceId: string): Promise<boolean>;
  /** An agent of the workspace that is at rest and takes a prompt, or null. */
  restingAgent(workspaceId: string): Promise<string | null>;
  send(agentId: string, prompt: string): Promise<void>;
  /** Starts an agent in the workspace with this prompt. */
  startAgent(input: { workspaceId: string; folder: string; prompt: string }): Promise<void>;
  /** A sentence for a repository inside a folder, or for why none could be ruled out; null when none. */
  nested?(root: string): Promise<string | null>;
}

export type ForgottenActResult = { ok: true } | { ok: false; problem: string };

const refuse = (problem: string): ForgottenActResult => ({ ok: false, problem });

/**
 * The refusals with fixed words, and the builders of those with a path or a state in them. They
 * are exported so that a test can run each through the translators: a refusal added here without
 * words in `shared/ui-words-*.ts` or a rule in `shared/ui-patterns-*.ts` fails it.
 */
export const REFUSALS = {
  stale: "That list is out of date. Check again.",
  secondPress: "Needs a second press.",
  tooLarge: "The folder is too large to look through for repositories inside it.",
  agentsUnlisted: "The agents could not be listed, so the worktree is left alone. Try again.",
  noMain: "The repository's own checkout could not be found.",
  worktreeInside: "Another worktree of this repository is inside this folder, so it is left alone.",
  notWatched:
    "It has files git is told not to watch (skip-worktree or assume-unchanged), or that could not be read, so the worktree is left alone.",
  gitRefused: "git refused to remove it",
  unreadAfterInterrupt: "The folder can no longer be read: it may be gone or half removed.",
  stillThere: "The folder is still there.",
  noWorkspace: "No workspace has this folder, so there is no agent to give it to.",
  unreadGive: "This place could not be read, so nothing is sent. Check again.",
  nothingUnfinished: "Nothing is unfinished here now.",
  busy: "An agent of this workspace is at work now. Give it the work when it rests.",
} as const;
export const unreadableFolder = (folder: string) =>
  `${folder} could not be read, so what is inside it is not known.`;
export const nestedAt = (path: string) => `There is a repository inside this folder, at ${path}.`;
export const leftAloneAfter = (found: string) => `${found} The worktree is left alone.`;
export const interruptedAfter = (state: string) =>
  `The removal was interrupted and may be partial. ${state} Check again.`;

const STALE = REFUSALS.stale;

/** The most folders the walk below a worktree looks into before it gives up. */
const WALK_LIMIT = 100_000;

/**
 * Looks below `root`, links not followed, for a `.git` file or folder: a worktree or a clone that
 * `git worktree remove` would delete with the rest, uncommitted work and all, because the outer
 * worktree's own status does not see inside it. The root's own `.git` is not counted. It answers
 * with a sentence for what it found or for why it could not look; only null means nothing is there.
 */
export async function nestedRepository(
  root: string,
  limit: number = WALK_LIMIT,
): Promise<string | null> {
  const pending = [root];
  let looked = 0;
  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    looked += 1;
    if (looked > limit) return REFUSALS.tooLarge;
    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch {
      return unreadableFolder(folder);
    }
    for (const entry of entries) {
      if (entry.name === ".git" && folder !== root) {
        return nestedAt(join(folder, entry.name));
      }
      // A link is not entered: git removes the link, not what it points at.
      if (entry.isDirectory()) pending.push(join(folder, entry.name));
    }
  }
  return null;
}

/** One folder, read again: the same reads as a check, with no stash left out as a repeat. */
async function readAgain(place: Place, exec: Exec, real: Realpath) {
  const cache = new Map<string, Promise<Worktree[] | null>>();
  const read = await readCheckout(
    exec,
    real,
    {
      workspaceId: place.workspaceId,
      name: place.name,
      folder: place.folder,
      workspaceKind: place.workspaceKind,
    },
    (folder) => {
      let found = cache.get(folder);
      if (found === undefined) {
        found = worktreesOf(exec, folder);
        cache.set(folder, found);
      }
      return found;
    },
  );
  return { ...read, item: { ...read.item, id: "" } satisfies Forgotten };
}

function within(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);
}

/** The forms a path may be known by: as written, and as the disk has it when it still exists. */
async function forms(path: string, real: Realpath): Promise<string[]> {
  const written = resolve(path);
  try {
    return [written, await real(path)];
  } catch {
    return [written];
  }
}

/** Whether any form of `path` is `folder` or inside it, in any form of `folder`. */
async function isWithin(path: string, folder: string, real: Realpath): Promise<boolean> {
  const targets = await forms(folder, real);
  return (await forms(path, real)).some((mine) => targets.some((target) => within(mine, target)));
}

/** How many of these agents' working folders are `folder` or inside it. */
async function agentsIn(folder: string, agentFolders: readonly string[], real: Realpath) {
  let found = 0;
  for (const agentFolder of agentFolders) {
    if (await isWithin(agentFolder, folder, real)) found += 1;
  }
  return found;
}

/** A path in a line of text turned into a word, while Streamer mode is on. */
function withheld(text: string, paths: readonly (string | null)[], named: boolean): string {
  if (named) return text;
  let out = text;
  for (const path of paths) {
    if (path !== null && path !== "") out = out.split(path).join("the worktree");
  }
  return out;
}

/** What git said when it refused, cut short; its own words are the reason shown. */
function refusalText(error: unknown): string {
  const said = (error as { stderr?: unknown } | null)?.stderr;
  const own = error instanceof Error ? error.message : "";
  const text = (typeof said === "string" ? said : own).trim().replace(/\s+/g, " ");
  return (text === "" ? REFUSALS.gitRefused : text).slice(0, 400);
}

/** A run that was cut off, by the timeout or a signal, rather than one git ended itself. */
function interrupted(error: unknown): boolean {
  const cut = error as { killed?: unknown; signal?: unknown; code?: unknown } | null;
  return cut?.killed === true || typeof cut?.signal === "string" || cut?.code === "ETIMEDOUT";
}

/**
 * Whether no file of the worktree carries a tag that hides its edits from `git status`: `S`
 * (skip-worktree) or any lowercase one (assume-unchanged). A read that failed or was cut short says no.
 */
async function watchesEverything(exec: Exec, root: string): Promise<boolean> {
  const text = await gitText(exec, root, ["ls-files", "-v", "-z"]);
  if (text === null) return false;
  return text.split("\0").every((entry) => entry === "" || !/^(S|[a-z])/.test(entry));
}

/** Removing a worktree with a large ignored folder can take a while; killed, it is half gone. */
const REMOVE_TIMEOUT_MS = 120_000;

/**
 * Takes a linked worktree no Paseo workspace has away. The folder is read again here, whatever
 * the row said at Check, and each thing that makes it unsafe refuses with its own words. Then git
 * is asked, never with `--force`. Files git ignores are not seen by any of this: they go with the
 * folder, and so does a change made after the read. Nothing else here deletes a file.
 */
export async function removeWorktree(
  place: Place,
  ports: ForgottenActPorts,
): Promise<ForgottenActResult> {
  const real = ports.real ?? fsRealpath;
  const { folder } = place;
  const { item, main, root, others } = await readAgain(place, ports.exec, real);
  let folders: string[];
  try {
    folders = await ports.agentFolders();
  } catch {
    return refuse(REFUSALS.agentsUnlisted);
  }
  const refusal = removalRefusal(item, await agentsIn(folder, folders, real));
  if (refusal !== null) return refuse(refusal);
  if (main === null || root === null) {
    return refuse(REFUSALS.noMain);
  }
  const paths = [...(await forms(folder, real)), root, main];
  // Another worktree inside this one is deleted with it, whatever this one's status says.
  for (const other of others) {
    if (await isWithin(other, root, real)) {
      return refuse(REFUSALS.worktreeInside);
    }
  }
  const found = await (ports.nested ?? nestedRepository)(root);
  if (found !== null) {
    return refuse(withheld(leftAloneAfter(found), paths, ports.named));
  }
  if (!(await watchesEverything(ports.exec, root))) {
    return refuse(REFUSALS.notWatched);
  }
  try {
    await ports.exec("git", ["worktree", "remove", "--", folder], {
      cwd: main,
      timeout: REMOVE_TIMEOUT_MS,
      maxBuffer: 1 << 20,
      env: process.env,
    });
  } catch (error) {
    if (!interrupted(error)) return refuse(withheld(refusalText(error), paths, ports.named));
    const left = await readAgain(place, ports.exec, real);
    const state = left.item.unread ? REFUSALS.unreadAfterInterrupt : REFUSALS.stillThere;
    return refuse(interruptedAfter(state));
  }
  return { ok: true };
}

/**
 * Hands a place's work to an agent of its workspace that is at rest, or to a new one there. What
 * is found is read again, so the prompt says what is true now. A worktree no workspace has has no
 * agent to give it to, and none is started: that would open a workspace the owner did not. While an
 * agent of the workspace is at work a second press would start a second one, so it is refused.
 */
export async function giveForgotten(
  place: Place,
  ports: ForgottenActPorts,
): Promise<ForgottenActResult> {
  if (place.workspaceId === null) {
    return refuse(REFUSALS.noWorkspace);
  }
  const { item } = await readAgain(place, ports.exec, ports.real ?? fsRealpath);
  if (item.unread) return refuse(REFUSALS.unreadGive);
  if (item.changed + item.unpushed + item.stashes === 0) {
    return refuse(REFUSALS.nothingUnfinished);
  }
  if (await ports.busyAgent(place.workspaceId)) {
    return refuse(REFUSALS.busy);
  }
  const prompt = forgottenPrompt(ports.named ? item : { ...item, branch: null });
  const agentId = await ports.restingAgent(place.workspaceId);
  if (agentId !== null) await ports.send(agentId, prompt);
  else await ports.startAgent({ workspaceId: place.workspaceId, folder: place.folder, prompt });
  return { ok: true };
}

// One action at a time: a second press on a row waits for the first to end and then reads again.
let turn: Promise<unknown> = Promise.resolve();

/**
 * An action on a row of the last check, found by its id; the second press is `confirm`. Whatever
 * goes wrong is an answer, and while Streamer mode is on it does not carry the folder.
 */
export function actOnForgotten(
  input: { op: "give" | "remove"; id: string; confirm?: boolean },
  ports: ForgottenActPorts,
): Promise<ForgottenActResult> {
  const run = async (): Promise<ForgottenActResult> => {
    const place = forgottenPlace(input.id);
    if (place === null) return refuse(STALE);
    try {
      if (input.op === "give") return await giveForgotten(place, ports);
      if (input.confirm !== true) return refuse(REFUSALS.secondPress);
      return await removeWorktree(place, ports);
    } catch (error) {
      const paths = await forms(place.folder, ports.real ?? fsRealpath);
      const said = error instanceof Error ? error.message : String(error);
      return refuse(withheld(said, paths, ports.named));
    }
  };
  const next = turn.then(run, run);
  turn = next.catch(() => undefined);
  return next;
}
