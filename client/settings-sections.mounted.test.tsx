/**
 * @vitest-environment jsdom
 */
// The settings' five sections, mounted as the settings screen and as a dialog hold them.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { requestSection } from "./section-request.js";
import { SettingsSections } from "./settings-sections.js";
import { useOfficeStyles } from "./styles.js";
import { translate, UiLanguage } from "./ui-language.js";

/** The interface language the office is set to; "auto" is English here. */
const chosen = vi.hoisted(() => ({ language: "auto" }));
vi.mock("./app-locale.js", () => ({ useAppLocale: () => "en" }));
vi.mock("@getpaseo/plugin/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@getpaseo/plugin/client")>()),
  useSettings: () => ({ status: "ready", values: { choice: chosen.language } }),
}));

/** The window's width as react-native reads it. jsdom lays nothing out, so a test names the screen. */
const screen = vi.hoisted(() => ({ width: 390 }));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  useWindowDimensions: () => ({ width: screen.width, height: 800, scale: 1, fontScale: 1 }),
}));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { View } = await import("react-native");
  return {
    Icon: () => null,
    ScrollView: (props: { children?: ReactNode }) =>
      createElement("div", { "data-scroll": "" }, createElement(View, null, props.children)),
  };
});

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
let container: HTMLElement;
let root: Root;

function Sections({ bounded, notice }: { bounded: boolean; notice?: ReactNode }) {
  const styles = useOfficeStyles(THEME, true, true);
  return createElement(SettingsSections, {
    bounded,
    styles,
    notice,
    appearance: createElement("p", null, "Branding"),
    teams: createElement("p", null, "Roster"),
    automation: null,
    privacy: createElement("p", null, "Switches"),
    services: null,
  });
}

const mount = (bounded: boolean) =>
  act(async () => root.render(createElement(Sections, { bounded })));
const page = (text: string) =>
  [...container.querySelectorAll("p")].find((p) => p.textContent === text) as HTMLElement;
const tab = (name: string) => container.querySelector(`[aria-label="${name}"]`) as HTMLElement;

beforeEach(() => {
  screen.width = 390;
  chosen.language = "auto";
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

test("in a dialog each section scrolls under the tabs, which stay outside the scroll", async () => {
  await mount(true);
  expect(page("Branding").closest("[data-scroll]")).not.toBeNull();
  expect(tab("Teams").closest("[data-scroll]")).toBeNull();
  await act(async () => tab("Teams").click());
  expect(page("Roster").closest("[data-scroll]")).not.toBeNull();
  expect(tab("Teams").getAttribute("aria-pressed")).toBe("true");
});

test("a notice sits under the tabs and stays while the sections change", async () => {
  await act(async () =>
    root.render(
      createElement(Sections, { bounded: true, notice: createElement("aside", null, "Look") }),
    ),
  );
  const notice = container.querySelector("aside") as HTMLElement;
  expect(notice.closest("[data-scroll]")).toBeNull();
  // After the tabs in the page's order, so it reads and focuses after them.
  expect(
    tab("Services").compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).not.toBe(0);
  await act(async () => tab("Teams").click());
  expect(container.querySelector("aside")?.textContent).toBe("Look");
});

test("on the settings screen, which scrolls as a whole, the sections add no scroll of their own", async () => {
  await mount(false);
  expect(page("Branding").closest("[data-scroll]")).toBeNull();
});

test("on a phone each tab is its icon over its name, and as wide as its name needs", async () => {
  await mount(true);
  for (const name of ["Appearance", "Teams", "Automation", "Privacy and safety", "Services"]) {
    const style = getComputedStyle(tab(name));
    expect(style.flexDirection, name).toBe("column");
    // Sized from its name, not as a quarter of the row: a quarter cuts the two long names.
    expect([style.flexBasis, style.flexGrow, style.flexShrink], name).toEqual(["auto", "1", "1"]);
  }
});

test("on a wider screen the icon stands beside the name", async () => {
  screen.width = 900;
  await mount(true);
  for (const name of ["Appearance", "Teams", "Automation", "Privacy and safety", "Services"]) {
    expect(getComputedStyle(tab(name)).flexDirection, name).toBe("row");
  }
});

test("Privacy and safety is its own section, after Automation", async () => {
  await mount(true);
  const names = [...container.querySelectorAll('[role="group"] [role="button"]')].map((each) =>
    each.getAttribute("aria-label"),
  );
  expect(names).toEqual(["Appearance", "Teams", "Automation", "Privacy and safety", "Services"]);
  await act(async () => tab("Privacy and safety").click());
  expect(page("Switches").closest('[style*="display: none"]')).toBeNull();
  expect(tab("Privacy and safety").getAttribute("aria-pressed")).toBe("true");
});

// jsdom lays nothing out: what keeps a name whole is that a tab is as wide as its words, the row
// wraps, and nothing cuts the words short.
const LONGEST = [
  ["auto", "Privacy and safety"],
  ["id", "Privasi dan keamanan"],
  ["vi", "Riêng tư và an toàn"],
  ["th", "ความเป็นส่วนตัวและความปลอดภัย"],
] as const;

const AT_EVERY_WIDTH = [390, 560, 900].flatMap((width) =>
  LONGEST.map(([language, name]) => [width, language, name] as const),
);

test.each(AT_EVERY_WIDTH)(
  "at %ipx in %s the tabs wrap and %s is not cut",
  async (width, language, name) => {
    screen.width = width;
    chosen.language = language;
    await act(async () =>
      root.render(createElement(UiLanguage, null, createElement(Sections, { bounded: true }))),
    );
    const shown = language === "auto" ? "en" : language;
    const nav = tab(translate(shown, "Settings sections"));
    expect(getComputedStyle(nav).flexWrap).toBe("wrap");
    const button = tab(name);
    const style = getComputedStyle(button);
    expect([style.flexBasis, style.flexGrow]).toEqual(["auto", "1"]);
    const words = [...button.querySelectorAll<HTMLElement>("*")].find(
      (each) => each.textContent === name,
    ) as HTMLElement;
    expect(words).toBeDefined();
    expect(getComputedStyle(words).textOverflow).not.toBe("ellipsis");
    expect(getComputedStyle(words).whiteSpace).not.toBe("nowrap");
  },
);

test.each([
  ["id", "Privasi dan keamanan"],
  ["vi", "Riêng tư và an toàn"],
  ["th", "ความเป็นส่วนตัวและความปลอดภัย"],
] as const)("the new section's name is translated (%s)", (language, expected) => {
  expect(translate(language, "Privacy and safety")).toBe(expected);
});

test.each(["id", "vi", "th"] as const)(
  "in %s a screen reader is told each tab's name in that language",
  async (language) => {
    chosen.language = language;
    await act(async () =>
      root.render(createElement(UiLanguage, null, createElement(Sections, { bounded: true }))),
    );
    const names = ["Appearance", "Teams", "Automation", "Privacy and safety", "Services"];
    const told = [...container.querySelectorAll("[aria-pressed]")].map((one) =>
      one.getAttribute("aria-label"),
    );
    expect(told).toEqual(names.map((name) => translate(language, name)));
    for (const [at, name] of names.entries()) expect(told[at]).not.toBe(name);
    expect(tab(translate(language, "Settings sections"))).not.toBeNull();
  },
);

const pressed = () =>
  [...container.querySelectorAll('[aria-pressed="true"]')].map((tab_) =>
    tab_.getAttribute("aria-label"),
  );

test("a section asked for is the one shown, by new settings and by settings already open", async () => {
  requestSection("Privacy and safety");
  await mount(true);
  expect(pressed()).toEqual(["Privacy and safety"]);

  await act(async () => requestSection("Teams"));
  expect(pressed()).toEqual(["Teams"]);

  // The request is used up: settings opened later start at Appearance.
  await act(async () => root.unmount());
  root = createRoot(container);
  await mount(true);
  expect(pressed()).toEqual(["Appearance"]);
});
