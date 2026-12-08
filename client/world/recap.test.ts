import { expect, test } from "vitest";
import { GROUP_PHOTO_MAX, GroupPhotoSchema } from "../../shared/contracts.js";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  paintRecap,
  postCopy,
  recapFileName,
  // @ts-expect-error vendored JavaScript has no declarations
} from "../../vendor/my-office/src/office/paseo-recap-card.js";
import type { WorldRecap } from "./world-api.js";

const DAY = 86_400_000;
const TO = Date.UTC(2026, 9, 27, 12);

function recap(patch: Partial<WorldRecap> = {}): WorldRecap {
  return {
    name: "build-box",
    logo: null,
    from: TO - 7 * DAY,
    to: TO,
    workMs: 5 * 3_600_000,
    turns: 120,
    edits: 340,
    commands: 90,
    costUsd: 12.5,
    busiestDay: TO - 2 * DAY,
    busiestTeam: "Secret Team",
    days: Array.from({ length: 7 }, (_, i) => ({ from: TO - (7 - i) * DAY, workMs: i * 600_000 })),
    streamer: false,
    ...patch,
  };
}

/** A canvas that records the text it is asked to draw, and does nothing else. */
function canvas(onText?: (text: string, font: string) => void) {
  const texts: string[] = [];
  const context = new Proxy(
    {},
    {
      get: (target: Record<string, unknown>, key: string) => {
        if (key === "fillText" || key === "strokeText")
          return (text: string) => {
            texts.push(text);
            onText?.(text, String(target.font));
          };
        if (key === "measureText")
          return (text: string) => ({
            width:
              [...text].length *
              0.6 *
              Number(/(\d+(?:\.\d+)?)px/.exec(String(target.font))?.[1] ?? 20),
          });
        if (key === "createLinearGradient" || key === "createRadialGradient")
          return () => ({ addColorStop: () => undefined });
        return key in target ? target[key] : () => undefined;
      },
      set: (target: Record<string, unknown>, key: string, value: unknown) => {
        target[key] = value;
        return true;
      },
    },
  );
  return { width: 0, height: 0, texts, getContext: () => context };
}

/** The sizes a text was drawn at, in the order drawn. */
function sized() {
  const draws: { text: string; size: number }[] = [];
  const card = canvas((text, font) =>
    draws.push({ text, size: Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) }),
  );
  return { ...card, draws };
}

const shot = { width: 1600, height: 900 };

test("the card is 1080 by 1350", () => {
  const card = canvas();
  paintRecap(card, recap(), shot, null);
  expect([CARD_WIDTH, CARD_HEIGHT]).toEqual([1080, 1350]);
  expect([card.width, card.height]).toEqual([1080, 1350]);
  expect(card.texts).toContain("build-box");
  expect(card.texts.join("\n")).toContain("Secret Team");
});

test("with streamer mode on the busiest team's name is not drawn at all", () => {
  const card = canvas();
  paintRecap(card, recap({ streamer: true }), shot, null);
  expect(card.texts.join("\n")).not.toContain("Secret Team");
  expect(card.texts.join("\n")).not.toContain("Busiest team");
  expect(card.texts).toContain("build-box");
});

test("a week with no busiest team draws no team line", () => {
  const card = canvas();
  paintRecap(card, recap({ busiestTeam: null }), shot, null);
  expect(card.texts.join("\n")).not.toContain("Busiest team");
});

test("cost is Not reported when none was reported, and never an estimate", () => {
  const without = canvas();
  paintRecap(without, recap({ costUsd: null }), shot, null);
  expect(without.texts).toContain("Not reported");
  expect(without.texts.join("\n")).not.toContain("$");
  const withCost = canvas();
  paintRecap(withCost, recap({ costUsd: 12.5 }), shot, null);
  expect(withCost.texts).not.toContain("Not reported");
  expect(withCost.texts).toContain("$12.50");
  const whole = canvas();
  paintRecap(whole, recap({ costUsd: 42.5 }), shot, null);
  expect(whole.texts).toContain("$42.50");
});

test("the busiest day's weekday and date come from the same moment, the window's end", () => {
  // a window that starts at 15:00 on Monday 26 October and ends at 14:59 on Tuesday the 27th
  const from = new Date(2026, 9, 26, 15).getTime();
  const card = canvas();
  paintRecap(card, recap({ busiestDay: from }), shot, null);
  const end = new Date(from + DAY - 1);
  const want = `Busiest day: ${end.toLocaleDateString("en-US", { weekday: "long" })} ${end.toLocaleDateString("en-US", { day: "numeric", month: "short" })}`;
  expect(want).toBe("Busiest day: Tuesday Oct 27");
  expect(card.texts).toContain(want);
});

test("a logo that cannot be drawn leaves the card without it, and a long name is cut", () => {
  const card = canvas();
  const logo = { width: 200, height: 100 };
  paintRecap(card, recap({ name: "x".repeat(5000) }), shot, logo);
  expect(card.texts.every((text) => [...text].length <= 201)).toBe(true);
});

test("the file is named for the day the week ends", () => {
  expect(recapFileName(new Date(2026, 9, 27, 23, 30).getTime())).toBe("office-week-2026-10-27.png");
});

test("a range that ends at local midnight ends the day before, in the header and the file name", () => {
  const from = new Date(2026, 11, 1).getTime();
  const to = new Date(2026, 11, 8).getTime();
  const card = canvas();
  paintRecap(card, recap({ from, to }), shot, null);
  expect(card.texts).toContain("Dec 1 – Dec 7");
  expect(recapFileName(to)).toBe("office-week-2026-12-07.png");
});

test("a range that ends mid-day (a rolling window ending now) ends today", () => {
  const from = new Date(2026, 11, 2, 14).getTime();
  const to = new Date(2026, 11, 9, 14).getTime();
  const card = canvas();
  paintRecap(card, recap({ from, to }), shot, null);
  expect(card.texts).toContain("Dec 2 – Dec 9");
  expect(recapFileName(to)).toBe("office-week-2026-12-09.png");
});

test("a line steps its font size down to fit before it is cut", () => {
  const card = sized();
  paintRecap(card, recap({ workMs: 31.3 * 3_600_000, costUsd: null }), shot, null);
  const headline = card.draws.find((d) => d.text === "31.3 hours at work");
  expect(headline).toBeDefined();
  expect(headline!.size).toBeLessThan(96);
  expect(headline!.size).toBeGreaterThanOrEqual(96 * 0.6);
  const cost = card.draws.find((d) => d.text === "Not reported");
  expect(cost).toBeDefined();
  expect(card.draws.some((d) => d.text.endsWith("…") && /hours|Not|commands/.test(d.text))).toBe(
    false,
  );
});

test("a line that cannot fit even at the floor is cut with an ellipsis, not drawn smaller", () => {
  const card = sized();
  paintRecap(card, recap({ name: "x".repeat(300) }), shot, null);
  const name = card.draws.find((d) => d.text.startsWith("xx"));
  expect(name!.text.endsWith("…")).toBe(true);
  expect(name!.size).toBeCloseTo(34 * 0.6, 5);
});

test("a tile label too long for the floor wraps to two lines instead of being cut", async () => {
  const card = sized();
  const label = "labels that are far longer than a tile";
  const { OURS } = await import("../../vendor/my-office/src/i18n/index.js" as string);
  const old = OURS["paseo.recap.commands"];
  OURS["paseo.recap.commands"] = label;
  try {
    paintRecap(card, recap(), shot, null);
  } finally {
    OURS["paseo.recap.commands"] = old;
  }
  const parts = card.draws.filter((d) => label.includes(d.text) && d.text.length > 3);
  expect(parts.length).toBe(2);
  expect(parts.map((d) => d.text).join(" ")).toBe(label);
});

test("the Indonesian, Vietnamese and Thai tile labels and cost are drawn whole", async () => {
  const { setLanguage } = await import("../../vendor/my-office/src/i18n/index.js" as string);
  const locales = {
    id: (await import("../../vendor/my-office/src/i18n/locales/id/ours.js" as string)).default,
    vi: (await import("../../vendor/my-office/src/i18n/locales/vi/ours.js" as string)).default,
    th: (await import("../../vendor/my-office/src/i18n/locales/th/ours.js" as string)).default,
  };
  try {
    for (const [lang, ours] of Object.entries(locales)) {
      setLanguage(lang, JSON.stringify({ dict: {}, ours }));
      const card = canvas();
      paintRecap(card, recap({ costUsd: null }), shot, null);
      for (const key of ["commands", "edits", "turns", "cost", "notReported"]) {
        expect(card.texts).toContain(ours[`paseo.recap.${key}`]);
      }
      expect(card.texts.some((text) => text.endsWith("…"))).toBe(false);
    }
  } finally {
    setLanguage("en");
  }
});

/** A 288 × 360 canvas whose JPEG gets smaller as the quality falls. */
function jpegSource(sizeAt: (quality: number) => number) {
  const asked: number[] = [];
  const made: { width: number; height: number }[] = [];
  const make = () => {
    const out = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: () => undefined }),
      toDataURL: (type: string, quality: number) => {
        asked.push(quality);
        expect(type).toBe("image/jpeg");
        return `data:image/jpeg;base64,/9j/${"A".repeat(sizeAt(quality))}`;
      },
    };
    made.push(out);
    return out;
  };
  return { make, asked, made };
}

test("the copy to post is 288 by 360 and fits what the chat takes", () => {
  const { make, made } = jpegSource(() => 50_000);
  const data = postCopy({ width: 1080, height: 1350 }, make);
  expect([made[0]?.width, made[0]?.height]).toEqual([288, 360]);
  expect(data.length).toBeLessThanOrEqual(GROUP_PHOTO_MAX);
  expect(GroupPhotoSchema.safeParse(data).success).toBe(true);
});

test("the quality falls until the copy fits, and the first that fits is the one sent", () => {
  const { make, asked } = jpegSource((q) => Math.round(q * 150_000));
  const data = postCopy({ width: 1080, height: 1350 }, make);
  expect(asked.length).toBeGreaterThan(1);
  expect(asked).toEqual([...asked].sort((a, b) => b - a));
  expect(data.length).toBeLessThanOrEqual(GROUP_PHOTO_MAX);
  expect(GroupPhotoSchema.safeParse(data).success).toBe(true);
});

test("a copy that never fits is given up on rather than sent too large", () => {
  const { make } = jpegSource(() => 200_000);
  expect(postCopy({ width: 1080, height: 1350 }, make)).toBeNull();
});

test("a browser that cannot make a JPEG gives nothing to post", () => {
  const make = () => ({
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: () => undefined }),
    toDataURL: () => "data:image/png;base64,iVBOR",
  });
  expect(postCopy({ width: 1080, height: 1350 }, make)).toBeNull();
});

test("a canvas that throws when asked for a JPEG gives nothing to post", () => {
  const make = () => ({
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: () => undefined }),
    toDataURL: () => {
      throw new Error("tainted");
    },
  });
  expect(postCopy({ width: 1080, height: 1350 }, make)).toBeNull();
});
