import { describe, expect, test } from "vitest";
import { acceptedHelperProviders, checkHelperProvider, helperOptions } from "./helper-provider.js";
import {
  HELPER_ASK_RULES,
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
  ])("refuses a profile whose extraArgs hold %s", (flag) => {
    const providers = {
      "claude-x": {
        extends: "claude",
        options: { extraArgs: { [flag]: null } },
      },
    };
    expect(accepted("claude-x", providers)).toBe(false);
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
              deny: ["Edit"],
            },
          },
        },
      },
    });
    expect(check).toEqual({
      ok: true,
      owner: {
        disallowedTools: ["WebFetch(domain:evil.test)"],
        ask: ["Bash(git push:*)"],
      },
    });
  });

  test("ignores a list that holds anything but strings", () => {
    const check = checkHelperProvider("claude", {
      claude: {
        options: {
          disallowedTools: ["A", 3, null],
          settings: { permissions: { ask: "x" } },
        },
      },
    });
    expect(check).toEqual({
      ok: true,
      owner: { disallowedTools: ["A"], ask: [] },
    });
  });
});

describe("helperOptions", () => {
  test("is the allow-list, the deny list and the ask rules, with the owner's lists merged in", () => {
    const options = helperOptions({
      disallowedTools: ["Mine", "Bash"],
      ask: ["Mine(ask)"],
    });
    expect(options.extraArgs).toEqual({ tools: HELPER_TOOLS_ARG });
    expect(options.disallowedTools).toEqual(["Mine", ...HELPER_DISALLOWED_TOOLS]);
    expect(options.settings.permissions.ask).toEqual(["Mine(ask)", ...HELPER_ASK_RULES]);
  });

  test("without an owner's list is just ours", () => {
    const options = helperOptions({ disallowedTools: [], ask: [] });
    expect(options.disallowedTools).toEqual([...HELPER_DISALLOWED_TOOLS]);
    expect(options.settings.permissions.ask).toEqual([...HELPER_ASK_RULES]);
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
