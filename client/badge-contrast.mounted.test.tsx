/**
 * @vitest-environment jsdom
 */
// The count on a header or bottom bar icon is 10px text on the accent: it needs 4.5:1 in every
// theme the plugin draws itself. The app's own theme is the host's to keep readable.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { expect, test, vi } from "vitest";
import { contrast } from "./contrast.test.js";
import { fullscreenTheme } from "./fullscreen-theme.js";
import { messengerTheme } from "./messenger-styles.js";
import { useOfficeStyles, type OfficeStyles } from "./styles.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const host = (surface0: string) =>
  ({
    colors: new Proxy({ surface0 } as Record<string, string>, {
      get: (colors, name: string) => colors[name] ?? "#808080",
    }),
  }) as unknown as PluginTheme;

const THEMES = {
  night: fullscreenTheme(host("#101010"), true),
  day: fullscreenTheme(host("#fafafa"), true),
  messenger: messengerTheme(fullscreenTheme(host("#101010"), true)),
};

test.each(Object.entries(THEMES))(
  "the count badge reads at 4.5:1 or better: %s",
  (_name, theme) => {
    let styles: OfficeStyles | null = null;
    function Probe() {
      styles = useOfficeStyles(theme, false, false);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Probe)));
    const drawn = styles as unknown as OfficeStyles;
    const ink = (drawn.chatBadgeText as { color: string }).color;
    const fill = (drawn.chatBadge as { backgroundColor: string }).backgroundColor;
    expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
    act(() => root.unmount());
  },
);
