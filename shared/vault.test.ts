import { expect, test } from "vitest";
import { resumeCommand, resumeOffered, type VaultSession } from "./vault.js";

const SESSION: VaultSession = { provider: "claude", sessionId: "abc-123", cwd: "/work/shop" };
const OFFERED = (provider: string) =>
  provider === "claude" || provider === "x;y" || provider === "Claude";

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
  expect(resumeCommand({ ...SESSION, sessionId: "a1.b_c:d-e" }, OFFERED)).not.toBeNull();
  for (const [cwd, quoted] of [
    ["/a\nb", "'/a\nb'"],
    ["/a\\", "'/a\\'"],
  ] as const) {
    expect(resumeCommand({ ...SESSION, cwd }, OFFERED)).toBe(
      `paseo import abc-123 --provider claude --cwd ${quoted}`,
    );
  }
  for (const cwd of ["work/shop", "-rf", "~/shop", ""]) {
    expect(resumeCommand({ ...SESSION, cwd }, OFFERED)).toBeNull();
  }
  // a provider off the list, and one with a shell character even if listed
  expect(resumeCommand({ ...SESSION, provider: "codex" }, OFFERED)).toBeNull();
  expect(resumeCommand({ ...SESSION, provider: "x;y" }, OFFERED)).toBeNull();
  expect(resumeCommand({ ...SESSION, provider: "Claude" }, OFFERED)).toBeNull();
});

test("the providers whose import was run are offered, and no other", () => {
  for (const provider of ["claude", "claude-work", "opencode"]) {
    expect(resumeOffered(provider)).toBe(true);
    expect(resumeCommand({ ...SESSION, provider })).not.toBeNull();
  }
  for (const provider of ["codex", "kiro", "claudex", "-claude", ""]) {
    expect(resumeOffered(provider)).toBe(false);
    expect(resumeCommand({ ...SESSION, provider })).toBeNull();
  }
  expect(resumeCommand({ ...SESSION, provider: "claude-Work" })).toBeNull();
});
