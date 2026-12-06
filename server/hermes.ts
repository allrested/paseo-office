import { execFile } from "node:child_process";
import { delimiter, join } from "node:path";
import type { Notice } from "../shared/notify.js";
import { HERMES_TARGET } from "../shared/settings.js";
import type { NotifyResult } from "./notify.js";

/**
 * How long one `hermes send` may take: it starts a Python process, then makes one request. Well
 * inside the 30 seconds Paseo gives a plugin's call, so a test still says what happened.
 */
export const HERMES_TIMEOUT_MS = 20_000;
/** The most messages in line, the one being sent among them; the next is dropped. */
export const HERMES_WAITING_MAX = 20;
const SAID_MAX = 300;

/**
 * How one run of the host's `hermes` ended. `code` is null when it was stopped for its time, a
 * word such as `ENOENT` when it never ran, and a signal's name when a signal of another's ended it.
 */
export interface HermesRun {
  code: number | string | null;
  stderr: string;
}

/** Runs the host's `hermes` with these arguments and this text on its input. Never rejects. */
export type RunHermes = (args: string[], input: string) => Promise<HermesRun>;

/**
 * The host's Hermes, found on the daemon's PATH or in `~/.local/bin`, with its own platforms and
 * credentials: the office keeps none. No shell: the arguments go to the command as they are, and
 * the message goes to its input, so nothing in it is ever an argument.
 */
export function hermesRunner(
  env: NodeJS.ProcessEnv,
  home: string,
  timeoutMs = HERMES_TIMEOUT_MS,
): RunHermes {
  // No empty entry: one is the working directory, which is the home folder for a run.
  const path = [env.PATH, join(home, ".local", "bin")].filter(Boolean).join(delimiter);
  return (args, input) =>
    new Promise((resolve) => {
      try {
        const child = execFile(
          "hermes",
          args,
          {
            env: { ...env, PATH: path },
            // The home directory, so a config in the daemon's working directory is not read.
            cwd: home,
            timeout: timeoutMs,
            // Ended for good at its time: a TERM can be ignored, and then the run would not end
            // and every message after it would wait.
            killSignal: "SIGKILL",
            maxBuffer: 1_000_000,
          },
          (error, _stdout, stderr) => {
            if (error === null) return resolve({ code: 0, stderr });
            // Stopped for its time, it has no code; ended by another's signal, that is its word.
            return resolve({
              code: error.code ?? (error.killed ? null : error.signal) ?? null,
              stderr,
            });
          },
        );
        // A command that ends before it has read its input closes the pipe. That is its exit to
        // tell: unheard, the pipe's error would end the plugin's process.
        child.stdin?.on("error", () => undefined);
        child.stdin?.end(input);
      } catch {
        // An argument the system refuses (a NUL): the command never ran.
        resolve({ code: "EINVAL", stderr: "" });
      }
    });
}

/**
 * A message as `hermes send` may be handed it. Hermes attaches the file of every `MEDIA:<path>`
 * in a message, and a notice carries text an agent or a tracker wrote: a path there must never
 * send a file of the host to the chat. So the word keeps no colon: the colons after it go, with
 * the spaces, line ends and control characters around them, and one space is left. Not a space
 * before the colon alone: Hermes has widened what it takes for a tag before. It matches the word
 * without regard to case, and Python's matching takes İ and ı for an i too.
 */
export function hermesText(text: string): string {
  return text.replace(/(med[iİı]a)[\s\p{Cc}]*(?::[\s\p{Cc}]*)+/giu, "$1 ");
}

export interface HermesPorts {
  /** Where to send, as `hermes send --to` takes it; empty for none. */
  target(): string;
  run: RunHermes;
  log(message: string): void;
}

export interface Hermes {
  /** Sends one message in its turn, after the ones raised before it. Never rejects. */
  send(notice: Notice): Promise<NotifyResult>;
  /**
   * Sends one at once, beside the line: for a person who waits for the answer, which a Paseo
   * call must give in its 30 seconds. Never rejects.
   */
  sendNow(notice: Notice): Promise<NotifyResult>;
}

const OWN = "hermes send: ";

/**
 * What Hermes said of a failed send: its own last `hermes send:` line, which it clears of
 * secrets. Nothing else it printed is passed on: a traceback may name a token.
 */
function said(stderr: string): string {
  const own = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith(OWN) && !line.startsWith(`${OWN}warning:`));
  return (own.at(-1) ?? "").slice(OWN.length, OWN.length + SAID_MAX);
}

function problemOf(run: HermesRun): string {
  if (run.code === "ENOENT") return "The hermes command is not installed on this host";
  if (run.code === null) {
    return `hermes send did not finish in ${HERMES_TIMEOUT_MS / 1000} seconds`;
  }
  const words = said(run.stderr);
  return words === "" ? `hermes send ended with code ${run.code}` : `Hermes: ${words}`;
}

/**
 * Hands what the office raises to the host's own Hermes, which sends it to a chat on a platform
 * it is set up for. One message at a time, in the order they were raised: each is a process of
 * its own on the host.
 */
export function createHermes(ports: HermesPorts): Hermes {
  let last: Promise<unknown> = Promise.resolve();
  let waiting = 0;

  /** One `hermes send`, and what was wrong with it. Never rejects. */
  async function once(target: string, text: string): Promise<string | null> {
    try {
      const ended = await ports.run(["send", "--to", target, "--file", "-"], text);
      return ended.code === 0 ? null : problemOf(ended);
    } catch {
      // Only that it failed: an error's message may hold a path or what was sent.
      return "hermes send could not be run";
    }
  }

  async function inTurn(target: string, text: string): Promise<string | null> {
    if (waiting >= HERMES_WAITING_MAX) return "Too many messages wait for Hermes";
    waiting += 1;
    const turn = last.then(() => once(target, text));
    last = turn;
    try {
      return await turn;
    } finally {
      waiting -= 1;
    }
  }

  async function deliver(notice: Notice, how: typeof once): Promise<NotifyResult> {
    const target = ports.target().trim();
    if (target === "") return { ok: false, problem: "No Hermes target is set" };
    if (!HERMES_TARGET.test(target)) {
      return {
        ok: false,
        problem: "The Hermes target is not a platform, or a platform and a chat",
      };
    }
    const problem = await how(target, hermesText(notice.text));
    if (problem === null) return { ok: true };
    ports.log(`[office] hermes (${notice.kind}): ${problem}`);
    return { ok: false, problem };
  }

  return {
    send: (notice) => deliver(notice, inTurn),
    sendNow: (notice) => deliver(notice, once),
  };
}
