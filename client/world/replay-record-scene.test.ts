// @vitest-environment jsdom
// The scene's recording (paseo-replay-record.js, PASEO) with a stand-in recorder and renderer: what each way of ending
// it keeps. Only the replay reaching its own end leaves a video, and that behind a Save of the frame's own.
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({
  photo: true,
  toasts: [] as string[],
  lost: false,
  tracks: [] as { stop: ReturnType<typeof vi.fn> }[],
}));

vi.mock("../../vendor/my-office/src/office/interact/first-person.js", () => ({
  fp: { on: false },
}));
vi.mock("../../vendor/my-office/src/office/scene/renderer.js", () => ({
  camera: {},
  fpCam: {},
  get renderer() {
    return {
      domElement: { width: 1600, height: 900 },
      getContext: () => ({ isContextLost: () => h.lost }),
    };
  },
}));
vi.mock("../../vendor/my-office/src/office/scene/quality.js", () => ({
  drawFrame: () => undefined,
}));
vi.mock("../../vendor/my-office/src/office/paseo-host.js", () => ({
  host: {
    get photo() {
      return h.photo;
    },
    toast: (text: string) => h.toasts.push(text),
  },
}));
vi.mock("../../vendor/my-office/src/office/core/env.js", () => ({
  el: (tag: string, cls?: string, text?: string) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  },
  fmtBytes: (n: number) => `${n} B`,
}));
vi.mock("../../vendor/my-office/src/i18n/index.js", () => ({
  t: (key: string, vars?: Record<string, string>) =>
    vars ? `${key} ${JSON.stringify(vars)}` : key,
}));

class FakeRecorder {
  static last: FakeRecorder;
  state = "inactive";
  mimeType = "video/mp4";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeRecorder.last = this;
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    queueMicrotask(() => this.onstop?.());
  }
  give(bytes: number) {
    this.ondataavailable?.({ data: new Blob([new Uint8Array(bytes)]) });
  }
}
vi.mock("../../vendor/my-office/src/office/ui/timelapse.js", () => ({
  recorder: (stream: MediaStream) => ({ mr: new FakeRecorder(), type: "video/mp4", stream }),
}));

const RECORD = "../../vendor/my-office/src/office/paseo-replay-record.js";
const RULE = "../../vendor/my-office/src/office/paseo-replay-rule.js";
const { abortRecording, closeRecording, startRecording, stopRecording } = (await import(
  /* @vite-ignore */ RECORD
)) as {
  abortRecording(say: string, quiet?: boolean): void;
  closeRecording(): void;
  startRecording(onState?: (state: string) => void): boolean;
  stopRecording(save: boolean): void;
};
const { RECORD_GRACE_MS, RECORD_MAX_MS } = (await import(/* @vite-ignore */ RULE)) as {
  RECORD_GRACE_MS: number;
  RECORD_MAX_MS: number;
};

const flush = () => Promise.resolve().then(() => Promise.resolve());
const bar = () => document.querySelector(".record-ready");
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>(".record-ready button")];
let states: string[];
let onState: (state: string) => void;
let revoked: string[];

beforeEach(() => {
  vi.useFakeTimers();
  h.photo = true;
  h.lost = false;
  h.toasts = [];
  h.tracks = [];
  states = [];
  onState = (state) => states.push(state);
  revoked = [];
  document.body.innerHTML = '<div id="stage-wrap"></div>';
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  HTMLCanvasElement.prototype.getContext = (() => ({
    fillRect() {},
    drawImage() {},
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.captureStream = (() => {
    const track = { stop: vi.fn() };
    h.tracks.push(track);
    return { getTracks: () => [track] };
  }) as unknown as typeof HTMLCanvasElement.prototype.captureStream;
  URL.createObjectURL = () => "blob:replay";
  URL.revokeObjectURL = (url: string) => void revoked.push(url);
});
afterEach(() => {
  closeRecording();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function recordSome(bytes = 5_000) {
  expect(startRecording(onState)).toBe(true);
  FakeRecorder.last.give(bytes);
  return FakeRecorder.last;
}

test("it records only where it can, and says nothing when it cannot", () => {
  h.photo = false;
  expect(startRecording(onState)).toBe(false);
  h.photo = true;
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  expect(startRecording(onState)).toBe(false);
  expect(states).toEqual([]);
});

test("a second start while recording is refused and leaves the first alone", async () => {
  const first = await recordSome();
  expect(startRecording(onState)).toBe(false);
  expect(FakeRecorder.last).toBe(first);
  expect(first.state).toBe("recording");
  expect(states).toEqual(["recording"]);
  stopRecording(true);
  await flush();
  expect(bar()).not.toBeNull();
});

test("the replay reaching its end leaves a video behind a Save, downloaded by that press", async () => {
  await recordSome();
  stopRecording(true);
  await flush();
  expect(bar()?.textContent).toContain("paseo.record.ready");
  expect(h.tracks.every((t) => t.stop.mock.calls.length === 1)).toBe(true);
  const clicked: { name: string; href: string }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    function (this: HTMLAnchorElement) {
      clicked.push({ name: this.download, href: this.href });
    },
  );
  buttons()[0]?.click();
  expect(clicked).toHaveLength(1);
  expect(clicked[0]?.name).toMatch(/^office-replay-\d{4}-\d\d-\d\d-\d\d-\d\d\.mp4$/);
  expect(bar()).toBeNull();
  expect(states).toEqual(["recording", "saved"]);
  expect(revoked).toEqual([]);
  vi.advanceTimersByTime(60_000);
  expect(revoked).toEqual(["blob:replay"]);
});

test("Close drops the video and revokes its address", async () => {
  await recordSome();
  stopRecording(true);
  await flush();
  buttons()[1]?.click();
  expect(bar()).toBeNull();
  expect(revoked).toEqual(["blob:replay"]);
});

test("a stop that is not the replay's end keeps nothing: the tracks stop, no Save, no download", async () => {
  const recorder = await recordSome();
  stopRecording(false);
  await flush();
  expect(recorder.state).toBe("inactive");
  expect(bar()).toBeNull();
  expect(h.tracks.every((t) => t.stop.mock.calls.length === 1)).toBe(true);
  // The host asked for it and says so itself.
  expect(h.toasts).toEqual([]);
  expect(states).toEqual(["recording"]);
  // Free again.
  expect(startRecording(onState)).toBe(true);
});

test("a recorder error discards, says so and tells the host", async () => {
  const recorder = await recordSome();
  recorder.state = "inactive";
  recorder.onerror?.();
  await flush();
  expect(bar()).toBeNull();
  expect(h.toasts).toEqual(["paseo.record.failed"]);
  expect(states).toEqual(["recording", "failed"]);
  expect(h.tracks.every((t) => t.stop.mock.calls.length === 1)).toBe(true);
});

test("a recording that runs past three minutes is cut off and discarded", async () => {
  await recordSome();
  vi.advanceTimersByTime(RECORD_MAX_MS + RECORD_GRACE_MS - 1);
  expect(FakeRecorder.last.state).toBe("recording");
  vi.advanceTimersByTime(1);
  await flush();
  expect(FakeRecorder.last.state).toBe("inactive");
  expect(bar()).toBeNull();
  expect(h.toasts).toEqual(["paseo.record.cap"]);
  expect(states).toEqual(["recording", "failed"]);
});

test("a change of floor discards a recording", async () => {
  await recordSome();
  abortRecording("paseo.record.floor");
  await flush();
  expect(bar()).toBeNull();
  expect(h.toasts).toEqual(["paseo.record.floor"]);
  expect(states).toEqual(["recording", "failed"]);
});

test("the scene stopping drops a recording and a waiting video without a word", async () => {
  await recordSome();
  closeRecording();
  await flush();
  expect(bar()).toBeNull();
  expect(h.toasts).toEqual([]);
  expect(states).toEqual(["recording"]);
  expect(h.tracks.every((t) => t.stop.mock.calls.length === 1)).toBe(true);

  await recordSome();
  stopRecording(true);
  await flush();
  expect(bar()).not.toBeNull();
  closeRecording();
  expect(bar()).toBeNull();
  expect(revoked).toEqual(["blob:replay"]);
});

test("a save of nothing is not a video", async () => {
  expect(startRecording(onState)).toBe(true);
  stopRecording(true);
  await flush();
  expect(bar()).toBeNull();
  expect(h.toasts).toEqual(["paseo.record.notSaved"]);
  expect(states).toEqual(["recording", "failed"]);
});

test("a lost graphics context ends it", async () => {
  h.lost = true;
  expect(startRecording(onState)).toBe(false);
});
