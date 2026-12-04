import { expect, test } from "vitest";
import type { OfficeAgent } from "../shared/contracts.js";
import { cacheLine, coldSoon } from "./cache-text.js";

const AT = Date.parse("2026-12-04T03:00:00Z");
const ago = (minutes: number) => new Date(AT - minutes * 60_000).toISOString();

function agent(overrides: Partial<OfficeAgent>): OfficeAgent {
  return {
    id: "a1",
    title: "Ada",
    provider: "claude",
    status: "idle",
    createdAt: ago(600),
    permissions: [],
    ...overrides,
  } as OfficeAgent;
}
const PLAN = { id: "p1", kind: "plan", title: "Plan" } as const;

test("a resting session says how long a reply stays cheap, as a guess", () => {
  expect(cacheLine(agent({ idleSince: ago(18) }), "1h", AT)).toEqual({
    text: "Prompt cache still warm for about 42 min (estimated)",
    soon: false,
  });
  // The last part of a minute is still a minute.
  expect(cacheLine(agent({ idleSince: ago(4.5) }), "5m", AT)?.text).toBe(
    "Prompt cache still warm for about 1 min (estimated)",
  );
});

test("once cold it says what the next message reads again, when the host gave the context's size", () => {
  const context = { usedTokens: 120_400, maxTokens: 200_000 };
  expect(cacheLine(agent({ idleSince: ago(61), context }), "1h", AT)).toEqual({
    text: "Prompt cache gone cold: the next message re-reads about 120k tokens (estimated)",
    soon: false,
  });
  expect(cacheLine(agent({ idleSince: ago(61) }), "1h", AT)?.text).toBe(
    "Prompt cache gone cold (estimated)",
  );
  // A session at home is read the same way: a reply brings it back.
  expect(cacheLine(agent({ status: "closed", idleSince: ago(90) }), "1h", AT)?.text).toBe(
    "Prompt cache gone cold (estimated)",
  );
});

test("nothing is said with the setting off, for an agent at work, or without the turn's end", () => {
  expect(cacheLine(agent({ idleSince: ago(18) }), "off", AT)).toBeNull();
  expect(cacheLine(agent({ status: "running", promptedAt: ago(2) }), "1h", AT)).toBeNull();
  expect(cacheLine(agent({ status: "error", idleSince: ago(2) }), "1h", AT)).toBeNull();
  expect(cacheLine(agent({}), "1h", AT)).toBeNull();
});

test("a session that waits on its owner counts from when it asked", () => {
  const waiting = agent({ status: "running", permissions: [PLAN], permissionSince: ago(20) });
  expect(cacheLine(waiting, "1h", AT)).toEqual({
    text: "Prompt cache still warm for about 40 min (estimated)",
    soon: false,
  });
  expect(coldSoon(waiting, "1h", AT)).toBeNull();
});

test("in its last minutes a waiting session's row says the cache is about to go cold", () => {
  const waiting = agent({ status: "running", permissions: [PLAN], permissionSince: ago(56) });
  expect(coldSoon(waiting, "1h", AT)).toBe("Prompt cache cold in about 4 min (estimated)");
  expect(cacheLine(waiting, "1h", AT)?.soon).toBe(true);
  // A five-minute cache says so in its last minute.
  const short = agent({ status: "running", permissions: [PLAN], permissionSince: ago(4.5) });
  expect(coldSoon(short, "5m", AT)).toBe("Prompt cache cold in about 1 min (estimated)");
  expect(coldSoon(agent({ permissions: [PLAN], permissionSince: ago(3) }), "5m", AT)).toBeNull();
});

test("a row says nothing once the cache is cold, with the setting off, or for a session that only rests", () => {
  const cold = agent({ status: "running", permissions: [PLAN], permissionSince: ago(61) });
  expect(coldSoon(cold, "1h", AT)).toBeNull();
  const soon = agent({ status: "running", permissions: [PLAN], permissionSince: ago(57) });
  expect(coldSoon(soon, "off", AT)).toBeNull();
  expect(coldSoon(agent({ idleSince: ago(57) }), "1h", AT)).toBeNull();
});
