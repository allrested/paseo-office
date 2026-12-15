import { basename, dirname, isAbsolute, relative, sep } from "node:path";
import {
  HELPER_DISALLOWED_TOOLS,
  HELPER_DRAFT_MAX,
  HELPER_ENV,
  HELPER_FOLLOW_UP_MAX,
  HELPER_SENSITIVE_RULE_KIND,
  HELPER_LABEL,
  HELPER_SOURCES_MAX,
  HELPER_SOURCE_LABEL_MAX,
  HELPER_PROPOSAL_MAX,
  HELPER_TITLE_PREFIX,
  cleanedText,
  helperCapable,
  helperFirstMessage,
  helperFollowUp,
  helperTitle,
  leadingOf,
  neutraliseAt,
  readAnswer,
  restoreMentions,
  type HelperLanguage,
  type HelperLeading,
} from "../shared/helper-text.js";
import {
  acceptedHelperProviders,
  checkHelperProvider,
  type HelperProviderCheck,
  forbiddenFlags,
  helperOptions,
  helperHomeRules,
  commandNamesLauncher,
  type HelperOptions,
  type OwnerOptions,
} from "./helper-provider.js";
import type {
  HelperCode,
  HelperEvent,
  HelperOff,
  HelperResult,
  HelperSource,
  HelperState,
  HelperView,
} from "../shared/contracts.js";
import { errorMessage } from "./errors.js";
import { helperLauncherPath, type LauncherInspection } from "./helper-launcher.js";
import type { Clock } from "./timers.js";
import { readOnlyMode } from "./writer-mode.js";

/** Helpers that may be in a turn at once, and the starts and follow-ups allowed in an hour. */
export const HELPER_AT_ONCE = 3;
export const HELPER_PER_HOUR = 20;
const HOUR_MS = 3_600_000;
/**
 * A visible agent is never killed for being slow: only the owner's Cancel stops it. A place that
 * nothing freed in this long (no end seen) is dropped from the count so it cannot block the rest.
 */
export const HELPER_SLOT_MAX_MS = 2 * HOUR_MS;
/** How often a helper in a turn is read. A turn's end also reads it at once (`turnEnded`). */
export const HELPER_POLL_MS = 2_000;
/** Polls in a row that may fail before the helper is called failed. */
const POLL_FAILURES_MAX = 10;
/** A helper that ended and whose agent is archived is forgotten this long after it ended. */
const KEEP_ENDED_MS = 30 * 60_000;
/** After a failed archive: wait, try again, wait longer, try a last time. */
const ARCHIVE_RETRY_MS = [2_000, 4_000];

// Fixed texts: nothing a provider or the helper says reaches the client in a refusal. Each has its
// words in the three languages.
export const HELPER_PROBLEMS = {
  empty: "There is nothing to help with.",
  notCapable: "The prompt helper cannot run on this provider.",
  busy: "Prompt helpers are already at work. Wait for one to finish or cancel it.",
  tooMany: "The hourly limit of prompt helper requests is used up. Try again later.",
  noWorkspace: "The workspace for this task could not be found.",
  unavailable: "The provider or model for the prompt helper is not available on this host.",
  toolsNotRemoved:
    "The prompt helper was not started: its tool limits could not be confirmed on the agent.",
  unsafeProfile:
    "The prompt helper was not started: this provider has a command of its own, or extra arguments such as a settings file or a permission mode, that could undo its limits.",
  startFailed: "The prompt helper could not be started.",
  usedForbidden: "The prompt helper used a tool it should not have, so it was stopped and closed.",
  leftReadOnly: "The prompt helper left its read-only mode, so it was stopped and closed.",
  failed: "The prompt helper stopped with an error.",
  gone: "The prompt helper's session is gone.",
  cancelled: "The prompt helper was stopped.",
  unknown: "That prompt helper is not known. It may have been closed.",
  notReady: "The prompt helper cannot take that request now.",
  followUpFailed: "The request could not be sent to the prompt helper.",
} as const;
/** The refusal that names the `extraArgs` flag the helper would not run under. */
export const unsafeFlagProblem = (flag: string): string =>
  `The prompt helper was not started: this provider's extra argument "${flag.replace(/[^a-z0-9_-]/g, "").slice(0, 40)}" could undo its limits.`;

export const HELPER_PROBLEM_TEXTS: readonly string[] = Object.values(HELPER_PROBLEMS);

/** Fixed notes a helper's view can carry. Each has its words in the three languages. */
export const HELPER_NOTES = {
  fellBack: "The provider chosen for the prompt helper cannot run it, so the task's own was used.",
} as const;
export const HELPER_NOTE_TEXTS: readonly string[] = Object.values(HELPER_NOTES);

/** What a helper's turn carries so the office knows the turn is its own message's. */
export const turnMarker = (helperId: string, turn: number): string =>
  `office-helper turn ${helperId}#${turn}`;

/** What the daemon lists of a provider. */
export interface HelperProviderEntry {
  provider: string;
  label?: string | null;
  enabled?: boolean;
  status?: string;
  models?: readonly {
    id: string;
    label?: string | null;
    isDefault?: boolean;
    isSelectable?: boolean;
  }[];
  modes?: readonly { id: string; label?: string | null }[] | null;
  defaultModeId?: string | null;
}

export interface HelperTarget {
  workspaceId: string;
  folder: string;
}

/**
 * What the daemon says of an agent. `disallowed`, `extraArgs` and `rules` are its effective
 * options' `disallowedTools`, `extraArgs` and `settings.permissions[kind]` (see
 * `HELPER_SENSITIVE_RULE_KIND`): null where it shows none.
 */
export interface HelperSnapshot {
  status: string;
  archived: boolean;
  /** The first permission request waiting: its tool, what the daemon says it asks, its input. */
  pending: { tool: string; detail: unknown; input?: unknown } | null;
  modeId: string | null;
  provider: string;
  disallowed: readonly string[] | null;
  extraArgs: Readonly<Record<string, unknown>> | null;
  rules: readonly string[] | null;
}

/** An item of an agent's timeline, as far as the helper reads it. */
export interface HelperTimelineItem {
  type: string;
  text?: unknown;
  name?: unknown;
  status?: unknown;
  detail?: unknown;
  /** What a failed call came back with. */
  error?: unknown;
}

export interface HelperPorts {
  /** The settings now: empty strings for none. */
  settings(): { provider: string; model: string };
  /**
   * The workspace a task is in, by id or by the folder of a workspace the host already has; null
   * when neither is found. A folder that is no workspace's is never opened as one.
   */
  target(input: { workspaceId?: string; folder?: string }): Promise<HelperTarget | null>;
  /** The provider as the host lists it for that folder; null when it has none by that id. */
  provider(provider: string, folder: string): Promise<HelperProviderEntry | null>;
  /** The host's provider config (`providers` of `config.get()`); throws when it cannot be read. */
  providerConfig(): Promise<Record<string, unknown> | undefined>;
  /**
   * Inspects the account switcher's launcher now. Called only where a provider's command names it,
   * at every check, and never cached: the switcher rewrites the file at each of its starts.
   */
  launcher(): Promise<LauncherInspection>;
  /** The Paseo home the office runs under. */
  home(): string;
  /** Whether names may be sent: the host's Streamer mode is off. */
  named(): boolean;
  /** The agents that carry the helper's label and are not archived. */
  orphans(): Promise<string[]>;
  /**
   * Creates a visible agent with no prompt, in the target's workspace, in the mode and with the
   * options named, and answers its id. The prompt follows with `send`, once the agent is checked.
   */
  create(input: {
    target: HelperTarget;
    /** `provider/model`. */
    provider: string;
    modeId: string;
    options: HelperOptions;
    /** Environment overrides for the agent's process. */
    env: Record<string, string>;
    title: string;
    labels: Record<string, string>;
  }): Promise<string>;
  /** Null for an agent the daemon does not know. */
  snapshot(agentId: string): Promise<HelperSnapshot | null>;
  send(agentId: string, text: string): Promise<void>;
  /**
   * The newest turn's items, oldest first, and its id (null where the host gives none); throws
   * when it cannot be read.
   */
  turn(agentId: string): Promise<{ turnId: string | null; items: HelperTimelineItem[] }>;
  /** Stops the running turn where the host can; rejects where it cannot. */
  stop(agentId: string): Promise<void>;
  archive(agentId: string): Promise<void>;
  clock: Clock;
  log?(message: string): void;
}

type Reserved =
  | { ok: true; slot: HelperSlot }
  | { ok: false; code: "busy" | "tooMany"; problem: string };

interface HelperSlot {
  /** The turn ended: the place at once is free; the hour still counts it. */
  release(): void;
  /** Nothing was started: the place and its part of the hour are given back. */
  fail(): void;
}

interface Place {
  at: number;
  held: boolean;
}

/**
 * Counts the starts and follow-ups of an hour and the turns at work, in memory: a restart forgets
 * them, as the branch ledger does. A place is reserved before the agent is started, so two calls
 * at once cannot both take the last one.
 */
function createLedger(now: () => number) {
  let places: Place[] = [];
  return {
    reserve(): Reserved {
      const at = now();
      places = places.filter((place) => place.at > at - HOUR_MS);
      for (const place of places) {
        if (place.held && place.at <= at - HELPER_SLOT_MAX_MS) place.held = false;
      }
      if (places.filter((place) => place.held).length >= HELPER_AT_ONCE) {
        return { ok: false, code: "busy", problem: HELPER_PROBLEMS.busy };
      }
      if (places.length >= HELPER_PER_HOUR) {
        return { ok: false, code: "tooMany", problem: HELPER_PROBLEMS.tooMany };
      }
      const place: Place = { at, held: true };
      places.push(place);
      return {
        ok: true,
        slot: {
          release() {
            place.held = false;
          },
          fail() {
            places = places.filter((entry) => entry !== place);
          },
        },
      };
    },
  };
}

const MODEL_RULE = /haiku/i;

/**
 * The model the helper runs on. The one the settings name, while the provider still offers it.
 * Otherwise the smallest the provider lists, by a rule that does not rot with model ids: the
 * first listed model whose id or label names Haiku; with none, the provider's default model, else
 * its first. A model that cannot be selected is never taken.
 */
export function chooseHelperModel(
  entry: HelperProviderEntry,
  wanted: string,
  log: (message: string) => void = () => undefined,
): string {
  const offered = (entry.models ?? []).filter((model) => model.isSelectable !== false);
  const asked = wanted.trim();
  if (asked !== "") {
    if (offered.some((model) => model.id === asked)) return asked;
    log(
      `[office] model ${asked} is no longer offered by ${entry.label ?? entry.provider}: the prompt helper takes its own choice`,
    );
  }
  const small = offered.find(
    (model) => MODEL_RULE.test(model.id) || MODEL_RULE.test(model.label ?? ""),
  );
  const model = small ?? offered.find((candidate) => candidate.isDefault) ?? offered[0];
  if (model === undefined) {
    throw new Error(`The provider ${entry.label ?? entry.provider} offers no model`);
  }
  return model.id;
}

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** A label from outside: control characters out, cut to the limit (`max` characters at most). */
function label(text: string, max = HELPER_SOURCE_LABEL_MAX): string {
  const clean = cleanedText(text).replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** A path as the owner knows it: inside the workspace, relative to it; outside, its last two parts. */
function pathLabel(filePath: string, folder: string): string {
  if (isAbsolute(filePath)) {
    const inside = relative(folder, filePath);
    if (inside !== "" && !inside.startsWith("..") && !isAbsolute(inside)) {
      return inside.split(sep).join("/");
    }
    return `…/${basename(dirname(filePath))}/${basename(filePath)}`;
  }
  return filePath;
}

/** A page as host and path: no user, no query, no fragment; and whether it had a query. */
function pageLabel(url: string): { label: string; query: boolean } | null {
  try {
    const page = new URL(url);
    const path = page.pathname === "/" ? "" : page.pathname;
    return { label: `${page.host}${path}`, query: page.search.length > 1 };
  } catch {
    return null;
  }
}

/** Above this many characters a search's query is not a label. */
const SEARCH_LABEL_MAX = 80;

function sourceOf(item: HelperTimelineItem, folder: string): HelperSource | null {
  if (item.type !== "tool_call" || item.status !== "completed") return null;
  const { name, detail } = item;
  if (typeof name === "string" && name.startsWith("mcp__")) {
    const parts = name.split("__");
    const server = parts[1] ?? "";
    const tool = parts.slice(2).join("__");
    return server === "" || tool === ""
      ? null
      : { kind: "mcp", label: label(`${server}: ${tool}`) };
  }
  const type = field(detail, "type");
  if (type === "read") {
    const filePath = field(detail, "filePath");
    return typeof filePath === "string" && filePath !== ""
      ? { kind: "file", label: label(pathLabel(filePath, folder)) }
      : null;
  }
  if (type === "search") {
    const query = field(detail, "query");
    if (typeof query !== "string" || query.trim() === "") return null;
    const web = field(detail, "toolName") === "web_search";
    return {
      kind: web ? "web" : "search",
      label: label(query, web ? SEARCH_LABEL_MAX : undefined),
    };
  }
  if (type === "fetch") {
    const url = field(detail, "url");
    const page = typeof url === "string" ? pageLabel(url) : null;
    return page === null
      ? null
      : { kind: "web", label: label(page.label), ...(page.query ? { query: true } : {}) };
  }
  return null;
}

/** The tool and what it asks, as a person would read it: a path, a page or a query. */
function askedLabel(
  request: { tool: string; detail: unknown; input?: unknown },
  folder: string,
): { label: string; query: boolean } {
  const { detail } = request;
  const type = field(detail, "type");
  if (type === "read" || type === "edit" || type === "write") {
    const filePath = field(detail, "filePath");
    return {
      label: typeof filePath === "string" ? label(pathLabel(filePath, folder)) : "",
      query: false,
    };
  }
  if (type === "fetch") {
    const url = field(detail, "url");
    const page = typeof url === "string" ? pageLabel(url) : null;
    return { label: page === null ? "" : label(page.label), query: page?.query === true };
  }
  if (type === "search") {
    const query = field(detail, "query") ?? field(request.input, "pattern");
    const where = field(request.input, "path") ?? field(request.input, "glob");
    const text = typeof query === "string" ? query : "";
    const place =
      typeof where === "string" && where !== "" ? ` in ${pathLabel(where, folder)}` : "";
    return { label: label(`${text}${place}`, SEARCH_LABEL_MAX * 2), query: false };
  }
  return { label: "", query: false };
}

/** The CLI wraps some refusals in this tag. */
const TOOL_ERROR = /^<tool_use_error>([\s\S]*)<\/tool_use_error>$/;

/**
 * The shapes of the CLI's refusal of a read by a deny rule (Claude CLI 2.1.335): a plain Read, a
 * Grep or Glob whose `path` is the file, the same through a symbolic link or outside the allowed
 * paths (a parenthesis after "denied"), and a rule that names the tool.
 */
const DENIED_DIRECTORY = "File is in a directory that is denied by your permission settings.";
const DENIED_READ = /^Permission to read (.+?) has been denied(?: \([^]*\))?\.?$/;
const DENIED_BY_RULE = /^Permission to use (?:Read|Grep|Glob) has been denied by your rule /;

/** The most protected files the card names. */
const BLOCKED_MAX = 5;

/** What a failed call's error said, as plain text. */
function errorText(error: unknown): string {
  const raw = typeof error === "string" ? error : field(error, "content");
  const text = typeof raw === "string" ? raw.trim() : "";
  return TOOL_ERROR.exec(text)?.[1]?.trim() ?? text;
}

/**
 * The files the CLI refused to read because a deny rule names them, from the failed tool calls of
 * the timeline, never from what the model says. The label is the call's own path (a Read's
 * `filePath`); for a Grep or Glob, which carry none, the path in the CLI's refusal text; and "…"
 * where the refusal names none.
 */
export function blockedOf(items: readonly HelperTimelineItem[], folder: string): string[] {
  const seen = new Set<string>();
  for (const item of items) {
    if (item.type !== "tool_call" || item.status !== "failed") continue;
    const text = errorText(item.error);
    const named = DENIED_READ.exec(text)?.[1];
    const refused = named !== undefined || text === DENIED_DIRECTORY || DENIED_BY_RULE.test(text);
    if (!refused) continue;
    const own = field(item.detail, "filePath");
    const path = typeof own === "string" && own !== "" ? own : named;
    seen.add(path === undefined ? "…" : label(pathLabel(path, folder)));
    if (seen.size >= BLOCKED_MAX) break;
  }
  return [...seen];
}

const sourceKey = (source: HelperSource): string =>
  `${source.kind}\u0000${source.label}\u0000${source.query === true ? "q" : ""}`;

/**
 * What the helper read, from its tool calls only: for each finished read-type call a kind and a
 * short label, the first of a repeat. What the model says it read is never used.
 */
export function sourcesOf(items: readonly HelperTimelineItem[], folder: string): HelperSource[] {
  const seen = new Set<string>();
  const sources: HelperSource[] = [];
  for (const item of items) {
    const source = sourceOf(item, folder);
    if (source === null || source.label === "") continue;
    const key = sourceKey(source);
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push(source);
    if (sources.length >= HELPER_SOURCES_MAX) break;
  }
  return sources;
}

const FORBIDDEN_NAMES = new Set(HELPER_DISALLOWED_TOOLS.map((name) => name.toLowerCase()));
const FORBIDDEN_DETAILS = new Set(["shell", "edit", "write", "worktree_setup", "sub_agent"]);

/**
 * Whether the timeline holds a call of a tool the helper starts without: by name, or by what the
 * call did (a shell command, an edit, a write, a sub-agent). Any status counts: a removed tool
 * cannot be called at all.
 */
function usedForbidden(items: readonly HelperTimelineItem[]): boolean {
  return items.some((item) => {
    if (item.type !== "tool_call") return false;
    const name = typeof item.name === "string" ? item.name.toLowerCase() : "";
    if (FORBIDDEN_NAMES.has(name) || name === "mcp__paseo" || name.startsWith("mcp__paseo__")) {
      return true;
    }
    const kind = field(item.detail, "type");
    return typeof kind === "string" && FORBIDDEN_DETAILS.has(kind);
  });
}

/**
 * The texts the helper said at the end of its turn, newest last: each run of assistant messages
 * with nothing between them, and a plan written through a tool as one of its own.
 */
function answers(items: readonly HelperTimelineItem[]): string[] {
  const runs: string[] = [];
  let run: string[] | null = null;
  const close = () => {
    if (run !== null) runs.push(run.join(""));
    run = null;
  };
  for (const item of items) {
    if (item.type === "assistant_message" && typeof item.text === "string") {
      run ??= [];
      run.push(item.text);
      continue;
    }
    close();
    if (item.type === "tool_call" && field(item.detail, "type") === "plan") {
      const text = field(item.detail, "text");
      if (typeof text === "string") runs.push(text);
    }
  }
  close();
  return runs.filter((text) => text.trim() !== "");
}

const ACTIVE: ReadonlySet<HelperState> = new Set(["working", "needs_approval"]);
const ENDED: ReadonlySet<HelperState> = new Set(["failed", "cancelled", "refused", "closed"]);
const BUSY = new Set(["running", "initializing"]);

interface Run {
  id: string;
  /** `provider/model`. */
  provider: string;
  folder: string;
  language: HelperLanguage;
  /** The read-only mode the agent was confirmed in: any other mode seen later ends the helper. */
  mode: string;
  /** A fixed note, e.g. that the stored provider could not run it. */
  note: string | null;
  state: HelperState;
  turn: number;
  startedAt: number;
  endedAt: number | null;
  /** Everything the owner wrote, as they wrote it: the only words that get an `@` back. */
  said: string;
  proposal: string | null;
  attachments: string[];
  leading: HelperLeading | null;
  cut: boolean;
  notes: string | null;
  text: string | null;
  /** The sources of each turn, so a follow-up adds to them. */
  sources: HelperSource[][];
  /** The protected files refused in each turn. */
  blocked: string[][];
  pending: { tool: string; label: string; query?: true } | null;
  truncated: boolean;
  problem: string | null;
  /** The agent is archived (or gone): only then is the run forgotten. */
  archived: boolean;
  /** The turn whose first message carried this turn's marker. */
  ownTurn: string | null;
  slot: HelperSlot | null;
  /** The agent was seen in a turn, or a turn's end was heard of, since the last message was sent. */
  busySeen: boolean;
  /** The turn the last answer was read from: a new answer is of another turn. */
  answeredTurn: string | null;
  failures: number;
  checking: boolean;
  cancelPoll: (() => void) | null;
}

export interface Helper {
  start(input: {
    draft: string;
    workspaceId?: string;
    folder?: string;
    provider: string;
    language: HelperLanguage;
  }): Promise<HelperResult>;
  followUp(input: {
    helperId: string;
    text: string;
    language: HelperLanguage;
  }): Promise<HelperResult>;
  cancel(helperId: string): Promise<HelperResult>;
  close(
    helperId: string,
    action: "use" | "discard",
  ): Promise<{ ok: true; archived: boolean } | { ok: false; code: HelperCode; problem: string }>;
  views(): HelperView[];
  /** Sends every helper first, then each change; the returned function stops it. */
  subscribe(listener: (event: HelperEvent) => void): () => void;
  /** An agent's turn ended: a helper's answer is read now, not at the next poll. */
  turnEnded(agentId: string): void;
  isHelper(agentId: string): boolean;
  /**
   * The provider ids the host's config lets run a helper; none where the config cannot be read.
   * `reason` says why `claude` is not one of them, when that is known.
   */
  providers(): Promise<{ providers: string[]; reason?: HelperOff }>;
  /**
   * At the plugin's start: stops and archives the agents that carry the helper's label and are not
   * tracked, which a restart left behind with nobody to read their answer.
   */
  sweep(): Promise<void>;
  /** Stops reading. The helpers' agents are visible in Sessions and are left as they are. */
  dispose(): void;
}

/** A source with its name taken out: the kind, and whether a page had a query, remain. */
function unnamed(source: HelperSource): HelperSource {
  return source.query === true
    ? { kind: source.kind, label: "", query: true }
    : { kind: source.kind, label: "" };
}

/** The request waiting as the client may see it: no path or tool server's name where names are hidden. */
function shownPending(
  pending: { tool: string; label: string; query?: true } | null,
  named: boolean,
): { tool: string; label: string; query?: true } | null {
  if (pending === null || named) return pending;
  return { tool: pending.tool.startsWith("mcp__") ? "mcp" : pending.tool, label: "" };
}

/**
 * A refusal of `claude` as the settings are told it. `notClaude` cannot be the verdict for the id
 * `claude` itself, so it has no code on the wire.
 */
/** The start's answer where no provider could run the helper. */
function refusedProvider(chosen: {
  code: "notCapable" | "unsafeProfile";
  flag?: string;
}): Extract<HelperResult, { ok: false }> {
  if (chosen.code === "notCapable") return no("notCapable", HELPER_PROBLEMS.notCapable);
  return no(
    "unsafeProfile",
    chosen.flag === undefined ? HELPER_PROBLEMS.unsafeProfile : unsafeFlagProblem(chosen.flag),
  );
}

function offReason(verdict: Extract<HelperProviderCheck, { ok: false }>): HelperOff | undefined {
  if (verdict.reason === "flag") return { code: "flag", flag: verdict.flag };
  if (verdict.reason === "notClaude") return undefined;
  return { code: verdict.reason };
}

const no = (code: HelperCode, problem: string): Extract<HelperResult, { ok: false }> => ({
  ok: false,
  code,
  problem,
});

/**
 * The prompt helper: an ordinary visible agent the owner can watch, started in the provider's
 * read-only mode and without its shell and file-writing tools, whose answer is a proposed prompt.
 * What the office promises is only that: no shell and no file writer in the tool list, confirmed
 * from the agent's effective options before it is sent anything, and a stop if a call of one ever
 * shows in its timeline. The MCP tools the owner's rules allow still run, and a permission request
 * is the owner's to answer in the office's approval UI; nothing here answers one.
 */
export function createHelper(ports: HelperPorts): Helper {
  const log = (message: string) => ports.log?.(message);
  const ledger = createLedger(() => ports.clock.now());
  const runs = new Map<string, Run>();
  // Agents this process made, from the moment the host answered, and starts still in flight: a
  // sweep at start must not archive what it is about to track.
  const mine = new Set<string>();
  let creating = 0;
  const listeners = new Set<(event: HelperEvent) => void>();
  // What each listener last got of a helper, without the clock: a poll that changed nothing says nothing.
  const sentAs = new Map<string, string>();

  function viewOf(run: Run): HelperView {
    const named = ports.named();
    return {
      helperId: run.id,
      state: run.state,
      provider: run.provider,
      turn: run.turn,
      startedAt: run.startedAt,
      now: ports.clock.now(),
      proposal: run.proposal,
      cut: run.cut,
      // Where names are hidden the texts that quote what was read stay on the host.
      notes: named ? run.notes : null,
      text: named ? run.text : null,
      sources: dedupe(run.sources.flat()).map((source) => (named ? source : unnamed(source))),
      pending: shownPending(run.pending, named),
      attachments: named ? run.attachments : run.attachments.map(() => "…"),
      blocked: [...new Set(run.blocked.flat())]
        .slice(0, BLOCKED_MAX)
        .map((path) => (named ? path : "…")),
      leading: run.leading,
      truncated: run.truncated,
      note: run.note,
      problem: run.problem,
    };
  }
  function dedupe(sources: HelperSource[]): HelperSource[] {
    const seen = new Set<string>();
    return sources
      .filter((source) => {
        const key = sourceKey(source);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, HELPER_SOURCES_MAX);
  }
  function emit(run: Run): void {
    const view = viewOf(run);
    const { now: _now, ...rest } = view;
    const key = JSON.stringify(rest);
    if (sentAs.get(run.id) === key) return;
    sentAs.set(run.id, key);
    for (const listener of listeners) listener({ type: "helper", helper: view });
  }
  function prune(): void {
    const now = ports.clock.now();
    for (const [id, run] of runs) {
      // A helper whose agent is still alive (at rest, or not archived yet) is never forgotten.
      if (run.archived && run.endedAt !== null && run.endedAt + KEEP_ENDED_MS <= now) {
        runs.delete(id);
        sentAs.delete(id);
      }
    }
  }

  function stopPolling(run: Run): void {
    run.cancelPoll?.();
    run.cancelPoll = null;
  }
  function settle(run: Run, state: HelperState, problem: string | null = null): void {
    stopPolling(run);
    run.state = state;
    run.problem = problem;
    run.pending = null;
    run.slot?.release();
    run.slot = null;
    if (ENDED.has(state)) run.endedAt = ports.clock.now();
    emit(run);
  }

  /**
   * Archives, and on a failure tries again a little later; the first try's result is returned.
   * `done` is told when an archive went through, whichever try it was.
   */
  async function archiveWithRetry(
    agentId: string,
    done: () => void = () => undefined,
  ): Promise<boolean> {
    async function attempt(): Promise<boolean> {
      try {
        await ports.archive(agentId);
        done();
        return true;
      } catch (error) {
        log(`[office] prompt helper ${agentId} could not archive: ${errorMessage(error)}`);
        return false;
      }
    }
    const first = await attempt();
    if (first) return true;
    function retry(index: number): void {
      const wait = ARCHIVE_RETRY_MS[index];
      if (wait === undefined) {
        log(`[office] prompt helper ${agentId} was left in Sessions: it could not be archived`);
        return;
      }
      ports.clock.setTimeout(() => {
        void attempt().then((ok) => (ok ? undefined : retry(index + 1)));
      }, wait);
    }
    retry(0);
    return false;
  }
  const archiveRun = (run: Run): Promise<boolean> =>
    archiveWithRetry(run.id, () => {
      run.archived = true;
    });
  async function stopQuietly(agentId: string): Promise<void> {
    await ports.stop(agentId).catch((error: unknown) => {
      log(`[office] prompt helper ${agentId} could not be stopped: ${errorMessage(error)}`);
    });
  }

  function schedule(run: Run, wait = HELPER_POLL_MS): void {
    stopPolling(run);
    if (!ACTIVE.has(run.state)) return;
    run.cancelPoll = ports.clock.setTimeout(() => {
      run.cancelPoll = null;
      void check(run);
    }, wait);
  }

  /** Stops the agent, archives it and ends the run in `state` with a fixed text. */
  async function end(
    run: Run,
    state: "refused" | "failed",
    problem: string,
    why: string,
  ): Promise<void> {
    log(`[office] prompt helper ${run.id} ${why}: stopping it`);
    stopPolling(run);
    await stopQuietly(run.id);
    await archiveRun(run);
    if (state === "refused") {
      run.proposal = null;
      run.attachments = [];
      run.leading = null;
      run.truncated = false;
      run.notes = null;
      run.text = null;
    }
    settle(run, state, problem);
  }

  function answerOf(run: Run, items: readonly HelperTimelineItem[]): void {
    // The final answer only: what the helper said before a tool call is thinking aloud, and a
    // block in it may have been quoted from a page it read.
    const last = answers(items).at(-1);
    const answer = last === undefined ? null : readAnswer(last);
    if (answer?.proposal != null) {
      const restored = restoreMentions(answer.proposal, run.said);
      run.proposal = restored.text;
      run.attachments = restored.attachments;
      run.leading = leadingOf(restored.text);
      // The notes never go into a composer, but the owner's own words read as they wrote them.
      run.notes = answer.notes === null ? null : restoreMentions(answer.notes, run.said).text;
      run.cut = answer.cut === true;
      run.truncated = answer.truncated === true;
      run.text = null;
      settle(run, "proposal");
      return;
    }
    run.proposal = null;
    run.attachments = [];
    run.leading = null;
    run.truncated = false;
    run.notes = null;
    run.cut = false;
    run.text =
      last === undefined
        ? null
        : neutraliseAt(cleanedText(last).trim().slice(0, HELPER_PROPOSAL_MAX));
    settle(run, "no_proposal");
  }

  /** Whether the newest turn is the one this office's last message began. */
  function isOwnTurn(
    run: Run,
    turnId: string | null,
    items: readonly HelperTimelineItem[],
  ): boolean {
    if (turnId !== null && turnId === run.ownTurn) return true;
    const marker = turnMarker(run.id, run.turn);
    const own = items.some(
      (item) =>
        item.type === "user_message" && typeof item.text === "string" && item.text.includes(marker),
    );
    if (own && turnId !== null) run.ownTurn = turnId;
    return own;
  }

  /** Ends the run where the snapshot shows it gone, archived or out of its mode; true when it did. */
  async function endedBySnapshot(run: Run, snapshot: HelperSnapshot | null): Promise<boolean> {
    if (snapshot === null) {
      run.archived = true;
      settle(run, "failed", HELPER_PROBLEMS.gone);
    } else if (snapshot.archived) {
      run.archived = true;
      settle(run, "closed");
    } else if (snapshot.modeId !== run.mode) {
      // The mode is part of what makes the helper read-only; the CLI's flags can change it.
      await end(run, "refused", HELPER_PROBLEMS.leftReadOnly, "left its read-only mode");
    } else return false;
    return true;
  }

  /**
   * Whether the newest turn is the office's own and has ended with an answer to read. Text read
   * right after a follow-up is sent can still be the last turn's: only a turn the office has not
   * read an answer from is an answer. Where the host gives no turn id, only a turn seen at work
   * (or ended by the hook) is.
   */
  function answerReady(
    run: Run,
    status: string,
    turn: { turnId: string | null; items: readonly HelperTimelineItem[] },
    own: boolean,
  ): boolean {
    const fresh = turn.turnId === null || turn.turnId !== run.answeredTurn;
    return (
      own &&
      status === "idle" &&
      fresh &&
      (run.busySeen || (turn.turnId !== null && answers(turn.items).length > 0))
    );
  }

  async function check(run: Run): Promise<void> {
    if (run.checking || !ACTIVE.has(run.state)) return;
    run.checking = true;
    try {
      const snapshot = await ports.snapshot(run.id);
      if (!ACTIVE.has(run.state)) return;
      if (await endedBySnapshot(run, snapshot)) return;
      if (snapshot === null) return;
      const turn = await ports.turn(run.id);
      if (!ACTIVE.has(run.state)) return;
      run.failures = 0;
      if (usedForbidden(turn.items)) {
        await end(run, "refused", HELPER_PROBLEMS.usedForbidden, "used a tool it starts without");
        return;
      }
      if (snapshot.status === "error" || snapshot.status === "closed") {
        await end(run, "failed", HELPER_PROBLEMS.failed, `ended in ${snapshot.status}`);
        return;
      }
      if (BUSY.has(snapshot.status)) run.busySeen = true;
      // A turn the owner started by typing into the visible session is not an answer.
      const own = isOwnTurn(run, turn.turnId, turn.items);
      if (own) {
        run.sources[run.turn - 1] = sourcesOf(turn.items, run.folder);
        run.blocked[run.turn - 1] = blockedOf(turn.items, run.folder);
      }
      if (answerReady(run, snapshot.status, turn, own)) {
        run.answeredTurn = turn.turnId;
        answerOf(run, turn.items);
        return;
      }
      if (snapshot.pending === null) run.pending = null;
      else {
        const asked = askedLabel(snapshot.pending, run.folder);
        run.pending = {
          tool: snapshot.pending.tool,
          label: asked.label,
          ...(asked.query ? { query: true as const } : {}),
        };
      }
      run.state = run.pending === null ? "working" : "needs_approval";
      emit(run);
      schedule(run);
    } catch (error) {
      run.failures += 1;
      log(`[office] prompt helper ${run.id} could not be read: ${errorMessage(error)}`);
      if (run.failures >= POLL_FAILURES_MAX) {
        await end(run, "failed", HELPER_PROBLEMS.failed, "could not be read");
      } else schedule(run);
    } finally {
      run.checking = false;
    }
  }

  /**
   * What the agent shows of its own start, against what was asked: nothing is sent before it
   * matches. Every key of its `extraArgs` is looked at, not only ours, so it fails closed whatever
   * the provider config said: `tools` is the allow-list, and no other key may be an unsafe flag.
   */
  function confirmed(
    snapshot: HelperSnapshot | null,
    mode: string,
    options: HelperOptions,
  ): boolean {
    if (snapshot === null || snapshot.modeId !== mode || snapshot.extraArgs === null) return false;
    const { tools, ...others } = snapshot.extraArgs;
    const held = new Set(snapshot.disallowed ?? []);
    const ruled = new Set(snapshot.rules ?? []);
    return (
      tools === options.extraArgs.tools &&
      forbiddenFlags(others).length === 0 &&
      options.disallowedTools.every((name) => held.has(name)) &&
      (options.settings.permissions[HELPER_SENSITIVE_RULE_KIND] ?? []).every((rule) =>
        ruled.has(rule),
      )
    );
  }

  /**
   * The helper's options for an owner. The Paseo home holds the switcher's account credentials, so
   * there is no helper without its deny rule: null where the home cannot be written as one.
   */
  function optionsFor(owner: OwnerOptions): HelperOptions | null {
    const rules = helperHomeRules(ports.home());
    if (rules !== null) return helperOptions(owner, rules);
    log("[office] prompt helper not started: the Paseo home cannot be written as a deny rule");
    return null;
  }

  /**
   * The launcher's inspection, made only where a provider's command names it: with none, the
   * switcher's folder is never opened and the stand-in answer is never used.
   */
  async function inspectLauncher(
    providers: Record<string, unknown> | undefined,
  ): Promise<LauncherInspection> {
    const path = helperLauncherPath(ports.home());
    if (!commandNamesLauncher(providers, path)) return { trusted: false, reason: "missing", path };
    return ports.launcher();
  }

  /**
   * The provider the helper runs on: the settings' where the helper can run on it, else the task's,
   * with a note that the stored one could not. `refused` is set where a provider that could pass
   * by its id was turned down by the host's config.
   */
  async function chooseProvider(
    stored: string,
    task: string,
  ): Promise<
    | { ok: true; id: string; owner: OwnerOptions; fellBack: boolean }
    | { ok: false; code: "notCapable" | "unsafeProfile"; flag?: string }
  > {
    const providers = await ports.providerConfig();
    const launcher = await inspectLauncher(providers);
    let refused = false;
    let flag: string | undefined;
    const candidates = [...new Set([stored, task].filter((id) => id !== ""))];
    for (const id of candidates) {
      if (!helperCapable(id)) continue;
      const verdict = checkHelperProvider(id, providers, launcher);
      if (verdict.ok)
        return { ok: true, id, owner: verdict.owner, fellBack: id !== stored && stored !== "" };
      refused = true;
      if (verdict.reason === "flag") flag ??= verdict.flag;
    }
    if (flag !== undefined) log(`[office] prompt helper refused: extra argument "${flag}"`);
    return {
      ok: false,
      code: refused ? "unsafeProfile" : "notCapable",
      ...(flag === undefined ? {} : { flag }),
    };
  }

  return {
    async start(input) {
      prune();
      const draft = cleanedText(input.draft).slice(0, HELPER_DRAFT_MAX);
      if (draft.trim() === "") return no("empty", HELPER_PROBLEMS.empty);
      let target: HelperTarget | null;
      try {
        target = await ports.target({ workspaceId: input.workspaceId, folder: input.folder });
      } catch (error) {
        log(`[office] prompt helper could not find its workspace: ${errorMessage(error)}`);
        return no("noWorkspace", HELPER_PROBLEMS.noWorkspace);
      }
      if (target === null) return no("noWorkspace", HELPER_PROBLEMS.noWorkspace);
      const settings = ports.settings();
      let chosen: Awaited<ReturnType<typeof chooseProvider>>;
      try {
        chosen = await chooseProvider(settings.provider.trim(), input.provider);
      } catch (error) {
        log(`[office] prompt helper could not read the provider config: ${errorMessage(error)}`);
        return no("unavailable", HELPER_PROBLEMS.unavailable);
      }
      if (!chosen.ok) return refusedProvider(chosen);
      const providerId = chosen.id;
      let provider: string;
      let mode: string;
      try {
        const entry = await ports.provider(providerId, target.folder);
        if (entry === null || entry.enabled === false || entry.status !== "ready") {
          return no("unavailable", HELPER_PROBLEMS.unavailable);
        }
        const readOnly = readOnlyMode(entry);
        if (readOnly === null) return no("notCapable", HELPER_PROBLEMS.notCapable);
        mode = readOnly;
        // The stored model belongs to the stored provider.
        const wanted = chosen.fellBack ? "" : settings.model;
        provider = `${providerId}/${chooseHelperModel(entry, wanted, log)}`;
      } catch (error) {
        log(`[office] prompt helper could not choose a model: ${errorMessage(error)}`);
        return no("unavailable", HELPER_PROBLEMS.unavailable);
      }
      const options = optionsFor(chosen.owner);
      if (options === null) return no("toolsNotRemoved", HELPER_PROBLEMS.toolsNotRemoved);
      const reserved = ledger.reserve();
      if (!reserved.ok) return no(reserved.code, reserved.problem);
      const { slot } = reserved;
      let id: string | null = null;
      creating += 1;
      try {
        id = await ports.create({
          target,
          provider,
          modeId: mode,
          options,
          env: { ...HELPER_ENV },
          // Where names are hidden the draft's words are not in the title either.
          title: ports.named() ? helperTitle(draft) : HELPER_TITLE_PREFIX,
          labels: { [HELPER_LABEL]: "1" },
        });
        mine.add(id);
        // Nothing has been sent: the agent is looked at before it can run a tool.
        if (!confirmed(await ports.snapshot(id), mode, options)) {
          log(`[office] prompt helper ${id} did not show the read-only mode and the tool limits`);
          await archiveWithRetry(id);
          slot.fail();
          return no("toolsNotRemoved", HELPER_PROBLEMS.toolsNotRemoved);
        }
        await ports.send(
          id,
          `${helperFirstMessage(draft, input.language)}\n\n${turnMarker(id, 1)}`,
        );
      } catch (error) {
        log(`[office] prompt helper could not be started: ${errorMessage(error)}`);
        if (id !== null) await archiveWithRetry(id);
        slot.fail();
        return no("failed", HELPER_PROBLEMS.startFailed);
      } finally {
        creating -= 1;
      }
      const run: Run = {
        id,
        provider,
        folder: target.folder,
        language: input.language,
        mode,
        note: chosen.fellBack ? HELPER_NOTES.fellBack : null,
        state: "working",
        turn: 1,
        startedAt: ports.clock.now(),
        endedAt: null,
        said: draft,
        proposal: null,
        attachments: [],
        leading: null,
        truncated: false,
        cut: false,
        notes: null,
        text: null,
        sources: [],
        blocked: [],
        pending: null,
        problem: null,
        archived: false,
        ownTurn: null,
        slot,
        busySeen: false,
        answeredTurn: null,
        failures: 0,
        checking: false,
        cancelPoll: null,
      };
      runs.set(id, run);
      emit(run);
      schedule(run);
      return { ok: true, helper: viewOf(run) };
    },

    async followUp(input) {
      const run = runs.get(input.helperId);
      if (run === undefined || ENDED.has(run.state)) return no("unknown", HELPER_PROBLEMS.unknown);
      if (run.state !== "proposal" && run.state !== "no_proposal") {
        return no("notReady", HELPER_PROBLEMS.notReady);
      }
      const request = cleanedText(input.text).slice(0, HELPER_FOLLOW_UP_MAX);
      if (request.trim() === "") return no("empty", HELPER_PROBLEMS.empty);
      const reserved = ledger.reserve();
      if (!reserved.ok) return no(reserved.code, reserved.problem);
      try {
        await ports.send(
          run.id,
          `${helperFollowUp(request, input.language)}\n\n${turnMarker(run.id, run.turn + 1)}`,
        );
      } catch (error) {
        log(`[office] prompt helper ${run.id} could not take a request: ${errorMessage(error)}`);
        reserved.slot.fail();
        return no("failed", HELPER_PROBLEMS.followUpFailed);
      }
      run.slot = reserved.slot;
      run.said = `${run.said}\n${request}`;
      run.turn += 1;
      run.startedAt = ports.clock.now();
      run.busySeen = false;
      run.failures = 0;
      run.state = "working";
      run.problem = null;
      emit(run);
      schedule(run);
      return { ok: true, helper: viewOf(run) };
    },

    async cancel(helperId) {
      const run = runs.get(helperId);
      if (run === undefined || ENDED.has(run.state)) return no("unknown", HELPER_PROBLEMS.unknown);
      if (!ACTIVE.has(run.state)) return no("notReady", HELPER_PROBLEMS.notReady);
      stopPolling(run);
      await stopQuietly(run.id);
      await archiveRun(run);
      settle(run, "cancelled", HELPER_PROBLEMS.cancelled);
      return { ok: true, helper: viewOf(run) };
    },

    async close(helperId) {
      const run = runs.get(helperId);
      if (run === undefined) return no("unknown", HELPER_PROBLEMS.unknown);
      if (run.state === "closed") return { ok: true, archived: true };
      stopPolling(run);
      if (ACTIVE.has(run.state)) await stopQuietly(run.id);
      const archived = await archiveRun(run);
      settle(run, "closed");
      return { ok: true, archived };
    },

    views() {
      prune();
      return [...runs.values()].map(viewOf);
    },

    subscribe(listener) {
      prune();
      listeners.add(listener);
      listener({ type: "snapshot", helpers: [...runs.values()].map(viewOf) });
      return () => {
        listeners.delete(listener);
      };
    },

    turnEnded(agentId) {
      const run = runs.get(agentId);
      if (run === undefined || !ACTIVE.has(run.state)) return;
      // A turn of this agent ended after its last message was sent.
      run.busySeen = true;
      schedule(run, 0);
    },

    isHelper: (agentId) => runs.has(agentId),

    async providers() {
      try {
        const config = await ports.providerConfig();
        const launcher = await inspectLauncher(config);
        const providers = acceptedHelperProviders(config, launcher);
        if (providers.includes("claude")) return { providers };
        const verdict = checkHelperProvider("claude", config, launcher);
        if (verdict.ok) return { providers };
        const reason = offReason(verdict);
        return reason === undefined ? { providers } : { providers, reason };
      } catch (error) {
        log(`[office] prompt helper could not read the provider config: ${errorMessage(error)}`);
        return { providers: [] };
      }
    },

    async sweep() {
      let ids: string[];
      try {
        ids = await ports.orphans();
      } catch (error) {
        log(`[office] prompt helpers left behind could not be listed: ${errorMessage(error)}`);
        return;
      }
      for (const id of ids) {
        if (runs.has(id) || mine.has(id) || creating > 0) continue;
        log(`[office] prompt helper ${id} was left behind by a restart: archiving it`);
        await stopQuietly(id);
        await archiveWithRetry(id);
      }
    },

    dispose() {
      for (const run of runs.values()) stopPolling(run);
      listeners.clear();
    },
  };
}
