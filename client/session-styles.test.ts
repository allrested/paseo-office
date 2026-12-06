// The Sessions rail's row on a narrow rail (1280 wide with Details open): the name, the
// workspace's badge and the time share one line. The time is short and says what matters, so it
// is never cut; the badge gives way before the name.
import type { PluginTheme } from "@getpaseo/plugin";
import { expect, test } from "vitest";
import { sessionStyles } from "./session-styles.js";

const COLORS = new Proxy({}, { get: () => "#808080" }) as PluginTheme["colors"];

for (const touch of [false, true]) {
  test(`a crowded row keeps its time whole and cuts the workspace before the name (touch ${touch})`, () => {
    const ui = sessionStyles(COLORS, touch);
    expect(ui.clock.flexShrink).toBe(0);
    expect(ui.name.flexShrink).toBeGreaterThan(0);
    expect(ui.project.flexShrink).toBeGreaterThan(ui.name.flexShrink as number);
    // A name keeps a few letters however long the workspace's name is.
    expect(ui.name.minWidth).toBeGreaterThanOrEqual(48);
    // The badge keeps a few letters too, never an empty pill.
    expect(ui.project.minWidth).toBeGreaterThanOrEqual(36);
  });
}
