import { CACHE_SOON_MS, CACHE_TTL_MS } from "../shared/cache-window.js";
import type { OfficeAgent } from "../shared/contracts.js";
import { agentTitle } from "../shared/model.js";
import type { ColdSoon } from "../shared/notify.js";
import type { DirectoryView } from "../shared/paseo-directory.js";
import type { CacheClock } from "../shared/settings.js";
import type { Clock } from "./timers.js";

export interface ColdWatchPorts {
  clock: Clock;
  /** The host's Prompt cache setting; off tells nothing. */
  cacheClock(): CacheClock;
  /** A session that waits for an answer has reached the last minutes of its cache. */
  soon(soon: ColdSoon): void;
}

/**
 * Tells once of each session that waits for an answer when its prompt cache is about to go cold,
 * as my-office tells a phone: an answer then is cheaper than one a few minutes later. The times
 * are the List's own (client/cache-text.ts): the cache counts from when the request was asked,
 * and its last minutes are five of an hour and one of five minutes.
 */
export interface ColdWatch {
  /** The directory's view, each time it changes; null while there is none, and nothing is told. */
  view(view: DirectoryView | null): void;
  /** The Prompt cache setting changed: every wait is timed again. */
  settingsChanged(): void;
  stop(): void;
}

/** A session with an open request, and when it was asked. */
interface Wait {
  agent: OfficeAgent;
  asked: number;
  /** The wait's name: the agent and when its request was asked. */
  key: string;
}

/** The agent's wait; null for an agent that waits on no request, or whose host gave no time. */
function waitOf(agent: OfficeAgent): Wait | null {
  if (agent.permissions.length === 0 || agent.permissionSince === undefined) return null;
  const asked = Date.parse(agent.permissionSince);
  return Number.isFinite(asked) ? { agent, asked, key: `${agent.id} ${asked}` } : null;
}

export function createColdWatch(ports: ColdWatchPorts): ColdWatch {
  const { clock } = ports;
  let waits: readonly Wait[] = [];
  // The timer of each wait not yet told.
  const timers = new Map<string, () => void>();
  // The waits already told: a wait is told once, whatever the directory or the setting does.
  let told = new Set<string>();
  function clear(): void {
    for (const cancel of timers.values()) cancel();
    timers.clear();
  }
  function tell({ agent, key }: Wait, cold: number): void {
    timers.delete(key);
    told.add(key);
    const tokens = agent.context?.usedTokens ?? 0;
    ports.soon({ agent: agentTitle(agent), left: cold - clock.now(), tokens });
  }
  function time(): void {
    clear();
    const setting = ports.cacheClock();
    if (setting === "off") return;
    for (const wait of waits) {
      if (told.has(wait.key)) continue;
      const cold = wait.asked + CACHE_TTL_MS[setting];
      const left = cold - clock.now();
      // Cold already: an answer is no cheaper now than later.
      if (left <= 0) continue;
      const until = left - CACHE_SOON_MS[setting];
      if (until <= 0) tell(wait, cold);
      else
        timers.set(
          wait.key,
          clock.setTimeout(() => tell(wait, cold), until),
        );
    }
  }
  return {
    view(view) {
      // With no directory nobody is read: the timers go, and what was told is kept for its return.
      if (view === null) {
        waits = [];
        clear();
        return;
      }
      waits = view.agents.flatMap((agent) => waitOf(agent) ?? []);
      // A wait the directory no longer lists has ended, and is forgotten.
      const open = new Set(waits.map((wait) => wait.key));
      told = new Set([...told].filter((key) => open.has(key)));
      time();
    },
    settingsChanged: time,
    stop() {
      waits = [];
      clear();
    },
  };
}
