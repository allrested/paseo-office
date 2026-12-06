import { execFile } from "node:child_process";
import { delimiter, join } from "node:path";

/** How one run of the host's command ended; `code` is null when it was killed. */
export interface CliRun {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** The host's `paseo` command: what to run, and what goes before its own arguments. */
export interface PaseoCli {
  file: string;
  args: readonly string[];
}

export interface AgentStopPorts {
  /** The host SDK's own cancel for this agent, where it has one. */
  cancel(agentId: string): (() => Promise<void>) | null;
  cli: PaseoCli | null;
  /** The daemon's home, so the command reaches the daemon this plugin runs in. */
  home: string;
  run(file: string, args: readonly string[], timeoutMs: number): Promise<CliRun>;
}

/**
 * Stops an agent's running turn. Stock Paseo's plugin SDK has no call for it (0.16 to 0.19), so
 * where the SDK cannot, the office runs the host's own `paseo agent stop <id>`, the command a
 * person would type on that machine. A host with neither offers no Stop.
 */
export interface AgentStop {
  can(): boolean;
  /** Rejects with what went wrong, in words fit for the card. */
  stop(agentId: string): Promise<void>;
  /** Stops the turn where the host can; false, with nothing tried, where it cannot. */
  stopped(agentId: string): Promise<boolean>;
}

/** How long the command may take: it answers in about a second on an idle host. */
export const STOP_TIMEOUT_MS = 15_000;

// An id goes onto a command line: a letter or digit first, so it is never read as an option.
const AGENT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
// The server package's folder inside the path of the script that runs the plugin.
const SERVER_PACKAGE = /[\\/]@getpaseo[\\/]server[\\/]/;

/**
 * The `paseo` command of the daemon this plugin runs in: the one installed beside the daemon's
 * own server package (run with the daemon's node, so no PATH is needed), else the first on the
 * PATH. `entry` is the script the plugin's process was started with.
 */
export function findPaseoCli(input: {
  entry: string | undefined;
  path: string | undefined;
  node: string;
  isFile(file: string): boolean;
}): PaseoCli | null {
  const at = input.entry === undefined ? null : SERVER_PACKAGE.exec(input.entry);
  if (input.entry !== undefined && at !== null) {
    const beside = join(input.entry.slice(0, at.index), "@getpaseo", "cli", "bin", "paseo");
    if (input.isFile(beside)) return { file: input.node, args: [beside] };
  }
  for (const folder of (input.path ?? "").split(delimiter)) {
    if (folder === "") continue;
    const file = join(folder, "paseo");
    if (input.isFile(file)) return { file, args: [] };
  }
  return null;
}

/**
 * Runs the host's command and waits for it. A command that cannot start, or is killed at its
 * time, ends with no code and the reason on stderr.
 */
export function runCli(file: string, args: readonly string[], timeoutMs: number): Promise<CliRun> {
  return new Promise((resolve) => {
    execFile(
      file,
      [...args],
      { timeout: timeoutMs, maxBuffer: 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, stdout, stderr });
          return;
        }
        const code = typeof error.code === "number" ? error.code : null;
        resolve({ code, stdout, stderr: code === null ? stderr || error.message : stderr });
      },
    );
  });
}

function lastLine(text: string): string {
  return (
    text
      .split("\n")
      .map((line) => line.trim())
      .findLast((line) => line !== "") ?? ""
  );
}

export function createAgentStop(ports: AgentStopPorts): AgentStop {
  const can = () => ports.cancel("probe") !== null || ports.cli !== null;
  async function stop(agentId: string): Promise<void> {
    const cancel = ports.cancel(agentId);
    if (cancel !== null) {
      await cancel();
      return;
    }
    const { cli } = ports;
    if (cli === null) throw new Error("This host cannot stop a turn");
    if (!AGENT_ID.test(agentId)) throw new Error("Not an agent's id");
    const { code, stdout, stderr } = await ports.run(
      cli.file,
      [...cli.args, "agent", "stop", agentId, "--home", ports.home],
      STOP_TIMEOUT_MS,
    );
    if (code === 0) return;
    const said = (lastLine(stderr) || lastLine(stdout)).slice(0, 200);
    if (said !== "") throw new Error(said);
    throw new Error(
      code === null
        ? "paseo agent stop did not finish"
        : `paseo agent stop ended with code ${code}`,
    );
  }
  return {
    can,
    stop,
    async stopped(agentId) {
      if (!can()) return false;
      await stop(agentId);
      return true;
    },
  };
}
