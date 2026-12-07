import { expect, test } from "vitest";
import { resumeCommand, type VaultSession } from "./vault.js";

const SESSION: VaultSession = { provider: "claude", sessionId: "abc-123", cwd: "/work/shop" };
const OFFERED = ["claude"];

test("the resume command quotes a folder and is not offered for an id with shell characters", () => {
  expect(resumeCommand(SESSION, OFFERED)).toBe(
    "paseo import abc-123 --provider claude --cwd '/work/shop'",
  );
  expect(resumeCommand({ ...SESSION, cwd: "/my work/it's $(x)" }, OFFERED)).toBe(
    "paseo import abc-123 --provider claude --cwd '/my work/it'\\''s $(x)'",
  );
  for (const sessionId of ["a;b", "a b", "a`b`", "a".repeat(129), "-rf", ""]) {
    expect(resumeCommand({ ...SESSION, sessionId }, OFFERED)).toBeNull();
  }
  expect(resumeCommand({ ...SESSION, sessionId: "a".repeat(128) }, OFFERED)).not.toBeNull();
  expect(
    resumeCommand({ ...SESSION, sessionId: "a1.b_c:d-e".replace("_", ".") }, OFFERED),
  ).not.toBeNull();
  // a provider off the list, and one with a shell character even if listed
  expect(resumeCommand({ ...SESSION, provider: "codex" }, OFFERED)).toBeNull();
  expect(resumeCommand({ ...SESSION, provider: "x;y" }, ["x;y"])).toBeNull();
  expect(resumeCommand({ ...SESSION, provider: "Claude" }, ["Claude"])).toBeNull();
});

test("no provider is offered until the list names one", () => {
  expect(resumeCommand(SESSION)).toBeNull();
});
