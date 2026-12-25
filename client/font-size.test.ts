// Text that carries state or data is at least 12px. A smaller size is named here with the reason it
// may be: a fixed-size disc its two letters have to fit.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, test } from "vitest";

const FLOOR = 12;

/** `file:style` to why its text may be under the floor. Never under 11px. */
const ALLOWED: Readonly<Record<string, string>> = {
  "messenger-styles.ts:memberInitial": "two initials in the member strip's 20px disc",
  "session-styles.ts:initials": "two initials in a session row's 30px disc",
  "transcript-styles.ts:initials": "two initials in a speaker's 22px square",
};

function numbers(node: ts.Node): number[] {
  if (ts.isNumericLiteral(node)) return [Number(node.text)];
  return node.getChildren().flatMap(numbers);
}

/** The name of the style a `fontSize` sits in: the nearest named thing around it. */
function styleName(node: ts.Node): string {
  for (let at = node.parent; at; at = at.parent) {
    if ((ts.isPropertyAssignment(at) || ts.isVariableDeclaration(at)) && ts.isIdentifier(at.name)) {
      return at.name.text;
    }
  }
  return "?";
}

/** Every `file:style` of the client with a size under the floor, and the smallest it has. */
function small(): [string, number][] {
  const root = import.meta.dirname;
  const found: [string, number][] = [];
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file) || /\.(test|generated)\./.test(file)) continue;
    const text = readFileSync(path.join(root, file), "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (
        (ts.isPropertyAssignment(node) || ts.isJsxAttribute(node)) &&
        node.name.getText() === "fontSize" &&
        node.initializer
      ) {
        const low = Math.min(...numbers(node.initializer));
        if (low < FLOOR) found.push([`${file}:${styleName(node)}`, low]);
      }
      // A style sheet written as text, as the dialogs' is.
      if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
        for (const [, size] of node.text.matchAll(/font(?:-size)?:[^;}]*?\b(\d+)px/g)) {
          if (Number(size) < FLOOR) found.push([`${file}:css`, Number(size)]);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

test("no client style sets text under 12px outside the allowed list, and none under 11px", () => {
  const found = small();
  expect(found.filter(([style]) => !(style in ALLOWED))).toEqual([]);
  expect(found.filter(([, size]) => size < 11)).toEqual([]);
  // An entry nothing uses is taken out of the list.
  expect(Object.keys(ALLOWED).filter((style) => !found.some(([name]) => name === style))).toEqual(
    [],
  );
});
