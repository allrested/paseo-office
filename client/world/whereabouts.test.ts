import { expect, test } from "vitest";
import { readWhereabouts, tellWhereabouts, watchWhereabouts } from "./whereabouts.js";

test("the scene's word of who is where is kept by agent, and a watcher hears each change", () => {
  let heard = 0;
  const stop = watchWhereabouts(() => {
    heard += 1;
  });
  tellWhereabouts({ a: "Fetching the lunch", b: "Gone home" });
  expect(readWhereabouts()).toEqual({ a: "Fetching the lunch", b: "Gone home" });
  expect(heard).toBe(1);

  // The same again changes nothing: the reading is the same object, and nobody is told.
  const before = readWhereabouts();
  tellWhereabouts({ a: "Fetching the lunch", b: "Gone home" });
  expect(readWhereabouts()).toBe(before);
  expect(heard).toBe(1);

  tellWhereabouts({});
  expect(readWhereabouts()).toEqual({});
  expect(heard).toBe(2);
  stop();
  tellWhereabouts({ a: "Gone home" });
  expect(heard).toBe(2);
  tellWhereabouts({});
});

test("what crosses the page's bridge is read as text by agent, and nothing else is kept", () => {
  tellWhereabouts({ a: "  Back from the shop  ", b: 7, c: "", d: null, e: "x".repeat(300) });
  expect(readWhereabouts()).toEqual({ a: "Back from the shop", e: "x".repeat(120) });
  for (const odd of [null, "text", 5, ["a"]]) {
    tellWhereabouts(odd);
    expect(readWhereabouts()).toEqual({});
  }
});
