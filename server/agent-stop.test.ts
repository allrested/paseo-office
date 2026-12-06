import { expect, test } from "vitest";
import { createAgentStop, findPaseoCli, runCli, type CliRun, type PaseoCli } from "./agent-stop.js";

const SERVER =
  "/usr/lib/node_modules/@getpaseo/server/dist/server/server/plugins/plugin-process.js";
const BESIDE = "/usr/lib/node_modules/@getpaseo/cli/bin/paseo";

function find(files: string[], entry: string | undefined = SERVER, path = "/opt/bin:/usr/bin") {
  return findPaseoCli({
    entry,
    path,
    node: "/usr/bin/node",
    isFile: (file) => files.includes(file),
  });
}

test("the host's paseo command is the one beside the server that runs the plugin", () => {
  expect(find([BESIDE, "/usr/bin/paseo"])).toEqual({ file: "/usr/bin/node", args: [BESIDE] });
});

test("with none beside the server it is the paseo on the PATH, in the PATH's order", () => {
  expect(find(["/usr/bin/paseo"])).toEqual({ file: "/usr/bin/paseo", args: [] });
  expect(find(["/usr/bin/paseo", "/opt/bin/paseo"])).toEqual({ file: "/opt/bin/paseo", args: [] });
  expect(find(["/usr/bin/paseo"], "/srv/daemon/plugin-process.js")).toEqual({
    file: "/usr/bin/paseo",
    args: [],
  });
  expect(find(["/usr/bin/paseo"], undefined)).toEqual({ file: "/usr/bin/paseo", args: [] });
});

test("a host with no paseo command has none", () => {
  expect(find([])).toBeNull();
  expect(find(["/usr/bin/paseo"], SERVER, "")).toBeNull();
});

const CLI: PaseoCli = { file: "/usr/bin/node", args: [BESIDE] };
const DONE: CliRun = { code: 0, stdout: "", stderr: "" };

function setup(over: { cli?: PaseoCli | null; result?: CliRun; sdk?: boolean } = {}) {
  const runs: [string, readonly string[], number][] = [];
  const cancelled: string[] = [];
  const stop = createAgentStop({
    cancel: (agentId) =>
      over.sdk
        ? async () => {
            cancelled.push(agentId);
          }
        : null,
    cli: over.cli === undefined ? CLI : over.cli,
    home: "/home/owner/.paseo",
    run: async (file, args, timeoutMs) => {
      runs.push([file, args, timeoutMs]);
      return over.result ?? DONE;
    },
  });
  return { stop, runs, cancelled };
}

test("a turn is stopped with the host's own paseo agent stop, on the daemon's home", async () => {
  const { stop, runs } = setup();
  expect(stop.can()).toBe(true);
  await stop.stop("deb0459c-1f2e-4a6b-9c3d-0a1b2c3d4e5f");
  expect(runs).toEqual([
    [
      "/usr/bin/node",
      [
        BESIDE,
        "agent",
        "stop",
        "deb0459c-1f2e-4a6b-9c3d-0a1b2c3d4e5f",
        "--home",
        "/home/owner/.paseo",
      ],
      15_000,
    ],
  ]);
});

test("where the host's SDK can cancel a turn, that is used and no command runs", async () => {
  const { stop, runs, cancelled } = setup({ sdk: true, cli: null });
  expect(stop.can()).toBe(true);
  await stop.stop("a1");
  expect(cancelled).toEqual(["a1"]);
  expect(runs).toEqual([]);
});

test("a host with neither cannot stop a turn, and says so", async () => {
  const { stop, runs } = setup({ cli: null });
  expect(stop.can()).toBe(false);
  await expect(stop.stop("a1")).rejects.toThrow("This host cannot stop a turn");
  expect(runs).toEqual([]);
});

test("the command's failure is told in its own last line", async () => {
  const { stop } = setup({
    result: { code: 1, stdout: "", stderr: "warning: old config\nError: Agent not found: a1\n" },
  });
  await expect(stop.stop("a1")).rejects.toThrow("Error: Agent not found: a1");
});

test("a failure that says nothing names how the command ended", async () => {
  const { stop } = setup({ result: { code: null, stdout: "", stderr: "" } });
  await expect(stop.stop("a1")).rejects.toThrow("paseo agent stop did not finish");
  const quiet = setup({ result: { code: 3, stdout: "", stderr: "  \n" } });
  await expect(quiet.stop.stop("a1")).rejects.toThrow("paseo agent stop ended with code 3");
});

test("what is not an agent's id never reaches the command line", async () => {
  const { stop, runs } = setup();
  for (const id of ["--all", "-h", "", "a b", "a;rm", "../x", "a".repeat(101)]) {
    await expect(stop.stop(id)).rejects.toThrow("Not an agent's id");
  }
  expect(runs).toEqual([]);
});

test("the runner gives a command's exit code and what it wrote", async () => {
  const script = "console.log('out'); console.error('err'); process.exitCode = 3";
  expect(await runCli(process.execPath, ["-e", script], 10_000)).toEqual({
    code: 3,
    stdout: "out\n",
    stderr: "err\n",
  });
  expect(await runCli(process.execPath, ["-e", ""], 10_000)).toEqual({
    code: 0,
    stdout: "",
    stderr: "",
  });
});

test("a command that cannot start, or runs past its time, ends with no code and a reason", async () => {
  const missing = await runCli("/no/such/paseo", [], 10_000);
  expect(missing.code).toBeNull();
  expect(missing.stderr).toContain("ENOENT");
  const slow = await runCli(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], 300);
  expect(slow.code).toBeNull();
  expect(slow.stderr).not.toBe("");
});

test("the loop guard's stop says whether the host could stop the turn at all", async () => {
  const cannot = setup({ cli: null });
  expect(await cannot.stop.stopped("a1")).toBe(false);
  expect(cannot.runs).toEqual([]);
  const can = setup();
  expect(await can.stop.stopped("a1")).toBe(true);
  expect(can.runs).toHaveLength(1);
  // A stop that fails is the caller's to hear of.
  const fails = setup({ result: { code: 1, stdout: "", stderr: "Error: no daemon" } });
  await expect(fails.stop.stopped("a1")).rejects.toThrow("Error: no daemon");
});
