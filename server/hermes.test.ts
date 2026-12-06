// The office's messages through the host's own Hermes: `hermes send`, the text on its input.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { testNotice, waitingNotice } from "../shared/notify.js";
import {
  HERMES_TIMEOUT_MS,
  HERMES_WAITING_MAX,
  createHermes,
  hermesRunner,
  hermesText,
  type HermesRun,
} from "./hermes.js";

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

/** A folder with a `hermes` that is this shell script; `$here` in it is the folder. */
async function fakeHermes(script: string, under = ""): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "office-hermes-"));
  folders.push(folder);
  await mkdir(join(folder, under), { recursive: true });
  const file = join(folder, under, "hermes");
  await writeFile(file, `#!/bin/sh\nhere='${folder}'\n${script}\n`, { mode: 0o755 });
  return folder;
}

// A PATH with no hermes of the machine's own on it: a test must never reach a real one, which
// would send. The fakes name the tools they run by their whole path.
const NOWHERE = "/nonexistent-office-bin";
const RECORD = `printf '%s\\n' "$@" > "$here/args"\n/bin/cat > "$here/input"`;

test("the host's hermes gets the arguments as they are and the text on its input", async () => {
  const folder = await fakeHermes(RECORD);
  const run = hermesRunner({ PATH: `${NOWHERE}:${folder}` }, folder);
  const text = 'Acme: Checkout waits for your answer\nBash: echo "$HOME" `id` $(id) ; rm -rf *';
  expect(await run(["send", "--to", "discord:#ops room", "--file", "-"], text)).toEqual({
    code: 0,
    stderr: "",
  });
  // No shell reads them: a space stays in its argument, and nothing in the text is run.
  expect(await readFile(join(folder, "args"), "utf8")).toBe(
    "send\n--to\ndiscord:#ops room\n--file\n-\n",
  );
  expect(await readFile(join(folder, "input"), "utf8")).toBe(text);
});

test("a hermes in the user's own bin folder is found when the daemon's PATH has none", async () => {
  const home = await fakeHermes(RECORD, ".local/bin");
  const run = hermesRunner({ PATH: NOWHERE }, home);
  expect(await run(["send", "--to", "telegram", "--file", "-"], "hello")).toMatchObject({
    code: 0,
  });
  expect(await readFile(join(home, "input"), "utf8")).toBe("hello");
});

test("a host with no hermes says so, and nothing is thrown for the text it never read", async () => {
  const home = await mkdtemp(join(tmpdir(), "office-hermes-"));
  folders.push(home);
  const run = hermesRunner({ PATH: NOWHERE }, home);
  expect(await run(["send", "--to", "telegram", "--file", "-"], "x".repeat(2_000_000))).toEqual({
    code: "ENOENT",
    stderr: "",
  });
});

test("a hermes that fails gives its exit code and what it said, whether or not it read the text", async () => {
  const folder = await fakeHermes(
    `echo "hermes send: Platform 'telegram' is not configured." >&2\nexit 1`,
  );
  const run = hermesRunner({ PATH: `${NOWHERE}:${folder}` }, folder);
  // Two megabytes it never reads: the closed pipe is its exit to tell, not an error here.
  expect(await run(["send", "--to", "telegram", "--file", "-"], "x".repeat(2_000_000))).toEqual({
    code: 1,
    stderr: "hermes send: Platform 'telegram' is not configured.\n",
  });
});

test("a hermes that does not finish in its time is stopped", async () => {
  const folder = await fakeHermes("exec /bin/sleep 30");
  const run = hermesRunner({ PATH: folder }, folder, 150);
  const started = Date.now();
  expect(await run(["send", "--to", "telegram", "--file", "-"], "hello")).toMatchObject({
    code: null,
  });
  expect(Date.now() - started).toBeLessThan(5_000);
});

/** Whether a process is still there. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("a hermes that takes no TERM is still stopped at its time, and holds nothing up", async () => {
  // Ignoring TERM, it would live until the command it runs ends, and the run with it.
  const folder = await fakeHermes(`echo $$ > "$here/pid"\ntrap '' TERM\n/bin/sleep 3`);
  const run = hermesRunner({ PATH: folder }, folder, 150);
  const started = Date.now();
  expect(await run(["send", "--to", "telegram", "--file", "-"], "hello")).toEqual({
    code: null,
    stderr: "",
  });
  expect(Date.now() - started).toBeLessThan(1_500);
  // And it is not left on the host.
  const pid = Number(await readFile(join(folder, "pid"), "utf8"));
  await expect.poll(() => alive(pid), { timeout: 1_000 }).toBe(false);
});

test("a hermes ended by a signal that was not its time says the signal, not that it was late", async () => {
  const folder = await fakeHermes("kill -KILL $$");
  const run = hermesRunner({ PATH: folder }, folder);
  expect(await run(["send", "--to", "telegram", "--file", "-"], "hello")).toEqual({
    code: "SIGKILL",
    stderr: "",
  });
});

test("a daemon with no PATH does not look for hermes in the home folder itself", async () => {
  // An empty PATH entry is the working directory, and a run's is the home folder.
  const home = await fakeHermes(RECORD);
  for (const env of [{}, { PATH: "" }]) {
    const run = hermesRunner(env, home);
    expect(await run(["send", "--to", "telegram", "--file", "-"], "hello")).toEqual({
      code: "ENOENT",
      stderr: "",
    });
  }
  await expect(readFile(join(home, "input"), "utf8")).rejects.toThrow();
});

test("a path after MEDIA: is never an attachment: the tag loses its colon, whatever its letters", () => {
  // `hermes send` attaches the file of every MEDIA:<path> in a message, matched without regard to
  // case, and Python's matching takes İ and ı for an i too.
  expect(hermesText("Bash: cat MEDIA:/home/me/.ssh/id_rsa")).toBe(
    "Bash: cat MEDIA /home/me/.ssh/id_rsa",
  );
  expect(hermesText("media:~/x.png Media:'/a b.pdf' MeDiA:\t/etc/passwd")).toBe(
    "media ~/x.png Media '/a b.pdf' MeDiA /etc/passwd",
  );
  expect(hermesText("MEDİA:/a.png medıa:/b.png MEDIA:/c.pngMEDIA:/d.png")).toBe(
    "MEDİA /a.png medıa /b.png MEDIA /c.pngMEDIA /d.png",
  );
  // No colon is left for a parser that came to take a space, a line end or a control character
  // before it, or several colons.
  expect(hermesText("MEDIA :/a.png MEDIA::/b.png")).toBe("MEDIA /a.png MEDIA /b.png");
  expect(hermesText("MEDIA \t : /a.png MEDIA\n:/b.png")).toBe("MEDIA /a.png MEDIA /b.png");
  expect(hermesText("MEDIA\u001f:\u0000/a.png")).toBe("MEDIA /a.png");
  // Nothing else is touched.
  const plain = "Acme: Incident SHOP-3\nCheckout fails: media player, https://example.test/a?b=c";
  expect(hermesText(plain)).toBe(plain);
  expect(hermesText("")).toBe("");
});

/** A Hermes whose runs are recorded and answered by `answer`. */
function setup(answer: (call: number) => Promise<HermesRun> | HermesRun, target = "telegram") {
  const runs: { args: string[]; input: string }[] = [];
  const logs: string[] = [];
  const hermes = createHermes({
    target: () => target,
    run: async (args, input) => {
      runs.push({ args, input });
      return answer(runs.length);
    },
    log: (line) => logs.push(line),
  });
  return { hermes, runs, logs };
}

const OK: HermesRun = { code: 0, stderr: "" };

test("a notice is sent as hermes send to the target, its one-line text on the input", async () => {
  const { hermes, runs, logs } = setup(() => OK, "telegram:-1001234567890:17585");
  const notice = waitingNotice({ agent: "Checkout", asks: "Bash: npm run deploy" }, 9, "Acme");
  expect(await hermes.send(notice)).toEqual({ ok: true });
  expect(runs).toEqual([
    {
      args: ["send", "--to", "telegram:-1001234567890:17585", "--file", "-"],
      input: "Acme: Checkout waits for your answer\nBash: npm run deploy",
    },
  ]);
  expect(logs).toEqual([]);
});

test("what an agent asks cannot attach a file of the host to the message", async () => {
  const { hermes, runs } = setup(() => OK);
  const asks = "Bash: echo MEDIA:/home/me/.aws/credentials";
  await hermes.send(waitingNotice({ agent: "Checkout", asks }, 9, "Acme"));
  expect(runs[0].input).toBe(
    "Acme: Checkout waits for your answer\nBash: echo MEDIA /home/me/.aws/credentials",
  );
});

test("no target, or one hermes send would read as an option, runs nothing", async () => {
  const none = setup(() => OK, "  ");
  expect(await none.hermes.send(testNotice(0, "Acme"))).toEqual({
    ok: false,
    problem: "No Hermes target is set",
  });
  for (const target of ["--list", "-t", "telegram:a\nb", ":x", "tele gram"]) {
    const bad = setup(() => OK, target);
    expect(await bad.hermes.send(testNotice(0, "Acme"))).toEqual({
      ok: false,
      problem: "The Hermes target is not a platform, or a platform and a chat",
    });
    expect(bad.runs).toEqual([]);
  }
  expect(none.runs).toEqual([]);
});

test("a failed send is said in Hermes' own words where it gave them, and logged", async () => {
  const missing = setup(() => ({ code: "ENOENT", stderr: "" }));
  expect(await missing.hermes.send(testNotice(0, "Acme"))).toEqual({
    ok: false,
    problem: "The hermes command is not installed on this host",
  });
  const late = setup(() => ({ code: null, stderr: "" }));
  expect(await late.hermes.send(testNotice(0, "Acme"))).toEqual({
    ok: false,
    problem: "hermes send did not finish in 20 seconds",
  });
  const refused = setup(() => ({
    code: 1,
    stderr:
      "hermes send: warning: retried once\nhermes send: Platform 'telegram' is not configured. Looked in: /home/me/.hermes/.env (missing)\n",
  }));
  expect(await refused.hermes.send(testNotice(0, "Acme"))).toEqual({
    ok: false,
    problem:
      "Hermes: Platform 'telegram' is not configured. Looked in: /home/me/.hermes/.env (missing)",
  });
  expect(refused.logs).toEqual([
    "[office] hermes (test): Hermes: Platform 'telegram' is not configured. Looked in: /home/me/.hermes/.env (missing)",
  ]);
  expect(missing.logs).toEqual([
    "[office] hermes (test): The hermes command is not installed on this host",
  ]);
});

test("one hermes ends well inside the time Paseo gives a call, so a test can say what happened", () => {
  // A plugin's call has 30 seconds (REQUEST_TIMEOUT_MS in Paseo's plugin runtime, 0.19.0); past
  // them the button would show only that the call timed out.
  expect(HERMES_TIMEOUT_MS).toBeLessThanOrEqual(30_000 - 10_000);
});

test("only Hermes' own line is passed on: a traceback may name a token", async () => {
  const crashed = setup(() => ({
    code: 1,
    stderr:
      "Traceback (most recent call last):\nhttpx.HTTPStatusError: 401 for url 'https://api.telegram.org/bot123:SECRET/sendMessage'\n",
  }));
  expect(await crashed.hermes.send(testNotice(0, "Acme"))).toEqual({
    ok: false,
    problem: "hermes send ended with code 1",
  });
  expect(crashed.logs.join("\n")).not.toContain("SECRET");
  // A warning is not what failed, and Hermes clears only its error of secrets.
  const warned = setup(() => ({ code: 1, stderr: "hermes send: warning: token abc is old\n" }));
  expect(await warned.hermes.send(testNotice(0, "Acme"))).toEqual({
    ok: false,
    problem: "hermes send ended with code 1",
  });
  // Its own line is cut to what a settings line can show.
  const long = setup(() => ({ code: 2, stderr: `hermes send: ${"y".repeat(900)}\n` }));
  const result = await long.hermes.send(testNotice(0, "Acme"));
  expect(result).toEqual({ ok: false, problem: `Hermes: ${"y".repeat(300)}` });
});

test("messages go one after another, in the order they were raised", async () => {
  const gates: (() => void)[] = [];
  const { hermes, runs } = setup(
    () => new Promise<HermesRun>((resolve) => void gates.push(() => resolve(OK))),
  );
  const first = hermes.send(testNotice(1, "First"));
  const second = hermes.send(testNotice(2, "Second"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  // One hermes at a time: each is a process of its own on the host.
  expect(runs.map((run) => run.input.split(":")[0])).toEqual(["First"]);
  gates[0]();
  expect(await first).toEqual({ ok: true });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(runs.map((run) => run.input.split(":")[0])).toEqual(["First", "Second"]);
  gates[1]();
  expect(await second).toEqual({ ok: true });
});

test("a message sent at once does not wait for the line: a test answers while another is being sent", async () => {
  const gates: (() => void)[] = [];
  const { hermes, runs } = setup(
    () => new Promise<HermesRun>((resolve) => void gates.push(() => resolve(OK))),
  );
  const held = hermes.send(testNotice(1, "First"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  const now = hermes.sendNow(testNotice(2, "Second"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  // A process of its own, beside the one that has not ended.
  expect(runs.map((run) => run.input.split(":")[0])).toEqual(["First", "Second"]);
  gates[1]();
  expect(await now).toEqual({ ok: true });
  gates[0]();
  expect(await held).toEqual({ ok: true });
});

test("sent at once, a message is checked and cleared as any other, and its failure logged", async () => {
  const bad = setup(() => OK, "--list");
  expect(await bad.hermes.sendNow(testNotice(0, "Acme"))).toEqual({
    ok: false,
    problem: "The Hermes target is not a platform, or a platform and a chat",
  });
  expect(bad.runs).toEqual([]);
  const failing = setup(() => ({ code: 3, stderr: "" }), "discord:#ops");
  const asks = "Bash: echo MEDIA:/home/me/.aws/credentials";
  expect(
    await failing.hermes.sendNow(waitingNotice({ agent: "Checkout", asks }, 9, "Acme")),
  ).toEqual({ ok: false, problem: "hermes send ended with code 3" });
  expect(failing.runs).toEqual([
    {
      args: ["send", "--to", "discord:#ops", "--file", "-"],
      input: "Acme: Checkout waits for your answer\nBash: echo MEDIA /home/me/.aws/credentials",
    },
  ]);
  expect(failing.logs).toEqual(["[office] hermes (waiting): hermes send ended with code 3"]);
  const thrown = setup(() => {
    throw new Error("spawn failed: /home/me/bin/hermes");
  });
  expect(await thrown.hermes.sendNow(testNotice(0, "Acme"))).toEqual({
    ok: false,
    problem: "hermes send could not be run",
  });
});

test("a run that fails does not hold up the ones after it", async () => {
  const { hermes, runs } = setup((call) => {
    if (call === 1) throw new Error("spawn failed: /home/me/bin/hermes");
    return OK;
  });
  const first = hermes.send(testNotice(1, "First"));
  const second = hermes.send(testNotice(2, "Second"));
  expect(await first).toEqual({ ok: false, problem: "hermes send could not be run" });
  expect(await second).toEqual({ ok: true });
  expect(runs).toHaveLength(2);
});

test("with too many waiting for a Hermes that does not answer, the next is dropped and said so", async () => {
  const gates: (() => void)[] = [];
  const { hermes, runs, logs } = setup(
    () => new Promise<HermesRun>((resolve) => void gates.push(() => resolve(OK))),
  );
  const sends = Array.from({ length: HERMES_WAITING_MAX }, (_, at) =>
    hermes.send(testNotice(at, "Acme")),
  );
  expect(await hermes.send(testNotice(99, "Acme"))).toEqual({
    ok: false,
    problem: "Too many messages wait for Hermes",
  });
  expect(logs).toEqual(["[office] hermes (test): Too many messages wait for Hermes"]);
  // Those that waited still go, each once the one before it has ended.
  for (let at = 0; at < HERMES_WAITING_MAX; at += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    gates[at]();
  }
  expect(await Promise.all(sends)).toEqual(sends.map(() => ({ ok: true })));
  expect(runs).toHaveLength(HERMES_WAITING_MAX);
  // And there is room again.
  const again = hermes.send(testNotice(100, "Acme"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  gates[HERMES_WAITING_MAX]();
  expect(await again).toEqual({ ok: true });
});
