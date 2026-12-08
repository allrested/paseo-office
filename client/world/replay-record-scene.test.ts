// @vitest-environment jsdom
// The scene's recording (paseo-replay-record.js, PASEO) with a stand-in recorder and renderer: what each way of ending
// it keeps. Only the replay reaching its own end leaves a video, and that behind a Save of the frame's own.
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({
  photo: true,
  toasts: [] as string[],
  lost: false,
  tracks: [] as { stop: ReturnType<typeof vi.fn> }[],
  draws: 0,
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
  t: (key: string, vars?: Record<string, string>) => {
    if (key === "paseo.record.kb") return `${vars?.n} KB`;
    if (key === "paseo.record.mb") return `${vars?.n} MB`;
    return vars ? `${key} ${JSON.stringify(vars)}` : key;
  },
  num: (n: number, digits = 0) => String(Number(n.toFixed(digits))),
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
const { READY_MS, RECORD_GRACE_MS, RECORD_MAX_MS } = (await import(/* @vite-ignore */ RULE)) as {
  READY_MS: number;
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
  h.draws = 0;
  states = [];
  onState = (state) => states.push(state);
  revoked = [];
  document.body.innerHTML = '<div id="stage-wrap"></div>';
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  HTMLCanvasElement.prototype.getContext = (() => ({
    fillRect() {},
    drawImage() {
      h.draws += 1;
    },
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

test("the Save bar says the size in KB under a megabyte, at least 1 KB, and in MB with one decimal above", async () => {
  const sizeOf = async (bytes: number) => {
    await recordSome(bytes);
    stopRecording(true);
    await flush();
    const text = bar()?.textContent ?? "";
    closeRecording();
    return text;
  };
  expect(await sizeOf(29_184)).toContain('"size":"29 KB"');
  expect(await sizeOf(10)).toContain('"size":"1 KB"');
  expect(await sizeOf(1_572_864)).toContain('"size":"1.5 MB"');
  expect(await sizeOf(1_048_576)).toContain('"size":"1 MB"');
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
  // the host callback is told and says it once; the scene does not add a second line
  expect(h.toasts).toEqual([]);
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
  // the host callback is told and says it once; the scene does not add a second line
  expect(h.toasts).toEqual([]);
  expect(states).toEqual(["recording", "failed"]);
});

test("a change of floor discards a recording", async () => {
  await recordSome();
  abortRecording("paseo.record.floor");
  await flush();
  expect(bar()).toBeNull();
  // the host callback is told and says it once; the scene does not add a second line
  expect(h.toasts).toEqual([]);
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
  // the host callback is told and says it once; the scene does not add a second line
  expect(h.toasts).toEqual([]);
  expect(states).toEqual(["recording", "failed"]);
});

test("a lost graphics context ends it", async () => {
  h.lost = true;
  expect(startRecording(onState)).toBe(false);
});

test("with no host callback the scene says it itself", async () => {
  expect(startRecording()).toBe(true);
  FakeRecorder.last.give(10);
  abortRecording("paseo.record.floor");
  await flush();
  expect(h.toasts).toEqual(["paseo.record.floor"]);
});

test("frames are drawn about thirty a second until it ends, and none after", async () => {
  await recordSome();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(h.draws).toBeGreaterThanOrEqual(25);
  expect(h.draws).toBeLessThanOrEqual(35);
  stopRecording(false);
  await flush();
  const drawn = h.draws;
  await vi.advanceTimersByTimeAsync(1_000);
  expect(h.draws).toBe(drawn);
});

test("a hidden tab discards the recording, and the listener goes with it", async () => {
  const remove = vi.spyOn(document, "removeEventListener");
  await recordSome();
  Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
  try {
    document.dispatchEvent(new Event("visibilitychange"));
  } finally {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  }
  await flush();
  expect(states).toEqual(["recording", "failed"]);
  expect(bar()).toBeNull();
  expect(remove.mock.calls.some(([type]) => type === "visibilitychange")).toBe(true);
  expect(h.tracks.every((t) => t.stop.mock.calls.length === 1)).toBe(true);
  // A recording that ended some other way leaves no listener to fire later.
  await recordSome();
  stopRecording(false);
  await flush();
  const before = states.length;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
  try {
    document.dispatchEvent(new Event("visibilitychange"));
  } finally {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  }
  expect(states).toHaveLength(before);
});

test("a stop that says save after an abort, before the recorder's last data, saves nothing", async () => {
  await recordSome();
  abortRecording("paseo.record.floor");
  stopRecording(true);
  await flush();
  expect(bar()).toBeNull();
  expect(states).toEqual(["recording", "failed"]);
});

test("a new recording can start at once after a discard, before the old one's stop has come", async () => {
  await recordSome();
  stopRecording(false);
  expect(startRecording(onState)).toBe(true);
  await flush();
  // The old one settling did not touch the new one.
  expect(FakeRecorder.last.state).toBe("recording");
  expect(states).toEqual(["recording", "recording"]);
});

test("a refused start leaves a finished video waiting for Save where it was", async () => {
  await recordSome();
  stopRecording(true);
  await flush();
  expect(bar()).not.toBeNull();
  h.photo = false;
  expect(startRecording(onState)).toBe(false);
  expect(bar()).not.toBeNull();
  expect(revoked).toEqual([]);
  // A start that goes ahead replaces it.
  h.photo = true;
  expect(startRecording(onState)).toBe(true);
  expect(bar()).toBeNull();
  expect(revoked).toEqual(["blob:replay"]);
});

test("a finished video not saved in ten minutes is dropped", async () => {
  await recordSome();
  stopRecording(true);
  await flush();
  await vi.advanceTimersByTimeAsync(READY_MS - 1);
  expect(bar()).not.toBeNull();
  await vi.advanceTimersByTimeAsync(1);
  expect(bar()).toBeNull();
  expect(revoked).toEqual(["blob:replay"]);
});
