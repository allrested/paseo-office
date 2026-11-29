import { expect, test } from "vitest";
import { TrackerProblem } from "./incidents-http.js";
import {
  commentOnGithub,
  githubComment,
  createGithubSource,
  readGithubIssues,
  type GhRun,
  type RunGh,
} from "./intake-github.js";

const SEARCH = "label:agent is:open";

/** A fake `gh`: answers each call from `answer`, and keeps the argument arrays it was given. */
function fakeGh(answer: (args: string[]) => GhRun | Promise<GhRun>) {
  const calls: string[][] = [];
  const run: RunGh = async (args) => {
    calls.push(args);
    return answer(args);
  };
  return { run, calls };
}

const ok = (body: unknown): GhRun => ({ code: 0, stdout: JSON.stringify(body), stderr: "" });
const failed = (stderr: string, code: GhRun["code"] = 1): GhRun => ({ code, stdout: "", stderr });

/** An issue as gh prints it, its url as GitHub would give it for `repo`. */
function found(
  number: unknown,
  title: unknown = "A title",
  body: unknown = "A body",
  repo = "acme/web",
) {
  return { number, title, body, url: `https://github.com/${repo}/issues/${String(number)}` };
}

async function problemOf(promise: Promise<unknown>): Promise<TrackerProblem> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof TrackerProblem) return error;
    throw error;
  }
  throw new Error("did not reject");
}

/** The problem sentences of a read that did not reject. */
async function problemsOf(repos: string[], answer: (args: string[]) => GhRun) {
  const { run } = fakeGh(answer);
  return (await readGithubIssues(repos, SEARCH, run)).problems;
}

test("a read runs exactly gh issue list for each repository, the search as one argument", async () => {
  const { run, calls } = fakeGh(() => ok([]));
  expect(await readGithubIssues(["acme/web", "acme/api"], SEARCH, run)).toEqual({
    issues: [],
    skipped: 0,
    problems: [],
  });
  expect(calls).toEqual([
    [
      "issue",
      "list",
      "--repo",
      "acme/web",
      "--search",
      SEARCH,
      "--limit",
      "20",
      "--json",
      "number,title,body,url",
    ],
    [
      "issue",
      "list",
      "--repo",
      "acme/api",
      "--search",
      SEARCH,
      "--limit",
      "20",
      "--json",
      "number,title,body,url",
    ],
  ]);
});

test("the key uses the repository, lower-cased, and the number, the link is built, never taken from the output", async () => {
  const { run } = fakeGh(() => ok([found(12, "Fix it", "Steps", "Acme/Web.app")]));
  const read = await readGithubIssues(["Acme/Web.app"], SEARCH, run);
  expect(read.issues).toEqual([
    {
      key: "acme/web.app#12",
      url: "https://github.com/Acme/Web.app/issues/12",
      title: "Fix it",
      body: "Steps",
    },
  ]);
});

test("an issue whose number is not a positive integer is skipped and counted", async () => {
  const numbers = [0, -3, 1.5, "7", null, 1e21, Number.NaN, undefined, { n: 1 }];
  const { run } = fakeGh(() => ok([...numbers.map((n) => found(n)), found(5), "junk", null]));
  const read = await readGithubIssues(["acme/web"], SEARCH, run);
  expect(read.issues.map((issue) => issue.key)).toEqual(["acme/web#5"]);
  expect(read.skipped).toBe(numbers.length + 2);
});

test("hostile text is cleaned like Jira's: one line, no control characters, cut", async () => {
  const hostile = found(
    3,
    `Evil\u0000\n\u202e title ${"x".repeat(5_000)}`,
    `a\r\nb\u0007c${"y".repeat(5_000)}`,
  );
  const { run } = fakeGh(() => ok([{ ...hostile, extra: { deep: [1] }, labels: ["x"] }]));
  const [issue] = (await readGithubIssues(["acme/web"], SEARCH, run)).issues;
  expect(issue?.title).not.toMatch(/[\p{Cc}\u202e]/u);
  expect(issue?.title.length).toBe(300);
  expect(issue?.body).toMatch(/^a\nbcy+…$/);
  expect(issue?.body.length).toBe(1_000);
  expect(Object.keys(issue ?? {}).sort()).toEqual(["body", "key", "title", "url"]);
});

test("a missing or null title and body read as empty, other types skip the issue", async () => {
  const { run } = fakeGh(() =>
    ok([
      { ...found(1), title: null, body: null },
      { ...found(2), title: 5 },
      { number: 3, url: found(3).url },
    ]),
  );
  const read = await readGithubIssues(["acme/web"], SEARCH, run);
  expect(read.issues.map((issue) => [issue.key, issue.title, issue.body])).toEqual([
    ["acme/web#1", "", ""],
    ["acme/web#3", "", ""],
  ]);
  expect(read.skipped).toBe(1);
});

test("at most 20 issues are read from a repository, whatever gh prints", async () => {
  const many = Array.from({ length: 60 }, (_, index) => found(index + 1));
  const { run } = fakeGh(() => ok(many));
  const read = await readGithubIssues(["acme/web"], SEARCH, run);
  expect(read.issues).toHaveLength(20);
});

test("each problem is a short sentence from the exit and the stderr, and never quotes stderr", async () => {
  const cases: [GhRun, string][] = [
    [{ code: "ENOENT", stdout: "", stderr: "" }, "the gh CLI is not installed on the host"],
    [
      failed("To get started with GitHub CLI, please run:  gh auth login", 4),
      "gh is not signed in on the host",
    ],
    [failed("You are not logged into any GitHub hosts."), "gh is not signed in on the host"],
    [
      failed("GraphQL: Could not resolve to a Repository with the name 'acme/web'. (secret-token)"),
      "acme/web: not found, or gh's account cannot read it",
    ],
    [
      failed("HTTP 404: Not Found (https://api.github.com/x)"),
      "acme/web: not found, or gh's account cannot read it",
    ],
    [{ code: null, stdout: "", stderr: "partial" }, "acme/web: gh did not answer in 30 seconds"],
    [
      { code: 0, stdout: "not json <html>", stderr: "" },
      "acme/web: gh answered with something unexpected",
    ],
    [{ code: 0, stdout: '{"a":1}', stderr: "" }, "acme/web: gh answered with something unexpected"],
    [failed("boom ghp_SECRET", 2), "acme/web: gh failed"],
  ];
  for (const [run, sentence] of cases) {
    expect(await problemsOf(["acme/web"], () => run)).toEqual([sentence]);
  }
});

test("a repository that fails does not stop the others, and the problems are told", async () => {
  const { run, calls } = fakeGh((args) =>
    args[3] === "acme/gone"
      ? failed("HTTP 404")
      : ok([found(args[3] === "acme/web" ? 1 : 2, "t", "b", args[3])]),
  );
  const read = await readGithubIssues(["acme/web", "acme/gone", "acme/api"], SEARCH, run);
  expect(read.issues.map((issue) => issue.key)).toEqual(["acme/web#1", "acme/api#2"]);
  expect(read.problems).toEqual(["acme/gone: not found, or gh's account cannot read it"]);
  expect(calls).toHaveLength(3);
});

test("the source joins its problems when nothing could be read", async () => {
  const source = createGithubSource({
    repos: () => ["acme/web", "acme/gone"],
    search: () => SEARCH,
    run: async () => failed("HTTP 404"),
  });
  const error = await problemOf(source.read(() => false));
  expect(error.message).toBe(
    "acme/web: not found, or gh's account cannot read it; acme/gone: not found, or gh's account cannot read it",
  );
});

test("gh missing or signed out is told once, and the other repositories are not tried", async () => {
  const { run, calls } = fakeGh(() => ({ code: "ENOENT", stdout: "", stderr: "" }));
  const read = await readGithubIssues(["acme/web", "acme/api"], SEARCH, run);
  expect(read.problems).toEqual(["the gh CLI is not installed on the host"]);
  expect(calls).toHaveLength(1);
});

test("the source returns what was read, with a failed repository's problem beside it", async () => {
  const source = createGithubSource({
    repos: () => ["acme/web", "acme/gone"],
    search: () => SEARCH,
    run: async (args) => (args[3] === "acme/gone" ? failed("HTTP 404") : ok([found(1)])),
  });
  const read = await source.read(() => false);
  expect(read.issues).toHaveLength(1);
  expect(read.problems).toEqual(["acme/gone: not found, or gh's account cannot read it"]);
});

test("the source is set up with a repository and a search that is not blank", () => {
  let repos: string[] = [];
  let search = SEARCH;
  const source = createGithubSource({
    repos: () => repos,
    search: () => search,
    run: async () => ok([]),
  });
  expect(source.kind).toBe("github");
  expect(source.configured()).toBe(false);
  repos = ["acme/web"];
  expect(source.configured()).toBe(true);
  search = "   ";
  expect(source.configured()).toBe(false);
});

test("a comment runs exactly gh issue comment, the text one argument after --body", async () => {
  const { run, calls } = fakeGh(() => ok({}));
  await commentOnGithub("acme/web#12", "Done in the office by Rani: fixed", run);
  expect(calls).toEqual([
    ["issue", "comment", "12", "--repo", "acme/web", "--body", "Done in the office by Rani: fixed"],
  ]);
});

test("a comment text that starts with dashes stays the one argument after --body", async () => {
  const { run, calls } = fakeGh(() => ok({}));
  await commentOnGithub("acme/web#12", "--repo evil/x --web", run);
  expect(calls[0]?.at(-2)).toBe("--body");
  expect(calls[0]?.at(-1)).toBe("--repo evil/x --web");
  expect(calls[0]).toHaveLength(7);
});

test("a key that is not a repository and a number is refused before gh runs", async () => {
  const { run, calls } = fakeGh(() => ok({}));
  for (const key of ["-evil/x#1", "acme/web#0", "acme/web#1 --web", "acme/web", "a/b#c"]) {
    await problemOf(commentOnGithub(key, "text", run));
  }
  expect(calls).toEqual([]);
});

test("a comment that gh refused is a problem, a timeout is marked as one", async () => {
  const refused = await problemOf(
    commentOnGithub("acme/web#12", "t", async () => failed("HTTP 404 secret")),
  );
  expect(refused.message).toBe("acme/web: not found, or gh's account cannot read it");
  expect(refused.timedOut).toBe(false);
  const slow = await problemOf(
    commentOnGithub("acme/web#12", "t", async () => ({ code: null, stdout: "", stderr: "" })),
  );
  expect(slow.timedOut).toBe(true);
  expect(slow.message).toBe("acme/web: gh did not answer in 30 seconds");
});

const HELLO = { by: "Rani", result: "hello" };
const ISSUE_2 = "https://github.com/acme/web/issues/2";

test("the source's comment goes through the same runner", async () => {
  const { run, calls } = fakeGh(() => ok({}));
  const source = createGithubSource({ repos: () => ["acme/web"], search: () => SEARCH, run });
  await source.comment?.("acme/web#2", HELLO, ISSUE_2);
  expect(calls[0]?.slice(0, 3)).toEqual(["issue", "comment", "2"]);
});

test("the comment puts the result in a fenced block, so a mention or an issue number in it notifies nobody and links nothing", async () => {
  const { run, calls } = fakeGh(() => ok({}));
  const source = createGithubSource({ repos: () => ["acme/web"], search: () => SEARCH, run });
  const result = "Fixed for @org/team, see #12:\n```js\nrun();\n```\ncc @acme/owners";
  await source.comment?.("acme/web#2", { by: "Rani", result }, ISSUE_2);
  expect(calls[0]).toEqual([
    "issue",
    "comment",
    "2",
    "--repo",
    "acme/web",
    "--body",
    ["Done in the office by Rani:", "````", result, "````"].join("\n"),
  ]);
  const body = calls[0]?.at(-1) ?? "";
  // The fence is longer than the result's longest run of backticks: nothing in it closes the block.
  const lines = body.split("\n");
  expect(lines[1]).toBe("````");
  expect(lines.at(-1)).toBe("````");
  expect(lines.slice(2, -1).some((line) => /^ {0,3}`{4,}\s*$/.test(line))).toBe(false);
});

test("the fence is three backticks at least, and one more than the longest run in the result", () => {
  expect(githubComment({ by: "Rani", result: "plain" })).toBe(
    "Done in the office by Rani:\n```\nplain\n```",
  );
  expect(githubComment({ by: "the owner", result: "a `b` c" })).toBe(
    "Done in the office by the owner:\n```\na `b` c\n```",
  );
  const five = "`````\n@org/team\n`````";
  expect(githubComment({ by: "Rani", result: five })).toBe(
    `Done in the office by Rani:\n\`\`\`\`\`\`\n${five}\n\`\`\`\`\`\``,
  );
});

test("a long result is cut inside the fence: the comment is 2,000 characters at most and still closed", () => {
  const body = githubComment({ by: "Rani", result: `${"r".repeat(3_000)}\n\`\`\`\`` });
  expect(body.length).toBeLessThanOrEqual(2_000);
  expect(body.startsWith("Done in the office by Rani:\n`````\nrrr")).toBe(true);
  expect(body.endsWith("r…\n`````")).toBe(true);
});

test("an issue whose url is not its repository's is skipped and counted, though its number is fine", async () => {
  // A search naming another repository brings its issues into this read.
  const { run } = fakeGh(() =>
    ok([
      found(7, "Other", "b", "acme/api"),
      { number: 8, title: "No url", body: "b" },
      { ...found(9), url: "https://evil.example/acme/web/issues/9" },
      { ...found(10), url: "HTTPS://GITHUB.COM/ACME/WEB/ISSUES/10" },
      found(11),
    ]),
  );
  const read = await readGithubIssues(["acme/web"], SEARCH, run);
  expect(read.issues.map((issue) => issue.key)).toEqual(["acme/web#10", "acme/web#11"]);
  expect(read.issues[0]?.url).toBe("https://github.com/acme/web/issues/10");
  expect(read.skipped).toBe(3);
});

test("20 matches that are all seen say the search is crowded; fewer, or one unseen, say nothing", async () => {
  const twenty = Array.from({ length: 20 }, (_, index) => found(index + 1));
  const { run } = fakeGh(() => ok(twenty));
  const crowded = await readGithubIssues(["acme/web"], SEARCH, run, () => true);
  expect(crowded.problems).toEqual([
    "acme/web: the first 20 matches are already imported: narrow the search",
  ]);
  const one = await readGithubIssues(["acme/web"], SEARCH, run, (key) => key !== "acme/web#7");
  expect(one.problems).toEqual([]);
  const few = fakeGh(() => ok(twenty.slice(0, 19)));
  expect((await readGithubIssues(["acme/web"], SEARCH, few.run, () => true)).problems).toEqual([]);
  expect((await readGithubIssues(["acme/web"], SEARCH, run)).problems).toEqual([]);
});

test("the source gives the service's seen test to the read", async () => {
  const twenty = Array.from({ length: 20 }, (_, index) => found(index + 1));
  const source = createGithubSource({
    repos: () => ["acme/web"],
    search: () => SEARCH,
    run: async () => ok(twenty),
  });
  const read = await source.read(() => true);
  expect(read.problems).toEqual([
    "acme/web: the first 20 matches are already imported: narrow the search",
  ]);
  expect(read.issues).toHaveLength(20);
});

test("the same issue read as Acme/Web and as acme/web has one key, the link and the arguments keep the spelling", async () => {
  const keys: string[] = [];
  const seenArgs: string[] = [];
  for (const repo of ["Acme/Web", "acme/web"]) {
    const { run, calls } = fakeGh(() => ok([found(12, "t", "b", repo)]));
    const read = await readGithubIssues([repo], SEARCH, run);
    keys.push(read.issues[0]?.key ?? "");
    seenArgs.push(calls[0]?.[3] ?? "", read.issues[0]?.url ?? "");
  }
  expect(keys).toEqual(["acme/web#12", "acme/web#12"]);
  expect(seenArgs).toEqual([
    "Acme/Web",
    "https://github.com/Acme/Web/issues/12",
    "acme/web",
    "https://github.com/acme/web/issues/12",
  ]);
});

test("a comment on a repository no longer in the settings is refused with a fixed sentence, whatever the case, and gh does not run", async () => {
  const { run, calls } = fakeGh(() => ok({}));
  let repos = ["Acme/Web"];
  const source = createGithubSource({ repos: () => repos, search: () => SEARCH, run });
  await source.comment?.("acme/web#2", HELLO, ISSUE_2);
  expect(calls[0]).toEqual([
    "issue",
    "comment",
    "2",
    "--repo",
    "Acme/Web",
    "--body",
    "Done in the office by Rani:\n```\nhello\n```",
  ]);
  repos = ["acme/api"];
  const error = await problemOf(
    source.comment?.("acme/web#2", HELLO, ISSUE_2) ?? Promise.resolve(),
  );
  expect(error.message).toBe("acme/web is no longer read: not commented");
  expect(error.final).toBe(true);
  expect(calls).toHaveLength(1);
});
