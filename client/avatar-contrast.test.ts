// A sender's initials are small bold text on their colour: every colour a disc can take has to
// give them 4.5:1, and the member strip's initials are no smaller than 11px.
import { expect, test } from "vitest";
import { COLORS, SHIRTS } from "../shared/appearance.js";
import { DIRECTOR_COLOR, memberAvatar } from "./chat-text.js";
import { contrast } from "./contrast.test.js";
import { messengerStyles, messengerTheme } from "./messenger-styles.js";
import { fullscreenTheme } from "./fullscreen-theme.js";

const INK = "#FFFFFF";

test.each(COLORS)("initials read at 4.5:1 or better on a chosen %s", (color) => {
  const { color: fill } = memberAvatar("a1", "Mjd", { color });
  expect(contrast(INK, fill)).toBeGreaterThanOrEqual(4.5);
});

test("initials read on every colour an agent gets by itself, and on the director's", () => {
  const given = new Set(
    Array.from({ length: 400 }, (_, at) => memberAvatar(`agent-${at}`, "Mjd").color),
  );
  expect(given.size).toBe(SHIRTS.length);
  for (const fill of [...given, DIRECTOR_COLOR]) {
    expect(contrast(INK, fill), fill).toBeGreaterThanOrEqual(4.5);
  }
});

test("the member strip's initials are at least 11px and fit their disc", () => {
  const theme = messengerTheme(fullscreenTheme({ colors: {} } as never, false));
  const styles = messengerStyles(theme, false, false);
  expect(styles.memberInitial.fontSize).toBeGreaterThanOrEqual(11);
  expect(styles.memberAvatar.width).toBeGreaterThanOrEqual(20);
  // Two discs a row, with the gap between them.
  expect(styles.group.width).toBeGreaterThanOrEqual(2 * styles.memberAvatar.width + 2);
});
