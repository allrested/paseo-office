/**
 * @vitest-environment jsdom
 */
// What the office keeps of the focus: only while something watches, and no element that has left.
import { afterEach, expect, test, vi } from "vitest";
import { recentFocus, watchFocus } from "./return-focus.js";

function button(): HTMLButtonElement {
  const made = document.createElement("button");
  document.body.append(made);
  return made;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

test("the last watcher to stop takes the listener and the kept elements with it", () => {
  const remove = vi.spyOn(document, "removeEventListener");
  const first = watchFocus();
  const second = watchFocus();
  const one = button();
  one.focus();
  one.blur();
  first();
  expect(remove).not.toHaveBeenCalled();
  expect(recentFocus()).toEqual([one]);

  second();
  expect(remove).toHaveBeenCalledWith("focusin", expect.any(Function), true);
  expect(recentFocus()).toEqual([]);
});

test("an element that has left the page is let go of", () => {
  const stop = watchFocus();
  const gone = button();
  const stays = button();
  gone.focus();
  stays.focus();
  stays.blur();
  gone.remove();
  expect(recentFocus()).toEqual([stays]);
  // Put back, it is not there again: it was dropped, not only passed over.
  document.body.append(gone);
  expect(recentFocus()).toEqual([stays]);
  stop();
});
