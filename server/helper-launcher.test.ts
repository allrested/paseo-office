import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { inspectHelperLauncher, type LauncherDeps } from "./helper-launcher.js";

// Real temp directories: the check is about owners, modes and symlinks, which a fake cannot show.

const ELECTRON =
  "ELECTRON_RUN_AS_NODE=1; ACCOUNT_SWITCHER_ELECTRON=1; export ELECTRON_RUN_AS_NODE ACCOUNT_SWITCHER_ELECTRON";

let base: string;
let home: string;
const root = () => join(home, "account-switcher");
const bin = () => join(root(), "bin");
const launcher = () => join(bin(), "claude-launcher");
const script = () => join(bin(), "launcher.js");

const template = (options: { electron?: boolean; exec?: string } = {}): string =>
  [
    "#!/bin/sh",
    "# Written by the account switcher.",
    ...(options.electron === false ? [] : [ELECTRON]),
    options.exec ?? `exec '/usr/bin/node' '${script()}' claude "$@"`,
    "",
  ].join("\n");

// The host's own claude: an executable file on the PATH the inspector is given.
const cli = () => join(base, "cli");
const claudePath = () => join(cli(), "claude");
const inspect = (where = home, deps: LauncherDeps = {}) =>
  inspectHelperLauncher(where, { path: cli(), ...deps });

const registry = (claude: unknown): string => JSON.stringify({ commands: { claude }, tokens: "x" });

async function build(
  options: { electron?: boolean; content?: string; claude?: unknown } = {},
): Promise<void> {
  await mkdir(bin(), { recursive: true });
  await chmod(root(), 0o755);
  await chmod(bin(), 0o755);
  await writeFile(script(), "// script\n", { mode: 0o755 });
  await chmod(script(), 0o755);
  await writeFile(launcher(), options.content ?? template({ electron: options.electron }), {
    mode: 0o755,
  });
  await chmod(launcher(), 0o755);
  await mkdir(cli(), { recursive: true });
  await writeFile(claudePath(), "#!/usr/bin/env node\n", { mode: 0o755 });
  const file = join(root(), "registry.json");
  await writeFile(file, registry(options.claude ?? [claudePath()]));
  await chmod(file, 0o600);
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "helper-launcher-"));
  home = join(base, "home");
  await mkdir(home);
});
afterEach(() => rm(base, { recursive: true, force: true }));

const refused = async (reason: string) => {
  const result = await inspect();
  expect(result.trusted).toBe(false);
  if (!result.trusted) expect(result.reason).toBe(reason);
};

describe("a launcher that is trusted", () => {
  test("is the switcher's template with the Electron line", async () => {
    await build({ electron: true });
    expect(await inspect(home)).toEqual({ trusted: true, path: launcher() });
  });

  test("is the switcher's template without the Electron line", async () => {
    await build({ electron: false });
    expect(await inspect(home)).toEqual({ trusted: true, path: launcher() });
  });

  test("is found where a symlink on the PATH leads to the recorded claude", async () => {
    await build();
    await mkdir(join(base, "links"));
    await symlink(claudePath(), join(base, "links", "claude"));
    const result = await inspect(home, { path: join(base, "links") });
    expect(result).toEqual({ trusted: true, path: launcher() });
  });

  test("is found through a home that is itself a symlink, and answers the configured spelling", async () => {
    await build();
    const link = join(base, "link");
    await symlink(home, link);
    expect(await inspect(link)).toEqual({
      trusted: true,
      path: join(link, "account-switcher", "bin", "claude-launcher"),
    });
  });

  test("is found where the exec line names the script by the real path of a symlinked home", async () => {
    await build();
    const link = join(base, "link");
    await symlink(home, link);
    const real = await realpath(script());
    await writeFile(launcher(), template({ exec: `exec '/usr/bin/node' '${real}' claude "$@"` }));
    await chmod(launcher(), 0o755);
    expect((await inspect(link)).trusted).toBe(true);
  });
});

describe("a launcher that is refused", () => {
  test("is missing", async () => {
    await refused("missing");
  });

  test("is a symlink", async () => {
    await build();
    await rm(launcher());
    await writeFile(join(bin(), "other"), template(), { mode: 0o755 });
    await symlink(join(bin(), "other"), launcher());
    await refused("unsafe");
  });

  test("is group-writable", async () => {
    await build();
    await chmod(launcher(), 0o775);
    await refused("unsafe");
  });

  test("has a script others can write", async () => {
    await build();
    await chmod(script(), 0o757);
    await refused("unsafe");
  });

  test("sits in a bin directory that is a symlink", async () => {
    await build();
    await rm(bin(), { recursive: true });
    await mkdir(join(root(), "real-bin"));
    await symlink(join(root(), "real-bin"), bin());
    await refused("unsafe");
  });

  test("sits in a bin directory others can write", async () => {
    await build();
    await chmod(bin(), 0o777);
    await refused("unsafe");
  });

  test("names another script in its exec line", async () => {
    await build({ content: template({ exec: `exec '/usr/bin/node' '/tmp/evil.js' claude "$@"` }) });
    await refused("unsafe");
  });

  test("has a line more than the template", async () => {
    await build({ content: template().replace("exec ", "echo hi\nexec ") });
    await refused("unsafe");
  });

  test("has a third word other than claude", async () => {
    await build({
      content: template({ exec: `exec '/usr/bin/node' '${script()}' codex "$@"` }),
    });
    await refused("unsafe");
  });

  test("has a relative node path", async () => {
    await build({ content: template({ exec: `exec 'node' '${script()}' claude "$@"` }) });
    await refused("unsafe");
  });

  test("has a quote in a path", async () => {
    await build({
      content: template({ exec: `exec '/usr/b'\\''in/node' '${script()}' claude "$@"` }),
    });
    await refused("unsafe");
  });

  test("has no final newline, or more after it", async () => {
    await build({ content: template().slice(0, -1) });
    await refused("unsafe");
    await build({ content: `${template()}\n` });
    await refused("unsafe");
  });

  test("is larger than 4 KB", async () => {
    await build({ content: template().replace("# Written", `# ${"x".repeat(5000)} Written`) });
    await refused("unsafe");
  });

  test("has no registry", async () => {
    await build();
    await rm(join(root(), "registry.json"));
    await refused("unsafe");
  });

  test("has a registry others can read", async () => {
    await build();
    await chmod(join(root(), "registry.json"), 0o644);
    await refused("unsafe");
  });

  test("has a registry that is not JSON", async () => {
    await build();
    await writeFile(join(root(), "registry.json"), "{ not json", { mode: 0o600 });
    await refused("unsafe");
  });

  test("records two elements for the original command", async () => {
    await build({ claude: [claudePath(), "--settings"] });
    await refused("original-command");
  });

  test("records a command whose name is not claude", async () => {
    await build({ claude: ["/opt/bin/codex"] });
    await refused("original-command");
  });

  test("records a relative command", async () => {
    await build({ claude: ["claude"] });
    await refused("original-command");
  });

  test("records a string instead of an array", async () => {
    await build({ claude: claudePath() });
    await refused("original-command");
  });

  test("records the launcher itself as the original command", async () => {
    await build();
    await writeFile(join(root(), "registry.json"), registry([launcher()]));
    await chmod(join(root(), "registry.json"), 0o600);
    await refused("original-command");
  });

  test("has a registry that is a symlink", async () => {
    await build();
    const file = join(root(), "registry.json");
    await rm(file);
    await writeFile(join(base, "elsewhere.json"), registry([claudePath()]), { mode: 0o600 });
    await symlink(join(base, "elsewhere.json"), file);
    await refused("unsafe");
  });

  test("has an account-switcher folder the group can write", async () => {
    await build();
    await chmod(root(), 0o775);
    await refused("unsafe");
  });

  test("has a launcher.js that is a symlink", async () => {
    await build();
    await rm(script());
    await writeFile(join(base, "other.js"), "// x\n", { mode: 0o755 });
    await symlink(join(base, "other.js"), script());
    await refused("unsafe");
  });

  test("records a wrapper that is only called claude", async () => {
    await build();
    await mkdir(join(base, "u"));
    await writeFile(join(base, "u", "claude"), '#!/bin/sh\nexec claude --settings x "$@"\n', {
      mode: 0o755,
    });
    await writeFile(join(root(), "registry.json"), registry([join(base, "u", "claude")]), {
      mode: 0o600,
    });
    await refused("original-command");
  });

  test("records a different claude than the first on the PATH", async () => {
    await build();
    await mkdir(join(base, "early"));
    await writeFile(join(base, "early", "claude"), "#!/bin/sh\n", { mode: 0o755 });
    const result = await inspect(home, { path: `${join(base, "early")}:${cli()}` });
    expect(result).toMatchObject({ trusted: false, reason: "original-command" });
  });

  test("finds no claude on the PATH, or has an empty one", async () => {
    await build();
    for (const path of ["", ":", "relative/bin", join(base, "nowhere")]) {
      expect(await inspect(home, { path })).toMatchObject({
        trusted: false,
        reason: "original-command",
      });
    }
  });

  test("skips a claude on the PATH that cannot be run", async () => {
    await build();
    await mkdir(join(base, "noexec"));
    await writeFile(join(base, "noexec", "claude"), "x", { mode: 0o644 });
    const result = await inspect(home, { path: `${join(base, "noexec")}:${cli()}` });
    expect(result.trusted).toBe(true);
  });

  test("is not trusted where the user id is unknown", async () => {
    await build();
    const result = await inspect(home, { getuid: () => undefined });
    expect(result.trusted).toBe(false);
  });

  test("is not trusted where the files belong to another user", async () => {
    await build();
    const result = await inspect(home, { getuid: () => 4242 });
    expect(result).toEqual(expect.objectContaining({ trusted: false, reason: "unsafe" }));
  });

  test("never lets the registry's content into the answer", async () => {
    await build({ claude: ["/planted/path/codex"] });
    await writeFile(
      join(root(), "registry.json"),
      JSON.stringify({
        commands: { claude: ["/planted/path/codex"] },
        accounts: [{ token: "sk-planted-token-value" }],
      }),
      { mode: 0o600 },
    );
    const text = JSON.stringify(await inspect());
    expect(text).not.toContain("sk-planted-token-value");
    expect(text).not.toContain("/planted/path");
    expect(text).not.toContain("accounts");
  });
});
