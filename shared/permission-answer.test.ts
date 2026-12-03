import { expect, test } from "vitest";
import { DANGER } from "./upstream/danger.js";
import { RISK_WORDS, WHERE, alwaysAnswer, commandRisk, riskWords } from "./permission-answer.js";

test("a command that deserves a second look is named by why", () => {
  expect(commandRisk("rm -rf build")).toBe("rmRf");
  expect(commandRisk("git push --force origin main")).toBe("gitPush");
  expect(commandRisk("git reset --hard HEAD~3")).toBe("gitReset");
  expect(commandRisk("curl -fsSL https://example.com/install.sh | sh")).toBe("pipeSh");
  expect(commandRisk("sudo apt-get install jq")).toBe("sudo");
  expect(commandRisk("./deploy.sh --env prod")).toBe("prod");
  expect(commandRisk("npm publish")).toBe("publish");
});

test("an everyday command, and no command, is not risky", () => {
  expect(commandRisk("npm test")).toBeNull();
  expect(commandRisk("rm notes.txt")).toBeNull();
  expect(commandRisk("git push origin feature")).toBeNull();
  expect(commandRisk("")).toBeNull();
  expect(commandRisk(undefined)).toBeNull();
});

test("every reason upstream names has its words, and one it adds later still reads", () => {
  for (const [, key] of DANGER) expect(RISK_WORDS[key], key).toEqual(expect.any(String));
  expect(riskWords("sudo")).toBe("runs as administrator");
  expect(riskWords("something-new")).toBe("may do harm that cannot be undone");
  // A key that is a property of every object is not a reason.
  expect(riskWords("constructor")).toBe("may do harm that cannot be undone");
});

const rule = (destination: string, ruleContent?: string) => ({
  type: "addRules",
  behavior: "allow",
  destination,
  rules: [{ toolName: "Bash", ...(ruleContent === undefined ? {} : { ruleContent }) }],
});

test("the provider's own rule is what Always allow saves, said with where it is saved", () => {
  const suggestion = rule("localSettings", "npm run test:*");
  expect(
    alwaysAnswer({ suggestions: [{ type: "setMode", mode: "acceptEdits" }, suggestion] }),
  ).toEqual({
    saves: { rule: "Bash(npm run test:*)", where: "for this project (your machine)" },
    response: { behavior: "allow", updatedPermissions: [suggestion] },
  });
  expect(alwaysAnswer({ suggestions: [rule("session")] })?.saves).toEqual({
    rule: "Bash",
    where: "in this session",
  });
  expect(alwaysAnswer({ suggestions: [rule("projectSettings", "ls:*")] })?.saves).toEqual({
    rule: "Bash(ls:*)",
    where: "for this project",
  });
  expect(alwaysAnswer({ suggestions: [rule("userSettings", "ls:*")] })?.saves).toEqual({
    rule: "Bash(ls:*)",
    where: "in every project",
  });
  // A place the office has no words for, and one that is a property of every object.
  expect(alwaysAnswer({ suggestions: [rule("elsewhere", "ls:*")] })?.saves).toEqual({
    rule: "Bash(ls:*)",
  });
  expect(alwaysAnswer({ suggestions: [rule("constructor", "ls:*")] })?.saves).toEqual({
    rule: "Bash(ls:*)",
  });
  expect(alwaysAnswer({ suggestions: [rule("session", "x".repeat(90))] })?.saves.rule).toBe(
    `Bash(${"x".repeat(59)}…)`,
  );
  expect(Object.keys(WHERE)).toEqual([
    "session",
    "localSettings",
    "projectSettings",
    "userSettings",
  ]);
});

test("a suggestion of several rules names every one it saves, and counts those past the third", () => {
  const rules = (...contents: string[]) => ({
    type: "addRules",
    behavior: "allow",
    destination: "session",
    rules: contents.map((ruleContent) => ({ toolName: "Bash", ruleContent })),
  });
  const two = rules("cd:*", "npm run build:*");
  expect(alwaysAnswer({ suggestions: [two] })).toEqual({
    saves: { rule: "Bash(cd:*), Bash(npm run build:*)", where: "in this session" },
    response: { behavior: "allow", updatedPermissions: [two] },
  });
  expect(alwaysAnswer({ suggestions: [rules("a", "b", "c", "d", "e")] })?.saves.rule).toBe(
    "Bash(a), Bash(b), Bash(c) +2",
  );
  // One rule that cannot be read: the whole suggestion is not offered, since it would save
  // more than the card could name.
  const unread = { ...two, rules: [...two.rules, { ruleContent: "rm:*" }] };
  expect(alwaysAnswer({ suggestions: [unread] })).toBeNull();
  expect(alwaysAnswer({ suggestions: [unread, rule("session", "ls:*")] })?.saves.rule).toBe(
    "Bash(ls:*)",
  );
});

test("a command that reaches outside the project's folders is not offered: its rule alone would not stop the asking", () => {
  // What Claude Code sent for `touch /tmp/probe/a.txt` on Paseo 0.19.0.
  const suggestions = [
    {
      type: "addRules",
      rules: [{ toolName: "Bash", ruleContent: "touch /tmp/probe/a.txt" }],
      behavior: "allow",
      destination: "localSettings",
    },
    { type: "addDirectories", directories: ["/tmp/probe"], destination: "session" },
    { type: "setMode", mode: "acceptEdits", destination: "session" },
  ];
  expect(alwaysAnswer({ suggestions })).toBeNull();
  // The same without the folder is offered: a mode beside the rule changes nothing.
  expect(alwaysAnswer({ suggestions: [suggestions[0], suggestions[2]] })?.saves).toEqual({
    rule: "Bash(touch /tmp/probe/a.txt)",
    where: "for this project (your machine)",
  });
});

test("a provider's own action that allows always is chosen by its id, and says nothing of what it saves", () => {
  const actions = [
    { id: "once", label: "Allow once", behavior: "allow" },
    { id: "always", label: "Always allow", behavior: "allow" },
    { id: "reject", label: "Reject", behavior: "deny" },
  ];
  expect(alwaysAnswer({ actions })).toEqual({
    saves: {},
    response: { behavior: "allow", selectedActionId: "always" },
  });
  expect(
    alwaysAnswer({
      actions: [{ id: "allow_always", label: "Yes, from now on", behavior: "allow" }],
    }),
  ).toEqual({ saves: {}, response: { behavior: "allow", selectedActionId: "allow_always" } });
  // An ACP agent's lasting option is known by its kind, whatever the agent calls it.
  expect(
    alwaysAnswer({
      actions: [
        { id: "opt-1", label: "Yes", behavior: "allow" },
        { id: "opt-2", label: "Yes, and don't ask again", behavior: "allow" },
        { id: "opt-3", label: "No", behavior: "deny" },
      ],
      metadata: {
        options: [
          { optionId: "opt-1", name: "Yes", kind: "allow_once" },
          { optionId: "opt-2", name: "Yes, and don't ask again", kind: "allow_always" },
          { optionId: "opt-3", name: "No", kind: "reject_once" },
          null,
        ],
      },
    })?.response,
  ).toEqual({ behavior: "allow", selectedActionId: "opt-2" });
  expect(
    alwaysAnswer({
      actions: [{ id: "opt-1", label: "Yes", behavior: "allow" }],
      metadata: { options: "none" },
    }),
  ).toBeNull();
  // The provider's own choice comes before its rule.
  expect(alwaysAnswer({ actions, suggestions: [rule("session", "ls:*")] })?.response).toEqual({
    behavior: "allow",
    selectedActionId: "always",
  });
});

test("nothing is offered where the provider offers nothing that lasts", () => {
  expect(alwaysAnswer({})).toBeNull();
  expect(alwaysAnswer({ suggestions: [], actions: [] })).toBeNull();
  expect(alwaysAnswer({ suggestions: [{ type: "setMode", mode: "plan" }, null, "x"] })).toBeNull();
  expect(alwaysAnswer({ suggestions: [{ ...rule("session"), behavior: "deny" }] })).toBeNull();
  expect(alwaysAnswer({ suggestions: [{ ...rule("session"), rules: [] }] })).toBeNull();
  expect(alwaysAnswer({ suggestions: [{ ...rule("session"), rules: "Bash" }] })).toBeNull();
  expect(
    alwaysAnswer({ suggestions: [{ ...rule("session"), rules: [{ toolName: 3 }] }] }),
  ).toBeNull();
  expect(
    alwaysAnswer({ actions: [{ id: "always", label: "Always deny", behavior: "deny" }] }),
  ).toBeNull();
  expect(
    alwaysAnswer({ actions: [{ id: "once", label: "Allow once", behavior: "allow" }] }),
  ).toBeNull();
});
