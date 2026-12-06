/**
 * @vitest-environment jsdom
 */
// The session pane's own words, mounted in each of the office's languages: its tabs, the group of
// tool steps and a plan's title. English keeps the words it had, and a request's own title (a
// tool's name) is never translated.
import { act, createElement, useMemo } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { OfficeAgent, OfficePermission } from "../shared/contracts.js";
import { PermissionActions } from "./permission-actions.js";
import { AskCard } from "./ask-card.js";
import { SessionDetailTabs, SessionHeading } from "./session-panel-detail.js";
import { ToolRun } from "./session-transcript.js";
import { useOfficeStyles } from "./styles.js";
import { UiLanguage } from "./ui-language.js";
import type { AgentActions } from "./use-agent-actions.js";

let choice = "id";
vi.mock("@getpaseo/plugin/client", () => ({
  useSettings: () => ({ status: "ready", values: { choice } }),
}));
vi.mock("./app-locale.js", () => ({ useAppLocale: () => "en" }));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { TextInput } = await import("react-native");
  return { TextInput, Icon: () => null, Markdown: () => null };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const PLAN: OfficePermission = { id: "r1", kind: "plan", title: "Plan", detail: "Add a note" };
const TOOL: OfficePermission = {
  id: "r2",
  kind: "tool",
  title: "Plan",
  detail: "a tool named Plan",
};

function Pane({ permission }: { permission: OfficePermission }) {
  const styles = useOfficeStyles(THEME, false, false);
  const actions = useMemo<AgentActions>(
    () => ({ send: async () => undefined, respond: async () => undefined, cancel: null }),
    [],
  );
  const rows = useMemo(() => [{}, {}, {}] as never[], []);
  return createElement(
    UiLanguage,
    null,
    createElement(SessionDetailTabs, {
      tab: "chat",
      setTab: () => undefined,
      childCount: 2,
      styles,
    }),
    createElement(ToolRun, { rows, name: "Acme", styles }),
    createElement(PermissionActions, { agentId: "a1", permission, actions, styles }),
  );
}

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const labels = () =>
  [...container.querySelectorAll("[aria-label]")].map((each) => each.getAttribute("aria-label"));
const words = () =>
  [...container.querySelectorAll("div")]
    .filter((each) => each.childElementCount === 0)
    .map((each) => each.textContent);
const draw = (permission: OfficePermission = PLAN) =>
  act(async () => root.render(createElement(Pane, { permission })));

const EXPECTED = {
  id: {
    words: ["Obrolan", "Langkah", "Sub-agen · 2", "3 langkah alat", "Rencana"],
    labels: ["Obrolan sesi", "Langkah sesi", "Sub-agen sesi", "3 langkah alat"],
  },
  vi: {
    words: ["Chat", "Các bước", "Subagent · 2", "3 bước dùng công cụ", "Kế hoạch"],
    labels: ["Chat của phiên", "Các bước của phiên", "Subagent của phiên", "3 bước dùng công cụ"],
  },
  th: {
    words: ["แชต", "ขั้นตอน", "Subagent · 2", "3 ขั้นตอนของเครื่องมือ", "แผน"],
    labels: ["แชตของ session", "ขั้นตอนของ session", "Subagent ของ session", "3 ขั้นตอนของเครื่องมือ"],
  },
} as const;

for (const language of ["id", "vi", "th"] as const) {
  test(`${language}: the tabs, the tool steps and a plan's title are in the chosen language`, async () => {
    choice = language;
    await draw();
    expect(words()).toEqual(expect.arrayContaining([...EXPECTED[language].words]));
    expect(labels()).toEqual(expect.arrayContaining([...EXPECTED[language].labels]));
  });
}

test("in English the words are as they were", async () => {
  choice = "en";
  await draw();
  expect(words()).toEqual(
    expect.arrayContaining(["Chat", "Steps", "Subagents · 2", "3 tool steps", "Plan"]),
  );
  expect(labels()).toEqual(
    expect.arrayContaining(["Session chat", "Session steps", "Session subagents", "3 tool steps"]),
  );
});

const WAITING = {
  id: "a1",
  title: "Acme billing",
  status: "running",
  provider: "mock",
  cwd: "/w",
  permissions: [PLAN],
} as unknown as OfficeAgent;

function Header() {
  const styles = useOfficeStyles(THEME, false, false);
  const actions = useMemo<AgentActions>(
    () => ({ send: async () => undefined, respond: async () => undefined, cancel: null }),
    [],
  );
  return createElement(
    UiLanguage,
    null,
    createElement(SessionHeading, { agent: WAITING, room: "Acme api", styles }),
    createElement(AskCard, { agentId: "a1", permission: PLAN, actions, fallback: "", styles }),
  );
}

test("the pane's heading says the state, and the session's plan card its title, in the chosen language", async () => {
  choice = "id";
  await act(async () => root.render(createElement(Header)));
  expect(words()).toContain("Acme api · Butuh izin");
  expect(words()).toContain("Rencana");
  expect(words()).not.toContain("Plan");
  choice = "en";
  await act(async () => root.render(createElement(Header)));
  expect(words()).toContain("Acme api · Needs permission");
  expect(words()).toContain("Plan");
});

test("a request's own title is not translated unless it is a plan", async () => {
  choice = "id";
  await draw(TOOL);
  expect(words()).toContain("Plan");
  expect(words()).not.toContain("Rencana");
});
