import {
  HELPER_ASK_RULES,
  HELPER_DISALLOWED_TOOLS,
  HELPER_TOOLS_ARG,
  helperCapable,
} from "../shared/helper-text.js";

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
]);

/** What the owner configured for a provider that the helper's options must carry on. */
export interface OwnerOptions {
  /** `options.disallowedTools`: an array replaces in the host's merge, so ours would drop it. */
  disallowedTools: string[];
  /** `options.settings.permissions.ask`, for the same reason. */
  ask: string[];
}

export type HelperProviderCheck = { ok: true; owner: OwnerOptions } | { ok: false };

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

const flagName = (flag: string) => flag.replace(/^-+/, "").toLowerCase();

/**
 * Whether a provider may run a helper, and what the owner set for it that the helper keeps. Only
 * `claude` itself, or a profile whose config says `extends: "claude"`, and neither with a command
 * of its own (a wrapper or an ACP passthrough can ignore every option the helper relies on), and
 * neither with an `extraArgs` flag in the list above. A profile with no options of its own
 * inherits the claude entry's, as the host does.
 */
export function checkHelperProvider(
  providerId: string,
  providers: Record<string, unknown> | undefined,
): HelperProviderCheck {
  if (!helperCapable(providerId)) return { ok: false };
  const entry = providers?.[providerId];
  const own = isRecord(entry) ? entry : undefined;
  if (providerId !== "claude" && own?.["extends"] !== "claude") return { ok: false };
  const base = providerId === "claude" ? undefined : providers?.["claude"];
  for (const config of [own, isRecord(base) ? base : undefined]) {
    if (config !== undefined && config["command"] !== undefined) return { ok: false };
  }
  const options = configuredOptions(own) ?? configuredOptions(base);
  if (hasForbiddenFlag(options)) return { ok: false };
  return { ok: true, owner: ownerOptions(options) };
}

function hasForbiddenFlag(options: Record<string, unknown> | undefined): boolean {
  const extraArgs = options?.["extraArgs"];
  return (
    isRecord(extraArgs) && Object.keys(extraArgs).some((key) => FORBIDDEN_FLAGS.has(flagName(key)))
  );
}

function ownerOptions(options: Record<string, unknown> | undefined): OwnerOptions {
  const settings = options?.["settings"];
  const permissions = isRecord(settings) ? settings["permissions"] : undefined;
  return {
    disallowedTools: strings(options?.["disallowedTools"]),
    ask: strings(isRecord(permissions) ? permissions["ask"] : undefined),
  };
}

const union = (...lists: readonly (readonly string[])[]): string[] => [...new Set(lists.flat())];

/**
 * The provider options the helper's agent is created with. The host merges them over the owner's
 * (objects merge key by key, arrays replace), so each list is the owner's plus ours, and
 * `extraArgs.tools` is the allow-list: our key wins over any the owner had.
 */
export function helperOptions(owner: OwnerOptions) {
  return {
    disallowedTools: union(owner.disallowedTools, HELPER_DISALLOWED_TOOLS),
    extraArgs: { tools: HELPER_TOOLS_ARG },
    settings: { permissions: { ask: union(owner.ask, HELPER_ASK_RULES) } },
  };
}

/** Every provider id of the config that may run a helper, `claude` first. */
export function acceptedHelperProviders(providers: Record<string, unknown> | undefined): string[] {
  const ids = union(["claude"], Object.keys(providers ?? {}));
  return ids.filter((id) => checkHelperProvider(id, providers).ok);
}
