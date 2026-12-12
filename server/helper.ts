import { basename, dirname, isAbsolute, relative, sep } from "node:path";
import {
  HELPER_DISALLOWED_TOOLS,
  HELPER_DRAFT_MAX,
  HELPER_LABEL,
  HELPER_SOURCES_MAX,
  HELPER_SOURCE_LABEL_MAX,
  HELPER_PROPOSAL_MAX,
  cleanedText,
  helperCapable,
  helperFirstMessage,
  helperFollowUp,
  helperTitle,
  readAnswer,
  restoreAt,
  type HelperLanguage,
} from "../shared/helper-text.js";
import type {
  HelperCode,
  HelperEvent,
  HelperResult,
  HelperSource,
  HelperState,
  HelperView,
} from "../shared/contracts.js";
import { errorMessage } from "./errors.js";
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
/** A finished, failed or closed helper is forgotten this long after it ended. */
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
    "The prompt helper was not started: its shell and file tools could not be confirmed removed.",
  startFailed: "The prompt helper could not be started.",
  usedForbidden: "The prompt helper used a tool it should not have, so it was stopped and closed.",
  failed: "The prompt helper stopped with an error.",
  gone: "The prompt helper's session is gone.",
  cancelled: "The prompt helper was stopped.",
  unknown: "That prompt helper is not known. It may have been closed.",
  notReady: "The prompt helper cannot take that request now.",
  followUpFailed: "The request could not be sent to the prompt helper.",
} as const;
export const HELPER_PROBLEM_TEXTS: readonly string[] = Object.values(HELPER_PROBLEMS);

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
  /** Null where only a folder was given and the workspace is opened by it. */
  workspaceId: string | null;
  folder: string;
}

/** What the daemon says of an agent. `disallowed` is its effective options' `disallowedTools`. */
export interface HelperSnapshot {
  status: string;
  archived: boolean;
  /** Permission requests waiting. */
  pending: number;
  modeId: string | null;
  provider: string;
  disallowed: readonly string[] | null;
}

/** An item of an agent's timeline, as far as the helper reads it. */
export interface HelperTimelineItem {
  type: string;
  text?: unknown;
  name?: unknown;
  status?: unknown;
  detail?: unknown;
}

export interface HelperPorts {
  /** The settings now: empty strings for none. */
  settings(): { provider: string; model: string };
  /** The workspace a task is in, by id or by folder; null when neither is found. */
  target(input: { workspaceId?: string; folder?: string }): Promise<HelperTarget | null>;
  /** The provider as the host lists it for that folder; null when it has none by that id. */
  provider(provider: string, folder: string): Promise<HelperProviderEntry | null>;
  /**
   * Creates a visible agent with no prompt, in the target's workspace, in the mode and with the
   * options named, and answers its id. The prompt follows with `send`, once the agent is checked.
   */
  create(input: {
    target: HelperTarget;
    /** `provider/model`. */
    provider: string;
    modeId: string;
    disallowedTools: string[];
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

/** A label from outside: control characters out, cut to the limit. */
function label(text: string): string {
  const clean = cleanedText(text).replace(/\s+/g, " ").trim();
  return clean.length > HELPER_SOURCE_LABEL_MAX
    ? `${clean.slice(0, HELPER_SOURCE_LABEL_MAX - 1)}…`
    : clean;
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

/** A page as host and path: no user, no query, no fragment. */
function pageLabel(url: string): string | null {
  try {
    const page = new URL(url);
    const path = page.pathname === "/" ? "" : page.pathname;
    return `${page.host}${path}`;
  } catch {
    return null;
  }
}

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
    return {
      kind: field(detail, "toolName") === "web_search" ? "web" : "search",
      label: label(query),
    };
  }
  if (type === "fetch") {
    const url = field(detail, "url");
    const page = typeof url === "string" ? pageLabel(url) : null;
    return page === null ? null : { kind: "web", label: label(page) };
  }
  return null;
}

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
    const key = `${source.kind}\u0000${source.label}`;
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
  state: HelperState;
  turn: number;
  startedAt: number;
  endedAt: number | null;
  /** Everything the owner wrote, for putting `@` back. */
  said: string;
  proposal: string | null;
  cut: boolean;
  notes: string | null;
  text: string | null;
  /** The sources of each turn, so a follow-up adds to them. */
  sources: HelperSource[][];
  pending: number;
  problem: string | null;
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
  /** Stops reading. The helpers' agents are visible in Sessions and are left as they are. */
  dispose(): void;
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
  const listeners = new Set<(event: HelperEvent) => void>();
  // What each listener last got of a helper, without the clock: a poll that changed nothing says nothing.
  const sentAs = new Map<string, string>();

  function viewOf(run: Run): HelperView {
    return {
      helperId: run.id,
      state: run.state,
      provider: run.provider,
      turn: run.turn,
      startedAt: run.startedAt,
      now: ports.clock.now(),
      proposal: run.proposal,
      cut: run.cut,
      notes: run.notes,
      text: run.text,
      sources: dedupe(run.sources.flat()),
      pending: run.pending,
      problem: run.problem,
    };
  }
  function dedupe(sources: HelperSource[]): HelperSource[] {
    const seen = new Set<string>();
    return sources
      .filter((source) => {
        const key = `${source.kind}\u0000${source.label}`;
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
      if (run.endedAt !== null && run.endedAt + KEEP_ENDED_MS <= now) {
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
    run.pending = 0;
    run.slot?.release();
    run.slot = null;
    if (ENDED.has(state)) run.endedAt = ports.clock.now();
    emit(run);
  }

  /** Archives, and on a failure tries again a little later; the first try's result is returned. */
  async function archiveWithRetry(agentId: string): Promise<boolean> {
    async function attempt(): Promise<boolean> {
      try {
        await ports.archive(agentId);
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
        void attempt().then((done) => (done ? undefined : retry(index + 1)));
      }, wait);
    }
    retry(0);
    return false;
  }

  function schedule(run: Run, wait = HELPER_POLL_MS): void {
    stopPolling(run);
    if (!ACTIVE.has(run.state)) return;
    run.cancelPoll = ports.clock.setTimeout(() => {
      run.cancelPoll = null;
      void check(run);
    }, wait);
  }

  async function violate(run: Run): Promise<void> {
    log(`[office] prompt helper ${run.id} used a tool it starts without: stopping it`);
    await ports.stop(run.id).catch((error: unknown) => {
      log(`[office] prompt helper ${run.id} could not be stopped: ${errorMessage(error)}`);
    });
    await archiveWithRetry(run.id);
    run.proposal = null;
    run.notes = null;
    run.text = null;
    settle(run, "refused", HELPER_PROBLEMS.usedForbidden);
  }

  function answerOf(run: Run, items: readonly HelperTimelineItem[]): void {
    const texts = answers(items);
    for (let index = texts.length - 1; index >= 0; index -= 1) {
      const answer = readAnswer(texts[index] ?? "");
      if (answer.proposal === null) continue;
      run.proposal = restoreAt(answer.proposal, run.said);
      run.notes = answer.notes === null ? null : restoreAt(answer.notes, run.said);
      run.cut = answer.cut === true;
      run.text = null;
      settle(run, "proposal");
      return;
    }
    const last = texts.at(-1);
    run.proposal = null;
    run.notes = null;
    run.cut = false;
    run.text =
      last === undefined
        ? null
        : restoreAt(cleanedText(last).trim().slice(0, HELPER_PROPOSAL_MAX), run.said);
    settle(run, "no_proposal");
  }

  async function check(run: Run): Promise<void> {
    if (run.checking || !ACTIVE.has(run.state)) return;
    run.checking = true;
    try {
      const snapshot = await ports.snapshot(run.id);
      if (!ACTIVE.has(run.state)) return;
      if (snapshot === null) {
        settle(run, "failed", HELPER_PROBLEMS.gone);
        return;
      }
      if (snapshot.archived) {
        settle(run, "closed");
        return;
      }
      const { turnId, items } = await ports.turn(run.id);
      if (!ACTIVE.has(run.state)) return;
      run.failures = 0;
      if (usedForbidden(items)) {
        await violate(run);
        return;
      }
      run.sources[run.turn - 1] = sourcesOf(items, run.folder);
      if (BUSY.has(snapshot.status)) run.busySeen = true;
      if (snapshot.status === "error" || snapshot.status === "closed") {
        settle(run, "failed", HELPER_PROBLEMS.failed);
        return;
      }
      // Text read right after a follow-up is sent can still be the last turn's: only a turn the
      // office has not read an answer from is an answer. Where the host gives no turn id, only a
      // turn seen at work (or ended by the hook) is.
      const fresh = turnId === null || turnId !== run.answeredTurn;
      if (
        snapshot.status === "idle" &&
        fresh &&
        (run.busySeen || (turnId !== null && answers(items).length > 0))
      ) {
        run.answeredTurn = turnId;
        answerOf(run, items);
        return;
      }
      run.pending = snapshot.pending;
      run.state = snapshot.pending > 0 ? "needs_approval" : "working";
      emit(run);
      schedule(run);
    } catch (error) {
      run.failures += 1;
      log(`[office] prompt helper ${run.id} could not be read: ${errorMessage(error)}`);
      if (run.failures >= POLL_FAILURES_MAX) settle(run, "failed", HELPER_PROBLEMS.failed);
      else schedule(run);
    } finally {
      run.checking = false;
    }
  }

  function confirmed(snapshot: HelperSnapshot | null, mode: string): boolean {
    if (snapshot === null || snapshot.modeId !== mode) return false;
    const held = new Set(snapshot.disallowed ?? []);
    return HELPER_DISALLOWED_TOOLS.every((name) => held.has(name));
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
      const providerId = settings.provider.trim() || input.provider;
      if (!helperCapable(providerId)) return no("notCapable", HELPER_PROBLEMS.notCapable);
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
        provider = `${providerId}/${chooseHelperModel(entry, settings.model, log)}`;
      } catch (error) {
        log(`[office] prompt helper could not choose a model: ${errorMessage(error)}`);
        return no("unavailable", HELPER_PROBLEMS.unavailable);
      }
      const reserved = ledger.reserve();
      if (!reserved.ok) return no(reserved.code, reserved.problem);
      const { slot } = reserved;
      let id: string | null = null;
      try {
        id = await ports.create({
          target,
          provider,
          modeId: mode,
          disallowedTools: [...HELPER_DISALLOWED_TOOLS],
          title: helperTitle(draft),
          labels: { [HELPER_LABEL]: "1" },
        });
        // Nothing has been sent: the agent is looked at before it can run a tool.
        if (!confirmed(await ports.snapshot(id), mode)) {
          log(`[office] prompt helper ${id} did not show the read-only mode and the removed tools`);
          await archiveWithRetry(id);
          slot.fail();
          return no("toolsNotRemoved", HELPER_PROBLEMS.toolsNotRemoved);
        }
        await ports.send(id, helperFirstMessage(draft, input.language));
      } catch (error) {
        log(`[office] prompt helper could not be started: ${errorMessage(error)}`);
        if (id !== null) await archiveWithRetry(id);
        slot.fail();
        return no("failed", HELPER_PROBLEMS.startFailed);
      }
      const run: Run = {
        id,
        provider,
        folder: target.folder,
        language: input.language,
        state: "working",
        turn: 1,
        startedAt: ports.clock.now(),
        endedAt: null,
        said: draft,
        proposal: null,
        cut: false,
        notes: null,
        text: null,
        sources: [],
        pending: 0,
        problem: null,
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
      const request = cleanedText(input.text);
      if (request.trim() === "") return no("empty", HELPER_PROBLEMS.empty);
      const reserved = ledger.reserve();
      if (!reserved.ok) return no(reserved.code, reserved.problem);
      try {
        await ports.send(run.id, helperFollowUp(request, input.language));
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
      await ports.stop(run.id).catch((error: unknown) => {
        log(`[office] prompt helper ${run.id} could not be stopped: ${errorMessage(error)}`);
      });
      await archiveWithRetry(run.id);
      settle(run, "cancelled", HELPER_PROBLEMS.cancelled);
      return { ok: true, helper: viewOf(run) };
    },

    async close(helperId) {
      const run = runs.get(helperId);
      if (run === undefined) return no("unknown", HELPER_PROBLEMS.unknown);
      if (run.state === "closed") return { ok: true, archived: true };
      stopPolling(run);
      if (ACTIVE.has(run.state)) {
        await ports.stop(run.id).catch((error: unknown) => {
          log(`[office] prompt helper ${run.id} could not be stopped: ${errorMessage(error)}`);
        });
      }
      const archived = await archiveWithRetry(run.id);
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

    dispose() {
      for (const run of runs.values()) stopPolling(run);
      listeners.clear();
    },
  };
}
