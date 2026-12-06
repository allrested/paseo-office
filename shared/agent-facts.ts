import type { AgentFacts } from "./contracts.js";
import { tidyMemberName } from "./roster.js";
import { tidyTeamName } from "./team-name.js";

// What a host's office says of an agent on the agent itself, for an office on another host. A
// plugin reaches only its own host, so another host's floor is read from that host's agents, and
// what only its office knows travels in the agent's metadata, under two keys so that each is
// written on its own: the roster's part while the office reads its agents, a request's time the
// moment its permission hook hears it.

/** On an agent: the name and team its host's roster gives it, as `{ name?, team? }`. */
export const FACTS_KEY = "office.facts";
/** On an agent: when each of its requests was asked, in ms by request id. */
export const ASKED_KEY = "office.asked";
/** The most request times read at once: far more than wait at once. */
export const FACTS_ASKED_MAX = 20;

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

function text(value: unknown, tidy: (text: string) => string): string | undefined {
  const tidied = typeof value === "string" ? tidy(value) : "";
  return tidied === "" ? undefined : tidied;
}

/** The request times stored, the newest FACTS_ASKED_MAX of them; undefined when there is none. */
function storedAsked(value: unknown): Record<string, number> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const times = Object.entries(value).filter(
    (entry): entry is [string, number] =>
      typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] >= 0,
  );
  if (times.length === 0) return undefined;
  // (a copy sorted in place: the phone's engine has no toSorted)
  const newest = [...times].sort((left, right) => right[1] - left[1]).slice(0, FACTS_ASKED_MAX);
  return Object.fromEntries(newest);
}

/**
 * The facts stored in an agent's metadata. Anything on the host may have written the keys: what
 * is no fact is dropped, text is tidied like the roster's own, and undefined when nothing is left.
 */
export function storedFacts(
  metadata: Readonly<Record<string, unknown>> | undefined,
): AgentFacts | undefined {
  const name = text(field(metadata?.[FACTS_KEY], "name"), tidyMemberName);
  const team = text(field(metadata?.[FACTS_KEY], "team"), tidyTeamName);
  const asked = storedAsked(metadata?.[ASKED_KEY]);
  if (name === undefined && team === undefined && asked === undefined) return undefined;
  return {
    ...(name === undefined ? {} : { name }),
    ...(team === undefined ? {} : { team }),
    ...(asked === undefined ? {} : { asked }),
  };
}

/**
 * Since when the agent waits, by its facts: the oldest of its pending requests they have a time
 * for. Undefined when they have none of them.
 */
export function askedSince(
  facts: AgentFacts | undefined,
  requestIds: readonly string[],
): string | undefined {
  const asked = facts?.asked;
  if (asked === undefined) return undefined;
  const times = requestIds.flatMap((id) => (Object.hasOwn(asked, id) ? [asked[id]!] : []));
  return times.length === 0 ? undefined : new Date(Math.min(...times)).toISOString();
}

/** The roster's part of the facts as one text, "" for none: what is compared before a write. */
export function rosterText(facts: Pick<AgentFacts, "name" | "team"> | undefined): string {
  const { name, team } = facts ?? {};
  return name === undefined && team === undefined
    ? ""
    : JSON.stringify([name ?? null, team ?? null]);
}

/** Request times as one text, the same whatever their order, "" for none. */
export function askedText(asked: Readonly<Record<string, number>> | undefined): string {
  const times = Object.entries(asked ?? {}).sort(([left], [right]) => left.localeCompare(right));
  return times.length === 0 ? "" : JSON.stringify(times);
}
