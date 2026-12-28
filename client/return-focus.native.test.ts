/**
 * @vitest-environment node
 */
// The phone app has no page: no document, no HTMLElement. A dialog opening and closing there must
// ask for neither. React's two hooks are stood in for, as there is nothing to render into.
import { afterEach, expect, test, vi } from "vitest";
import { recentFocus, returnFocus, useReturnFocus, watchFocus } from "./return-focus.js";

const effects = vi.hoisted(() => [] as (() => void | (() => void))[]);
vi.mock("react", () => ({
  useRef: <T>(value: T) => ({ current: value }),
  useEffect: (effect: () => void | (() => void)) => void effects.push(effect),
}));

afterEach(() => {
  effects.length = 0;
  vi.useRealTimers();
});

test("opening and closing a dialog with no page throws nothing", () => {
  expect(typeof document).toBe("undefined");
  vi.useFakeTimers();
  useReturnFocus(true);
  const cleanups = effects.map((effect) => effect());
  expect(() => {
    for (const cleanup of cleanups) cleanup?.();
    vi.runAllTimers();
  }).not.toThrow();
});

test("the other ways in do nothing with no page", () => {
  const stop = watchFocus();
  expect(recentFocus()).toEqual([]);
  expect(() => returnFocus([])).not.toThrow();
  expect(() => stop()).not.toThrow();
});
