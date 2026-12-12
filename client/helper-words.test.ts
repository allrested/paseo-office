import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { translate } from "./ui-language.js";

// The translators leave a text they have no entry for as it was written, silently, and the word
// tables are only compared with each other: a new English constant in the helper's client files is
// English in every language until someone adds it. This reads those files' texts and fails on one
// that a translator returns unchanged.
const FILES = [
  "client/helper-card.tsx",
  "client/help-me-write.tsx",
  "client/helper-row.tsx",
  "client/helper-providers.ts",
];

/** Texts that are not words of the interface: the keys that tell one workspace's card from another's. */
const NOT_UI = new Set<string>(["workspace:", "folder:"]);
/** Texts that are the same word in the languages (a loanword), as the table test allows. */
const LOANWORDS = new Set<string>(["Model"]);

const STRING = /"((?:[^"\\]|\\.)*)"/g;

function textsOf(file: string): { where: string; text: string }[] {
  const source = readFileSync(file, "utf8");
  const found: { where: string; text: string }[] = [];
  const constant =
    /^(?:export )?const ([A-Z][A-Z0-9_]*)\s*=\s*((?:\s*"(?:[^"\\]|\\.)*"\s*\+?\s*)+);/gm;
  for (const match of source.matchAll(constant)) {
    const text = [...(match[2] ?? "").matchAll(STRING)]
      .map((part) => JSON.parse(`"${part[1]}"`) as string)
      .join("");
    found.push({ where: `${file} ${match[1]}`, text });
  }
  const attribute = /\b(label|pendingLabel|accessibilityLabel|placeholder|title|hint)="([^"]*)"/g;
  for (const match of source.matchAll(attribute)) {
    found.push({ where: `${file} ${match[1]}=`, text: match[2] ?? "" });
  }
  // A template literal's fixed parts are words too, and a number or name in `${}` between them
  // cannot be translated with them: each fixed part with a word in it must have its own entry.
  for (const match of source.matchAll(/`((?:[^`\\]|\\.)*)`/g)) {
    const parts = (match[1] ?? "").split(/\$\{[^}]*\}/);
    if (parts.length < 2) continue;
    for (const part of parts) {
      const text = part.trim();
      if (/[A-Za-z]{3,}/.test(text)) found.push({ where: `${file} template`, text });
    }
  }
  const child = />\s*([A-Z][^<>{}\n]{2,}?)\s*</g;
  for (const match of source.matchAll(child)) {
    found.push({ where: `${file} <text>`, text: match[1] ?? "" });
  }
  return found;
}

test("the scan finds the helper's texts (so a change to its shape cannot make this pass by finding none)", () => {
  const all = FILES.flatMap(textsOf).map((entry) => entry.text);
  expect(all.length).toBeGreaterThan(50);
  expect(all).toContain("Add a line above it");
  expect(all).toContain("Help me write this");
  expect(all).toContain("Prompt helper runs on");
});

test("every text the helper's client shows has words in Indonesian, Vietnamese and Thai", () => {
  const untranslated: string[] = [];
  for (const entry of FILES.flatMap(textsOf)) {
    if (NOT_UI.has(entry.text) || LOANWORDS.has(entry.text)) continue;
    for (const language of ["id", "vi", "th"] as const) {
      if (translate(language, entry.text) === entry.text) {
        untranslated.push(`${language}: ${entry.where}: ${entry.text}`);
      }
    }
  }
  expect(untranslated).toEqual([]);
});
