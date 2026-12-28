import { expect, test } from "vitest";
import { distinctLabels } from "./distinct-labels.js";

const item = (
  id: string,
  facts: (string | undefined)[] = [],
  label = "master",
  group = "repo",
) => ({
  id,
  label,
  group,
  facts,
});
const labels = (items: ReturnType<typeof item>[]) => [...distinctLabels(items).values()];

test("a name that is the only one of its kind is left as it is", () => {
  expect(labels([item("w1"), item("w2", [], "master", "other")])).toEqual(["master", "master"]);
});

test("two the same are told apart by the first fact that differs for every one of them", () => {
  expect(labels([item("w1", ["api", "main"]), item("w2", ["web", "main"])])).toEqual([
    "master · api",
    "master · web",
  ]);
  expect(labels([item("w1", [undefined, "fix/a"]), item("w2", [undefined, "fix/b"])])).toEqual([
    "master · fix/a",
    "master · fix/b",
  ]);
  // One without the fact stays plain, and so differs from the other.
  expect(labels([item("w1", ["master"]), item("w2", ["spare"])])).toEqual([
    "master",
    "master · spare",
  ]);
});

test("where nothing differs a short end of each id does, long enough to be its own", () => {
  expect(labels([item("wks_aaaa1111", ["x"]), item("wks_bbbb2222", ["x"])])).toEqual([
    "master · 1111",
    "master · 2222",
  ]);
  expect(labels([item("wks_a1111", []), item("wks_b1111", [])])).toEqual([
    "master · a1111",
    "master · b1111",
  ]);
});
