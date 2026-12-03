import { z } from "zod";
import type { ActivityKind } from "./names.js";

/** What the trophies count, all-time: the totals my-office keeps (server/trophies.mjs). */
export const TROPHY_KEYS = [
  "prompts",
  "edit",
  "read",
  "cmd",
  "web",
  "deploy",
  "sessions",
  "days",
] as const;
export type TrophyKey = (typeof TROPHY_KEYS)[number];

/**
 * my-office's milestones, as it has them: the total, the number it must reach, the trophy's
 * shape and its metal (1 bronze, 2 silver, 3 gold). `open` is the day the office first counted.
 */
export const MILESTONES = [
  { id: "open", k: "open", n: 1, kind: "plaque", tier: 3 },
  { id: "p100", k: "prompts", n: 100, kind: "cup", tier: 1 },
  { id: "p1k", k: "prompts", n: 1000, kind: "cup", tier: 2 },
  { id: "p10k", k: "prompts", n: 10000, kind: "cup", tier: 3 },
  { id: "e1k", k: "edit", n: 1000, kind: "cup", tier: 1 },
  { id: "e10k", k: "edit", n: 10000, kind: "cup", tier: 2 },
  { id: "e100k", k: "edit", n: 100000, kind: "cup", tier: 3 },
  { id: "c1k", k: "cmd", n: 1000, kind: "star", tier: 1 },
  { id: "c10k", k: "cmd", n: 10000, kind: "star", tier: 2 },
  { id: "c100k", k: "cmd", n: 100000, kind: "star", tier: 3 },
  { id: "r1k", k: "read", n: 1000, kind: "book", tier: 1 },
  { id: "r10k", k: "read", n: 10000, kind: "book", tier: 2 },
  { id: "r100k", k: "read", n: 100000, kind: "book", tier: 3 },
  { id: "d1", k: "deploy", n: 1, kind: "rocket", tier: 1 },
  { id: "d10", k: "deploy", n: 10, kind: "rocket", tier: 2 },
  { id: "d100", k: "deploy", n: 100, kind: "rocket", tier: 3 },
  { id: "s10", k: "sessions", n: 10, kind: "medal", tier: 1 },
  { id: "s100", k: "sessions", n: 100, kind: "medal", tier: 2 },
  { id: "s1k", k: "sessions", n: 1000, kind: "medal", tier: 3 },
  { id: "days7", k: "days", n: 7, kind: "medal", tier: 1 },
  { id: "days30", k: "days", n: 30, kind: "medal", tier: 2 },
  { id: "days100", k: "days", n: 100, kind: "medal", tier: 3 },
] as const;
export type Milestone = (typeof MILESTONES)[number];

/** The shelf as the host keeps it: when it began to count, the totals, and when each milestone was reached. */
export const TrophiesSchema = z.object({
  since: z.number(),
  totals: z.record(z.string(), z.number()),
  earned: z.record(z.string(), z.number()),
});
export type Trophies = z.output<typeof TrophiesSchema>;

const COUNTS: Partial<Record<ActivityKind, readonly TrophyKey[]>> = {
  read: ["read"],
  search: ["read"],
  edit: ["edit"],
  write: ["edit"],
  command: ["cmd"],
  test: ["cmd"],
  commit: ["cmd"],
  push: ["cmd"],
  // A deploy is a command too, as my-office counts it.
  deploy: ["cmd", "deploy"],
  web: ["web"],
};

/** The totals a tool call of this kind adds to; none for a skill, a plan, a sub-agent or another tool. */
export function trophyKeysOf(kind: ActivityKind): readonly TrophyKey[] {
  return COUNTS[kind] ?? [];
}

/** A milestone's total: the opening day counts as reached. */
export function trophyTotal(
  trophies: Pick<Trophies, "totals">,
  key: Milestone["k"] | TrophyKey,
): number {
  return key === "open" ? 1 : (trophies.totals[key] ?? 0);
}

/**
 * How far each total is toward its next milestone, in twentieths. The floor is told of the
 * totals again when this changes, not at every tool call.
 */
export function trophyProgress(trophies: Trophies): number[] {
  return TROPHY_KEYS.map((key) => {
    const next = MILESTONES.find((one) => one.k === key && !(one.id in trophies.earned));
    return next === undefined ? 0 : Math.floor((trophyTotal(trophies, key) * 20) / next.n);
  });
}
