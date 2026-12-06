// What a host's office says of an agent on the agent itself, for an office on another host.
import { expect, test } from "vitest";
import {
  ASKED_KEY,
  FACTS_KEY,
  askedSince,
  askedText,
  rosterText,
  storedFacts,
} from "./agent-facts.js";

test("the facts are kept on an agent under the office's own two keys", () => {
  expect(FACTS_KEY).toBe("office.facts");
  expect(ASKED_KEY).toBe("office.asked");
});

test("stored facts are read as written: a name, a team, and when each request was asked", () => {
  const stored = {
    [FACTS_KEY]: { name: "Ada", team: "Platform" },
    [ASKED_KEY]: { r1: 1000, r2: 2500 },
    "another.plugin": { name: "not ours" },
  };
  expect(storedFacts(stored)).toEqual({
    name: "Ada",
    team: "Platform",
    asked: { r1: 1000, r2: 2500 },
  });
  expect(storedFacts({ [FACTS_KEY]: { name: "Ada" } })).toEqual({ name: "Ada" });
  expect(storedFacts({ [ASKED_KEY]: { r1: 1000 } })).toEqual({ asked: { r1: 1000 } });
});

test("what is no fact is dropped, and when nothing is left there are no facts", () => {
  expect(storedFacts(undefined)).toBeUndefined();
  expect(storedFacts({})).toBeUndefined();
  for (const value of [null, "Ada", 7, [], {}, { name: 7, team: "" }]) {
    expect(storedFacts({ [FACTS_KEY]: value })).toBeUndefined();
  }
  for (const value of [null, "1000", 7, [1000], {}, { text: "1000" }]) {
    expect(storedFacts({ [ASKED_KEY]: value })).toBeUndefined();
  }
  // Any plugin or script on the host may have written the key: text is tidied like the roster's.
  const loose = { name: "  Ada \n Lovelace ", team: "x".repeat(200), more: true };
  expect(storedFacts({ [FACTS_KEY]: loose })).toEqual({
    name: "Ada Lovelace",
    team: "x".repeat(40),
  });
  expect(storedFacts({ [FACTS_KEY]: { name: "y".repeat(200) } })).toEqual({
    name: "y".repeat(60),
  });
  // A time is a moment in ms: not text, not a number that is none, not before the epoch.
  const times = { ok: 1000, text: "1000", nan: Number.NaN, minus: -1, inf: Infinity };
  expect(storedFacts({ [ASKED_KEY]: times })).toEqual({ asked: { ok: 1000 } });
});

test("no more than twenty request times are read, the newest of them", () => {
  const asked = Object.fromEntries(Array.from({ length: 25 }, (_, at) => [`r${at}`, 1000 + at]));
  const kept = storedFacts({ [ASKED_KEY]: asked })?.asked ?? {};
  expect(Object.keys(kept)).toHaveLength(20);
  expect(kept.r24).toBe(1024);
  expect(kept.r5).toBe(1005);
  expect(kept.r4).toBeUndefined();
});

test("a wait counts from the oldest pending request the facts have a time for", () => {
  const facts = { asked: { r1: 2000, r2: 1000, answered: 5 } };
  expect(askedSince(facts, ["r1", "r2"])).toBe("1970-01-01T00:00:01.000Z");
  expect(askedSince(facts, ["r1", "unheard"])).toBe("1970-01-01T00:00:02.000Z");
  // A time of a request that waits no more says nothing of the one that does.
  expect(askedSince(facts, ["unheard"])).toBeUndefined();
  expect(askedSince(facts, [])).toBeUndefined();
  expect(askedSince({ name: "Ada" }, ["r1"])).toBeUndefined();
  expect(askedSince(undefined, ["r1"])).toBeUndefined();
});

test("the roster's part reads the same for the same name and team, and as nothing for none", () => {
  expect(rosterText({ team: "Platform", name: "Ada" })).toBe(
    rosterText({ name: "Ada", team: "Platform" }),
  );
  expect(rosterText({ name: "Ada" })).not.toBe(rosterText({ name: "Grace" }));
  expect(rosterText({ name: "Ada" })).not.toBe(rosterText({ name: "Ada", team: "Platform" }));
  // A name is never read as a team.
  expect(rosterText({ name: "Ada" })).not.toBe(rosterText({ team: "Ada" }));
  expect(rosterText(undefined)).toBe("");
  expect(rosterText({})).toBe("");
});

test("request times read the same whatever their order, and as nothing for none", () => {
  expect(askedText({ b: 2, a: 1 })).toBe(askedText({ a: 1, b: 2 }));
  expect(askedText({ a: 1 })).not.toBe(askedText({ a: 2 }));
  expect(askedText({ a: 1 })).not.toBe(askedText({ b: 1 }));
  expect(askedText(undefined)).toBe("");
  expect(askedText({})).toBe("");
});
