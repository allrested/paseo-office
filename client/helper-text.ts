import type { HelperSource, HelperState, HelperView } from "../shared/contracts.js";
import { leadingOf } from "../shared/helper-text.js";

// What the prompt helper's card says and decides, apart from drawing it.

/** The line that goes above a prompt that begins with `/`, so the CLI does not run it as a command. */
export const LINE_ABOVE = "Task:";

/** Whether the text begins as a slash command would. */
export function startsAsCommand(text: string): boolean {
  return leadingOf(text) !== null;
}

/** The text with one line above it. */
export function withLineAbove(text: string): string {
  return `${LINE_ABOVE}\n${text}`;
}

/** The `@words` of a text that start a word, as written: what the Claude CLI would attach. */
function atWords(text: string): string[] {
  return text.split(/\s+/).filter((word) => word.length > 1 && word.startsWith("@"));
}

/**
 * The `@word`s in the text now in the box that the owner's draft did not hold: an agent given this
 * text would attach those files. The owner's own are not listed. The words are as written, so a
 * mention with punctuation after it is a different word from the draft's.
 */
export function newMentions(edited: string, draft: string): string[] {
  const owned = new Set(atWords(draft));
  return [...new Set(atWords(edited).filter((word) => !owned.has(word)))];
}

/** A state the helper is still working in. */
export function inTurn(state: HelperState): boolean {
  return state === "working" || state === "needs_approval";
}

/** A state with nothing more to come: the card only says what happened. */
export function ended(state: HelperState): boolean {
  return state === "refused" || state === "failed" || state === "cancelled" || state === "closed";
}

/** "0:07", "2:30", "1:02:03": the time of a turn in hand. */
export function elapsedText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

export const SOURCE_KINDS: readonly HelperSource["kind"][] = ["mcp", "file", "search", "web"];

/** The English words for a source's kind, one per kind, in the interface's tables. */
export const SOURCE_KIND_WORD: Readonly<Record<HelperSource["kind"], string>> = {
  mcp: "Tool server",
  file: "File",
  search: "Search",
  web: "Web page",
};

export interface SourceLine {
  /** Unique among the lines: the same file may be read twice. */
  key: string;
  kind: HelperSource["kind"];
  /** Null under Streamer mode: a file path, a ticket key or an address is not shown. */
  label: string | null;
  /** A fetched page's address had a query string, which is not in the label. */
  query: boolean;
}

export interface SourceGroup {
  kind: HelperSource["kind"];
  count: number;
}

/** Sources as they are drawn: every label, or under Streamer mode only each kind and how many. */
export function sourceLines(sources: readonly HelperSource[], streamer: boolean): SourceLine[] {
  const seen = new Map<string, number>();
  return sources.map((source) => {
    const id = `${source.kind}:${source.label}`;
    const count = (seen.get(id) ?? 0) + 1;
    seen.set(id, count);
    return {
      key: `${id}#${count}`,
      kind: source.kind,
      label: streamer ? null : source.label,
      query: !streamer && source.query === true,
    };
  });
}

export function sourceGroups(sources: readonly HelperSource[]): SourceGroup[] {
  return SOURCE_KINDS.flatMap((kind) => {
    const count = sources.filter((source) => source.kind === kind).length;
    return count === 0 ? [] : [{ kind, count }];
  });
}

/** Whether Use may put the proposal into the composer: it is still the draft that was sent. */
export function draftUnchanged(current: string, sent: string): boolean {
  return current === sent;
}

/** The view a card keeps while a request for changes is out: the old proposal stays in sight. */
export interface Held {
  proposal: string;
  cut: boolean;
}

export function heldFrom(view: HelperView, before: Held | null): Held | null {
  return view.proposal === null ? before : { proposal: view.proposal, cut: view.cut };
}
