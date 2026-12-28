import { z } from "zod";
import { ACTIVITY_KINDS, type ActivityKind } from "./names.js";

/** What an agent is at, as the timeline draws it: at work, waiting for the user, resting, stopped on an error. */
export const TIMELINE_STATES = ["work", "wait", "rest", "fail"] as const;
export type TimelineState = (typeof TIMELINE_STATES)[number];

const SpanSchema = z.object({ from: z.number(), to: z.number(), state: z.enum(TIMELINE_STATES) });
export type TimelineSpan = z.output<typeof SpanSchema>;

/** `n` is `mcp:<server>` or `skill:<name>` on a call that used one. */
const StepSchema = z.object({
  at: z.number(),
  kind: z.enum(ACTIVITY_KINDS),
  n: z.string().max(60).optional(),
});
export type TimelineStep = z.output<typeof StepSchema>;

/** The most steps of one lane that are sent: the newest. The counts cover them all. */
export const LANE_STEPS_MAX = 600;

export const TimelineLaneSchema = z.object({
  id: z.string(),
  name: z.string(),
  team: z.string(),
  provider: z.string(),
  /** A prompt helper's lane: counted in what the plan went on, shown nowhere else. */
  helper: z.boolean().optional(),
  /** In order, none overlapping; a time the office was not watching has no span. */
  spans: z.array(SpanSchema),
  steps: z.array(StepSchema),
  /** Tool calls in the range by what they were for: files changed, commands run. */
  edits: z.number(),
  commands: z.number(),
  /**
   * Calls by kind over every step of the range, the ones past `LANE_STEPS_MAX` too: the keys
   * `callCounts` writes (`read`, `edit`, `mcp:<server>`...). Absent in an older payload.
   */
  calls: z.record(z.string(), z.number()).optional(),
  /** What the agent's turns cost in the range; null when its provider says no cost. */
  costUsd: z.number().nullable(),
});
export type TimelineLane = z.output<typeof TimelineLaneSchema>;

export const TimelineSchema = z.object({
  from: z.number(),
  to: z.number(),
  lanes: z.array(TimelineLaneSchema),
});
export type Timeline = z.output<typeof TimelineSchema>;

const HOUR = 3_600_000;
export const DAY_MS = 24 * HOUR;
export const TIMELINE_RANGES = [
  { id: "1h", label: "1 hour", ms: HOUR },
  { id: "6h", label: "6 hours", ms: 6 * HOUR },
  { id: "24h", label: "24 hours", ms: DAY_MS },
] as const;
export type TimelineRange = (typeof TIMELINE_RANGES)[number]["id"];

/** How many times faster than the clock a replay runs. */
export const REPLAY_SPEEDS = [30, 60, 120] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

const EDITS: ReadonlySet<ActivityKind> = new Set(["edit", "write"]);
const COMMANDS: ReadonlySet<ActivityKind> = new Set(["command", "test", "deploy"]);
export const isEdit = (kind: ActivityKind) => EDITS.has(kind);
export const isCommand = (kind: ActivityKind) => COMMANDS.has(kind);

/** The timeline of the office's people: without the prompt helpers' lanes. */
export function peopleTimeline(timeline: Timeline): Timeline {
  return { ...timeline, lanes: timeline.lanes.filter((lane) => !lane.helper) };
}

/** What the agent was at then; null while the office was not watching it. */
export function stateAt(lane: TimelineLane, at: number): TimelineState | null {
  return lane.spans.find((span) => span.from <= at && at < span.to)?.state ?? null;
}

// How long a tool call stays what the agent "is at" in a replay: the reads are 5 s apart.
const STEP_SHOWN_MS = 60_000;

const KIND_WORDS: Readonly<Record<ActivityKind, string>> = {
  read: "reading",
  search: "searching",
  skill: "reading a skill",
  edit: "editing",
  write: "writing a file",
  command: "running a command",
  web: "on the web",
  tool: "using a tool",
  subagent: "handing work to a sub-agent",
  plan: "planning",
  test: "running tests",
  commit: "committing",
  push: "pushing",
  deploy: "deploying",
};
const STATE_WORDS: Readonly<Record<TimelineState, string>> = {
  work: "at work",
  wait: "waiting for you",
  rest: "resting",
  fail: "stopped on an error",
};

/** What the agent was doing then, in a few words. */
export function doingAt(lane: TimelineLane, at: number): string {
  const state = stateAt(lane, at);
  if (state === null) return "not watched";
  if (state !== "work") return STATE_WORDS[state];
  // (no findLast: the phone's engine lacks it)
  let kind: ActivityKind | null = null;
  for (const step of lane.steps) {
    if (step.at > at) break;
    if (at - step.at < STEP_SHOWN_MS) kind = step.kind;
  }
  return kind === null ? STATE_WORDS.work : KIND_WORDS[kind];
}

/** "3 h 20 min", "45 min", "under a minute". */
export function durationText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${rest} min`;
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface WeekRecap {
  /** Time at work, of every agent together. */
  workMs: number;
  /** Turns started: a rest, an error or an unwatched time that turned into work. */
  prompts: number;
  edits: number;
  commands: number;
  /** Null when no provider said a cost. */
  costUsd: number | null;
  /** The team with the most time at work; null when nobody worked. */
  busiestTeam: string | null;
  /** Time at work in each of the 24 hours ending at `to`, oldest first. */
  days: { from: number; workMs: number }[];
}

function overlap(span: TimelineSpan, from: number, to: number): number {
  return Math.max(0, Math.min(span.to, to) - Math.max(span.from, from));
}

function promptsOf(lane: TimelineLane): number {
  let prompts = 0;
  lane.spans.forEach((span, index) => {
    if (span.state !== "work") return;
    const before = lane.spans[index - 1];
    // Work straight after a wait is the same turn going on: the user answered, nobody prompted.
    const sameTurn = before !== undefined && before.state === "wait" && before.to === span.from;
    if (!sameTurn) prompts += 1;
  });
  return prompts;
}

/** A timeline's totals, with its time at work in days that end at the timeline's end. */
export function weekRecap(timeline: Timeline): WeekRecap {
  const days: WeekRecap["days"] = [];
  for (let from = timeline.to - DAY_MS; from >= timeline.from; from -= DAY_MS) {
    days.unshift({ from, workMs: 0 });
  }
  const byTeam = new Map<string, number>();
  let costUsd: number | null = null;
  let workMs = 0;
  for (const lane of timeline.lanes) {
    if (lane.costUsd !== null) costUsd = (costUsd ?? 0) + lane.costUsd;
    for (const span of lane.spans) {
      if (span.state !== "work") continue;
      const worked = span.to - span.from;
      workMs += worked;
      byTeam.set(lane.team, (byTeam.get(lane.team) ?? 0) + worked);
      for (const day of days) day.workMs += overlap(span, day.from, day.from + DAY_MS);
    }
  }
  let busiestTeam: string | null = null;
  for (const [team, worked] of byTeam) {
    if (busiestTeam === null || worked > (byTeam.get(busiestTeam) ?? 0)) busiestTeam = team;
  }
  const sum = (pick: (lane: TimelineLane) => number) =>
    timeline.lanes.reduce((total, lane) => total + pick(lane), 0);
  return {
    workMs,
    prompts: sum(promptsOf),
    edits: sum((lane) => lane.edits),
    commands: sum((lane) => lane.commands),
    costUsd,
    busiestTeam,
    days,
  };
}

/**
 * The week as the Timeline card has it, for the scene's picture card (`openRecap`). Times are
 * milliseconds; `busiestDay` and each day's `from` are the start of a 24-hour window, and the
 * last window ends at `to`. `costUsd` is null when no provider reported a cost: the card says so
 * and never estimates. With `streamer` the card leaves the team's name off.
 */
export interface WorldRecap {
  name: string;
  /** A `data:` image URL, or null. */
  logo: string | null;
  from: number;
  to: number;
  workMs: number;
  turns: number;
  edits: number;
  commands: number;
  costUsd: number | null;
  busiestDay: number | null;
  busiestTeam: string | null;
  days: { from: number; workMs: number }[];
  streamer: boolean;
}

/**
 * The week as the scene's picture card takes it. Under Streamer mode the team is null as well as
 * flagged, so its name never crosses into the frame. The busiest day is the start of the 24 hours
 * (as `days` has it) with the most work; null when nobody worked.
 */
export function recapOf(
  timeline: Timeline,
  brand: { name: string; logoUrl: string | null },
  streamer: boolean,
): WorldRecap {
  const week = weekRecap(timeline);
  let busiestDay: number | null = null;
  let most = 0;
  // A tie goes to the earliest day.
  for (const day of week.days) {
    if (day.workMs > most) {
      most = day.workMs;
      busiestDay = day.from;
    }
  }
  return {
    name: brand.name,
    logo: brand.logoUrl,
    from: timeline.from,
    to: timeline.to,
    workMs: week.workMs,
    turns: week.prompts,
    edits: week.edits,
    commands: week.commands,
    costUsd: week.costUsd,
    busiestDay,
    busiestTeam: streamer ? null : week.busiestTeam,
    days: week.days,
    streamer,
  };
}

/**
 * The week's figures as lines, as This week shows them, in the words `say` gives. Streamer mode
 * leaves the busiest team out.
 */
export function recapLines(
  week: WeekRecap,
  streamer: boolean,
  say: (text: string) => string,
): string[] {
  const lines = [
    [say("At work"), say(durationText(week.workMs))],
    [say("Turns"), String(week.prompts)],
    [say("Edits"), String(week.edits)],
    [say("Commands"), String(week.commands)],
    [say("Cost"), week.costUsd === null ? say("Not reported") : `$${week.costUsd.toFixed(2)}`],
  ];
  if (!streamer) lines.push([say("Busiest team"), week.busiestTeam ?? say("None")]);
  return lines.map(([label, value]) => `${label}: ${value}`);
}

/**
 * Calls by kind, most first: `read`, `edit`, `command`, `web`, `subagent`, and each MCP server and
 * skill as `mcp:<server>` and `skill:<name>`. They count what the 5-second reads saw, as the
 * edits and commands do, and say nothing of cost. A skill with no name kept is `skill`. With
 * `named` false the names are not shown: every server is `mcp:a server`, every skill
 * `skill:a skill`.
 */
export function callCounts(timeline: Timeline, named: boolean): { kind: string; count: number }[] {
  const counts = new Map<string, number>();
  const bump = (kind: string, by: number) => {
    const hidden = kind.startsWith("mcp:") ? "mcp:a server" : "skill:a skill";
    const key = named || !kind.includes(":") ? kind : hidden;
    counts.set(key, (counts.get(key) ?? 0) + by);
  };
  for (const lane of timeline.lanes) {
    if (lane.calls !== undefined) {
      for (const [kind, count] of Object.entries(lane.calls)) bump(kind, count);
      continue;
    }
    for (const step of lane.steps) {
      const kind = callKind(step.kind, step.n);
      if (kind !== null) bump(kind, 1);
    }
  }
  return [...counts]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
}

/** The key a call is counted under, or null for a kind that is not counted. */
export function callKind(kind: ActivityKind, n: string | undefined): string | null {
  if (n !== undefined) return n;
  if (isEdit(kind)) return "edit";
  if (isCommand(kind)) return "command";
  return ["read", "web", "skill", "subagent"].includes(kind) ? kind : null;
}

/**
 * The lanes gathered under one agent, provider or team, in the lanes' order. An agent is told by
 * its id: two agents may share a name.
 */
export function groupLanes(
  timeline: Timeline,
  by: "agent" | "provider" | "team",
): { key: string; lanes: TimelineLane[] }[] {
  const groups = new Map<string, TimelineLane[]>();
  for (const lane of timeline.lanes) {
    const key = { agent: lane.id, provider: lane.provider, team: lane.team }[by];
    groups.set(key, [...(groups.get(key) ?? []), lane]);
  }
  return [...groups].map(([key, lanes]) => ({ key, lanes }));
}
