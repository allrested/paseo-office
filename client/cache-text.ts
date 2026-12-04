import type { OfficeAgent } from "../shared/contracts.js";
import type { CacheClock } from "../shared/settings.js";
import { formatTokens } from "./context-text.js";

const MINUTE = 60_000;
const TTL_MS = { "5m": 5 * MINUTE, "1h": 60 * MINUTE } as const;
/** How long before it goes cold a session that waits on its owner says so. */
const SOON_MS = { "5m": MINUTE, "1h": 5 * MINUTE } as const;

/**
 * What a session's prompt cache is taken to be, as my-office's drawer says it. The host reports
 * none, so it is guessed, as the 3D floor's cup is: warm for the setting's time after the
 * provider last answered.
 */
export interface CacheLine {
  text: string;
  /** Still warm, and within its last minutes. */
  soon: boolean;
}

/**
 * When the agent's provider last answered, as far as the office can tell: when the request it
 * waits on was asked, or when a resting agent's last turn ended. Null for an agent at work,
 * whose own calls keep its cache warm, and for one whose times the host did not give.
 */
function lastAnswer(agent: OfficeAgent): number | null {
  let at: string | undefined;
  if (agent.permissions.length > 0) at = agent.permissionSince;
  else if (agent.status === "idle" || agent.status === "closed") at = agent.idleSince;
  const time = at === undefined ? Number.NaN : Date.parse(at);
  return Number.isFinite(time) ? time : null;
}

/** How long the cache has left, in ms; null where nothing is said of it. */
function timeLeft(agent: OfficeAgent, cacheClock: CacheClock, now: number): number | null {
  if (cacheClock === "off") return null;
  const last = lastAnswer(agent);
  return last === null ? null : last + TTL_MS[cacheClock] - now;
}

const minutes = (ms: number) => Math.max(1, Math.ceil(ms / MINUTE));

/**
 * The session's line about its prompt cache: how long a reply stays cheap, or what the next
 * message reads again once it is cold. Null with the setting off and for an agent at work.
 */
export function cacheLine(
  agent: OfficeAgent,
  cacheClock: CacheClock,
  now: number,
): CacheLine | null {
  const left = timeLeft(agent, cacheClock, now);
  if (left === null) return null;
  if (left > 0) {
    return {
      text: `Prompt cache still warm for about ${minutes(left)} min (estimated)`,
      soon: cacheClock !== "off" && left <= SOON_MS[cacheClock],
    };
  }
  const tokens = agent.context?.usedTokens ?? 0;
  const text =
    tokens > 0
      ? `Prompt cache gone cold: the next message re-reads about ${formatTokens(tokens)} tokens (estimated)`
      : "Prompt cache gone cold (estimated)";
  return { text, soon: false };
}

/**
 * A row's word for a session that waits on its owner and is about to go cold: an answer now is
 * cheaper than one in a few minutes. Null at any other time, and for a session that only rests.
 */
export function coldSoon(agent: OfficeAgent, cacheClock: CacheClock, now: number): string | null {
  if (agent.permissions.length === 0 || cacheClock === "off") return null;
  const left = timeLeft(agent, cacheClock, now);
  if (left === null || left <= 0 || left > SOON_MS[cacheClock]) return null;
  return `Prompt cache cold in about ${minutes(left)} min (estimated)`;
}
