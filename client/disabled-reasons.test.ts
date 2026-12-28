// A disabled button says why, in a line beside it. A message composer (a field and the button that
// sends it) has none, nor has the Save of a token or secret field: the empty field is the reason,
// and the line would sit there all the time.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { translate } from "./ui-language.js";

const REASONS: Record<string, readonly string[]> = {
  "helper-card.tsx": ["The brief is empty.", "Write what to change first."],
  "telegram-settings.tsx": [
    "Save a token before you test it.",
    "Set a chat id before you test it.",
  ],
  "intake-settings.tsx": ["Connect Jira or GitHub before reading."],
  "vault-card.tsx": ["Type words to find."],
  "chat-compose-tools.tsx": [
    "A poll needs a question and 2 to 6 options, each 60 characters at most.",
  ],
  "chat-quick.tsx": [
    "A quick message needs a name and a message.",
    "12 quick messages is the most. Delete one to add another.",
  ],
  "branch-form.tsx": ["Write the task to start."],
  "ask-card.tsx": ["Answer every question to send."],
  "help-me-write.tsx": ["Type a draft first."],
};

const cases = Object.entries(REASONS).flatMap(([file, lines]) =>
  lines.map((line) => [file, line] as const),
);

test.each(cases)("%s says %s, in every language", (file, line) => {
  expect(readFileSync(new URL(file, import.meta.url), "utf8")).toContain(line);
  for (const language of ["id", "vi", "th"] as const) {
    expect(translate(language, line), language).not.toBe(line);
  }
});
