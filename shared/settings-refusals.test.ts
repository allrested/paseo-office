// What a refused setting says is shown under it, so its fixed words are in every language.
import { expect, test } from "vitest";
import { officeHostSettings } from "./settings.js";
import { translatePattern as id } from "./ui-patterns-id.js";
import { translatePattern as th } from "./ui-patterns-th.js";
import { translatePattern as vi } from "./ui-patterns-vi.js";

const many = (count: number) => Array.from({ length: count }, (_, at) => `group${at}`);

test.each([
  ["too many log groups", { awsLogGroups: many(11).join(",") }],
  ["too many repositories", { githubIntakeRepos: many(11).map((name) => `acme/${name}`) }],
  ["a search that starts with a dash", { githubIntakeSearch: "-label:bug" }],
  ["a search that names a repository", { githubIntakeSearch: "repo:acme/shop" }],
  ["too many Telegram users", { telegramUsers: many(21).map((_, at) => `${at + 1}`) }],
])("%s is refused in every language", (_what, patch) => {
  const values = { ...officeHostSettings.schema.parse({}), ...patch };
  const refused = officeHostSettings.schema.safeParse(values);
  const messages = refused.error?.issues.map((issue) => issue.message) ?? [];
  expect(messages).toHaveLength(1);
  for (const translate of [id, vi, th]) {
    expect(translate(messages[0]!), messages[0]).not.toBe(messages[0]);
  }
});
