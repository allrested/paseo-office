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

/**
 * The sizes a value can be, where it says them itself: a number, or a choice between numbers. Null
 * for anything else (a name, a sum, a call), which may be under the floor without showing it.
 */
function sizes(node: ts.Node): number[] | null {
  if (ts.isNumericLiteral(node)) return [Number(node.text)];
  if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) {
    return node.expression ? sizes(node.expression) : null;
  }
  if (!ts.isConditionalExpression(node)) return null;
  const one = sizes(node.whenTrue);
  const other = sizes(node.whenFalse);
  return one && other ? [...one, ...other] : null;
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

/** A `fontSize` that is set: a property, a shorthand or a JSX attribute, with what it is set to. */
function fontSizeOf(node: ts.Node): ts.Node | null {
  if (ts.isShorthandPropertyAssignment(node)) return node.name.text === "fontSize" ? node : null;
  if (!ts.isPropertyAssignment(node) && !ts.isJsxAttribute(node)) return null;
  return node.name.getText() === "fontSize" ? (node.initializer ?? null) : null;
}

/** What one file sets under the floor, and (as null) what it sets to something unreadable. */
function smallIn(file: string, text: string): [string, number | null][] {
  const found: [string, number | null][] = [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node) => {
    const value = fontSizeOf(node);
    if (value) {
      const all = sizes(value);
      const low = all ? Math.min(...all) : null;
      if (low === null || low < FLOOR) found.push([`${file}:${styleName(node)}`, low]);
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
  return found;
}

/** Every `file:style` of the client that is under the floor or cannot be read. */
function small(): [string, number | null][] {
  const root = import.meta.dirname;
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.(test|generated)\./.test(file))
    .flatMap((file) => smallIn(file, readFileSync(path.join(root, file), "utf8")));
}

test.each([
  ["const a = { fontSize: size };", null],
  ["const a = { fontSize };", null],
  ["const a = { fontSize: base * 2 };", null],
  ["const a = { fontSize: touch ? 16 : size };", null],
  ["const a = <Label fontSize={size} />;", null],
  ["const a = { fontSize: touch ? 16 : 9 };", 9],
])("%s is reported", (code, size) => {
  expect(smallIn("x.tsx", code).map(([, found]) => found)).toEqual([size]);
});

test("no client style sets text under 12px outside the allowed list, and none under 11px", () => {
  const found = small();
  expect(found.filter(([style]) => !(style in ALLOWED))).toEqual([]);
  expect(found.filter(([, size]) => size !== null && size < 11)).toEqual([]);
  // An entry nothing uses is taken out of the list.
  expect(Object.keys(ALLOWED).filter((style) => !found.some(([name]) => name === style))).toEqual(
    [],
  );
});
