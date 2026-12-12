import { expect, test } from "vitest";
import {
  atPaths,
  draftUnchanged,
  elapsedText,
  heldFrom,
  sourceGroups,
  sourceLines,
} from "./helper-text.js";
import type { HelperView } from "../shared/contracts.js";

test("an @ that starts a word and names a path or a name is found, an address is not", () => {
  expect(atPaths("read @src/app.ts and (@./notes.md), mail me@example.com")).toEqual([
    "@src/app.ts",
    "@./notes.md",
  ]);
  expect(atPaths("see @~/.ssh/id_rsa\n@C:\\x")).toEqual(["@~/.ssh/id_rsa", "@C:\\x"]);
  expect(atPaths("nothing, an @ alone, or a@b")).toEqual([]);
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
