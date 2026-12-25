/**
 * @vitest-environment jsdom
 */
// A button that cannot be pressed looks it without going faint: a neutral surface, a border and
// muted words that can still be read (3:1 on their own fill), and the pointer that says no.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { expect, test, vi } from "vitest";
import { ActionButton } from "./action-button.js";
import { contrast } from "./contrast.test.js";
import { fullscreenTheme } from "./fullscreen-theme.js";
import { messengerTheme } from "./messenger-styles.js";
import { useOfficeStyles, type OfficeStyles } from "./styles.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const host = (surface0: string) => ({ colors: { surface0 } }) as unknown as PluginTheme;
const THEMES: Record<string, PluginTheme> = {
  night: fullscreenTheme(host("#000000"), true),
  day: fullscreenTheme(host("#ffffff"), true),
  messenger: messengerTheme(fullscreenTheme(host("#ffffff"), true)),
};

function officeStyles(theme: PluginTheme): OfficeStyles {
  let styles: OfficeStyles | null = null;
  function Probe() {
    styles = useOfficeStyles(theme, false, false);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Probe)));
  act(() => root.unmount());
  return styles as unknown as OfficeStyles;
}

const press = () => undefined;

test.each(Object.keys(THEMES))("in the %s theme a disabled button can still be read", (name) => {
  const theme = THEMES[name] as PluginTheme;
  const styles = officeStyles(theme);
  for (const style of [styles.buttonDisabled, styles.buttonPrimaryDisabled]) {
    expect(style.opacity).toBeUndefined();
    expect(style.backgroundColor).toBe(theme.colors.surface2);
    expect(style.borderWidth).toBe(1);
  }
  const words = String(styles.buttonTextDisabled.color);
  expect(contrast(words, String(theme.colors.surface2))).toBeGreaterThanOrEqual(3);
});

test.each([true, false])("a disabled button (primary: %s) says no to the pointer", (primary) => {
  const styles = officeStyles(THEMES.day as PluginTheme);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      createElement(ActionButton, {
        label: "Save",
        pendingLabel: "Saving...",
        onPress: press,
        primary,
        disabled: true,
        styles,
      }),
    ),
  );
  const button = container.querySelector('[role="button"]') as HTMLElement;
  const style = getComputedStyle(button);
  expect(style.cursor).toBe("not-allowed");
  expect(style.pointerEvents).toBe("auto");
  act(() => root.unmount());
  container.remove();
});
