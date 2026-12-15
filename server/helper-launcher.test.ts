import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { inspectHelperLauncher } from "./helper-launcher.js";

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
  const file = join(root(), "registry.json");
  await writeFile(file, registry(options.claude ?? ["/opt/claude/bin/claude"]));
  await chmod(file, 0o600);
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "helper-launcher-"));
  home = join(base, "home");
  await mkdir(home);
});
afterEach(() => rm(base, { recursive: true, force: true }));

const refused = async (reason: string) => {
  const result = await inspectHelperLauncher(home);
  expect(result.trusted).toBe(false);
  if (!result.trusted) expect(result.reason).toBe(reason);
};

describe("a launcher that is trusted", () => {
  test("is the switcher's template with the Electron line", async () => {
    await build({ electron: true });
    expect(await inspectHelperLauncher(home)).toEqual({ trusted: true, path: launcher() });
  });

  test("is the switcher's template without the Electron line", async () => {
    await build({ electron: false });
    expect(await inspectHelperLauncher(home)).toEqual({ trusted: true, path: launcher() });
  });

  test("is found through a home that is itself a symlink, and answers the configured spelling", async () => {
    await build();
    const link = join(base, "link");
    await symlink(home, link);
    expect(await inspectHelperLauncher(link)).toEqual({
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
    expect((await inspectHelperLauncher(link)).trusted).toBe(true);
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
    await refused("original-command");
  });

  test("has a registry others can read", async () => {
    await build();
    await chmod(join(root(), "registry.json"), 0o644);
    await refused("unsafe");
  });

  test("has a registry that is not JSON", async () => {
    await build();
    await writeFile(join(root(), "registry.json"), "{ not json");
    await refused("original-command");
  });

  test("records two elements for the original command", async () => {
    await build({ claude: ["/opt/claude/bin/claude", "--settings"] });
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
    await build({ claude: "/opt/claude/bin/claude" });
    await refused("original-command");
  });

  test("records the launcher itself as the original command", async () => {
    await build();
    await writeFile(join(root(), "registry.json"), registry([launcher()]));
    await chmod(join(root(), "registry.json"), 0o600);
    await refused("original-command");
  });

  test("is not trusted where the user id is unknown", async () => {
    await build();
    const result = await inspectHelperLauncher(home, { getuid: () => undefined });
    expect(result.trusted).toBe(false);
  });

  test("is not trusted where the files belong to another user", async () => {
    await build();
    const result = await inspectHelperLauncher(home, { getuid: () => 4242 });
    expect(result).toEqual(expect.objectContaining({ trusted: false, reason: "unsafe" }));
  });

  test("never lets the registry's content into the answer", async () => {
    await build({ claude: ["/opt/bin/codex"] });
    expect(JSON.stringify(await inspectHelperLauncher(home))).not.toContain("tokens");
  });
});
