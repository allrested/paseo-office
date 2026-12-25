// A group's label is read at a glance: sentence case, 12px, emphasis by weight. Nothing in the
// client is set in tracked capitals.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const root = import.meta.dirname;
const sources = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(
  (file) => /\.tsx?$/.test(file) && !/\.(test|generated)\./.test(file),
);
const holding = (pattern: RegExp) =>
  sources.filter((file) => pattern.test(readFileSync(path.join(root, file), "utf8")));

test("no label is set in capitals or with added tracking", () => {
  expect(holding(/textTransform:\s*"uppercase"|text-transform:\s*uppercase/)).toEqual([]);
  expect(holding(/letterSpacing:\s*(0?\.\d*[1-9]|[1-9])/)).toEqual([]);
});
