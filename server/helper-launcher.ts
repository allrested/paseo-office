import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";

// Whether the account-switcher plugin's `claude-launcher` is what a provider's `command` names.
// The switcher replaces `providers.claude.command` with that file, which passes the CLI's
// arguments and environment through unchanged, so the helper may run through it. Everything here
// fails closed: a missing file, a wrong owner or mode, a symlink, a content that is not the
// switcher's own template, or a read error all mean "not trusted". The switcher rewrites the file
// at every start, so the caller inspects it fresh each time and keeps no answer.

export type LauncherReason =
  /** There is no launcher where the switcher puts it. */
  | "missing"
  /** An owner, mode, symlink or content that is not the switcher's. */
  | "unsafe"
  /** The switcher's recorded original command is not a bare `claude`, or cannot be read. */
  | "original-command";

export type LauncherInspection =
  | { trusted: true; path: string }
  /** `path` is where the launcher would be, so a command naming it can be told from another. */
  | { trusted: false; reason: LauncherReason; path: string };

export interface LauncherDeps {
  /** The current user id; undefined where the platform has none, which is never trusted. */
  getuid?: () => number | undefined;
}

const LAUNCHER_MAX = 4096;
const REGISTRY_MAX = 5 * 1024 * 1024;
const ELECTRON_LINE =
  "ELECTRON_RUN_AS_NODE=1; ACCOUNT_SWITCHER_ELECTRON=1; export ELECTRON_RUN_AS_NODE ACCOUNT_SWITCHER_ELECTRON";
// A path with a quote, backslash or newline is refused rather than unquoted: the template would
// write a quote as `'\''`, and nothing the switcher installs to needs it.
const EXEC_LINE = /^exec '([^'\\\n]+)' '([^'\\\n]+)' claude "\$@"$/;

class Refused extends Error {
  readonly reason: LauncherReason;
  constructor(reason: LauncherReason) {
    super(reason);
    this.reason = reason;
  }
}

const refuse = (reason: LauncherReason): never => {
  throw new Refused(reason);
};

const noEntry = (error: unknown): boolean =>
  typeof error === "object" && error !== null && Reflect.get(error, "code") === "ENOENT";

interface Facts {
  isDirectory(): boolean;
  isFile(): boolean;
  isSymbolicLink?(): boolean;
  uid: number;
  mode: number;
}

/** Owned by us, of the kind wanted, and without the `forbidden` mode bits; anything else is unsafe. */
function checkFacts(facts: Facts, uid: number, kind: "dir" | "file", forbidden: number): void {
  const right = kind === "dir" ? facts.isDirectory() : facts.isFile();
  if (!right || facts.isSymbolicLink?.() === true) refuse("unsafe");
  if (facts.uid !== uid) refuse("unsafe");
  if ((facts.mode & forbidden) !== 0) refuse("unsafe");
}

async function checkPath(
  path: string,
  uid: number,
  kind: "dir" | "file",
  forbidden: number,
): Promise<void> {
  try {
    checkFacts(await lstat(path), uid, kind, forbidden);
  } catch (error) {
    if (error instanceof Refused) throw error;
    return refuse(noEntry(error) ? "missing" : "unsafe");
  }
}

/**
 * Reads a regular file through one open handle (no symlink followed), checks the handle's owner,
 * mode and size, and answers the text; nothing is read from a file that fails the checks.
 */
async function readChecked(
  path: string,
  uid: number,
  forbidden: number,
  max: number,
  onFail: LauncherReason,
): Promise<string> {
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    return refuse(noEntry(error) ? onFail : "unsafe");
  }
  try {
    const facts = await handle.stat();
    checkFacts(facts, uid, "file", forbidden);
    if (facts.size > max) refuse("unsafe");
    const buffer = Buffer.alloc(max + 1);
    const { bytesRead } = await handle.read(buffer, 0, max + 1, 0);
    if (bytesRead > max) refuse("unsafe");
    return buffer.toString("utf8", 0, bytesRead);
  } catch (error) {
    if (error instanceof Refused) throw error;
    return refuse("unsafe");
  } finally {
    await handle.close().catch(() => undefined);
  }
}

/** Whether the launcher's text is exactly the switcher's template, running `script` through `node`. */
function isTemplate(text: string, scripts: readonly string[]): boolean {
  if (!text.endsWith("\n")) return false;
  const lines = text.slice(0, -1).split("\n");
  const exec = lines.pop() ?? "";
  if (lines[0] !== "#!/bin/sh" || !(lines[1] ?? "").startsWith("#")) return false;
  const rest = lines.slice(2);
  if (rest.length > 1 || (rest.length === 1 && rest[0] !== ELECTRON_LINE)) return false;
  const match = EXEC_LINE.exec(exec);
  return match !== null && isAbsolute(match[1] ?? "") && scripts.includes(match[2] ?? "");
}

/**
 * The switcher's recorded original command for Claude. Only `commands.claude` is read, and only
 * a verdict leaves: the registry holds account tokens, so none of it is logged or returned.
 */
async function originalIsBareClaude(
  registry: string,
  uid: number,
  forbidden: readonly string[],
): Promise<boolean> {
  let text: string;
  try {
    text = await readChecked(registry, uid, 0o077, REGISTRY_MAX, "original-command");
  } catch (error) {
    if (error instanceof Refused && error.reason === "unsafe") throw error;
    return false;
  }
  let command: unknown;
  try {
    const parsed: unknown = JSON.parse(text);
    const commands: unknown =
      typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "commands") : undefined;
    command =
      typeof commands === "object" && commands !== null
        ? Reflect.get(commands, "claude")
        : undefined;
  } catch {
    return false;
  }
  if (!Array.isArray(command) || command.length !== 1) return false;
  const only: unknown = command[0];
  if (typeof only !== "string" || !isAbsolute(only) || basename(only) !== "claude") return false;
  if (forbidden.includes(only)) return false;
  // A symlink to the launcher would loop the same way.
  const real = await realpath(only).catch(() => null);
  return real === null || !forbidden.includes(real);
}

/**
 * Whether `<home>/account-switcher/bin/claude-launcher` is the account switcher's own launcher,
 * for a Paseo home `home`. Trusted only where the directories and files are ours and not writable
 * by others, the launcher is byte for byte the switcher's template, and the original command the
 * switcher recorded is a bare `claude` (extra arguments there are put before the helper's own and
 * could carry a flag the helper forbids). A home reached through a symlink is fine: the launcher's
 * real path must be the one under the home's real path, and the exec line may name the script by
 * either spelling. `path` of a trusted answer is the configured spelling, `join(home, ...)`.
 */
export async function inspectHelperLauncher(
  home: string,
  deps: LauncherDeps = {},
): Promise<LauncherInspection> {
  const root = join(home, "account-switcher");
  const bin = join(root, "bin");
  const path = join(bin, "claude-launcher");
  const script = join(bin, "launcher.js");
  try {
    const uid = (deps.getuid ?? (() => process.getuid?.()))();
    if (uid === undefined) return refuse("unsafe");
    await checkPath(root, uid, "dir", 0o022);
    await checkPath(bin, uid, "dir", 0o022);
    await checkPath(path, uid, "file", 0o022);
    await checkPath(script, uid, "file", 0o022);
    const realHome = await realpath(home);
    const realLauncher = join(realHome, "account-switcher", "bin", "claude-launcher");
    if ((await realpath(path)) !== realLauncher) return refuse("unsafe");
    const realScript = join(realHome, "account-switcher", "bin", "launcher.js");
    const text = await readChecked(path, uid, 0o022, LAUNCHER_MAX, "missing");
    if (!isTemplate(text, [script, realScript])) return refuse("unsafe");
    if (
      !(await originalIsBareClaude(join(root, "registry.json"), uid, [path, realLauncher, script]))
    ) {
      return refuse("original-command");
    }
    return { trusted: true, path };
  } catch (error) {
    // Only the code goes out: a thrown message could hold a path, and the registry holds tokens.
    return {
      trusted: false,
      reason: error instanceof Refused ? error.reason : "unsafe",
      path,
    };
  }
}
