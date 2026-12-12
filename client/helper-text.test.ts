import { expect, test } from "vitest";
import {
  draftUnchanged,
  elapsedText,
  heldFrom,
  newMentions,
  startsAsCommand,
  withLineAbove,
  sourceGroups,
  sourceLines,
} from "./helper-text.js";
import type { HelperView } from "../shared/contracts.js";

test("only a leading slash is a command: a heading or a bang is plain text", () => {
  expect(startsAsCommand("/clear then")).toBe(true);
  expect(startsAsCommand("  /compact")).toBe(true);
  expect(startsAsCommand("# note")).toBe(false);
  expect(startsAsCommand("!ls")).toBe(false);
  expect(startsAsCommand("Goal\n/not first")).toBe(false);
  expect(withLineAbove("/x")).toBe("Task:\n/x");
});

test("the mentions an edit adds are the @words the draft did not hold", () => {
  expect(newMentions("read @a/b.ts and @c", "see @c")).toEqual(["@a/b.ts"]);
  expect(newMentions("mail me@x.dev, a lone @ too", "")).toEqual([]);
  expect(newMentions("@a @a", "")).toEqual(["@a"]);
});

test("a fetched page with a query keeps the mark, and Streamer mode drops it with the label", () => {
  const sources = [{ kind: "web" as const, label: "a.dev/x", query: true }];
  expect(sourceLines(sources, false)[0]).toMatchObject({ label: "a.dev/x", query: true });
  expect(sourceLines(sources, true)[0]).toMatchObject({ label: null, query: false });
});

test("elapsed time reads m:ss, then h:mm:ss", () => {
  expect(elapsedText(7_400)).toBe("0:07");
  expect(elapsedText(150_000)).toBe("2:30");
  expect(elapsedText(3_723_000)).toBe("1:02:03");
  expect(elapsedText(-5)).toBe("0:00");
});

test("Streamer mode keeps each source's kind and drops its label", () => {
  const sources = [
    { kind: "file" as const, label: "src/secret.ts" },
    { kind: "mcp" as const, label: "jira: BWLT-3525" },
    { kind: "file" as const, label: "docs/a.md" },
  ];
  expect(sourceLines(sources, true).map((line) => line.label)).toEqual([null, null, null]);
  expect(sourceLines(sources, false)[1]?.label).toBe("jira: BWLT-3525");
  expect(sourceGroups(sources)).toEqual([
    { kind: "mcp", count: 1 },
    { kind: "file", count: 2 },
  ]);
});

test("the draft is unchanged only when it is the same text", () => {
  expect(draftUnchanged("do it", "do it")).toBe(true);
  expect(draftUnchanged("do it!", "do it")).toBe(false);
});

test("a turn with no proposal yet keeps the one held", () => {
  const view = { proposal: null, cut: false } as HelperView;
  expect(heldFrom(view, { proposal: "old", cut: false })).toEqual({ proposal: "old", cut: false });
  expect(heldFrom({ ...view, proposal: "new", cut: true }, null)).toEqual({
    proposal: "new",
    cut: true,
  });
});
