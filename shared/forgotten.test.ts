import { expect, test } from "vitest";
import { forgottenPrompt, removalRefusal, type Forgotten } from "./forgotten.js";

const CLEAN: Forgotten = {
  id: "r1",
  name: "api-old",
  workspaceId: null,
  folder: "/w/api-old",
  branch: "old",
  kind: "linked",
  locked: false,
  unread: false,
  workspaceKind: null,
  changed: 0,
  unpushed: 0,
  stashes: 0,
};

test("a clean, unlocked linked worktree with no agent in it has no reason against removal", () => {
  expect(removalRefusal(CLEAN, 0)).toBeNull();
});

test("each unsafe state has its own reason, and one alone is enough", () => {
  const reasons = [
    removalRefusal({ ...CLEAN, unread: true }, 0),
    removalRefusal({ ...CLEAN, kind: "main" }, 0),
    removalRefusal({ ...CLEAN, workspaceId: "w1" }, 0),
    removalRefusal({ ...CLEAN, locked: true }, 0),
    removalRefusal({ ...CLEAN, changed: 2 }, 0),
    removalRefusal({ ...CLEAN, unpushed: 1 }, 0),
    removalRefusal({ ...CLEAN, stashes: 1 }, 0),
    removalRefusal(CLEAN, 1),
  ];
  expect(reasons.every((reason) => reason !== null)).toBe(true);
  expect(new Set(reasons).size).toBe(reasons.length);
});

test("the reasons come in order: unread, main checkout, workspace, locked, files, commits, stash, agent", () => {
  const everything = {
    ...CLEAN,
    unread: true,
    kind: "main",
    locked: true,
    changed: 1,
    unpushed: 1,
    stashes: 1,
  } as const;
  expect(removalRefusal(everything, 3)).toMatch(/could not be read/);
  expect(removalRefusal({ ...everything, unread: false }, 3)).toMatch(/own checkout/);
  const linked = { ...everything, unread: false, kind: "linked" } as const;
  expect(removalRefusal({ ...linked, workspaceId: "w1" }, 3)).toMatch(/Archive the workspace/);
  expect(removalRefusal(linked, 3)).toMatch(/locked/);
  expect(removalRefusal({ ...linked, locked: false }, 3)).toMatch(/not committed/);
  expect(removalRefusal({ ...CLEAN, unpushed: 1, stashes: 1 }, 3)).toMatch(/no remote/);
  expect(removalRefusal({ ...CLEAN, stashes: 1 }, 3)).toMatch(/stash/);
  expect(removalRefusal(CLEAN, 3)).toMatch(/3 agents have/);
});

test("the prompt says what was found, asks for commit, push or a report, and names the branch only when given", () => {
  const found = { ...CLEAN, changed: 3, unpushed: 2, stashes: 1 };
  expect(forgottenPrompt(found)).toBe(
    "Office notice: this checkout (branch old) has unfinished work: 3 changed files, 2 unpushed commits, 1 stash. Commit it, push it, or report why not. Change nothing else.",
  );
  expect(forgottenPrompt({ ...found, branch: null })).toBe(
    "Office notice: this checkout has unfinished work: 3 changed files, 2 unpushed commits, 1 stash. Commit it, push it, or report why not. Change nothing else.",
  );
});
