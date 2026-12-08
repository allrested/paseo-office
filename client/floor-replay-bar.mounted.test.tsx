/**
 * @vitest-environment jsdom
 */
// The replay's bar, mounted over a stand-in replay: what it says and what each control asks for.
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi, type Mock } from "vitest";
import { useOfficeStyles } from "./styles.js";
import type { Timeline } from "../shared/timeline.js";
import type { FloorRecorder } from "./floor-replay.js";
import { EMPTY_OFFICE } from "./office-state.js";
import { FloorReplayBar, SKIP_MS, useFloorReplay, type FloorReplay } from "./use-floor-replay.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const NOW = new Date(2026, 10, 27, 12, 40, 0).getTime();
const FROM = new Date(2026, 10, 26, 12, 40, 0).getTime();

function replayOf(patch: Partial<FloorReplay> = {}): FloorReplay {
  return {
    model: null,
    head: new Date(2026, 10, 26, 13, 43, 5).getTime(),
    from: FROM,
    to: NOW,
    speed: 30,
    paused: false,
    seen: 2,
    start: undefined,
    shown: (today) => today,
    toggle: vi.fn(),
    setSpeed: vi.fn(),
    seek: vi.fn(),
    skip: vi.fn(),
    stop: vi.fn(),
    recording: false,
    record: undefined,
    cancelRecording: vi.fn(),
    sceneLink: { ready: vi.fn(), state: vi.fn() },
    ...patch,
  };
}

function Bar({ replay }: { replay: FloorReplay }) {
  const styles = useOfficeStyles(THEME, false, false);
  return createElement(FloorReplayBar, { replay, now: NOW, styles });
}

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const draw = (replay: FloorReplay) => act(async () => root.render(createElement(Bar, { replay })));
const press = (label: string) =>
  act(async () => container.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click());

test("the bar says which day and time the floor shows, and who was there", async () => {
  await draw(replayOf());
  const text = container.textContent ?? "";
  expect(text).toContain("Replaying");
  expect(text).toContain("Yesterday");
  expect(text).toContain("13:43:05");
  expect(text).toContain("2 people on the floor");
  // The range's ends, at the track's sides.
  expect(text).toContain("12:40");

  await draw(replayOf({ paused: true, seen: 0 }));
  expect(container.textContent).toContain("Replay paused");
  expect(container.textContent).toContain("Nobody was seen at this moment");
});

test("each control asks the replay for its move", async () => {
  const replay = replayOf();
  await draw(replay);
  await press("Pause");
  expect(replay.toggle).toHaveBeenCalledTimes(1);
  await press("Back 10 minutes");
  expect(replay.skip).toHaveBeenLastCalledWith(-SKIP_MS);
  await press("Forward 10 minutes");
  expect(replay.skip).toHaveBeenLastCalledWith(SKIP_MS);
  await press("From the start");
  expect(replay.seek).toHaveBeenLastCalledWith(0);
  await press("600 times the clock");
  expect(replay.setSpeed).toHaveBeenLastCalledWith(600);
  expect(
    container.querySelector('[aria-label="30 times the clock"]')?.getAttribute("aria-pressed"),
  ).toBe("true");
  await press("Back to now");
  expect(replay.stop).toHaveBeenCalledTimes(1);
});

test("with nothing replayed there is no bar", async () => {
  await draw(replayOf({ head: null, from: null, to: null, speed: null }));
  expect(container.textContent).toBe("");
});

const PROBLEM = "Pick a higher speed to record: a recording is at most three minutes.";

test("Record is in the bar only where the scene offered it", async () => {
  await draw(replayOf());
  expect(container.querySelector('[aria-label="Record"]')).toBeNull();
  const record = vi.fn();
  await draw(replayOf({ record, speed: 600 }));
  await press("Record");
  expect(record).toHaveBeenCalledTimes(1);
  expect(container.textContent).not.toContain(PROBLEM);
});

test("a replay too long for three minutes at its speed says so, and Record does nothing", async () => {
  const record = vi.fn();
  await draw(replayOf({ record, to: FROM + 7 * 86_400_000, speed: 30 }));
  expect(container.textContent).toContain(PROBLEM);
  await press("Record");
  expect(record).not.toHaveBeenCalled();
});

test("while recording the bar says so, announces it, and offers Stop recording instead of Record", async () => {
  const replay = replayOf({ record: vi.fn(), recording: true });
  await draw(replay);
  expect(container.textContent).toContain("Recording");
  expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe("Recording");
  expect(container.querySelector('[aria-label="Record"]')).toBeNull();
  await press("Stop recording");
  expect(replay.cancelRecording).toHaveBeenCalledTimes(1);
  expect(replay.stop).not.toHaveBeenCalled();
});

test("a week at the fastest speed says the range is too long, not to pick a higher speed", async () => {
  await draw(replayOf({ record: vi.fn(), to: FROM + 7 * 86_400_000, speed: 600 }));
  expect(container.textContent).toContain(
    "This range is too long to record: a recording is at most three minutes.",
  );
  expect(container.textContent).not.toContain("Pick a higher speed");
});

test("a bar that unmounts while recording ends the replay and so the recording", async () => {
  const replay = replayOf({ record: vi.fn(), recording: true });
  await draw(replay);
  await act(async () => root.render(createElement("div")));
  expect(replay.stop).toHaveBeenCalledTimes(1);
  // Not recording: nothing to end.
  const idle = replayOf({ record: vi.fn() });
  await draw(idle);
  await act(async () => root.render(createElement("div")));
  expect(idle.stop).not.toHaveBeenCalled();
});

// The hook and the bar together, over a stand-in recorder.
const MIN = 60_000;
const SHORT: Timeline = { from: 0, to: 60 * MIN, lanes: [] };

function recorderOf(start = true) {
  return { start: vi.fn(() => start), stop: vi.fn() } satisfies FloorRecorder;
}

let replay: FloorReplay;
let told: Mock<(text: string) => void>;
function Live({ recorder, floor }: { recorder: FloorRecorder | null; floor: string | null }) {
  const found = useFloorReplay(EMPTY_OFFICE, true, true, floor, told);
  replay = found;
  const { ready } = found.sceneLink;
  useEffect(() => {
    ready(recorder);
    return () => ready(null);
  }, [ready, recorder]);
  const styles = useOfficeStyles(THEME, false, false);
  return createElement(FloorReplayBar, { replay: found, now: NOW, styles });
}
async function replaying(
  recorder: FloorRecorder | null,
  floor: string | null = null,
  timeline: Timeline = SHORT,
) {
  told = vi.fn<(text: string) => void>();
  const show = (next: string | null) =>
    act(async () => root.render(createElement(Live, { recorder, floor: next })));
  await show(floor);
  await act(async () => replay.start?.(timeline, 60));
  return show;
}

test("Record restarts the replay from its start at the same speed and starts the recorder", async () => {
  const recorder = recorderOf();
  await replaying(recorder);
  await act(async () => replay.seek(0.5));
  expect(replay.head).toBeGreaterThan(0);
  await press("Record");
  expect(recorder.start).toHaveBeenCalledTimes(1);
  expect(replay.head).toBe(0);
  expect(replay.speed).toBe(60);
  expect(replay.recording).toBe(true);
  // A second press while recording is not offered.
  expect(container.querySelector('[aria-label="Record"]')).toBeNull();
});

test("a recorder that will not start leaves nothing recording, the replay as it was, and says so", async () => {
  const recorder = recorderOf(false);
  await replaying(recorder);
  await act(async () => replay.seek(0.5));
  const head = replay.head;
  await press("Record");
  expect(replay.head).toBe(head);
  expect(replay.recording).toBe(false);
  expect(told).toHaveBeenCalledWith("The floor could not start recording.");
});

test.each([
  ["a pause", () => press("Pause")],
  ["a seek", () => act(async () => replay.seek(0.9))],
  ["a skip", () => press("Forward 10 minutes")],
  ["a change of speed", () => press("600 times the clock")],
  ["Now", () => press("Back to now")],
  ["a new replay", () => act(async () => replay.start?.(SHORT, 30))],
])("%s discards the recording and says it was not saved", async (_name, interrupt) => {
  const recorder = recorderOf();
  await replaying(recorder);
  await press("Record");
  await interrupt();
  expect(recorder.stop).toHaveBeenCalledTimes(1);
  expect(recorder.stop).toHaveBeenCalledWith(false);
  expect(replay.recording).toBe(false);
  expect(told).toHaveBeenCalledWith("The recording was stopped and was not saved.");
});

test("a change of floor discards the recording", async () => {
  const recorder = recorderOf();
  const show = await replaying(recorder, null);
  await press("Record");
  await show("host-2");
  expect(recorder.stop).toHaveBeenCalledWith(false);
  expect(replay.recording).toBe(false);
  expect(told).toHaveBeenCalledWith("The recording was stopped and was not saved.");
});

test("the scene going away mid-recording discards it", async () => {
  const recorder = recorderOf();
  await replaying(recorder);
  await press("Record");
  await act(async () => root.render(createElement("div")));
  expect(recorder.stop).toHaveBeenCalledTimes(1);
  expect(recorder.stop).toHaveBeenCalledWith(false);
});

test("the replay reaching its own end saves, once", async () => {
  vi.useFakeTimers();
  try {
    const recorder = recorderOf();
    await replaying(recorder, null, { from: 0, to: MIN, lanes: [] });
    await press("Record");
    // A minute at 60x moves 15 s a tick: four ticks of a quarter second.
    await act(async () => void vi.advanceTimersByTime(1_500));
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(recorder.stop).toHaveBeenCalledWith(true);
    expect(replay.head).toBeNull();
    expect(replay.recording).toBe(false);
    expect(told).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test("the scene ending a recording itself (an error, the cap) leaves the bar not recording", async () => {
  const recorder = recorderOf();
  await replaying(recorder);
  await press("Record");
  await act(async () => replay.sceneLink.state("failed"));
  expect(replay.recording).toBe(false);
  expect(told).toHaveBeenCalledTimes(1);
  expect(told).toHaveBeenCalledWith("The recording was stopped and was not saved.");
  // The replay goes on, and a later pause has no recording to end.
  await press("Pause");
  expect(recorder.stop).not.toHaveBeenCalled();
});

test("Stop recording discards, says so, and lets the replay go on", async () => {
  const recorder = recorderOf();
  await replaying(recorder);
  await press("Record");
  await press("Stop recording");
  expect(recorder.stop).toHaveBeenCalledWith(false);
  expect(replay.recording).toBe(false);
  expect(replay.head).not.toBeNull();
  expect(told).toHaveBeenCalledWith("The recording was stopped and was not saved.");
});

test("a start the scene refused after the bridge sent it clears Recording and says so once", async () => {
  // Through the bridge `start` answers true; the refusal comes back as `failed`.
  const recorder = recorderOf();
  await replaying(recorder);
  await press("Record");
  expect(replay.recording).toBe(true);
  await act(async () => replay.sceneLink.state("failed"));
  expect(replay.recording).toBe(false);
  expect(container.textContent).not.toContain("Recording");
  expect(told).toHaveBeenCalledTimes(1);
  // A discard that comes after has nothing left to end or say.
  await press("Pause");
  expect(told).toHaveBeenCalledTimes(1);
  expect(recorder.stop).not.toHaveBeenCalled();
});

test("a floor change the scene already ended says the recording was not saved once", async () => {
  const recorder = recorderOf();
  const show = await replaying(recorder, null);
  await press("Record");
  await act(async () => replay.sceneLink.state("failed"));
  await show("host-2");
  expect(told).toHaveBeenCalledTimes(1);
});
