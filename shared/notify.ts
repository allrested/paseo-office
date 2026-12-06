import type { Alert, AlertKind } from "./alerts.js";
import type { Incident } from "./contracts.js";
import { PLAN_OUT_PCT } from "./plan-usage.js";
import type { NotifyLevel } from "./settings.js";
import { formatTokens } from "./tokens.js";

/** What the office sends to the owner's webhook when it raises something that needs a look. */
export interface Notice {
  /** Who sent it, for a receiver that takes messages from several places. */
  source: "paseo-office";
  /** One line a chat can show as it is. */
  text: string;
  kind: AlertKind | "incident" | "plan" | "host" | "cold" | "waiting" | "test";
  severity: "warning" | "danger";
  title: string;
  detail: string;
  /** The agent it is about, by the name the office shows; absent when it is about none. */
  agent?: string;
  /** Where to read more: an incident's page in its tracker. */
  url?: string;
  /** Epoch ms it was noticed. */
  at: number;
}

/** A loop burns a plan until someone stops it; the others wait for a look. */
const DANGER: ReadonlySet<Notice["kind"]> = new Set(["loop", "incident"]);

function build(
  fields: Omit<Notice, "source" | "text" | "severity">,
  office: string,
  severity: Notice["severity"] = DANGER.has(fields.kind) ? "danger" : "warning",
): Notice {
  const { title, detail, url } = fields;
  const text = [`${office}: ${title}`, detail, url].filter((part) => part).join("\n");
  return { source: "paseo-office", text, severity, ...fields };
}

/** An alert as it was raised: its title and detail already follow streamer mode. */
export function alertNotice(alert: Alert, agent: string | null, office: string): Notice {
  const { kind, title, detail, at } = alert;
  return build({ kind, title, detail, at, ...(agent === null ? {} : { agent }) }, office);
}

export function incidentNotice(incident: Incident, office: string): Notice {
  const { key, title, url, foundAt } = incident;
  return build(
    { kind: "incident", title: `Incident ${key}`, detail: title, url, at: foundAt },
    office,
  );
}

/** A provider's closest limit has reached 80%, 95% or 100%: the last is danger, as a loop is. */
export function planNotice(
  provider: string,
  limit: string,
  usedPct: number,
  at: number,
  office: string,
): Notice {
  const out = usedPct >= PLAN_OUT_PCT;
  const title = out
    ? `${provider} is out of its ${limit} limit`
    : `${provider} is at ${Math.floor(usedPct)}% of its ${limit} limit`;
  return build({ kind: "plan", title, detail: "", at }, office, out ? "danger" : "warning");
}

/** The host's memory is at the Host card's danger threshold. */
export function hostNotice(percent: number, at: number, office: string): Notice {
  const detail = `${percent}% of memory is in use`;
  return build({ kind: "host", title: "The host is low on memory", detail, at }, office, "danger");
}

/** A session that waits for an answer, in the last minutes its prompt cache is taken to be warm. */
export interface ColdSoon {
  /** The session, by the name the office shows. */
  agent: string;
  /** How long the cache has left, in ms. */
  left: number;
  /** What its context holds, which a message sent once it is cold reads again; 0 when unknown. */
  tokens: number;
}

/** An answer now is cheaper than one in a few minutes: a warning, as nothing is broken. */
export function coldNotice(soon: ColdSoon, at: number, office: string): Notice {
  const minutes = Math.max(1, Math.ceil(soon.left / 60_000));
  const again = soon.tokens > 0 ? `about ${formatTokens(soon.tokens)} tokens` : "its whole context";
  const detail = `It waits for your answer. Answered now it goes on cheaply; once its prompt cache is cold, the next message re-reads ${again} (estimated).`;
  const title = `${soon.agent} goes cold in about ${minutes} min`;
  return build({ kind: "cold", title, detail, agent: soon.agent, at }, office);
}

/** A session whose request nobody has answered for a while. */
export interface Waiting {
  /** The session, by the name the office shows. */
  agent: string;
  /** What it asks, as its request's card says it; with streamer mode on, the request's title alone. */
  asks: string;
}

/** Nothing is broken, and nothing goes on until someone answers: a warning. */
export function waitingNotice(waiting: Waiting, at: number, office: string): Notice {
  const title = `${waiting.agent} waits for your answer`;
  return build({ kind: "waiting", title, detail: waiting.asks, agent: waiting.agent, at }, office);
}

export function testNotice(
  at: number,
  office: string,
  detail = "The office can reach this address.",
): Notice {
  return build({ kind: "test", title: "Test message", detail, at }, office);
}

/** Whether the owner asked to be told of this: `danger` leaves the warnings out. */
export function wanted(notice: Notice, level: NotifyLevel): boolean {
  return notice.severity === "danger" || level === "warning";
}
