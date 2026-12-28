/**
 * @vitest-environment jsdom
 */
// On a phone or a touch screen a control is at least 44px to press.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { expect, test, vi } from "vitest";
import { useOfficeStyles, type OfficeStyles } from "./styles.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

type Sizes = Record<string, { minHeight?: number; minWidth?: number }>;

function officeStyles(compact: boolean, touchScreen: boolean): Sizes {
  let styles: OfficeStyles | null = null;
  function Probe() {
    styles = useOfficeStyles(THEME, compact, touchScreen);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Probe)));
  act(() => root.unmount());
  return styles as unknown as Sizes;
}

const TOUCH = [
  [true, false],
  [false, true],
] as const;

test.each(TOUCH)("New agent's rows are 44px (compact %s, touch %s)", (compact, touch) => {
  expect(officeStyles(compact, touch).newAgentSelector?.minHeight).toBe(44);
});

test("New agent's rows stay 40px with a pointer", () => {
  expect(officeStyles(false, false).newAgentSelector?.minHeight).toBe(40);
});
