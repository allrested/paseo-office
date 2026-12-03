// The answer keys: Y approves, N denies and A allows always, for one request at a time, the first
// one on screen, once it has shown the letters for a moment. Web only: every function asks for a document before it uses one, since esbuild
// bundles this file for every platform, and without a document nothing is listened to.

/** A request's buttons as the keys press them. */
export interface AnswerTarget {
  /** The element that holds the request: the keys answer the first one that shows. */
  elementId: string;
  /** In an agent's card or session, in front of the lists: answered before a row of a list. */
  front: boolean;
  /** The buttons' ids by key; a key with no button (no "Always allow") does nothing. */
  buttons: { y: string; n: string; a?: string };
  /** Told whether the keys answer this request, so that it alone shows the letters. */
  show(active: boolean): void;
}

/** How often the request the keys answer is looked for again while any is on a page. */
export const WATCH_MS = 1000;

/**
 * How long a request has had the keys before one answers it. A letter typed as a request
 * appears, or straight after the one before it was answered, is not an answer to it.
 */
export const READY_MS = 800;

/**
 * Whether this device is likely to have keys to press: the keys' default. A phone's or a
 * tablet's browser, whose main pointer is a finger, starts with them off, so its buttons carry
 * no letters; the switch still turns them on there, for a tablet with a keyboard.
 */
export function keyboardLikely(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia !== "function") return true;
  return !window.matchMedia("(hover: none) and (pointer: coarse)").matches;
}

/** Where a key typed is the field's own. */
const FIELD = 'input, textarea, select, [contenteditable="true"]';

const targets = new Set<AnswerTarget>();
let current: AnswerTarget | null = null;
/** When `current` gained the keys. */
let since = 0;
let watch: ReturnType<typeof setInterval> | null = null;

/** Drawn now: the app keeps earlier screens in the page, hidden, and their requests with them. */
function showing(elementId: string): HTMLElement | null {
  const element = document.getElementById(elementId);
  return element !== null && element.getClientRects().length > 0 ? element : null;
}

/** The request the keys answer: one in front before a list's, then the first down the page. */
function pick(): AnswerTarget | null {
  let best: { target: AnswerTarget; element: HTMLElement } | null = null;
  for (const target of targets) {
    const element = showing(target.elementId);
    if (element === null) continue;
    if (best === null) {
      best = { target, element };
      continue;
    }
    const before =
      (best.element.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
    if (target.front === best.target.front ? before : target.front) best = { target, element };
  }
  return best?.target ?? null;
}

/** Looks again for the request the keys answer and tells the one that gained or lost them. */
function settle(): AnswerTarget | null {
  const next = pick();
  if (next !== current) {
    current?.show(false);
    current = next;
    since = Date.now();
    next?.show(true);
  }
  return next;
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.isComposing) return;
  const key = event.key.toLowerCase();
  if (key !== "y" && key !== "n" && key !== "a") return;
  const { target } = event;
  if (target instanceof Element && target.closest(FIELD) !== null) return;
  const answered = settle();
  if (answered === null || Date.now() - since < READY_MS) return;
  const buttonId = answered.buttons[key];
  const button = buttonId === undefined ? null : showing(buttonId);
  if (button === null || button.getAttribute("aria-disabled") === "true") return;
  event.preventDefault();
  button.click();
}

/**
 * Puts a request under the answer keys and returns what takes it out. One listener serves every
 * request: a key pressed once must press one button once, however many offices are in the page.
 */
export function claimAnswerKeys(target: AnswerTarget): () => void {
  if (typeof document === "undefined") return () => undefined;
  if (targets.size === 0) {
    document.addEventListener("keydown", onKeyDown);
    watch = setInterval(settle, WATCH_MS);
  }
  targets.add(target);
  settle();
  return () => {
    targets.delete(target);
    if (current === target) current = null;
    if (targets.size === 0) {
      document.removeEventListener("keydown", onKeyDown);
      if (watch !== null) clearInterval(watch);
      watch = null;
      return;
    }
    settle();
  };
}
