// @vitest-environment jsdom
// The answer keys (client/answer-keys.ts): one request at a time has them, the first on screen.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  READY_MS,
  WATCH_MS,
  claimAnswerKeys,
  keyboardLikely,
  type AnswerTarget,
} from "./answer-keys.js";

/** A request on the page: its holder and its buttons, with what was pressed. */
function request(name: string, { front = false, always = true, shown = true } = {}) {
  const holder = document.createElement("div");
  holder.id = `${name}-holder`;
  const pressed: string[] = [];
  const active: boolean[] = [];
  const state = { shown };
  const drawn = () =>
    state.shown ? ([{}] as unknown as DOMRectList) : ([] as unknown as DOMRectList);
  holder.getClientRects = drawn;
  for (const verb of ["approve", "deny", "always"]) {
    if (verb === "always" && !always) continue;
    const button = document.createElement("button");
    button.id = `${name}-${verb}`;
    button.getClientRects = drawn;
    button.addEventListener("click", () => pressed.push(verb));
    holder.append(button);
  }
  document.body.append(holder);
  const target: AnswerTarget = {
    elementId: holder.id,
    front,
    buttons: {
      y: `${name}-approve`,
      n: `${name}-deny`,
      ...(always ? { a: `${name}-always` } : {}),
    },
    show: (on) => active.push(on),
  };
  return { target, pressed, active, state, holder };
}

function key(
  value: string,
  init: KeyboardEventInit = {},
  on: Element = document.body,
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: value,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  on.dispatchEvent(event);
  return event;
}

const released: (() => void)[] = [];
const claim = (target: AnswerTarget) => {
  const release = claimAnswerKeys(target);
  released.push(release);
  return release;
};

/** Long enough for the request that has the keys to be answered by one. */
const ready = () => vi.advanceTimersByTime(READY_MS);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const release of released.splice(0)) release();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

test("Y, N and A press the buttons of the one request on the page, in either case", () => {
  const one = request("one");
  claim(one.target);
  expect(one.active).toEqual([true]);
  ready();

  expect(key("y").defaultPrevented).toBe(true);
  key("N");
  key("a");
  expect(one.pressed).toEqual(["approve", "deny", "always"]);
});

test("of two requests the first down the page has the keys, whichever was claimed first", () => {
  const first = request("first");
  const second = request("second");
  claim(second.target);
  claim(first.target);
  ready();

  key("y");
  expect(first.pressed).toEqual(["approve"]);
  expect(second.pressed).toEqual([]);
  expect(second.active).toEqual([true, false]);
  expect(first.active).toEqual([true]);
});

test("a request in a card or a session comes before a list's, wherever it is in the page", () => {
  const row = request("row");
  const card = request("card", { front: true });
  claim(row.target);
  claim(card.target);
  ready();

  key("n");
  expect(card.pressed).toEqual(["deny"]);
  expect(row.pressed).toEqual([]);
});

test("a request on a hidden screen is passed over, and has the keys once it shows", () => {
  const hidden = request("hidden", { shown: false });
  const below = request("below");
  claim(hidden.target);
  claim(below.target);
  ready();
  key("y");
  expect(below.pressed).toEqual(["approve"]);

  hidden.state.shown = true;
  vi.advanceTimersByTime(WATCH_MS);
  expect(hidden.active).toEqual([true]);
  expect(below.active).toEqual([true, false]);
  ready();
  key("y");
  expect(hidden.pressed).toEqual(["approve"]);
});

test("the next request has the keys when the one that had them is answered", () => {
  const first = request("first");
  const second = request("second");
  const done = claim(first.target);
  claim(second.target);
  done();
  first.holder.remove();
  expect(second.active).toEqual([true]);
  ready();
  key("y");
  expect(second.pressed).toEqual(["approve"]);
});

test("a letter typed as a request appears is not its answer: the keys wait for the letters to show", () => {
  const first = request("first");
  const second = request("second");
  const done = claim(first.target);
  claim(second.target);

  expect(key("y").defaultPrevented).toBe(false);
  vi.advanceTimersByTime(READY_MS - 1);
  key("a");
  expect(first.pressed).toEqual([]);
  vi.advanceTimersByTime(1);
  key("y");
  expect(first.pressed).toEqual(["approve"]);

  // The second press of a double tap does not answer the request that comes next.
  done();
  first.holder.remove();
  key("y");
  expect(second.pressed).toEqual([]);
  ready();
  key("y");
  expect(second.pressed).toEqual(["approve"]);
});

test("a request that shows while a key is pressed is not answered by that press", () => {
  const late = request("late", { shown: false });
  claim(late.target);
  ready();
  late.state.shown = true;
  // The watch has not seen it yet: the press finds it, and gives it the keys from now.
  key("y");
  expect(late.active).toEqual([true]);
  expect(late.pressed).toEqual([]);
  ready();
  key("y");
  expect(late.pressed).toEqual(["approve"]);
});

test("a key typed into a field, held down or pressed with Ctrl, Meta or Alt answers nothing", () => {
  const one = request("one");
  claim(one.target);
  const field = document.createElement("textarea");
  document.body.append(field);
  ready();

  expect(key("y", {}, field).defaultPrevented).toBe(false);
  key("y", { ctrlKey: true });
  key("y", { metaKey: true });
  key("y", { altKey: true });
  key("y", { repeat: true });
  key("x");
  expect(one.pressed).toEqual([]);
  key("y");
  expect(one.pressed).toEqual(["approve"]);
});

test("A does nothing where the request cannot be allowed always, and a dimmed button is not pressed", () => {
  const one = request("one", { always: false });
  claim(one.target);
  ready();
  expect(key("a").defaultPrevented).toBe(false);

  document.getElementById("one-approve")?.setAttribute("aria-disabled", "true");
  key("y");
  expect(one.pressed).toEqual([]);
});

test("one press presses one button once, however many requests are claimed, and none once all are gone", () => {
  const one = request("one");
  const two = request("two");
  const releaseOne = claim(one.target);
  const releaseTwo = claim(two.target);
  ready();
  key("y");
  expect([...one.pressed, ...two.pressed]).toEqual(["approve"]);

  releaseOne();
  releaseTwo();
  key("y");
  expect([...one.pressed, ...two.pressed]).toEqual(["approve"]);
});

test("the keys start on where the main pointer is not a finger, and where the browser cannot say", () => {
  // jsdom has no matchMedia: a browser that cannot say is taken to have keys.
  expect(keyboardLikely()).toBe(true);
  const asked: string[] = [];
  const media = (matches: boolean) =>
    vi.stubGlobal("matchMedia", (query: string) => {
      asked.push(query);
      return { matches };
    });
  media(true);
  expect(keyboardLikely()).toBe(false);
  media(false);
  expect(keyboardLikely()).toBe(true);
  expect(asked).toEqual(Array(2).fill("(hover: none) and (pointer: coarse)"));
  vi.unstubAllGlobals();
});
