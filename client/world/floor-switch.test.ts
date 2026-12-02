// The change of floor's steps (vendor/my-office/src/office/paseo-floor-switch.js), with a clock
// the test moves.
import { expect, test } from "vitest";
import {
  HOLD_MAX_MS,
  HOLD_MIN_MS,
  OPEN_MS,
  SHUT_MS,
  floorSwitch,
  platesOf,
  // @ts-expect-error vendored JavaScript has no declarations
} from "../../vendor/my-office/src/office/paseo-floor-switch.js";

interface Change {
  from: number;
  to: number;
}

function machine() {
  const steps: string[] = [];
  let at = 0;
  let due: { at: number; run(): void } | null = null;
  const made = floorSwitch(
    (step: string, change: Change | null) =>
      steps.push(change ? `${step} ${change.from}>${change.to}` : step),
    (ms: number, run: () => void) => {
      const mine = { at: at + ms, run };
      due = mine;
      return () => {
        if (due === mine) due = null;
      };
    },
  );
  const pass = (ms: number) => {
    const end = at + ms;
    while (due !== null && due.at <= end) {
      const next = due;
      due = null;
      at = next.at;
      next.run();
    }
    at = end;
  };
  return { made, steps, pass };
}

const UP = { from: 1, to: 2 };
const DOWN = { from: 2, to: 1 };

test("the people are changed once the glass is shut, and it opens when the floor chosen is seated", () => {
  const { made, steps, pass } = machine();
  const swaps: string[] = [];
  made.shut(UP, () => swaps.push("swap"));
  expect(steps).toEqual(["shutting 1>2"]);
  pass(SHUT_MS - 1);
  expect(swaps).toEqual([]);
  pass(1);
  expect(swaps).toEqual(["swap"]);
  expect(steps.at(-1)).toBe("shut 1>2");
  // Seated before the name could be read: the glass waits its shortest hold out.
  made.open();
  pass(HOLD_MIN_MS - 1);
  expect(made.step).toBe("shut");
  pass(1);
  expect(made.step).toBe("opening");
  pass(OPEN_MS);
  expect(steps).toEqual(["shutting 1>2", "shut 1>2", "opening 1>2", "open 1>2"]);
});

test("a list that came while the glass was closing opens it as soon as it may", () => {
  const { made, pass } = machine();
  made.shut(UP, () => made.open());
  pass(SHUT_MS + HOLD_MIN_MS);
  expect(made.step).toBe("opening");
});

test("a floor whose people never come is shown after the longest hold", () => {
  const { made, pass } = machine();
  made.shut(UP, () => undefined);
  pass(SHUT_MS + HOLD_MAX_MS - 1);
  expect(made.step).toBe("shut");
  pass(1);
  expect(made.step).toBe("opening");
});

test("a change during a change takes its place: one swap, for the floor chosen last", () => {
  const { made, steps, pass } = machine();
  const swaps: string[] = [];
  made.shut(UP, () => swaps.push("up"));
  pass(100);
  made.shut(DOWN, () => swaps.push("down"));
  pass(SHUT_MS);
  expect(swaps).toEqual(["down"]);
  // Shut already: the next change swaps at once and holds again.
  made.shut(UP, () => swaps.push("up again"));
  expect(swaps).toEqual(["down", "up again"]);
  expect(steps.at(-1)).toBe("shut 1>2");
  made.open();
  pass(HOLD_MIN_MS + OPEN_MS);
  expect(made.step).toBe("open");
});

test("a stopped scene draws nothing more", () => {
  const { made, steps, pass } = machine();
  made.shut(UP, () => undefined);
  made.reset();
  pass(SHUT_MS + HOLD_MAX_MS + OPEN_MS);
  expect(steps).toEqual(["shutting 1>2"]);
});

test("the plates are the building's floors, six at most, with the floor chosen among them", () => {
  expect(platesOf(1, 2, 2)).toEqual([1, 2]);
  expect(platesOf(2, 1, 3)).toEqual([1, 2, 3]);
  expect(platesOf(7, 8, 9)).toEqual([4, 5, 6, 7, 8, 9]);
  expect(platesOf(1, 9, 9)).toEqual([4, 5, 6, 7, 8, 9]);
  expect(platesOf(9, 1, 9)).toEqual([1, 2, 3, 4, 5, 6]);
});
