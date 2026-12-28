import { z } from "zod";

/** A limit of a provider's plan: the 5 hours, the week. `usedPct` is 0 to 100. */
export const PlanWindowSchema = z.object({
  id: z.string(),
  label: z.string(),
  usedPct: z.number(),
  /** Epoch ms of the reset; null when the provider does not say. */
  resetsAt: z.number().nullable(),
});
export type PlanWindow = z.output<typeof PlanWindowSchema>;

/** A provider whose plan Paseo can read, with the limits it reports. */
export const PlanUsageSchema = z.object({
  provider: z.string(),
  name: z.string(),
  plan: z.string().nullable(),
  windows: z.array(PlanWindowSchema),
});
export type PlanUsage = z.output<typeof PlanUsageSchema>;

/** From this much used, a limit is close; from this much, nearly gone. As upstream warns. */
export const PLAN_WARN_PCT = 80;
export const PLAN_DANGER_PCT = 95;
/** A limit counts as used up a hair under 100: the readings stop there. */
export const PLAN_OUT_PCT = 99.5;

export type PlanTone = "ok" | "warning" | "danger";

export function planTone(usedPct: number): PlanTone {
  if (usedPct >= PLAN_DANGER_PCT) return "danger";
  return usedPct >= PLAN_WARN_PCT ? "warning" : "ok";
}

/** A window and the provider it is of. */
export interface ClosestLimit {
  provider: PlanUsage;
  window: PlanWindow;
}

/** The limit closest to used up, of every provider; null when none is read. */
export function closestLimit(usage: readonly PlanUsage[]): ClosestLimit | null {
  let closest: ClosestLimit | null = null;
  for (const provider of usage) {
    for (const window of provider.windows) {
      if (closest === null || window.usedPct > closest.window.usedPct) {
        closest = { provider, window };
      }
    }
  }
  return closest;
}

// Paseo names a plan "Claude (account)": the account is a name or an email the owner signed in with.
const ACCOUNT = /\s*\((.*)\)$/s;

/** A plan's name without its account. */
export function shortProviderName(name: string): string {
  return name.replace(ACCOUNT, "");
}

/** The account switcher's usage source, the one whose limit names can carry an account. */
const SWITCHER = "account-switcher";
/** What follows " · " in a switcher limit's label and names a quota, not an account. */
const QUOTA_PARTS = new Set(["primary", "secondary", "monthly credits"]);

/**
 * The switcher names a gateway dashboard's limits "rule · owner", the owner an email or a name,
 * and the id is made from that label. Its other labels with " · " are a model's window, whose id
 * carries the period after ":", or end in a quota's name. So any other last part is taken for an
 * owner and becomes its number among the limits of the same rule, in the label and the id. A rule
 * the owner of the gateway named with " · " loses its last part too: hiding one too many is safe.
 */
function withoutOwners(windows: readonly PlanWindow[]): PlanWindow[] {
  const seen = new Map<string, number>();
  return windows.map((window) => {
    const cut = window.label.lastIndexOf(" · ");
    // Paseo numbers a repeated id "id:2"; that ":" is not a period's.
    const periodNamed = window.id.replace(/:\d+$/, "").includes(":");
    if (cut < 0 || periodNamed || QUOTA_PARTS.has(window.label.slice(cut + 3))) return window;
    const rule = window.label.slice(0, cut);
    const number = (seen.get(rule) ?? 0) + 1;
    seen.set(rule, number);
    const slug = rule.toLowerCase().replace(/[^a-z0-9._]+/g, "-");
    const id = `${slug.replace(/^-+|-+$/g, "") || "limit"}-${number}`;
    return { ...window, id, label: `${rule} · ${number}` };
  });
}

/** The plans with no account in them, for Streamer mode. */
export function withoutAccounts(usage: readonly PlanUsage[]): PlanUsage[] {
  return usage.map((one) => ({
    ...one,
    name: shortProviderName(one.name),
    plan: one.plan?.includes("@") ? null : one.plan,
    windows: one.provider === SWITCHER ? withoutOwners(one.windows) : one.windows,
  }));
}

/**
 * Sources whose id is not the id of the agent provider they pay for. The account switcher holds
 * the sign-ins of both CLIs, and Paseo's list does not say which one an account is of.
 */
const PAYS_FOR = new Map<string, readonly string[]>([
  ["account-switcher", ["claude", "codex"]],
  ["opencode-go", ["opencode"]],
]);

/** The agents' providers whose work a plan of this id pays for, profiles such as "claude-work" too. */
function paysFor(planId: string, provider: string): boolean {
  const ids = [planId, ...(PAYS_FOR.get(planId) ?? [])];
  return ids.some((id) => provider === id || provider.startsWith(`${id}-`));
}

const mostUsed = (one: PlanUsage) => Math.max(0, ...one.windows.map((window) => window.usedPct));

/** A plan the toolbar speaks of; `accountsOut` when some accounts of its source are out, not all. */
export interface PlanInUse extends PlanUsage {
  accountsOut?: { out: number; of: number };
}

/** The accounts of each source, by the source's id. Paseo lists a source once for each account. */
export function bySource(usage: readonly PlanUsage[]): Map<string, PlanUsage[]> {
  const sources = new Map<string, PlanUsage[]>();
  for (const one of usage) {
    const accounts = sources.get(one.provider);
    if (accounts === undefined) sources.set(one.provider, [one]);
    else accounts.push(one);
  }
  return sources;
}

/**
 * The plans the toolbar speaks of: those a provider in use here draws on. Of several accounts
 * under one source the office cannot tell which an agent runs on, so the one with the most room
 * stands for them, with the count of those that are out.
 */
export function plansInUse(usage: readonly PlanUsage[], inUse: readonly string[]): PlanInUse[] {
  const pill: PlanInUse[] = [];
  for (const [source, accounts] of bySource(usage)) {
    if (!inUse.some((provider) => paysFor(source, provider))) continue;
    const roomiest = accounts.reduce((best, one) => (mostUsed(one) < mostUsed(best) ? one : best));
    const out = accounts.filter((one) => mostUsed(one) >= PLAN_OUT_PCT).length;
    const some = out > 0 && out < accounts.length;
    pill.push(some ? { ...roomiest, accountsOut: { out, of: accounts.length } } : roomiest);
  }
  return pill;
}

/** When a limit resets, from now: "resets in 2 h 10 min"; empty when the provider does not say. */
export function resetText(resetsAt: number | null, now: number): string {
  if (resetsAt === null) return "";
  const minutes = Math.ceil((resetsAt - now) / 60_000);
  if (minutes <= 0) return "resets now";
  if (minutes < 60) return `resets in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `resets in ${hours} h ${minutes % 60} min`;
  return `resets in ${Math.floor(hours / 24)} d ${hours % 24} h`;
}

/** A window's use as read, and when. */
export interface PlanReading {
  usedPct: number;
  /** Epoch ms of the reading. */
  readAt: number;
}

/** Two readings of one window must be this far apart to say a rate. */
export const PACE_MIN_MS = 5 * 60_000;

/**
 * When a window reaches 100% at the rate between two readings of it, as epoch ms; null when that
 * is not before its reset (`later.resetsAt`, which must be known), when the readings are under 5
 * minutes apart or the use did not rise, and when the window is already out: the pill says that.
 */
export function planPace(
  earlier: PlanReading,
  later: PlanReading & { resetsAt: number | null },
): number | null {
  const span = later.readAt - earlier.readAt;
  const rose = later.usedPct - earlier.usedPct;
  if (span < PACE_MIN_MS || rose <= 0 || later.resetsAt === null) return null;
  if (later.usedPct >= PLAN_OUT_PCT) return null;
  const outAt = later.readAt + ((100 - later.usedPct) / rose) * span;
  return outAt < later.resetsAt ? outAt : null;
}

/** A window's earlier reading, and the pace the last two that were far enough apart gave. */
export type PaceTrack = ReadonlyMap<string, { earlier: PlanReading; pace: number | null }>;

const paceKey = (provider: PlanUsage, window: PlanWindow) =>
  `${provider.provider}\u0000${window.id}`;

/**
 * The track after a reading of every window. A window's earlier reading is replaced only by a
 * reading at least 5 minutes after it, which is when its pace is worked out again: the polls come
 * every two minutes, and a rate over so short a span would jump about. Windows no longer read are dropped.
 */
export function nextPace(track: PaceTrack, usage: readonly PlanUsage[], now: number): PaceTrack {
  const next = new Map<string, { earlier: PlanReading; pace: number | null }>();
  for (const provider of usage) {
    for (const window of provider.windows) {
      const key = paceKey(provider, window);
      const reading = { usedPct: window.usedPct, readAt: now };
      const before = track.get(key);
      if (before === undefined) {
        next.set(key, { earlier: reading, pace: null });
      } else if (now - before.earlier.readAt >= PACE_MIN_MS) {
        next.set(key, {
          earlier: reading,
          pace: planPace(before.earlier, { ...reading, resetsAt: window.resetsAt }),
        });
      } else {
        next.set(key, before);
      }
    }
  }
  return next;
}

/** A window running out at its pace: when, and whose it is. */
export interface PaceOut {
  at: number;
  /** The provider's display name and the window's label, as the pill writes them. */
  provider: string;
  window: string;
}

/** The soonest window of these providers to run out at its pace; null when none does. */
export function soonestPace(track: PaceTrack, usage: readonly PlanUsage[]): PaceOut | null {
  let soonest: PaceOut | null = null;
  for (const provider of usage) {
    for (const window of provider.windows) {
      const at = track.get(paceKey(provider, window))?.pace ?? null;
      if (at !== null && (soonest === null || at < soonest.at)) {
        soonest = { at, provider: provider.name, window: window.label };
      }
    }
  }
  return soonest;
}

/**
 * An instant as "Thu 14:00": the weekday and the 24-hour time in the device's locale and zone.
 * With `now`, an instant on that same day is its time alone, "14:00".
 */
export function paceText(at: number, now?: number): string {
  const when = new Date(at);
  const time = when.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  if (now !== undefined && when.toDateString() === new Date(now).toDateString()) return time;
  return `${when.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
}

/**
 * "Codex week: out by Thu 14:00": the window that runs out at its pace, and when. After a limit
 * of the same provider it leaves the provider out, and for that limit's own window it is the time
 * alone ("out by 14:00"): the toolbar has room for a name once.
 */
function paceNote(out: PaceOut, now: number, after: ClosestLimit | null): string {
  const when = `out by ${paceText(out.at, now)}`;
  if (after === null || after.provider.name !== out.provider) {
    return `${shortProviderName(out.provider)} ${out.window}: ${when}`;
  }
  return after.window.label === out.window ? when : `${out.window}: ${when}`;
}

/**
 * The closest limit in a few words, for the toolbar; null while every limit is under the warning.
 * A source with some accounts out is said as their count, unless another plan is nearly gone.
 * `pace` is the soonest window that runs out at its pace, when there is one: it follows the note
 * after " · ", or is the note alone, in the warning tone, when no limit is near yet. `now` is the
 * reading's instant, for a time later the same day. The text leaves the account out, so it is
 * not cut in the middle of one; `account` is it, for the button's full name.
 */
export function planNote(
  usage: readonly PlanInUse[],
  pace: PaceOut | null = null,
  now: number = Date.now(),
): { text: string; tone: "warning" | "danger"; account?: string } | null {
  const closest = closestLimit(usage.filter((one) => one.accountsOut === undefined));
  const partial = usage.find((one) => one.accountsOut !== undefined);
  if (partial?.accountsOut && (closest?.window.usedPct ?? 0) < PLAN_DANGER_PCT) {
    const { out, of } = partial.accountsOut;
    return { text: `${shortProviderName(partial.name)}: ${out} of ${of} out`, tone: "warning" };
  }
  if (closest === null || closest.window.usedPct < PLAN_WARN_PCT) {
    return pace === null ? null : { text: paceNote(pace, now, null), tone: "warning" };
  }
  const { provider, window } = closest;
  const name = shortProviderName(provider.name);
  const account = ACCOUNT.exec(provider.name)?.[1];
  const used =
    window.usedPct >= PLAN_OUT_PCT ? `Out of ${name}` : `${name} ${Math.floor(window.usedPct)}%`;
  const text = pace === null ? used : `${used} · ${paceNote(pace, now, closest)}`;
  const tone = window.usedPct >= PLAN_DANGER_PCT ? "danger" : "warning";
  return { text, tone, ...(account === undefined ? {} : { account }) };
}

/**
 * The providers with a limit used up, by id, with the name the floor shows for each. A source with
 * several accounts is out only when every one of them is.
 */
export function providersOut(usage: readonly PlanUsage[], now: number): Map<string, string> {
  const full = (one: PlanUsage) =>
    one.windows.some(
      (window) =>
        window.usedPct >= PLAN_OUT_PCT && (window.resetsAt === null || window.resetsAt > now),
    );
  const out = new Map<string, string>();
  for (const [source, accounts] of bySource(usage)) {
    if (accounts.every(full)) out.set(source, accounts[accounts.length - 1].name);
  }
  return out;
}
