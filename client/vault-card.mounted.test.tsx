/**
 * @vitest-environment jsdom
 */
// The History card, mounted: a search lists what was found and opens a conversation, the report
// tab shows the week's prompts against the rules, and a vault that is off says how to turn it on.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VaultCard } from "./vault-card.js";
import { takeSection } from "./section-request.js";
import { useOfficeStyles } from "./styles.js";

const rpc = vi.hoisted(() => ({ search: vi.fn(), talk: vi.fn(), report: vi.fn() }));
const host = vi.hoisted(() => ({ copy: vi.fn(async () => undefined) }));
vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: ({ name }: { name: string }) => {
    if (name === "office.vault.search.request") return rpc.search;
    return name === "office.vault.talk.request" ? rpc.talk : rpc.report;
  },
}));
vi.mock("@getpaseo/plugin/client/ui", () => {
  const Modal = (props: { title: string; open: boolean; children: ReactNode }) =>
    props.open ? createElement("section", { "aria-label": props.title }, props.children) : null;
  Modal.Content = (props: { children: ReactNode }) => createElement("div", null, props.children);
  const TextInput = (props: {
    accessibilityLabel: string;
    value: string;
    onChangeText(text: string): void;
  }) =>
    createElement("input", {
      "aria-label": props.accessibilityLabel,
      value: props.value,
      onChange: (event: { target: { value: string } }) => props.onChangeText(event.target.value),
    });
  return {
    Modal,
    Icon: () => null,
    TextInput,
    copyText: host.copy,
    useToast: () => ({ show: () => undefined }),
  };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const AT = Date.parse("2026-11-23T09:30:00");
const HIT = {
  agentId: "a",
  name: "Builder",
  team: "shop-api",
  at: AT,
  role: "user" as const,
  snippet: "Fix the login bug",
};

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  host.copy.mockClear();
  closed.mockReset();
  opened.mockReset();
  rpc.search.mockReset().mockResolvedValue({ on: true, hits: [HIT] });
  rpc.talk.mockReset().mockResolvedValue({
    talk: {
      agentId: "a",
      name: "Builder",
      team: "shop-api",
      messages: [
        { at: AT, role: "user", text: "Fix the login bug in auth.ts" },
        { at: AT + 60_000, role: "assistant", text: "Fixed." },
      ],
    },
  });
  rpc.report.mockReset().mockResolvedValue({
    on: true,
    report: {
      total: 4,
      clean: 3,
      rules: [{ rule: "vague", count: 1, examples: ["make it better"] }],
    },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const closed = vi.fn();
const onClose = () => closed();
const opened = vi.fn();
function Card() {
  const styles = useOfficeStyles(THEME, false, false);
  return <VaultCard open styles={styles} onClose={onClose} onOpenAgent={opened} />;
}
const press = (label: string) =>
  act(async () => {
    container.querySelector<HTMLElement>(`button[aria-label^="${label}"]`)!.click();
  });
async function type(text: string) {
  const input = container.querySelector<HTMLInputElement>(
    'input[aria-label="Search the history"]',
  )!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("a search lists what was found, and a hit opens its conversation", async () => {
  await act(async () => root.render(<Card />));
  await type(" login bug ");
  await press("Find");
  expect(rpc.search).toHaveBeenCalledWith({ query: "login bug" });
  expect(container.textContent).toContain("You: Fix the login bug");
  await press("Builder");
  expect(rpc.talk).toHaveBeenCalledWith({ agentId: "a" });
  expect(container.textContent).toContain("Fix the login bug in auth.ts");
  expect(container.textContent).toContain("Fixed.");
  await press("Back");
  expect(container.textContent).toContain("You: Fix the login bug");
});

test("nothing found, and a vault that is off, are said", async () => {
  await act(async () => root.render(<Card />));
  rpc.search.mockResolvedValue({ on: true, hits: [] });
  await type("zebra");
  await press("Find");
  expect(container.textContent).toContain("Nothing in the vault has “zebra”.");
  rpc.search.mockResolvedValue({ on: false, hits: [] });
  await press("Find");
  expect(container.textContent).toContain("The history vault is off.");
});

test("the prompt report shows how many prompts were clean and what each rule found", async () => {
  await act(async () => root.render(<Card />));
  await press("Prompt report");
  expect(container.textContent).toContain("3 of 4 prompts had nothing to improve");
  expect(container.textContent).toContain("No way to tell when it is done: 1");
  expect(container.textContent).toContain("“make it better”");
});

const RESUME = { provider: "claude", sessionId: "abc-123", cwd: "/work/it's" };
async function openTalk(extra: object) {
  rpc.talk.mockResolvedValue({
    talk: { agentId: "a", name: "Builder", team: "shop-api", messages: [], ...extra },
  });
  await act(async () => root.render(<Card />));
  await type("login");
  await press("Find");
  await press("Builder");
}
const has = (label: string) => container.querySelector(`button[aria-label^="${label}"]`) !== null;

test("an old conversation has Open agent only, a new one has Copy resume command too", async () => {
  opened.mockClear();
  await openTalk({ agentOpen: true });
  expect(has("Open agent")).toBe(true);
  expect(has("Copy resume command")).toBe(false);
  expect(container.textContent).not.toContain("Streamer mode");
  closed.mockClear();
  await press("Open agent");
  expect(opened).toHaveBeenCalledWith("a");
  // The card goes first, or the agent opens behind it.
  expect(closed.mock.invocationCallOrder[0]).toBeLessThan(opened.mock.invocationCallOrder[0] ?? 0);
  await press("Back");
  await openTalk({ agentOpen: true, resume: RESUME });
  expect(has("Open agent")).toBe(true);
  expect(has("Copy resume command")).toBe(true);
});

test("Copy resume command puts exactly the command on the clipboard", async () => {
  await openTalk({ agentOpen: true, resume: RESUME });
  await press("Copy resume command");
  expect(host.copy).toHaveBeenCalledWith(
    "paseo import abc-123 --provider claude --cwd '/work/it'\\''s'",
  );
});

test("a provider off the list offers no Copy, and a gone agent no Open agent", async () => {
  await openTalk({ agentOpen: false, resume: { ...RESUME, provider: "codex" } });
  expect(has("Open agent")).toBe(false);
  expect(has("Copy resume command")).toBe(false);
});

test("a listed provider whose agent is gone has Copy and no Open agent", async () => {
  await openTalk({ agentOpen: false, resume: RESUME });
  expect(has("Open agent")).toBe(false);
  expect(has("Copy resume command")).toBe(true);
});

test("Open agent closes the card before it opens the agent", async () => {
  const order: string[] = [];
  closed.mockImplementation(() => order.push("close"));
  opened.mockImplementation(() => order.push("open"));
  await openTalk({ agentOpen: true });
  await press("Open agent");
  expect(order).toEqual(["close", "open"]);
});

test("the note about Streamer mode shows only where the server says the command is held", async () => {
  await openTalk({ agentOpen: true, resumeHeld: true });
  expect(container.textContent).toContain("Streamer mode is on, so the resume command is not sent");
  await press("Back");
  await openTalk({ agentOpen: true });
  expect(container.textContent).not.toContain("Streamer mode is on");
});

test("a vault that is off offers the settings tab that turns it on, from both tabs", async () => {
  const settings = vi.fn();
  function Offering() {
    const styles = useOfficeStyles(THEME, false, false);
    return (
      <VaultCard
        open
        styles={styles}
        onClose={onClose}
        onOpenAgent={opened}
        onOpenSettings={settings}
      />
    );
  }
  rpc.search.mockResolvedValue({ on: false, hits: [] });
  rpc.report.mockResolvedValue({ on: false, report: { total: 0, clean: 0, rules: [] } });
  await act(async () => root.render(<Offering />));
  await type("login");
  await press("Find");
  await press("Open settings");
  await act(async () => void (await new Promise((done) => setTimeout(done, 0))));
  expect(closed).toHaveBeenCalledTimes(1);
  expect(settings).toHaveBeenCalledTimes(1);
  expect(takeSection()).toBe("Privacy and safety");

  await press("Prompt report");
  expect(container.querySelector('button[aria-label="Open settings"]')).not.toBeNull();
});
