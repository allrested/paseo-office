import { describe, expect, test } from "vitest";
import { broughtBack, customised, looksWiped, lostSettings } from "./settings-kept.js";

const DEFAULTS = { folder: "", zone: "", days: [1, 2, 3, 4, 5], tools: true, hidden: [] };
const SET_UP = {
  folder: "/notes",
  zone: "Asia/Jakarta",
  days: [1, 2, 3, 4],
  tools: false,
  hidden: [],
};

describe("customised", () => {
  test("names the settings that are not at their defaults", () => {
    expect(customised(SET_UP, DEFAULTS)).toEqual(["folder", "zone", "days", "tools"]);
  });

  test("names none for the defaults", () => {
    expect(customised(DEFAULTS, DEFAULTS)).toEqual([]);
  });

  test("leaves out a setting this version does not have", () => {
    // A copy of a version that had it: nothing of it can be read back, so it is no loss either.
    const older = { ...SET_UP, gone: "x" };
    expect(customised(older, DEFAULTS)).toEqual(["folder", "zone", "days", "tools"]);
    expect(lostSettings(older, SET_UP, DEFAULTS)).toEqual([]);
  });
});

describe("lostSettings", () => {
  test("names the kept copy's own settings that are back at their defaults", () => {
    const now = { ...DEFAULTS, zone: "Asia/Jakarta" };
    expect(lostSettings(SET_UP, now, DEFAULTS)).toEqual(["folder", "days", "tools"]);
  });

  test("leaves out a setting that was given another value", () => {
    const now = { ...SET_UP, folder: "/other" };
    expect(lostSettings(SET_UP, now, DEFAULTS)).toEqual([]);
  });

  test("leaves out a setting that is only set now", () => {
    const now = { ...SET_UP, hidden: ["copilot"] };
    expect(lostSettings(SET_UP, now, DEFAULTS)).toEqual([]);
  });
});

describe("looksWiped", () => {
  test("is a wipe when most of what was set is back at its defaults", () => {
    const now = { ...DEFAULTS, hidden: ["copilot"] };
    expect(looksWiped(SET_UP, now, DEFAULTS, false)).toBe(true);
  });

  test("is an edit when one setting was cleared", () => {
    const now = { ...SET_UP, folder: "" };
    expect(looksWiped(SET_UP, now, DEFAULTS, false)).toBe(false);
  });

  test("is an edit when two of many settings were cleared at once", () => {
    const many = { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1 };
    const none = { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 };
    expect(looksWiped(many, { ...many, a: 0, b: 0 }, none, false)).toBe(false);
    // Half of them gone at once is no edit a form makes.
    expect(looksWiped(many, { ...many, a: 0, b: 0, c: 0 }, none, false)).toBe(true);
  });

  test("is a wipe when the stored document is gone and one kept setting with it", () => {
    const kept = { ...DEFAULTS, folder: "/notes" };
    expect(looksWiped(kept, DEFAULTS, DEFAULTS, true)).toBe(true);
    // The same loss with the document still there is the owner clearing the folder.
    expect(looksWiped(kept, DEFAULTS, DEFAULTS, false)).toBe(false);
  });

  test("is never a wipe of a copy that holds only defaults", () => {
    expect(looksWiped(DEFAULTS, DEFAULTS, DEFAULTS, true)).toBe(false);
  });
});

describe("broughtBack", () => {
  const accept = (values: Record<string, unknown>) => ({ ok: true as const, values });

  test("puts the lost settings back and keeps what was set since", () => {
    const now = { ...DEFAULTS, hidden: ["copilot"] };
    expect(broughtBack(SET_UP, now, DEFAULTS, accept)).toEqual({
      values: { ...SET_UP, hidden: ["copilot"] },
      dropped: [],
    });
  });

  test("leaves a setting the office no longer accepts as it is now, and names it", () => {
    const now = { ...DEFAULTS };
    // The zone the copy holds is refused; everything else is taken.
    const parse = (values: Record<string, unknown>) =>
      values.zone === "Asia/Jakarta"
        ? { ok: false as const, keys: ["zone"] }
        : { ok: true as const, values };
    expect(broughtBack(SET_UP, now, DEFAULTS, parse)).toEqual({
      values: { ...SET_UP, zone: "" },
      dropped: ["zone"],
    });
  });

  test("brings nothing back when a refusal names none of the lost settings", () => {
    const now = { ...DEFAULTS };
    const parse = (values: Record<string, unknown>) =>
      values.folder === "/notes"
        ? { ok: false as const, keys: ["somethingElse"] }
        : { ok: true as const, values };
    expect(broughtBack(SET_UP, now, DEFAULTS, parse)).toEqual({
      values: now,
      dropped: ["folder", "zone", "days", "tools"],
    });
  });

  test("is null when the settings as they are now are refused too", () => {
    const refuse = () => ({ ok: false as const, keys: ["hidden"] });
    expect(broughtBack(SET_UP, { ...DEFAULTS }, DEFAULTS, refuse)).toBeNull();
  });
});
