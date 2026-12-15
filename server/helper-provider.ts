import {
  HELPER_SENSITIVE_RULES,
  HELPER_SENSITIVE_RULE_KIND,
  HELPER_DISALLOWED_TOOLS,
  HELPER_TOOLS_ARG,
  helperCapable,
} from "../shared/helper-text.js";
import type { LauncherInspection, LauncherReason } from "./helper-launcher.js";

// Which providers may run the prompt helper, from the host's own provider config
// (`paseo.config.get()` -> `providers[id]`), and the options the helper's agent is started with.

/**
 * `extraArgs` the helper never runs under. The Claude CLI lets some of them beat the plan mode the
 * helper is started in while the host still reports `plan`, and `tools` and `allowedTools` change
 * which tools exist or are asked about. The owner's other flags are left alone.
 */
const FORBIDDEN_FLAGS: ReadonlySet<string> = new Set([
  "dangerously-skip-permissions",
  "allow-dangerously-skip-permissions",
  "permission-mode",
  "allowedtools",
  "allowed-tools",
  "tools",
  "permission-prompt-tool",
  // A settings file replaces the helper's own settings (the host folds it in under them and the
  // helper's `options.settings` wins), so the owner's file would be dropped without a word.
  "settings",
  // Managed settings sit above everything: with `allowManagedPermissionRulesOnly` in them the
  // CLI ignores the permission rules passed in `--settings`, and with them the deny rules.
  "managed-settings",
  "managed-settings-in-initialize",
  // These add folders, plugins, subagents, an IDE or browser, or replace the system prompt, which
  // the helper's limits do not account for. `mcp-config` and `append-system-prompt(-file)` are not
  // here: neither can remove the tool allow-list or the deny rules (the helper already has every
  // MCP server of the owner's Claude, and `--tools` leaves MCP alone), and refusing them would
  // switch the helper off for common profiles. `system-prompt` replaces the CLI's own prompt
  // wholesale, which the helper's instructions (sent as a message) are written against.
  "add-dir",
  "plugin-dir",
  "plugin-dir-no-mcp",
  "plugin-url",
  "system-prompt",
  "system-prompt-file",
  "ide",
  "chrome",
  "agent",
  "agents",
]);

/** The name of a flag as written in `extraArgs`: no dashes, no `=value`, any case. */
const flagName = (flag: string): string =>
  (flag.replace(/^-+/, "").split("=")[0] ?? "").toLowerCase();

/** The first forbidden flag of an `extraArgs` record, by the name the check read; null if none. */
export function firstForbiddenFlag(extraArgs: unknown): string | null {
  if (!isRecord(extraArgs)) return null;
  for (const key of Object.keys(extraArgs)) {
    const name = flagName(key);
    if (FORBIDDEN_FLAGS.has(name)) return name;
  }
  return null;
}

/** The keys of an `extraArgs` record the helper may not run under. */
export function forbiddenFlags(extraArgs: unknown): string[] {
  return isRecord(extraArgs)
    ? Object.keys(extraArgs).filter((key) => FORBIDDEN_FLAGS.has(flagName(key)))
    : [];
}

/** What the owner configured for a provider that the helper's options must carry on. */
export interface OwnerOptions {
  /** `options.disallowedTools`: an array replaces in the host's merge, so ours would drop it. */
  disallowedTools: string[];
  /** `options.settings.permissions[kind]` (see `HELPER_SENSITIVE_RULE_KIND`: the deny list), for the same reason. */
  rules: string[];
}

/**
 * Why a provider may not run a helper: not a Claude provider, a command of its own, or one of the
 * account switcher launcher's reasons. (A forbidden `extraArgs` flag is the other case below.)
 */
export type HelperRefusal = "notClaude" | "command" | LauncherReason;

export type HelperProviderCheck =
  | { ok: true; owner: OwnerOptions }
  | { ok: false; reason: HelperRefusal }
  /** `flag`: the forbidden `extraArgs` name that caused it. */
  | { ok: false; reason: "flag"; flag: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/** The options a provider's config holds as defaults: `options`, or the older `params`. */
function configuredOptions(entry: unknown): Record<string, unknown> | undefined {
  if (!isRecord(entry)) return undefined;
  const options = entry["options"] ?? entry["params"];
  return isRecord(options) ? options : undefined;
}

/**
 * Whether a configured `command` is the account switcher's launcher: an array of exactly one
 * string, equal to the launcher's path as the inspector spells it (nothing is normalised, so any
 * other spelling of the same file is refused). `null` when it is not that path at all.
 */
function launcherVerdict(command: unknown, launcher: LauncherInspection): HelperRefusal | null {
  if (!Array.isArray(command) || command.length !== 1 || command[0] !== launcher.path) {
    return "command";
  }
  return launcher.trusted ? null : launcher.reason;
}

/**
 * Whether a provider may run a helper, and what the owner set for it that the helper keeps. Only
 * `claude` itself, or a profile whose config says `extends: "claude"`, and neither with a command
 * of its own (a wrapper or an ACP passthrough can ignore every option the helper relies on) and
 * neither with an `extraArgs` flag in the list above. One command is accepted: the account
 * switcher's `claude-launcher`, which leaves the arguments alone but for a gateway account's `--settings`, which it rewrites to a file
 * with the same settings plus the gateway address (it also sets the account's own environment), and only when `launcher` (the inspection the caller just made of it) trusts it; the command must be that path
 * as the only element of the array. A profile with no options of its own inherits the claude
 * entry's, as the host does.
 */
export function checkHelperProvider(
  providerId: string,
  providers: Record<string, unknown> | undefined,
  launcher: LauncherInspection,
): HelperProviderCheck {
  if (!helperCapable(providerId)) return { ok: false, reason: "notClaude" };
  const entry = providers?.[providerId];
  const own = isRecord(entry) ? entry : undefined;
  if (providerId !== "claude" && own?.["extends"] !== "claude") {
    return { ok: false, reason: "notClaude" };
  }
  const base = providerId === "claude" ? undefined : providers?.["claude"];
  for (const config of [own, isRecord(base) ? base : undefined]) {
    if (config === undefined || config["command"] === undefined) continue;
    const reason = launcherVerdict(config["command"], launcher);
    if (reason !== null) return { ok: false, reason };
  }
  const options = configuredOptions(own) ?? configuredOptions(base);
  const flag = firstForbiddenFlag(options?.["extraArgs"]);
  if (flag !== null) return { ok: false, reason: "flag", flag };
  return { ok: true, owner: ownerOptions(options) };
}

function ownerOptions(options: Record<string, unknown> | undefined): OwnerOptions {
  const settings = options?.["settings"];
  const permissions = isRecord(settings) ? settings["permissions"] : undefined;
  return {
    disallowedTools: strings(options?.["disallowedTools"]),
    rules: strings(isRecord(permissions) ? permissions[HELPER_SENSITIVE_RULE_KIND] : undefined),
  };
}

const union = (...lists: readonly (readonly string[])[]): string[] => [...new Set(lists.flat())];

/** What `helperOptions` builds: the three keys the host merges over the owner's defaults. */
// An alias, not an interface: an interface is not assignable to the `Record<string, unknown>` the host takes.
// oxlint-disable-next-line typescript-eslint/consistent-type-definitions
export type HelperOptions = {
  disallowedTools: string[];
  extraArgs: { tools: string };
  settings: { permissions: Partial<Record<"ask" | "deny", string[]>> };
};

/**
 * The provider options the helper's agent is created with. The host merges them over the owner's
 * (objects merge key by key, arrays replace), so each list is the owner's plus ours, and
 * `extraArgs.tools` is the allow-list: our key wins over any the owner had.
 */
export function helperOptions(
  owner: OwnerOptions,
  extraRules: readonly string[] = [],
): HelperOptions {
  return {
    disallowedTools: union(owner.disallowedTools, HELPER_DISALLOWED_TOOLS),
    extraArgs: { tools: HELPER_TOOLS_ARG },
    // Only this one key: the host merges objects key by key, so the owner's `allow` and `deny`
    // under `settings.permissions` (and their other `settings`) stay as they are.
    settings: {
      permissions: {
        [HELPER_SENSITIVE_RULE_KIND]: union(owner.rules, HELPER_SENSITIVE_RULES, extraRules),
      },
    },
  };
}

/**
 * The deny rules for the Paseo home, the folder and all under it (the switcher's account folders
 * hold `.credentials.json`, `gateway.json` and `registry.json`; the fixed `~/.paseo` rules cover
 * only the default home). `//` is a path from the filesystem root. A home that is not a POSIX
 * absolute path (a Windows drive path, say) gets no rule and is not refused: that is how it ran
 * before, with the fixed rules only. Null for a POSIX absolute home that cannot be written as a
 * rule (the root itself, a backslash, a parenthesis, a glob character or a line break), in which
 * case the helper is not started rather than run without it.
 */
export function helperHomeRules(home: string): string[] | null {
  if (!home.startsWith("/")) return [];
  if (home.length < 2 || /[()\\\r\n*?[\]{}]/.test(home)) return null;
  return [`Read(/${home})`, `Read(/${home}/**)`];
}

/**
 * Whether a provider entry that can run a helper (`claude`, or a profile extending it) has a
 * `command` that is the one-element array naming `launcher`: the only case where the launcher is
 * worth inspecting. With none, nothing under the switcher's folder is opened.
 */
export function commandNamesLauncher(
  providers: Record<string, unknown> | undefined,
  launcher: string,
): boolean {
  return Object.entries(providers ?? {}).some(([id, entry]) => {
    if (!isRecord(entry) || (id !== "claude" && entry["extends"] !== "claude")) return false;
    const command = entry["command"];
    return Array.isArray(command) && command.length === 1 && command[0] === launcher;
  });
}

/** Every provider id of the config that may run a helper, `claude` first. */
export function acceptedHelperProviders(
  providers: Record<string, unknown> | undefined,
  launcher: LauncherInspection,
): string[] {
  const ids = union(["claude"], Object.keys(providers ?? {}));
  return ids.filter((id) => checkHelperProvider(id, providers, launcher).ok);
}
