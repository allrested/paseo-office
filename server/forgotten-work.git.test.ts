// Remove worktree against a real git: what the fake git of forgotten-work.test.ts cannot say is
// what git itself would delete.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  actOnForgotten,
  nestedRepository,
  readForgotten,
  type ForgottenActPorts,
} from "./forgotten-work.js";
import type { Exec } from "./repo-age.js";

const run = promisify(execFile);
const exec: Exec = (command, args, options) => run(command, args, options);

let base: string;
let main: string;

async function git(cwd: string, ...args: string[]): Promise<void> {
  await run("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd });
}

async function commit(cwd: string, file: string, text: string): Promise<void> {
  await writeFile(join(cwd, file), text);
  await git(cwd, "add", "-A");
  await git(cwd, "commit", "-m", `add ${file}`);
}

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "forgotten-")));
  main = join(base, "main");
  await mkdir(main);
  await git(main, "init", "-b", "main");
  await commit(main, ".gitignore", ".worktrees/\nvendor/\n");
  // A remote that has the commit, so a branch made from it has nothing unpushed.
  await git(base, "init", "--bare", "-b", "main", "remote.git");
  await git(main, "remote", "add", "origin", join(base, "remote.git"));
  await git(main, "push", "-u", "origin", "main");
  await git(main, "worktree", "add", join(base, "outer"), "-b", "outer");
});
afterEach(() => rm(base, { recursive: true, force: true }));

function ports(over: Partial<ForgottenActPorts> = {}): ForgottenActPorts {
  return {
    exec,
    named: true,
    agentFolders: async () => [],
    busyAgent: async () => false,
    restingAgent: async () => null,
    send: async () => undefined,
    startAgent: async () => undefined,
    ...over,
  };
}

/** Checks the main checkout's workspace and gives back the id of `folder`'s row. */
async function rowOf(folder: string): Promise<string> {
  const found = await readForgotten(
    [{ workspaceId: "w1", name: "main", folder: main, workspaceKind: "other" }],
    exec,
  );
  const row = found.find((item) => item.folder === folder);
  expect(row, `a row for ${folder}`).toBeDefined();
  return row?.id ?? "";
}

const outer = () => join(base, "outer");
const press = (id: string, over?: Partial<ForgottenActPorts>) =>
  actOnForgotten({ op: "remove", id, confirm: true }, ports(over));

test("a clean linked worktree is removed, and the files git ignores go with it", async () => {
  await mkdir(join(outer(), "vendor"));
  await writeFile(join(outer(), "vendor", "build.js"), "x");
  const id = await rowOf(outer());
  expect(await press(id)).toEqual({ ok: true });
  expect(existsSync(outer())).toBe(false);
});

test("a dirty worktree nested in the target is refused and keeps its file", async () => {
  const inner = join(outer(), ".worktrees", "inner");
  await git(main, "worktree", "add", inner, "-b", "inner");
  await writeFile(join(inner, "precious.txt"), "mine");
  const id = await rowOf(outer());
  const answer = await press(id);
  expect(answer).toEqual({ ok: false, problem: expect.stringMatching(/inside/) });
  expect(await readFile(join(inner, "precious.txt"), "utf8")).toBe("mine");
});

test("a clone nested in an ignored folder of the target is refused and keeps its file", async () => {
  const clone = join(outer(), "vendor", "clone");
  await mkdir(clone, { recursive: true });
  await git(clone, "init", "-b", "main");
  await commit(clone, "a.txt", "a");
  await writeFile(join(clone, "wip.txt"), "mine");
  const id = await rowOf(outer());
  const answer = await press(id);
  expect(answer).toEqual({ ok: false, problem: expect.stringMatching(/repository inside/) });
  expect(await readFile(join(clone, "wip.txt"), "utf8")).toBe("mine");
});

test("an untracked file is seen even where status.showUntrackedFiles is no", async () => {
  await git(main, "config", "status.showUntrackedFiles", "no");
  await writeFile(join(outer(), "notes.txt"), "mine");
  const id = await rowOf(outer());
  const answer = await press(id);
  expect(answer).toEqual({ ok: false, problem: expect.stringMatching(/not committed/) });
  expect(await readFile(join(outer(), "notes.txt"), "utf8")).toBe("mine");
});

test("the walk finds a .git file or folder below the root, not the root's own, and does not follow links", async () => {
  expect(await nestedRepository(outer())).toBeNull();
  await mkdir(join(outer(), "a", "b"), { recursive: true });
  await writeFile(join(outer(), "a", "b", ".git"), "gitdir: /elsewhere");
  expect(await nestedRepository(outer())).toMatch(/a\/b\/\.git/);
  await rm(join(outer(), "a"), { recursive: true });
  // A link out of the root is not entered: what it points at is not deleted by git.
  const away = join(base, "away");
  await mkdir(join(away, ".git"), { recursive: true });
  await symlink(away, join(outer(), "link"));
  expect(await nestedRepository(outer())).toBeNull();
});

test("a walk that hits its limit, or cannot read a folder, vouches for nothing", async () => {
  await mkdir(join(outer(), "a"));
  await mkdir(join(outer(), "b"));
  expect(await nestedRepository(outer(), 2)).toMatch(/too large/);
  expect(await nestedRepository(join(base, "gone"))).toMatch(/could not be read/);
});

test.each([
  ["skip-worktree", "--skip-worktree"],
  ["assume-unchanged", "--assume-unchanged"],
])(
  "a file marked %s with local edits keeps the worktree from being removed",
  async (_name, flag) => {
    await writeFile(join(outer(), "config.local"), "a");
    await git(outer(), "add", "config.local");
    await git(outer(), "commit", "-m", "config");
    await git(outer(), "push", "origin", "outer");
    await git(outer(), "update-index", flag, "config.local");
    await writeFile(join(outer(), "config.local"), "my edits");
    const id = await rowOf(outer());
    const answer = await press(id);
    expect(answer).toEqual({ ok: false, problem: expect.stringMatching(/told not to watch/) });
    expect(await readFile(join(outer(), "config.local"), "utf8")).toBe("my edits");
  },
);

test("a worktree recorded under a symlinked path is not taken for one no workspace has", async () => {
  const link = join(base, "link-outer");
  await symlink(outer(), link);
  const found = await readForgotten(
    [
      { workspaceId: "w1", name: "main", folder: main, workspaceKind: "other" },
      { workspaceId: "w2", name: "outer", folder: link, workspaceKind: "worktree" },
    ],
    exec,
  );
  expect(found.filter((item) => item.workspaceId === null)).toEqual([]);
});
