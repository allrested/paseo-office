import { expect, test } from "vitest";
import type { OfficeAgent } from "../shared/contracts.js";
import { coordinatorModels, forgottenText, subModelsText } from "../shared/forgotten.js";
import { forgottenSent, readForgotten } from "./forgotten-work.js";
import type { Exec } from "./repo-age.js";

/** A fake git: what each folder prints for the first argument of a command. */
function fakeGit(repos: Record<string, Record<string, string>>): { exec: Exec; calls: string[] } {
  const calls: string[] = [];
  const exec: Exec = async (_command, args, options) => {
    calls.push(`${options.cwd}: ${args.join(" ")}`);
    expect(options.env.GIT_OPTIONAL_LOCKS).toBe("0");
    const repo = repos[options.cwd];
    if (repo === undefined) throw new Error("not a git repository");
    // A command is answered by its whole line when the repo has one, else by its first word.
    return { stdout: repo[args.join(" ")] ?? repo[args[0] ?? ""] ?? "", stderr: "" };
  };
  return { exec, calls };
}

test("a checkout with changed files, unpushed commits or a stash is listed with its counts", async () => {
  const { exec } = fakeGit({
    "/w/api": { status: " M a.ts\n?? b.ts\n", log: "abc one\n", stash: "stash@{0}: WIP\n" },
    "/w/clean": { status: "", log: "", stash: "" },
  });
  const found = await readForgotten(
    [
      { workspaceId: "w1", name: "shop-api", folder: "/w/api", workspaceKind: "other" },
      { workspaceId: "w2", name: "docs", folder: "/w/clean", workspaceKind: "other" },
      { workspaceId: "w3", name: "gone", folder: "/w/missing", workspaceKind: "other" },
    ],
    exec,
  );
  expect(found).toEqual([
    {
      workspaceId: "w1",
      name: "shop-api",
      folder: "/w/api",
      branch: null,
      kind: "main",
      locked: false,
      workspaceKind: "other",
      changed: 2,
      unpushed: 1,
      stashes: 1,
    },
  ]);
  expect(forgottenText(found[0]!)).toBe("2 changed files, 1 unpushed commit, 1 stash");
});

test("a repository's worktree no workspace has is looked at too, and its stash is counted once", async () => {
  const worktrees = "worktree /w/api\nHEAD abc\n\nworktree /w/api-old\nHEAD def\n";
  const { exec } = fakeGit({
    "/w/api": {
      status: "",
      log: "",
      stash: "stash@{0}: WIP\n",
      worktree: worktrees,
      "rev-parse": "/w/api/.git\n",
    },
    "/w/api-old": {
      status: " M old.ts\n",
      log: "",
      stash: "stash@{0}: WIP\n",
      "rev-parse": "/w/api/.git\n",
    },
  });
  expect(
    await readForgotten(
      [{ workspaceId: "w1", name: "shop-api", folder: "/w/api", workspaceKind: "worktree" }],
      exec,
    ),
  ).toMatchObject([
    { workspaceId: "w1", name: "shop-api", changed: 0, unpushed: 0, stashes: 1 },
    {
      workspaceId: null,
      name: "api-old",
      workspaceKind: null,
      changed: 1,
      unpushed: 0,
      stashes: 0,
    },
  ]);
});

const MAIN = {
  workspaceId: "w1",
  name: "shop-api",
  folder: "/w/api",
  workspaceKind: "other",
} as const;

test("a place is listed with its folder and branch, and a linked worktree is told from the main checkout", async () => {
  const { exec } = fakeGit({
    "/w/api": {
      status: " M a.ts\n",
      "rev-parse --abbrev-ref HEAD": "main\n",
      "rev-parse --git-dir": ".git\n",
      "rev-parse --git-common-dir": ".git\n",
      worktree:
        "worktree /w/api\nHEAD abc\nbranch refs/heads/main\n\nworktree /w/api-fix\nHEAD def\n",
    },
    "/w/api-fix": {
      status: " M b.ts\n",
      "rev-parse --abbrev-ref HEAD": "fix/login\n",
      "rev-parse --git-dir": "/w/api/.git/worktrees/api-fix\n",
      "rev-parse --git-common-dir": "/w/api/.git\n",
      worktree:
        "worktree /w/api\nHEAD abc\n\nworktree /w/api-fix\nHEAD def\nlocked moved for now\n",
    },
  });
  expect(await readForgotten([MAIN], exec)).toMatchObject([
    { folder: "/w/api", branch: "main", kind: "main", locked: false, workspaceKind: "other" },
    {
      folder: "/w/api-fix",
      branch: "fix/login",
      kind: "linked",
      locked: true,
      workspaceKind: null,
    },
  ]);
});

test("a bare locked line locks the worktree, and the lock of another worktree does not", async () => {
  const { exec } = fakeGit({
    "/w/api": {
      status: " M a.ts\n",
      worktree: "worktree /w/other\nlocked\n\nworktree /w/api\nHEAD abc\n",
    },
    "/w/b": { status: " M a.ts\n", worktree: "worktree /w/b\nlocked\n" },
  });
  const found = await readForgotten([MAIN, { ...MAIN, workspaceId: "w2", folder: "/w/b" }], exec);
  expect(found.map((item) => item.locked)).toEqual([false, true]);
});

test("a detached HEAD has no branch", async () => {
  const { exec } = fakeGit({
    "/w/api": { status: " M a.ts\n", "rev-parse --abbrev-ref HEAD": "HEAD\n" },
  });
  expect((await readForgotten([MAIN], exec))[0]?.branch).toBeNull();
});

test("a client is sent no folder and no branch while Streamer mode is on, and no folder-made name", () => {
  const item = {
    name: "shop-api",
    workspaceId: "w1",
    folder: "/home/me/secret-client/api",
    branch: "fix/acme-login",
    kind: "main" as const,
    locked: false,
    workspaceKind: "other" as const,
    changed: 1,
    unpushed: 0,
    stashes: 0,
  };
  const orphan = { ...item, workspaceId: null, name: "secret-client-old" };
  expect(forgottenSent([item, orphan], true)).toEqual([item, orphan]);
  const held = forgottenSent([item, orphan], false);
  expect(held.map((row) => [row.name, row.folder, row.branch])).toEqual([
    ["shop-api", null, null],
    ["A worktree", null, null],
  ]);
  expect(JSON.stringify(held)).not.toContain("secret-client");
  expect(JSON.stringify(held)).not.toContain("acme");
});

test("a coordinator is listed with its model and the models its sub-agents run on", () => {
  const agent = (id: string, patch: Partial<OfficeAgent>): OfficeAgent => ({
    id,
    title: `Agent ${id}`,
    provider: "claude",
    model: null,
    status: "running",
    workspaceId: null,
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-11-23T00:00:00.000Z",
    ...patch,
  });
  const found = coordinatorModels([
    agent("lead", { model: "opus" }),
    agent("s1", { parentAgentId: "lead", model: "sonnet" }),
    agent("s2", { parentAgentId: "lead", model: "sonnet" }),
    agent("s3", { parentAgentId: "lead", model: "haiku" }),
    agent("s4", { parentAgentId: "lead", model: "haiku", status: "closed" }),
    agent("solo", { model: "opus" }),
  ]);
  expect(found).toEqual([
    {
      id: "lead",
      name: "Agent lead",
      model: "opus",
      subs: [
        { model: "sonnet", count: 2 },
        { model: "haiku", count: 1 },
      ],
    },
  ]);
  expect(subModelsText(found[0]!.subs)).toBe("2 on sonnet, 1 on haiku");
});
