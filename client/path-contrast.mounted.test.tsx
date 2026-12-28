/**
 * @vitest-environment jsdom
 */
// The chosen workspace's path is how the owner confirms where the agent will work: 12px text on
// the chosen row's fill needs 4.5:1 in every theme, the plugin's own and the app's light one.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { expect, test, vi } from "vitest";
import { Row } from "./agent-picker.js";
import { contrast } from "./contrast.test.js";
import { fullscreenTheme } from "./fullscreen-theme.js";
import { messengerTheme } from "./messenger-styles.js";
import { useOfficeStyles, type OfficeStyles } from "./styles.js";

vi.mock("@getpaseo/plugin/client/ui", () => ({ Icon: () => null }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const host = (colors: Record<string, string>) =>
  ({
    colors: new Proxy(colors, { get: (given, name: string) => given[name] ?? "#808080" }),
  }) as unknown as PluginTheme;

const THEMES = {
  night: fullscreenTheme(host({ surface0: "#101010" }), true),
  day: fullscreenTheme(host({ surface0: "#fafafa" }), true),
  messenger: messengerTheme(fullscreenTheme(host({ surface0: "#101010" }), true)),
  // The app's light theme, where the audit measured 4.4:1.
  appLight: host({
    surface0: "#ffffff",
    surface2: "#f4f4f5",
    foreground: "#09090b",
    foregroundMuted: "#71717a",
  }),
};

const hex = (rgb: string) =>
  `#${(rgb.match(/\d+/g) ?? [])
    .slice(0, 3)
    .map((part) => Number(part).toString(16).padStart(2, "0"))
    .join("")}`;

test.each(Object.entries(THEMES))(
  "the chosen row's path reads at 4.5:1 or better: %s",
  (_name, theme) => {
    let styles: OfficeStyles | null = null;
    function Probe() {
      styles = useOfficeStyles(theme, true, true);
      return (
        <Row
          value="w"
          title="shop"
          detail="/repo/shop"
          tone={null}
          selected
          takesFocus={false}
          onChoose={vi.fn()}
          styles={styles}
        />
      );
    }
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(createElement(Probe)));
    const path = [...container.querySelectorAll("div")].find(
      (each) => each.textContent === "/repo/shop" && each.children.length === 0,
    )!;
    const row = container.querySelector('[role="radio"]')!;
    const ink = hex(getComputedStyle(path).color);
    const fill = hex(getComputedStyle(row).backgroundColor);
    expect(contrast(ink, fill), `${ink} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    act(() => root.unmount());
    container.remove();
  },
);
