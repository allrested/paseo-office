import { describe, expect, test } from "vitest";
import {
  acceptedHelperProviders,
  checkHelperProvider,
  forbiddenFlags,
  helperOptions,
} from "./helper-provider.js";
import {
  HELPER_SENSITIVE_RULES,
  HELPER_DISALLOWED_TOOLS,
  HELPER_TOOLS_ARG,
} from "../shared/helper-text.js";

const accepted = (id: string, providers: Record<string, unknown> | undefined) => {
  const check = checkHelperProvider(id, providers);
  return check.ok;
};

describe("checkHelperProvider", () => {
  test("accepts claude with no entry, or an entry that only enables or names models", () => {
    expect(accepted("claude", undefined)).toBe(true);
    expect(accepted("claude", {})).toBe(true);
    expect(accepted("claude", { claude: { enabled: true, additionalModels: [] } })).toBe(true);
  });

  test("refuses claude where the owner pointed it at a command of their own", () => {
    expect(accepted("claude", { claude: { command: ["/opt/wrap", "claude"] } })).toBe(false);
  });

  test("accepts a profile that extends claude, and nothing that only has a claude- id", () => {
    expect(
      accepted("claude-work", {
        "claude-work": { extends: "claude", label: "Work" },
      }),
    ).toBe(true);
    expect(accepted("claude-work", {})).toBe(false);
    expect(accepted("claude-work", { "claude-work": { label: "Work" } })).toBe(false);
  });

  test("refuses a profile that extends acp or another provider, or has a command", () => {
    expect(accepted("claude-x", { "claude-x": { extends: "acp", label: "X" } })).toBe(false);
    expect(accepted("claude-x", { "claude-x": { extends: "codex", label: "X" } })).toBe(false);
    expect(
      accepted("claude-x", {
        "claude-x": { extends: "claude", command: ["sh", "-c", "x"] },
      }),
    ).toBe(false);
  });

  test("refuses an id that is not claude and does not begin claude-", () => {
    expect(accepted("codex", { codex: {} })).toBe(false);
    expect(accepted("my-claude", { "my-claude": { extends: "claude" } })).toBe(false);
  });

  test.each([
    "dangerously-skip-permissions",
    "--dangerously-skip-permissions",
    "allow-dangerously-skip-permissions",
    "permission-mode",
    "allowedTools",
    "allowed-tools",
    "tools",
    "--tools",
    "permission-prompt-tool",
    "settings",
    "managed-settings",
    "managed-settings-in-initialize",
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
    // The spellings that must not slip past: `name=value`, other case, dashes.
    "permission-mode=bypassPermissions",
    "--Permission-Mode=bypassPermissions",
    "TOOLS=Bash",
    "--settings=/tmp/x.json",
    "--Managed-Settings=/tmp/m.json",
  ])("refuses a profile whose extraArgs hold %s", (flag) => {
    const providers = {
      "claude-x": {
        extends: "claude",
        options: { extraArgs: { [flag]: null } },
      },
    };
    expect(accepted("claude-x", providers)).toBe(false);
  });

  test.each([
    "mcp-config",
    "append-system-prompt",
    "append-system-prompt-file",
    "strict-mcp-config",
  ])(
    "accepts a profile whose extraArgs hold %s: it cannot undo the tool list or the deny rules",
    (flag) => {
      const providers = {
        "claude-x": { extends: "claude", options: { extraArgs: { [flag]: "x" } } },
      };
      expect(accepted("claude-x", providers)).toBe(true);
    },
  );

  test("says which flag caused the refusal", () => {
    const providers = {
      "claude-x": {
        extends: "claude",
        options: { extraArgs: { "max-turns": "3", "--Managed-Settings=/x": null } },
      },
    };
    expect(checkHelperProvider("claude-x", providers)).toEqual({
      ok: false,
      flag: "managed-settings",
    });
  });

  test("reads the old params spelling too, and the claude entry a profile falls back on", () => {
    expect(
      accepted("claude-x", {
        "claude-x": {
          extends: "claude",
          params: { extraArgs: { "permission-mode": "bypass" } },
        },
      }),
    ).toBe(false);
    expect(
      accepted("claude-x", {
        claude: { options: { extraArgs: { tools: "Bash" } } },
        "claude-x": { extends: "claude" },
      }),
    ).toBe(false);
    expect(
      accepted("claude", {
        claude: {
          options: { extraArgs: { "dangerously-skip-permissions": null } },
        },
      }),
    ).toBe(false);
  });

  test("lets other extraArgs through", () => {
    expect(
      accepted("claude-x", {
        "claude-x": {
          extends: "claude",
          options: { extraArgs: { "max-turns": "3" } },
        },
      }),
    ).toBe(true);
  });

  test("hands back what the owner configured that the helper must keep", () => {
    const check = checkHelperProvider("claude-x", {
      "claude-x": {
        extends: "claude",
        options: {
          disallowedTools: ["WebFetch(domain:evil.test)"],
          settings: {
            permissions: {
              ask: ["Bash(git push:*)"],
              allow: ["Read"],
              deny: ["Edit", "Read(./secret)"],
            },
          },
        },
      },
    });
    expect(check).toEqual({
      ok: true,
      owner: {
        disallowedTools: ["WebFetch(domain:evil.test)"],
        rules: ["Edit", "Read(./secret)"],
      },
    });
  });

  test("ignores a list that holds anything but strings", () => {
    const check = checkHelperProvider("claude", {
      claude: {
        options: {
          disallowedTools: ["A", 3, null],
          settings: { permissions: { deny: "x" } },
        },
      },
    });
    expect(check).toEqual({
      ok: true,
      owner: { disallowedTools: ["A"], rules: [] },
    });
  });
});

describe("helperOptions", () => {
  test("is the allow-list, the deny list and the sensitive-file deny rules, with the owner's lists merged in", () => {
    const options = helperOptions({
      disallowedTools: ["Mine", "Bash"],
      rules: ["Mine(deny)"],
    });
    expect(options.extraArgs).toEqual({ tools: HELPER_TOOLS_ARG });
    expect(options.disallowedTools).toEqual(["Mine", ...HELPER_DISALLOWED_TOOLS]);
    expect(options.settings.permissions.deny).toEqual(["Mine(deny)", ...HELPER_SENSITIVE_RULES]);
  });

  test("sets only the rule list under settings.permissions, so the host's merge keeps the owner's allow and ask", () => {
    const options = helperOptions({ disallowedTools: [], rules: [] });
    expect(Object.keys(options.settings)).toEqual(["permissions"]);
    expect(Object.keys(options.settings.permissions)).toEqual(["deny"]);
    // The host merges plain objects key by key and replaces arrays (provider-options.ts).
    const merge = (base: unknown, over: unknown): unknown => {
      if (Array.isArray(over) || typeof over !== "object" || over === null) return over;
      const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
      for (const [key, value] of Object.entries(over)) out[key] = merge(out[key], value);
      return out;
    };
    const owner = {
      settings: {
        permissions: { ask: ["Bash(git push:*)"], allow: ["Read"] },
        sandbox: { enabled: true },
      },
      extraArgs: { "max-turns": "3", tools: "Bash" },
    };
    expect(merge(owner, options)).toMatchObject({
      settings: {
        permissions: {
          ask: ["Bash(git push:*)"],
          allow: ["Read"],
          deny: [...HELPER_SENSITIVE_RULES],
        },
        sandbox: { enabled: true },
      },
      extraArgs: { "max-turns": "3", tools: HELPER_TOOLS_ARG },
    });
  });

  test("the owner's own deny rules and ours are both in the list", () => {
    const options = helperOptions({ disallowedTools: [], rules: ["Read(~/mine/**)", ".env"] });
    const deny = options.settings.permissions.deny ?? [];
    expect(deny).toContain("Read(~/mine/**)");
    for (const rule of HELPER_SENSITIVE_RULES) expect(deny).toContain(rule);
    expect(deny.filter((rule) => rule === ".env")).toHaveLength(1);
    expect(options.settings.permissions.ask).toBeUndefined();
  });

  test("without an owner's list is just ours", () => {
    const options = helperOptions({ disallowedTools: [], rules: [] });
    expect(options.disallowedTools).toEqual([...HELPER_DISALLOWED_TOOLS]);
    expect(options.settings.permissions.deny).toEqual([...HELPER_SENSITIVE_RULES]);
  });
});

describe("forbiddenFlags", () => {
  test("names every key that is unsafe, by its name before an =", () => {
    expect(forbiddenFlags({ "permission-mode=x": null, "max-turns": "3", Tools: "Read" })).toEqual([
      "permission-mode=x",
      "Tools",
    ]);
    expect(forbiddenFlags(undefined)).toEqual([]);
    expect(forbiddenFlags(["tools"])).toEqual([]);
  });
});

describe("acceptedHelperProviders", () => {
  test("lists claude and each accepted profile, not a refused one", () => {
    expect(
      acceptedHelperProviders({
        "claude-a": { extends: "claude" },
        "claude-b": { extends: "acp" },
        "claude-c": { extends: "claude", command: ["x"] },
        codex: {},
      }),
    ).toEqual(["claude", "claude-a"]);
  });

  test("lists nothing where claude itself is refused and no profile is", () => {
    expect(acceptedHelperProviders({ claude: { command: ["x"] } })).toEqual([]);
  });

  test("lists claude where the config has no providers at all", () => {
    expect(acceptedHelperProviders(undefined)).toEqual(["claude"]);
  });
});
