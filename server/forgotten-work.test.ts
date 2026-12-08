import { expect, test, vi } from "vitest";
import type { OfficeAgent } from "../shared/contracts.js";
import {
  coordinatorModels,
  forgottenText,
  subModelsText,
  type Forgotten,
} from "../shared/forgotten.js";
import {
  actOnForgotten,
  forgottenPlace,
  forgottenSent,
  readForgotten,
  type Checkout,
  type ForgottenActPorts,
} from "./forgotten-work.js";
import type { Exec } from "./repo-age.js";

/** What a fake repository answers by the whole command line; `null` is a git that fails. */
type Repo = Record<string, string | null>;

/** A fake git: each folder answers a command by its exact arguments, and a missing one by silence. */
function fakeGit(repos: Record<string, Repo>): Exec {
  return async (_command, args, options) => {
    expect(options.env.GIT_OPTIONAL_LOCKS).toBe("0");
    const repo = repos[options.cwd];
    if (repo === undefined) throw new Error("not a git repository");
    const answer = repo[args.join(" ")];
    if (answer === null) throw new Error("git failed");
    return { stdout: answer ?? "", stderr: "" };
  };
}

/** `git worktree list --porcelain -z`: each block's fields end with NUL, the block with another. */
function listing(...blocks: string[][]): string {
  return blocks.map((fields) => `${fields.join("\0")}\0\0`).join("");
}

const BRANCH = "rev-parse --abbrev-ref HEAD";
const COMMON = "rev-parse --git-common-dir";
const LIST = "worktree list --porcelain -z";
const LOG = "log --oneline HEAD --not --remotes";

/** A repository's main checkout at `/w/api`, with a dirty file. */
const API_STATUS = "status --porcelain --untracked-files=all --ignore-submodules=none";
const API: Repo = {
  [API_STATUS]: " M a.ts\n",
  [BRANCH]: "main\n",
  [COMMON]: ".git\n",
  [LIST]: listing(["worktree /w/api", "HEAD abc", "branch refs/heads/main"]),
};

const real = async (path: string) => path;
const MAIN = {
  workspaceId: "w1",
  name: "shop-api",
  folder: "/w/api",
  workspaceKind: "other",
} as const;

/** A row as the test expects it: the id is random, so it is checked apart. */
function rowsOf(found: Forgotten[]): Omit<Forgotten, "id">[] {
  return found.map(({ id: _id, ...row }) => row);
}

function expected(patch: Partial<Forgotten>): Omit<Forgotten, "id"> {
  return {
    name: "shop-api",
    workspaceId: "w1",
    folder: "/w/api",
    branch: "main",
    kind: "main",
    locked: false,
    unread: false,
    workspaceKind: "other",
    changed: 1,
    unpushed: 0,
    stashes: 0,
    ...patch,
  };
}

test("a checkout with changed files, unpushed commits or a stash is listed with its counts", async () => {
  const exec = fakeGit({
    "/w/api": {
      ...API,
      [API_STATUS]: " M a.ts\n?? b.ts\n",
      [LOG]: "abc one\n",
      "stash list": "stash@{0}: WIP\n",
    },
    "/w/clean": { ...API, [API_STATUS]: "", [LIST]: listing(["worktree /w/clean"]) },
  });
  const found = await readForgotten(
    [MAIN, { workspaceId: "w2", name: "docs", folder: "/w/clean", workspaceKind: "other" }],
    exec,
    real,
  );
  expect(rowsOf(found)).toEqual([expected({ changed: 2, unpushed: 1, stashes: 1 })]);
  expect(forgottenText(found[0]!)).toBe("2 changed files, 1 unpushed commit, 1 stash");
});

test("a linked worktree is told from the main checkout, and a lock is read for the right folder", async () => {
  const both = listing(
    ["worktree /w/api", "HEAD abc", "branch refs/heads/main"],
    ["worktree /w/api-fix", "HEAD def", "branch refs/heads/fix/login", "locked moved for now"],
    ["worktree /w/api-det", "HEAD 123", "detached"],
  );
  const exec = fakeGit({
    "/w/api": { ...API, [LIST]: both },
    "/w/api-fix": { ...API, [BRANCH]: "fix/login\n", [COMMON]: "/w/api/.git\n", [LIST]: both },
    "/w/api-det": { ...API, [BRANCH]: "HEAD\n", [COMMON]: "/w/api/.git\n", [LIST]: both },
  });
  expect(rowsOf(await readForgotten([MAIN], exec, real))).toEqual([
    expected({}),
    expected({
      name: "api-fix",
      workspaceId: null,
      folder: "/w/api-fix",
      branch: "fix/login",
      kind: "linked",
      locked: true,
      workspaceKind: null,
    }),
    expected({
      name: "api-det",
      workspaceId: null,
      folder: "/w/api-det",
      branch: null,
      kind: "linked",
      workspaceKind: null,
    }),
  ]);
});

test("a bare lock, a prunable or bare entry and a lock on another worktree are read as they are", async () => {
  const listed = listing(
    ["worktree /w/other", "bare"],
    ["worktree /w/gone", "HEAD abc", "prunable gitdir file points to non-existent location"],
    ["worktree /w/api", "HEAD abc", "branch refs/heads/main", "locked"],
    ["worktree /w/b", "HEAD abc", "branch refs/heads/b"],
  );
  const exec = fakeGit({
    "/w/api": { ...API, [LIST]: listed },
    "/w/b": { ...API, [BRANCH]: "b\n", [LIST]: listed },
  });
  const found = rowsOf(await readForgotten([MAIN], exec, real));
  // The bare and the prunable entries have no checkout to read; the first listed is the main one.
  expect(found.map((row) => [row.folder, row.kind, row.locked])).toEqual([
    ["/w/api", "linked", true],
    ["/w/b", "linked", false],
  ]);
});

test("a path with spaces or a newline is whole, and its dirty worktree is not left out", async () => {
  const listed = listing(
    ["worktree /w/api", "HEAD abc"],
    ["worktree /w/my tree", "HEAD abc"],
    ["worktree /w/line\nbreak", "HEAD abc"],
  );
  const exec = fakeGit({
    "/w/api": { ...API, [API_STATUS]: "", [LIST]: listed },
    "/w/my tree": { ...API, [COMMON]: "/w/api/.git\n", [LIST]: listed },
    "/w/line\nbreak": { ...API, [COMMON]: "/w/api/.git\n", [LIST]: listed },
  });
  const found = await readForgotten([MAIN], exec, real);
  expect(found.map((row) => [row.folder, row.kind, row.unread])).toEqual([
    ["/w/my tree", "linked", false],
    ["/w/line\nbreak", "linked", false],
  ]);
});

test("a symlinked workspace folder and a sub-folder are matched by real path", async () => {
  const links: Record<string, string> = {
    "/link/api": "/w/api",
    "/w/api/packages/web": "/w/api/packages/web",
    "/w/api": "/w/api",
    "/w/api-fix": "/w/api-fix",
    "/link/fix": "/w/api-fix",
  };
  const resolved = async (path: string) => links[path] ?? path;
  const listed = listing(
    ["worktree /w/api", "HEAD a"],
    ["worktree /w/api-fix", "HEAD b", "locked"],
  );
  const exec = fakeGit({
    "/link/api": { ...API, [LIST]: listed },
    "/w/api/packages/web": { ...API, [LIST]: listed },
    "/link/fix": { ...API, [COMMON]: "/w/api/.git\n", [LIST]: listed },
  });
  const found = await readForgotten(
    [
      { ...MAIN, folder: "/link/api" },
      { ...MAIN, workspaceId: "w2", name: "web", folder: "/w/api/packages/web" },
      { ...MAIN, workspaceId: "w3", name: "fix", folder: "/link/fix" },
    ],
    exec,
    resolved,
  );
  // Neither the link nor the sub-folder is a linked worktree; the linked one's lock is its own.
  expect(found.filter((row) => !row.unread).map((row) => [row.name, row.kind, row.locked])).toEqual(
    [
      ["shop-api", "main", false],
      ["web", "main", false],
      ["fix", "linked", true],
    ],
  );
});

/** Each read of a dirty checkout, failing on its own: the row stays and says it was not read. */
test.each([
  ["status", API_STATUS],
  ["log", LOG],
  ["stash", "stash list"],
  ["the branch", BRANCH],
  ["the common dir", COMMON],
  ["the worktree list (an old git without -z)", LIST],
])("a failed read of %s leaves the row, unread, and not as a clean one", async (_what, command) => {
  const exec = fakeGit({ "/w/api": { ...API, [command]: null } });
  const found = await readForgotten([MAIN], exec, real);
  expect(found).toHaveLength(1);
  expect(found[0]?.unread).toBe(true);
});

test("a folder git cannot read at all is listed unread, and a read that worked is not", async () => {
  const exec = fakeGit({ "/w/api": API });
  const found = await readForgotten(
    [MAIN, { ...MAIN, workspaceId: "w3", name: "gone", folder: "/w/missing" }],
    exec,
    real,
  );
  expect(found.map((row) => [row.name, row.unread])).toEqual([
    ["shop-api", false],
    ["gone", true],
  ]);
});

test("a folder whose real path cannot be found is unread", async () => {
  const exec = fakeGit({ "/w/api": API });
  const found = await readForgotten([MAIN], exec, async () => {
    throw new Error("ENOENT");
  });
  expect(found[0]?.unread).toBe(true);
});

test("a repository's stash is counted once across its worktrees", async () => {
  const listed = listing(["worktree /w/api", "HEAD a"], ["worktree /w/api-old", "HEAD b"]);
  const exec = fakeGit({
    "/w/api": { ...API, [API_STATUS]: "", "stash list": "stash@{0}: WIP\n", [LIST]: listed },
    "/w/api-old": {
      ...API,
      [COMMON]: "/w/api/.git\n",
      "stash list": "stash@{0}: WIP\n",
      [LIST]: listed,
    },
  });
  expect(rowsOf(await readForgotten([MAIN], exec, real))).toEqual([
    expected({ changed: 0, stashes: 1 }),
    expected({
      name: "api-old",
      workspaceId: null,
      folder: "/w/api-old",
      kind: "linked",
      workspaceKind: null,
    }),
  ]);
});

test("each row has a random id the last check can look up, and the next check replaces it", async () => {
  const exec = fakeGit({ "/w/api": API });
  const first = await readForgotten([MAIN], exec, real);
  const id = first[0]?.id ?? "";
  expect(id).not.toContain("api");
  expect(forgottenPlace(id)).toEqual({ ...MAIN });
  expect(forgottenPlace("nope")).toBeNull();
  const second = await readForgotten([MAIN], exec, real);
  expect(second[0]?.id).not.toBe(id);
  expect(forgottenPlace(id)).toBeNull();
  expect(forgottenPlace(second[0]?.id ?? "")).toEqual({ ...MAIN });
});

test("a client is sent no folder and no branch while Streamer mode is on, and no folder-made name", () => {
  const item: Forgotten = {
    id: "r1",
    name: "shop-api",
    workspaceId: "w1",
    folder: "/home/me/secret-client/api",
    branch: "fix/acme-login",
    kind: "main",
    locked: false,
    unread: false,
    workspaceKind: "other",
    changed: 1,
    unpushed: 0,
    stashes: 0,
  };
  const orphan = { ...item, id: "r2", workspaceId: null, name: "secret-client-old" };
  expect(forgottenSent([item, orphan], true)).toEqual([item, orphan]);
  const held = forgottenSent([item, orphan], false);
  expect(held.map((row) => [row.id, row.name, row.folder, row.branch])).toEqual([
    ["r1", "shop-api", null, null],
    ["r2", "A worktree", null, null],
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

// Acting on a row: Give to an agent, and Remove worktree.

/** The linked worktree's state, as git would answer in it; the test changes it between calls. */
interface Linked {
  status: string | null;
  log: string;
  stash: string;
  locked: boolean;
}
const DIRTY: Linked = { status: " M a.ts\n", log: "", stash: "", locked: false };
const CLEAN: Linked = { status: "", log: "", stash: "", locked: false };

function linkedRepos(linked: Linked): Record<string, Repo> {
  const both = listing(
    ["worktree /w/api", "HEAD abc", "branch refs/heads/main"],
    [
      "worktree /w/api-old",
      "HEAD def",
      "branch refs/heads/old",
      ...(linked.locked ? ["locked"] : []),
    ],
  );
  return {
    "/w/api": { ...API, [API_STATUS]: "", [LIST]: both },
    "/w/api-old": {
      [API_STATUS]: linked.status,
      [LOG]: linked.log,
      "stash list": linked.stash,
      [BRANCH]: "old\n",
      [COMMON]: "/w/api/.git\n",
      [LIST]: both,
    },
  };
}

interface Called {
  command: string;
  args: string[];
  options: Parameters<Exec>[2];
}

/** A fake git for the reads, and a record of each `worktree remove`, which `refusal` may refuse. */
function rig(initial: Linked) {
  let linked = initial;
  const removes: Called[] = [];
  let refusal: unknown = null;
  const reads = (state: Linked) => fakeGit(linkedRepos(state));
  const exec: Exec = async (command, args, options) => {
    if (args[0] === "worktree" && args[1] === "remove") {
      removes.push({ command, args, options });
      if (refusal !== null) throw refusal;
      return { stdout: "", stderr: "" };
    }
    return reads(linked)(command, args, options);
  };
  return {
    exec,
    removes,
    now: (next: Linked) => {
      linked = next;
    },
    gitRefuses: (error: unknown) => {
      refusal = error;
    },
  };
}

function portsOf(exec: Exec, over: Partial<ForgottenActPorts> = {}): ForgottenActPorts {
  return {
    exec,
    real,
    named: true,
    agentFolders: async () => [],
    busyAgent: async () => false,
    restingAgent: async () => null,
    nested: async () => null,
    send: async () => undefined,
    startAgent: async () => undefined,
    ...over,
  };
}

/** Checks, and gives back the id of the worktree's row. */
async function checkedRow(exec: Exec, workspaces: Checkout[] = [MAIN]): Promise<string> {
  const found = await readForgotten(workspaces, exec, real);
  const row = found.find((item) => item.folder === "/w/api-old");
  expect(row).toBeDefined();
  return row?.id ?? "";
}

const REASONS: [string, Partial<Linked>, RegExp][] = [
  ["a locked worktree", { locked: true }, /locked/],
  ["a file not committed", { status: "?? new.ts\n" }, /not committed/],
  ["a commit no remote has", { log: "abc one\n" }, /on no remote/],
  ["a stash", { stash: "stash@{0}: WIP\n" }, /stash/],
  ["a place git cannot read", { status: null }, /could not be read/],
];

test.each(REASONS)(
  "Remove refuses %s by its own reason and runs no git remove",
  async (_name, patch, words) => {
    const git = rig(DIRTY);
    const id = await checkedRow(git.exec);
    git.now({ ...CLEAN, ...patch });
    const answer = await actOnForgotten({ op: "remove", id, confirm: true }, portsOf(git.exec));
    expect(answer).toEqual({ ok: false, problem: expect.stringMatching(words) });
    expect(git.removes).toEqual([]);
  },
);

test("Remove refuses an agent of any state in the folder or inside it, and an agent list it cannot read", async () => {
  const git = rig(DIRTY);
  const id = await checkedRow(git.exec);
  git.now(CLEAN);
  const problems: string[] = [];
  const press = async (over: Partial<ForgottenActPorts>, at = id) => {
    const answer = await actOnForgotten(
      { op: "remove", id: at, confirm: true },
      portsOf(git.exec, over),
    );
    expect(answer.ok).toBe(false);
    problems.push("problem" in answer ? answer.problem : "");
  };
  await press({ agentFolders: async () => ["/w/api-old"] });
  await press({ agentFolders: async () => ["/w/api-old/packages/web"] });
  await press({ agentFolders: async () => ["/w/elsewhere", "/w/api-old"] });
  await press({
    agentFolders: async () => {
      throw new Error("daemon gone");
    },
  });
  expect(problems[0]).toMatch(/1 agent has this folder/);
  expect(problems[1]).toMatch(/1 agent has this folder/);
  expect(problems[2]).toMatch(/1 agent has this folder/);
  expect(problems[3]).toMatch(/agents could not be listed/);
  expect(git.removes).toEqual([]);
});

test("a clean linked worktree is removed by git with exactly these arguments, in the main checkout, no shell, no force", async () => {
  const git = rig(DIRTY);
  const id = await checkedRow(git.exec);
  git.now(CLEAN);
  const answer = await actOnForgotten({ op: "remove", id, confirm: true }, portsOf(git.exec));
  expect(answer).toEqual({ ok: true });
  expect(git.removes).toHaveLength(1);
  const [call] = git.removes;
  expect(call?.command).toBe("git");
  expect(call?.args).toEqual(["worktree", "remove", "--", "/w/api-old"]);
  expect(call?.options.cwd).toBe("/w/api");
  expect(call?.options).not.toHaveProperty("shell");
  expect(call?.options.timeout).toBe(120_000);
});

test("git's own refusal is the answer, in its words", async () => {
  const git = rig(DIRTY);
  const id = await checkedRow(git.exec);
  git.now(CLEAN);
  git.gitRefuses(
    Object.assign(new Error("Command failed"), {
      stderr:
        "fatal: '/w/api-old' contains modified or untracked files, use --force to delete it\n",
    }),
  );
  const answer = await actOnForgotten({ op: "remove", id, confirm: true }, portsOf(git.exec));
  expect(answer).toEqual({
    ok: false,
    problem: "fatal: '/w/api-old' contains modified or untracked files, use --force to delete it",
  });
});

test("while Streamer mode is on, git's refusal does not carry the folder", async () => {
  const git = rig(DIRTY);
  const id = await checkedRow(git.exec);
  git.now(CLEAN);
  git.gitRefuses(Object.assign(new Error("x"), { stderr: "fatal: '/w/api-old' is dirty" }));
  const answer = await actOnForgotten(
    { op: "remove", id, confirm: true },
    portsOf(git.exec, { named: false }),
  );
  expect(answer).toEqual({ ok: false, problem: "fatal: 'the worktree' is dirty" });
});

test("a remove without confirm, and an id the last check did not issue, run nothing", async () => {
  const git = rig(DIRTY);
  const id = await checkedRow(git.exec);
  git.now(CLEAN);
  const ports = portsOf(git.exec);
  expect(await actOnForgotten({ op: "remove", id }, ports)).toEqual({
    ok: false,
    problem: "Needs a second press.",
  });
  expect(await actOnForgotten({ op: "remove", id, confirm: false }, ports)).toMatchObject({
    ok: false,
  });
  const stale = await actOnForgotten({ op: "remove", id: "not-an-id", confirm: true }, ports);
  expect(stale).toEqual({ ok: false, problem: expect.stringMatching(/Check again/) });
  expect(await actOnForgotten({ op: "give", id: "not-an-id" }, ports)).toEqual(stale);
  expect(git.removes).toEqual([]);
});

test("a worktree a Paseo workspace has is not removed from here, and nothing is archived", async () => {
  const git = rig(DIRTY);
  const owned: Checkout = {
    workspaceId: "w2",
    name: "api-old",
    folder: "/w/api-old",
    workspaceKind: "worktree",
  };
  const id = await checkedRow(git.exec, [MAIN, owned]);
  git.now(CLEAN);
  const answer = await actOnForgotten({ op: "remove", id, confirm: true }, portsOf(git.exec));
  expect(answer).toEqual({
    ok: false,
    problem: expect.stringMatching(/Archive the workspace in Paseo/),
  });
  expect(git.removes).toEqual([]);
});

test("a clean linked worktree no workspace has is listed as removable; a clean checkout is not", async () => {
  const git = rig(CLEAN);
  const found = await readForgotten([MAIN], git.exec, real);
  expect(rowsOf(found)).toEqual([
    expected({
      name: "api-old",
      workspaceId: null,
      folder: "/w/api-old",
      branch: "old",
      kind: "linked",
      workspaceKind: null,
      changed: 0,
    }),
  ]);
  const owned: Checkout = { ...MAIN, workspaceId: "w2", name: "api-old", folder: "/w/api-old" };
  expect(await readForgotten([MAIN, owned], git.exec, real)).toEqual([]);
});

test("every read of a checkout asks for untracked files and submodules whatever the repository's own settings", async () => {
  const asked: string[][] = [];
  const spy: Exec = async (command, args, options) => {
    if (args[0] === "status") asked.push(args);
    return fakeGit({ "/w/api": API })(command, args, options);
  };
  await readForgotten([MAIN], spy, real);
  expect(asked).toEqual([
    ["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"],
  ]);
  const git = rig(DIRTY);
  const row = await checkedRow(git.exec);
  asked.length = 0;
  const watching: Exec = (command, args, options) => {
    if (args[0] === "status") asked.push(args);
    return git.exec(command, args, options);
  };
  git.now(CLEAN);
  await actOnForgotten({ op: "remove", id: row, confirm: true }, portsOf(watching));
  expect(asked).toEqual([
    ["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"],
  ]);
});

test("a worktree inside the target is refused, and so is anything the walk cannot vouch for", async () => {
  const git = rig(CLEAN);
  const id = await checkedRow(git.exec);
  const both = listing(
    ["worktree /w/api", "HEAD a"],
    ["worktree /w/api-old", "HEAD b"],
    ["worktree /w/api-old/.worktrees/inner", "HEAD c"],
  );
  const nestedRepos = linkedRepos(CLEAN);
  for (const folder of ["/w/api", "/w/api-old"]) {
    nestedRepos[folder] = { ...nestedRepos[folder], [LIST]: both };
  }
  const exec: Exec = (command, args, options) =>
    args[1] === "remove"
      ? git.exec(command, args, options)
      : fakeGit(nestedRepos)(command, args, options);
  const answer = await actOnForgotten({ op: "remove", id, confirm: true }, portsOf(exec));
  expect(answer).toEqual({ ok: false, problem: expect.stringMatching(/Another worktree.*inside/) });
  const walked = await actOnForgotten(
    { op: "remove", id, confirm: true },
    portsOf(git.exec, {
      nested: async () =>
        "There is a repository inside this folder, at /w/api-old/vendor/clone/.git.",
    }),
  );
  expect(walked).toEqual({ ok: false, problem: expect.stringMatching(/repository inside/) });
  expect(git.removes).toEqual([]);
});

test("an agent folder that resolves into the worktree counts, and a sibling with the same prefix does not", async () => {
  const git = rig(CLEAN);
  const id = await checkedRow(git.exec);
  const resolves = async (path: string) => (path === "/w/link" ? "/w/api-old/packages/web" : path);
  const press = (agentFolder: string) =>
    actOnForgotten(
      { op: "remove", id, confirm: true },
      portsOf(git.exec, { real: resolves, agentFolders: async () => [agentFolder] }),
    );
  expect(await press("/w/link")).toEqual({
    ok: false,
    problem: expect.stringMatching(/1 agent has this folder/),
  });
  expect(git.removes).toEqual([]);
  expect(await press("/w/api-old2")).toEqual({ ok: true });
  expect(git.removes).toHaveLength(1);
});

test("a git killed or timed out says the removal may be partial, reads the folder again and allows 120 s", async () => {
  const git = rig(CLEAN);
  const id = await checkedRow(git.exec);
  git.gitRefuses(
    Object.assign(new Error("timed out"), { killed: true, signal: "SIGTERM", stderr: "" }),
  );
  const answer = await actOnForgotten({ op: "remove", id, confirm: true }, portsOf(git.exec));
  expect(answer).toEqual({
    ok: false,
    problem: expect.stringMatching(/interrupted and may be partial/),
  });
  expect(git.removes[0]?.options.timeout).toBe(120_000);
  expect(git.removes[0]?.options.timeout).toBeGreaterThan(30_000);
});

test("an unexpected failure does not carry the folder while Streamer mode is on", async () => {
  const git = rig(CLEAN);
  const id = await checkedRow(git.exec);
  const boom = portsOf(git.exec, {
    named: false,
    real: async (path) => (path === "/w/api-old" ? "/real/api-old" : path),
    agentFolders: async () => {
      throw new Error("cannot list /w/api-old nor /real/api-old");
    },
  });
  const answer = await actOnForgotten({ op: "remove", id, confirm: true }, boom);
  expect(JSON.stringify(answer)).not.toContain("api-old");
  const unexpected = await actOnForgotten(
    { op: "give", id },
    {
      ...boom,
      restingAgent: async () => {
        throw new Error("daemon failed in /w/api-old (/real/api-old)");
      },
    },
  );
  expect(unexpected).toMatchObject({ ok: false });
  expect(JSON.stringify(unexpected)).not.toContain("api-old");
});

test("Give sends the prompt to a resting agent of the workspace, and starts one only when none rests", async () => {
  const git = rig(DIRTY);
  const owned: Checkout = { ...MAIN, workspaceId: "w2", name: "api-old", folder: "/w/api-old" };
  const id = await checkedRow(git.exec, [{ ...MAIN, name: "x" }, owned]);
  const send = vi.fn(async () => undefined);
  const startAgent = vi.fn(async () => undefined);
  const prompt =
    "Office notice: this checkout (branch old) has unfinished work: 1 changed file. Commit it, push it, or report why not. Change nothing else.";
  const resting = portsOf(git.exec, { restingAgent: async () => "a1", send, startAgent });
  expect(await actOnForgotten({ op: "give", id }, resting)).toEqual({ ok: true });
  expect(send).toHaveBeenCalledExactlyOnceWith("a1", prompt);
  expect(startAgent).not.toHaveBeenCalled();
  const none = portsOf(git.exec, { send, startAgent });
  expect(await actOnForgotten({ op: "give", id }, none)).toEqual({ ok: true });
  expect(startAgent).toHaveBeenCalledExactlyOnceWith({
    workspaceId: "w2",
    folder: "/w/api-old",
    prompt,
  });
  expect(send).toHaveBeenCalledTimes(1);
});

test("Give names no branch while Streamer mode is on, says what is true now, and starts nothing for a row with no workspace", async () => {
  const git = rig(DIRTY);
  const owned: Checkout = { ...MAIN, workspaceId: "w2", name: "api-old", folder: "/w/api-old" };
  const id = await checkedRow(git.exec, [{ ...MAIN, name: "x" }, owned]);
  const send = vi.fn(async () => undefined);
  const startAgent = vi.fn(async () => undefined);
  git.now({ ...DIRTY, status: " M a\n M b\n", log: "abc one\n" });
  const held = portsOf(git.exec, {
    named: false,
    restingAgent: async () => "a1",
    send,
    startAgent,
  });
  await actOnForgotten({ op: "give", id }, held);
  expect(send).toHaveBeenCalledExactlyOnceWith(
    "a1",
    "Office notice: this checkout has unfinished work: 2 changed files, 1 unpushed commit. Commit it, push it, or report why not. Change nothing else.",
  );
  // Clean now, or unread: nothing is sent.
  git.now(CLEAN);
  expect(await actOnForgotten({ op: "give", id }, held)).toEqual({
    ok: false,
    problem: "Nothing is unfinished here now.",
  });
  git.now({ ...CLEAN, status: null });
  expect(await actOnForgotten({ op: "give", id }, held)).toMatchObject({ ok: false });
  expect(send).toHaveBeenCalledTimes(1);
  // A worktree no workspace has.
  git.now(DIRTY);
  const orphan = await checkedRow(git.exec);
  expect(await actOnForgotten({ op: "give", id: orphan }, held)).toEqual({
    ok: false,
    problem: expect.stringMatching(/no agent to give it to/),
  });
  expect(startAgent).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledTimes(1);
});

test("Give is refused while an agent of the workspace is at work, so a second press starts no second agent", async () => {
  const git = rig(DIRTY);
  const owned: Checkout = { ...MAIN, workspaceId: "w2", name: "api-old", folder: "/w/api-old" };
  const id = await checkedRow(git.exec, [{ ...MAIN, name: "x" }, owned]);
  const send = vi.fn(async () => undefined);
  const startAgent = vi.fn(async () => undefined);
  const busy = portsOf(git.exec, { busyAgent: async () => true, send, startAgent });
  expect(await actOnForgotten({ op: "give", id }, busy)).toEqual({
    ok: false,
    problem: expect.stringMatching(/at work/),
  });
  expect(send).not.toHaveBeenCalled();
  expect(startAgent).not.toHaveBeenCalled();
});

test("the press refuses when it cannot read which files git is told not to watch", async () => {
  const git = rig(CLEAN);
  const id = await checkedRow(git.exec);
  const asked: string[][] = [];
  const exec: Exec = (command, args, options) => {
    if (args[0] === "ls-files") {
      asked.push(args);
      throw new Error("maxBuffer exceeded");
    }
    return git.exec(command, args, options);
  };
  const answer = await actOnForgotten({ op: "remove", id, confirm: true }, portsOf(exec));
  expect(answer).toEqual({ ok: false, problem: expect.stringMatching(/told not to watch/) });
  expect(asked).toEqual([["ls-files", "-v", "-z"]]);
  expect(git.removes).toEqual([]);
});

test("a tag of skip-worktree or a lowercase tag refuses, an ordinary one does not", async () => {
  const git = rig(CLEAN);
  const id = await checkedRow(git.exec);
  const withFiles =
    (out: string): Exec =>
    (command, args, options) =>
      args[0] === "ls-files"
        ? Promise.resolve({ stdout: out, stderr: "" })
        : git.exec(command, args, options);
  for (const out of ["H a.ts\0S b.ts\0", "H a.ts\0h b.ts\0", "s c.ts\0"]) {
    const answer = await actOnForgotten(
      { op: "remove", id, confirm: true },
      portsOf(withFiles(out)),
    );
    expect(answer).toMatchObject({ ok: false });
  }
  expect(git.removes).toEqual([]);
  expect(
    await actOnForgotten(
      { op: "remove", id, confirm: true },
      portsOf(withFiles("H a.ts\0H b c\0")),
    ),
  ).toEqual({ ok: true });
});

test("a workspace folder whose real path cannot be read makes its repository's worktrees unread, not removable", async () => {
  const git = rig(CLEAN);
  const failing = async (path: string) => {
    if (path === "/w/api") throw new Error("EACCES");
    return path;
  };
  const found = await readForgotten([MAIN], git.exec, failing);
  const orphan = found.find((item) => item.folder === "/w/api-old");
  expect(orphan?.unread).toBe(true);
});
