import { useSyncExternalStore } from "react";

// Where each person who is away from the desk is, in the 3D scene's own words ("Fetching the
// lunch", "Popping out to the shop"), as my-office's session list says it. The scene tells it
// when it changes (onWhereabouts in world-api.ts), and the Sessions column reads it. With no 3D
// view open nobody is anywhere: the view clears it when it closes.

/** One line by agent id. */
export type Whereabouts = Readonly<Record<string, string>>;

/** A line is a row's second line; a longer one is cut. */
const LINE_MAX = 120;

let now: Whereabouts = {};
const watchers = new Set<() => void>();

/** What the scene says. It crosses the page's bridge, so only text by agent is kept. */
export function tellWhereabouts(told: unknown): void {
  const next: Record<string, string> = {};
  if (typeof told === "object" && told !== null && !Array.isArray(told)) {
    for (const [agentId, line] of Object.entries(told)) {
      const text = typeof line === "string" ? line.trim().slice(0, LINE_MAX) : "";
      if (text !== "") next[agentId] = text;
    }
  }
  if (JSON.stringify(next) === JSON.stringify(now)) return;
  now = next;
  for (const watcher of watchers) watcher();
}

export function readWhereabouts(): Whereabouts {
  return now;
}

export function watchWhereabouts(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

export function useWhereabouts(): Whereabouts {
  return useSyncExternalStore(watchWhereabouts, readWhereabouts);
}
