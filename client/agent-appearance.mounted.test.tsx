/**
 * @vitest-environment jsdom
 */
// The Customize agent form's accessory buttons: the office's own icons, not emoji.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AppearanceFields } from "./agent-appearance.js";
import { useOfficeStyles } from "./styles.js";

vi.mock("@getpaseo/plugin/client/ui", () => ({
  Icon: ({ name }: { name: string }) => createElement("svg", { "data-icon": name }),
  TextInput: () => null,
}));
vi.mock("./use-floor.js", () => ({ useFloorPaseo: () => ({}) }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const ignore = () => undefined;
let container: HTMLElement;
let root: Root;

function Form() {
  const styles = useOfficeStyles(THEME, true, true);
  return <AppearanceFields change={ignore} styles={styles} />;
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

test("the accessories are the office's icons, or a word where it has no fitting glyph", async () => {
  await act(async () => root.render(<Form />));
  const shown = (name: string) => {
    const button = container.querySelector(`[role="button"][aria-label="${name}"]`)!;
    return button.querySelector("svg")?.getAttribute("data-icon") ?? button.textContent;
  };
  expect(["glasses", "headphones", "cap", "beanie"].map(shown)).toEqual([
    "Glasses",
    "Headphones",
    "Cap",
    "Beanie",
  ]);
});
