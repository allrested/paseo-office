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
function canvas() {
  const texts: string[] = [];
  const context = new Proxy(
    {},
    {
      get: (target: Record<string, unknown>, key: string) => {
        if (key === "fillText" || key === "strokeText") return (text: string) => texts.push(text);
        if (key === "measureText") return (text: string) => ({ width: text.length * 10 });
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
  expect(withCost.texts.join("\n")).toContain("$12.5");
});

test("the file is named for the day the week ends", () => {
  expect(recapFileName(new Date(2026, 9, 27, 23, 30).getTime())).toBe("office-week-2026-10-27.png");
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
