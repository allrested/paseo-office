import { dangerKey } from "./upstream/danger.js";

/**
 * Why a shell command deserves a second look before it is approved, by the key my-office names
 * the reason with (shared/upstream/danger.js). The words are upstream's (`perm.danger` in its
 * English locale).
 */
export const RISK_WORDS: Readonly<Record<string, string>> = {
  rmRf: "deletes whole folders without asking",
  gitPush: "overwrites or deletes a branch on the git server",
  gitReset: "throws away git changes you can't get back",
  infra: "changes real infrastructure",
  kube: "changes a Kubernetes cluster",
  docker: "deletes Docker data",
  sql: "deletes a table or a database",
  publish: "publishes or deletes something in public",
  pipeSh: "runs a script straight from the internet",
  system: "touches system-level permissions or disks",
  sudo: "runs as administrator",
  prod: 'mentions "prod": it may touch a live environment',
};

/** The reason a command is risky, as upstream's key; null for one that is not, and for none. */
export function commandRisk(command: string | undefined): string | null {
  if (command === undefined || command === "") return null;
  return dangerKey({ kind: "perm", type: "bash", detail: command });
}

/** A risk in words. A key a newer upstream adds has no words here yet and still reads. */
export function riskWords(risk: string): string {
  return Object.hasOwn(RISK_WORDS, risk)
    ? (RISK_WORDS[risk] as string)
    : "may do harm that cannot be undone";
}

/** What of a provider's request says whether the same can be allowed from now on. */
export interface AlwaysRequest {
  /** The provider's own rules for it (Claude Code's permission suggestions). */
  suggestions?: readonly unknown[];
  /** The provider's own choices (OpenCode's "Allow once", "Always allow"). */
  actions?: readonly { id: string; label: string; behavior: string }[];
  /** An ACP agent's request keeps its options here, each with its kind. */
  metadata?: unknown;
}

/**
 * What allowing from now on saves, as far as the provider says. Neither field for a provider's
 * own choice: what that covers is the provider's to decide.
 */
export interface AlwaysSaves {
  /** The rules, as Claude Code writes them: `Bash(npm run test:*)`. */
  rule?: string;
  /** Where the rules are saved, in the words of WHERE; absent when the provider does not say. */
  where?: string;
}

/** The answer that also allows the same from now on, and what it saves. */
export interface AlwaysAnswer {
  saves: AlwaysSaves;
  response: {
    behavior: "allow";
    selectedActionId?: string;
    updatedPermissions?: Record<string, unknown>[];
  };
}

/** The most of a rule's content the card shows. */
const RULE_MAX = 60;

/** The most rules the card names; the rest are counted. */
const RULES_SHOWN = 3;

/** Where Claude Code saves a rule, by its `destination`. */
export const WHERE: Readonly<Record<string, string>> = {
  session: "in this session",
  localSettings: "for this project (your machine)",
  projectSettings: "for this project",
  userSettings: "in every project",
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/**
 * The ids of an ACP agent's choices that last. Paseo keeps the agent's options in the request's
 * metadata with their kind, and "allow_always" is the lasting one whatever the agent calls it.
 */
function lastingIds(metadata: unknown): Set<string> {
  const options = record(metadata)?.options;
  const ids = new Set<string>();
  if (!Array.isArray(options)) return ids;
  for (const value of options) {
    const option = record(value);
    if (option?.kind === "allow_always" && typeof option.optionId === "string") {
      ids.add(option.optionId);
    }
  }
  return ids;
}

/** A rule as Claude Code writes it: `Bash(npm run test:*)`, or the tool alone. */
function ruleText(value: unknown): string | null {
  const rule = record(value);
  if (rule === null || typeof rule.toolName !== "string" || rule.toolName === "") return null;
  const content = typeof rule.ruleContent === "string" ? rule.ruleContent : "";
  if (content === "") return rule.toolName;
  const cut = content.length > RULE_MAX ? `${content.slice(0, RULE_MAX - 1)}…` : content;
  return `${rule.toolName}(${cut})`;
}

/**
 * Every rule a suggestion saves, and where. Null for a suggestion with no rule, and for one with
 * a rule that cannot be read: what cannot be named in full is not offered.
 */
function saved(suggestion: Record<string, unknown>): AlwaysSaves | null {
  const rules = Array.isArray(suggestion.rules) ? suggestion.rules.map(ruleText) : [];
  const named = rules.filter((rule) => rule !== null);
  if (named.length === 0 || named.length !== rules.length) return null;
  const shown = named.slice(0, RULES_SHOWN).join(", ");
  const rule = named.length > RULES_SHOWN ? `${shown} +${named.length - RULES_SHOWN}` : shown;
  const { destination } = suggestion;
  return typeof destination === "string" && Object.hasOwn(WHERE, destination)
    ? { rule, where: WHERE[destination] as string }
    : { rule };
}

/**
 * How to allow a request and the same from now on, where its provider offers that: one of the
 * provider's own actions that lasts (an ACP agent's "allow_always" option, or one that says
 * "always"), or the first rule the provider suggests that allows (Claude Code's own suggestion,
 * echoed back as my-office does). Null where it offers neither.
 *
 * Null too where Claude Code also suggests a folder to add: the command reaches outside the
 * project's folders, Paseo passes a rule on but not a folder (`isPermissionUpdate` in its Claude
 * provider), and with the rule alone Claude Code asks again. Seen on Paseo 0.19.0, 2026-12-03.
 */
export function alwaysAnswer(request: AlwaysRequest): AlwaysAnswer | null {
  const lasting = lastingIds(request.metadata);
  const action = (request.actions ?? []).find(
    (candidate) =>
      candidate.behavior === "allow" &&
      (lasting.has(candidate.id) || /always/i.test(`${candidate.id} ${candidate.label}`)),
  );
  if (action !== undefined) {
    return { saves: {}, response: { behavior: "allow", selectedActionId: action.id } };
  }
  const suggestions = (request.suggestions ?? []).map(record);
  if (suggestions.some((suggestion) => suggestion?.type === "addDirectories")) return null;
  for (const suggestion of suggestions) {
    if (suggestion === null) continue;
    if (suggestion.type !== "addRules" || suggestion.behavior !== "allow") continue;
    const saves = saved(suggestion);
    if (saves === null) continue;
    return { saves, response: { behavior: "allow", updatedPermissions: [suggestion] } };
  }
  return null;
}
