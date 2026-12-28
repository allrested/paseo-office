import { isHelperAgent } from "../shared/helper-text.js";
import { z } from "zod";
import type { ActivityStep } from "../shared/contracts.js";
import {
  MILESTONES,
  TROPHY_KEYS,
  trophyKeysOf,
  trophyTotal,
  type Trophies,
  type TrophyKey,
} from "../shared/trophies.js";
import type { DirectoryView } from "./hub.js";

/** The most agents remembered as counted; an older one seen at work again counts as new. */
export const TROPHY_SEEN_MAX = 2000;

/** office/trophies.json: the totals since the office first counted. */
export const TrophyFileSchema = z.object({
  version: z.literal(1),
  since: z.number(),
  totals: z.record(z.string(), z.number()),
  /** The last day something was counted, "YYYY-MM-DD" by the host's clock. */
  lastDay: z.string(),
  /** The agents already counted as a session, oldest first. */
  seen: z.array(z.string()),
  earned: z.record(z.string(), z.number()),
});
export type TrophyFile = z.output<typeof TrophyFileSchema>;

export interface TrophyPorts {
  now(): number;
  /** The file as it is now; the caller writes it when it sees fit. */
  save(file: TrophyFile): void;
  /** Milestones reached just now, for the party. */
  earned(ids: string[]): void;
}

export interface TrophyShelf {
  /** The office as the directory reports it; null when the office stops watching. */
  view(view: DirectoryView | null): void;
  /** The tool call each running agent is at, as the activity reads see it. */
  steps(doing: Readonly<Record<string, ActivityStep>>): void;
  pub(): Trophies;
}

/**
 * Whether an agent is in a turn. One that waits on the user's answer still is; one that only
 * starts up is not, since a session loaded to be read starts up and takes no prompt.
 */
function inTurn(agent: DirectoryView["agents"][number]): boolean {
  return agent.permissions.length > 0 || agent.status === "running";
}

/**
 * The director's trophy shelf: all-time totals of what the office saw, and the milestones they
 * reach (my-office's server/trophies.mjs, without its reading of old transcripts). It counts
 * only while an office is open or kept watching, as the timeline does, and from the day this
 * file was first written: what happened before is not counted.
 *
 * A turn is counted when an agent is seen to go from rest into one; the first turn seen of an
 * agent counts its session too. An agent found in a turn when the office opens is not counted
 * again, nor is the call it is still at. A sub-agent's tool calls count; it is no session and
 * its turns are no prompts. A tool call is counted when the activity reads show the agent at it,
 * so of several calls made between two reads one is counted.
 */
export function createTrophies(ports: TrophyPorts, kept: TrophyFile | null): TrophyShelf {
  const file: TrophyFile = kept ?? {
    version: 1,
    since: ports.now(),
    totals: {},
    lastDay: "",
    seen: [],
    earned: {},
  };
  const seen = new Set(file.seen);
  /** Whether each agent of the office was in a turn when last seen. */
  const turns = new Map<string, boolean>();
  const calls = new Map<string, string>();

  /** Marks what the totals now reach; the ids reached by this call. */
  function reach(): string[] {
    const fresh: string[] = [];
    for (const milestone of MILESTONES) {
      if (milestone.id in file.earned) continue;
      if (trophyTotal(file, milestone.k) < milestone.n) continue;
      file.earned[milestone.id] = milestone.id === "open" ? file.since : ports.now();
      fresh.push(milestone.id);
    }
    return fresh;
  }

  function count(keys: readonly TrophyKey[]): void {
    if (keys.length === 0) return;
    for (const key of keys) file.totals[key] = (file.totals[key] ?? 0) + 1;
    const day = new Date(ports.now()).toLocaleDateString("sv");
    if (file.lastDay !== day) {
      file.lastDay = day;
      file.totals.days = (file.totals.days ?? 0) + 1;
    }
    const fresh = reach();
    ports.save(file);
    if (fresh.length > 0) ports.earned(fresh);
  }

  function remember(id: string): void {
    seen.add(id);
    file.seen.push(id);
    if (file.seen.length > TROPHY_SEEN_MAX) {
      for (const old of file.seen.splice(0, file.seen.length - TROPHY_SEEN_MAX)) seen.delete(old);
    }
  }

  // The opening day, and whatever an earlier run's totals reached and never marked: no party.
  if (reach().length > 0 || kept === null) ports.save(file);

  return {
    view(view) {
      if (view === null) {
        // The calls stay: a turn that runs on is at the same call when the office opens again.
        turns.clear();
        return;
      }
      const here = new Set<string>();
      for (const agent of view.agents) {
        if (agent.status === "closed" || isHelperAgent(agent)) continue;
        here.add(agent.id);
        const turn = inTurn(agent);
        const before = turns.get(agent.id);
        turns.set(agent.id, turn);
        if (!turn || agent.parentAgentId !== null) continue;
        if (!seen.has(agent.id)) {
          remember(agent.id);
          count(["sessions", "prompts"]);
        } else if (before === false) {
          count(["prompts"]);
        }
      }
      for (const id of turns.keys()) if (!here.has(id)) turns.delete(id);
      for (const id of calls.keys()) if (!here.has(id)) calls.delete(id);
    },
    steps(doing) {
      for (const [id, step] of Object.entries(doing)) {
        if (calls.get(id) === step.key || !turns.has(id)) continue;
        calls.set(id, step.key);
        count(trophyKeysOf(step.kind));
      }
    },
    pub() {
      return {
        since: file.since,
        totals: Object.fromEntries(TROPHY_KEYS.map((key) => [key, file.totals[key] ?? 0])),
        earned: { ...file.earned },
      };
    },
  };
}
