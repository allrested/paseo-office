/**
 * @vitest-environment jsdom
 */
// The settings row for the prompt helper: only providers it can run on, both fields saved by one
// press, and the default clears both.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { HelperOff } from "../shared/contracts.js";
import { HelperRow, type HelperChoice } from "./helper-row.js";
import { useOfficeStyles } from "./styles.js";

vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { TextInput } = await import("react-native");
  return { TextInput, Icon: () => null };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const PROVIDERS = [
  {
    id: "claude",
    label: "Claude",
    models: [
      { id: "haiku", label: "Haiku", isDefault: false },
      { id: "opus", label: "Opus", isDefault: true },
    ],
  },
  { id: "codex", label: "Codex", models: [{ id: "gpt", label: "GPT", isDefault: true }] },
];

let container: HTMLElement;
let root: Root;
let saved: HelperChoice[];

const save = async (next: HelperChoice) => void saved.push(next);

function Row({
  value,
  allowed,
  off,
}: {
  value: HelperChoice | null;
  allowed?: readonly string[];
  off?: HelperOff | null;
}) {
  const styles = useOfficeStyles(THEME, true, false);
  return (
    <HelperRow
      value={value}
      providers={PROVIDERS}
      allowed={allowed}
      off={off}
      onSave={save}
      problem={null}
      styles={styles}
    />
  );
}
const draw = (value: HelperChoice | null, allowed?: readonly string[], off?: HelperOff | null) =>
  act(async () => root.render(<Row value={value} allowed={allowed} off={off} />));
const maybe = (label: string) => container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const press = (label: string) =>
  act(async () => {
    const found = maybe(label);
    if (!found) throw new Error(`Nothing is labelled "${label}"`);
    found.click();
  });

beforeEach(() => {
  saved = [];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

test("only a provider the helper can run on is offered, with the default first", async () => {
  await draw({ provider: "", model: "" });
  expect(maybe("The workspace's provider, smallest model")?.getAttribute("aria-pressed")).toBe(
    "true",
  );
  expect(maybe("Claude")).not.toBeNull();
  expect(maybe("Codex")).toBeNull();
  expect(container.textContent).toContain("count against its plan");
  // No model to choose until a provider is.
  expect(maybe("Haiku")).toBeNull();
});

test("choosing a provider and then a model saves both fields, and the default clears them", async () => {
  await draw({ provider: "", model: "" });
  await press("Claude");
  expect(saved).toEqual([{ provider: "claude", model: "" }]);
  await draw({ provider: "claude", model: "" });
  expect(maybe("Smallest model")).not.toBeNull();
  await press("Haiku");
  expect(saved[1]).toEqual({ provider: "claude", model: "haiku" });
  await draw({ provider: "claude", model: "haiku" });
  await press("The workspace's provider, smallest model");
  expect(saved[2]).toEqual({ provider: "", model: "" });
});

test("a stored provider the helper cannot run on shows as the default", async () => {
  await draw({ provider: "codex", model: "gpt" });
  expect(maybe("The workspace's provider, smallest model")?.getAttribute("aria-pressed")).toBe(
    "true",
  );
});

test("a provider the server does not list is not offered, though its id looks like Claude's", async () => {
  await draw({ provider: "", model: "" }, []);
  expect(maybe("Claude")).toBeNull();
  await draw({ provider: "", model: "" }, ["claude"]);
  expect(maybe("Claude")).not.toBeNull();
});

test.each([
  [
    { code: "command" },
    "Help me write this is off: this host starts Claude through its own command.",
  ],
  [
    { code: "unsafe" },
    "Help me write this is off: the account switcher's launcher could not be checked.",
  ],
  [
    { code: "missing" },
    "Help me write this is off: the account switcher's launcher could not be checked.",
  ],
  [
    { code: "original-command" },
    "Help me write this is off: the account switcher starts a command other than claude.",
  ],
  [
    { code: "flag", flag: "permission-mode" },
    'Help me write this is off: the Claude provider sets the flag "--permission-mode".',
  ],
  [{ code: "notClaude" }, "Help me write this is off: this host has no Claude provider."],
] as [HelperOff, string][])(
  "with no provider allowed, %o says why in one line",
  async (off, line) => {
    await draw({ provider: "", model: "" }, [], off);
    expect(container.textContent).toContain(line);
    expect(container.textContent).not.toContain("The prompt helper needs Claude on this host.");
  },
);

test("the reason is not shown where a provider can run the helper, and the old line stays without one", async () => {
  await draw({ provider: "", model: "" }, ["claude"], { code: "command" });
  expect(container.textContent).not.toContain("Help me write this is off");
  await draw({ provider: "", model: "" }, [], null);
  expect(container.textContent).toContain("The prompt helper needs Claude on this host.");
});
