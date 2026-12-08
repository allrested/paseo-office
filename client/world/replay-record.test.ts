import { expect, test } from "vitest";
import { REPLAY_RECORD_MAX_MS } from "../floor-replay.js";
import {
  RECORD_FPS,
  RECORD_GRACE_MS,
  RECORD_MAX_MS,
  canRecord,
  overCap,
  recordFileName,
  stopOutcome,
  // @ts-expect-error vendored JavaScript has no declarations
} from "../../vendor/my-office/src/office/paseo-replay-rule.js";

const CAN = { recorder: true, capture: true, finePointer: true, photo: true };

test("the scene's limits are the host's: thirty frames a second, three minutes", () => {
  expect(RECORD_FPS).toBe(30);
  expect(RECORD_MAX_MS).toBe(REPLAY_RECORD_MAX_MS);
});

test("recording is offered only where the browser can, a fine pointer is used and photos are allowed", () => {
  expect(canRecord(CAN)).toBe(true);
  for (const missing of Object.keys(CAN)) {
    expect(canRecord({ ...CAN, [missing]: false }), missing).toBe(false);
  }
});

test("only a replay that reached its own end is saved", () => {
  const ended = { save: true, failed: false, elapsedMs: 90_000, bytes: 1_000 };
  expect(stopOutcome(ended)).toBe("save");
  // An interruption asks for no save.
  expect(stopOutcome({ ...ended, save: false })).toBe("discard");
  // A recorder error, however the end was asked for.
  expect(stopOutcome({ ...ended, failed: true })).toBe("discard");
  // Nothing was recorded.
  expect(stopOutcome({ ...ended, bytes: 0 })).toBe("discard");
});

test("a recording past three minutes is not kept, with a short grace for the end's own delay", () => {
  const ended = { save: true, failed: false, bytes: 1_000 };
  expect(stopOutcome({ ...ended, elapsedMs: RECORD_MAX_MS })).toBe("save");
  expect(stopOutcome({ ...ended, elapsedMs: RECORD_MAX_MS + RECORD_GRACE_MS })).toBe("save");
  expect(stopOutcome({ ...ended, elapsedMs: RECORD_MAX_MS + RECORD_GRACE_MS + 1 })).toBe("discard");
  expect(overCap(RECORD_MAX_MS + RECORD_GRACE_MS)).toBe(false);
  expect(overCap(RECORD_MAX_MS + RECORD_GRACE_MS + 1)).toBe(true);
});

test("the file is named for the office and the day, with the extension the recorder gave", () => {
  const at = new Date(2026, 11, 8, 9, 5);
  expect(recordFileName(at, "video/mp4;codecs=avc1")).toBe("office-replay-2026-12-08-09-05.mp4");
  expect(recordFileName(at, "video/webm;codecs=vp9")).toBe("office-replay-2026-12-08-09-05.webm");
  expect(recordFileName(at, "")).toBe("office-replay-2026-12-08-09-05.webm");
});
