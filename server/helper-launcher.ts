import { constants } from "node:fs";
import { access, lstat, open, realpath, stat } from "node:fs/promises";
import { basename, delimiter, isAbsolute, join } from "node:path";

// Whether the account-switcher plugin's `claude-launcher` is what a provider's `command` names.
// The switcher replaces `providers.claude.command` with that file. It passes the CLI's arguments
// on (for a gateway account it rewrites `--settings` to a file with the same settings plus the
// gateway address), but it does change the environment: for added, linked and gateway accounts it
// removes authentication variables and a few CLI markers and points `CLAUDE_CONFIG_DIR` at the
// account's own profile folder, and gateway accounts get the gateway address and token. None of
// that touches the options the helper relies on. Everything here fails closed: a missing file, a wrong owner or mode, a symlink, a content that is not the
// switcher's own template, or a read error all mean "not trusted". The switcher rewrites the file
// at every start, so the caller inspects it fresh each time and keeps no answer.

export type LauncherReason =
  /** There is no launcher where the switcher puts it. */
  | "missing"
  /** An owner, mode, symlink or content that is not the switcher's, or a file that cannot be read or parsed. */
  | "unsafe"
  /** The registry was read, and the original command it records is not the host's own `claude`. */
  | "original-command";

export type LauncherInspection =
  | { trusted: true; path: string }
  /** `path` is where the launcher would be, so a command naming it can be told from another. */
  | { trusted: false; reason: LauncherReason; path: string };

export interface LauncherDeps {
  /** The current user id; undefined where the platform has none, which is never trusted. */
  getuid?: () => number | undefined;
  /** The office process's `PATH`, where the host's own `claude` is looked for; default `process.env.PATH`. */
  path?: string | undefined;
}

/** Where the switcher puts its launcher for a Paseo home; pure, so a caller can tell a command that names it. */
export const helperLauncherPath = (home: string): string =>
  join(home, "account-switcher", "bin", "claude-launcher");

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
 * The first executable file called `claude` on `PATH`, as its real path: the binary the host runs
 * when no command is set. An empty or relative entry is skipped (it would mean the current folder).
 */
async function claudeOnPath(path: string | undefined): Promise<string | null> {
  for (const dir of (path ?? "").split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    const candidate = join(dir, "claude");
    try {
      if (!(await stat(candidate)).isFile()) continue;
      await access(candidate, constants.X_OK);
      return await realpath(candidate);
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Whether the switcher's recorded original command for Claude is the host's own `claude`. The
 * registry file is read and parsed whole, which holds account tokens, so only `commands.claude`
 * is kept and only a verdict leaves; none of it is logged or returned. The recorded command must
 * be one absolute path named `claude`, not a launcher path, and its real path must be that of the
 * first `claude` on `PATH`: a wrapper script that merely carries the name would otherwise pass.
 * A file that cannot be read or parsed throws `unsafe`; false means it was read and does not qualify.
 */
async function originalIsHostClaude(
  registry: string,
  uid: number,
  forbidden: readonly string[],
  path: string | undefined,
): Promise<boolean> {
  const text = await readChecked(registry, uid, 0o077, REGISTRY_MAX, "unsafe");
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
    return refuse("unsafe");
  }
  if (!Array.isArray(command) || command.length !== 1) return false;
  const only: unknown = command[0];
  if (typeof only !== "string" || !isAbsolute(only) || basename(only) !== "claude") return false;
  if (forbidden.includes(only)) return false;
  const real = await realpath(only).catch(() => null);
  if (real === null || forbidden.includes(real)) return false;
  return real === (await claudeOnPath(path));
}

/**
 * Whether `<home>/account-switcher/bin/claude-launcher` looks like the account switcher's own
 * launcher, for a Paseo home `home`. Trusted only where the directories and files are ours and not
 * writable by others; the launcher has the shape of the switcher's template (a shebang, one comment
 * line, optionally the Electron line, one `exec '<absolute interpreter>' '<its launcher.js>' claude
 * "$@"`); and the original command the switcher recorded is exactly the `claude` the host would run
 * with no command set (extra arguments there are put before the helper's own and could carry a
 * flag the helper forbids). The interpreter's path and the content of `launcher.js` are not
 * verified, and nothing guards against someone who can already write the owner's files changing the
 * launcher after this check. A home reached through a symlink is fine: the launcher's real path
 * must be the one under the home's real path, and the exec line may name the script by either
 * spelling. `path` is the configured spelling, `join(home, ...)`, trusted or not.
 */
export async function inspectHelperLauncher(
  home: string,
  deps: LauncherDeps = {},
): Promise<LauncherInspection> {
  const root = join(home, "account-switcher");
  const bin = join(root, "bin");
  const path = helperLauncherPath(home);
  const script = join(bin, "launcher.js");
  try {
    const uid = (deps.getuid ?? (() => process.getuid?.()))();
    if (uid === undefined) return refuse("unsafe");
    await checkPath(root, uid, "dir", 0o022);
    await checkPath(bin, uid, "dir", 0o022);
    await checkPath(path, uid, "file", 0o022);
    await checkPath(script, uid, "file", 0o022);
    const realHome = await realpath(home);
    const realLauncher = helperLauncherPath(realHome);
    if ((await realpath(path)) !== realLauncher) return refuse("unsafe");
    const realScript = join(realHome, "account-switcher", "bin", "launcher.js");
    const text = await readChecked(path, uid, 0o022, LAUNCHER_MAX, "missing");
    if (!isTemplate(text, [script, realScript])) return refuse("unsafe");
    const original = await originalIsHostClaude(
      join(root, "registry.json"),
      uid,
      [path, realLauncher, script],
      deps.path ?? process.env["PATH"],
    );
    if (!original) return refuse("original-command");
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
