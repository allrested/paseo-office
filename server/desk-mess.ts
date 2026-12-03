import type { DirectoryView } from "./hub.js";
import type { Exec } from "./repo-age.js";

/**
 * Uncommitted files at which a desk's mess grows: the scene's own steps (`MESS_AT` in
 * vendor/my-office/src/office/world/desks.js; server/desk-mess.test.ts holds the two together).
 */
export const MESS_AT = [1, 6, 16, 41] as const;

/** How long a checkout's count stands before it is read again. */
export const MESS_EVERY = 60_000;

/** How much of a desk is covered, 0 to 4, for a number of uncommitted files. */
export function messLevel(count: number): number {
  return MESS_AT.filter((step) => count >= step).length;
}

/** How many files a checkout has changed and not committed; null when git cannot say. */
export async function readDirty(folder: string, exec: Exec): Promise<number | null> {
  if (folder === "") return null;
  try {
    const { stdout } = await exec("git", ["status", "--porcelain"], {
      cwd: folder,
      timeout: 10_000,
      // A checkout with thousands of changed files still counts: it is the messiest there is.
      maxBuffer: 1 << 24,
      // Reading must not take a lock an agent's own git is waiting for.
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    });
    return stdout.split("\n").filter((line) => line !== "").length;
  } catch {
    return null;
  }
}

/**
 * The uncommitted files of each checkout an agent works in, for the mess on its desk. A checkout
 * is counted when the directory first shows it and again, at a change of the directory, once its
 * count is a minute old: agents change the directory as they work, so a working checkout is read
 * about once a minute and a resting office reads nothing. One git at a time.
 */
export function createDeskMess(deps: {
  dirty(folder: string): Promise<number | null>;
  now(): number;
  /** A checkout's mess reached another level. */
  changed(): void;
}) {
  const counts = new Map<string, { count: number; at: number }>();
  const reading = new Set<string>();
  /** Each workspace with an agent, and its checkout. */
  let checkouts = new Map<string, string>();
  let queue = Promise.resolve();
  async function read(folder: string): Promise<void> {
    let count: number | null = null;
    try {
      count = await deps.dirty(folder);
    } catch {
      count = null;
    }
    reading.delete(folder);
    const before = counts.get(folder)?.count ?? 0;
    // A checkout git cannot read has no mess to show; it is asked again a minute on.
    counts.set(folder, { count: count ?? 0, at: deps.now() });
    if (messLevel(count ?? 0) !== messLevel(before)) deps.changed();
  }
  return {
    view(view: DirectoryView | null): void {
      checkouts = new Map();
      for (const agent of view?.agents ?? []) {
        const folder = agent.workspaceId ? view?.folders?.[agent.workspaceId] : undefined;
        if (!agent.workspaceId || !folder || agent.status === "closed") continue;
        checkouts.set(agent.workspaceId, folder);
      }
      const folders = new Set(checkouts.values());
      for (const folder of counts.keys()) if (!folders.has(folder)) counts.delete(folder);
      const now = deps.now();
      for (const folder of folders) {
        const last = counts.get(folder);
        if (reading.has(folder) || (last !== undefined && now - last.at < MESS_EVERY)) continue;
        reading.add(folder);
        queue = queue.then(() => read(folder));
      }
    },
    /** Uncommitted files by workspace, for the checkouts that have any. */
    pub(): Record<string, number> {
      const dirty: Record<string, number> = {};
      for (const [workspace, folder] of checkouts) {
        const count = counts.get(folder)?.count ?? 0;
        if (count > 0) dirty[workspace] = count;
      }
      return dirty;
    },
    /** Resolves once every read asked for so far has ended. */
    settled(): Promise<void> {
      return queue;
    },
  };
}
