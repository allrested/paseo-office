/**
 * @vitest-environment jsdom
 */
// A button that does something has the corners of a card or a field, 8px; a full pill is a chip, a
// filter, a tab of a view or a badge.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { expect, test, vi } from "vitest";
import { messengerStyles } from "./messenger-styles.js";
import { useOfficeStyles, type OfficeStyles } from "./styles.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

function officeStyles(): Record<string, { borderRadius?: number }> {
  let styles: OfficeStyles | null = null;
  function Probe() {
    styles = useOfficeStyles(THEME, false, false);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Probe)));
  act(() => root.unmount());
  return styles as unknown as Record<string, { borderRadius?: number }>;
}

const ACTIONS = [
  "button",
  "buttonPressed",
  "buttonPrimary",
  "buttonPrimaryPressed",
  "buttonDisabled",
  "buttonPrimaryDisabled",
  "quietButton",
  "toolButton",
  "workspaceAction",
  "columnAction",
];

test.each(ACTIONS)("%s has the 8px corner", (name) => {
  expect(officeStyles()[name]?.borderRadius).toBe(8);
});

test("the chat's send and jump-to-latest buttons have the 8px corner", () => {
  const messenger = messengerStyles(THEME, false, false);
  for (const style of [messenger.send, messenger.sendOff, messenger.latest]) {
    expect(style.borderRadius).toBe(8);
  }
});

test("chips, filters, tabs and badges stay round", () => {
  const styles = officeStyles();
  for (const name of ["chip", "segment", "listTab", "columnTab", "sessionTab"]) {
    expect(styles[name]?.borderRadius, name).toBe(9999);
  }
});
