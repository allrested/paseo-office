import { expect, test, vi } from "vitest";
import { createWorldBridge } from "./world-bridge.js";
import type { WorldStartOptions } from "./world-api.js";

function bridge() {
  const posted: { call: string; args: unknown[] }[] = [];
  const made = createWorldBridge((text) => posted.push(JSON.parse(text)));
  return { ...made, posted };
}

function options(extra: Partial<WorldStartOptions> = {}): WorldStartOptions {
  return {
    plan: "pro",
    dark: false,
    colors: {} as WorldStartOptions["colors"],
    onSelect: () => undefined,
    onBoard: () => undefined,
    onProblem: () => undefined,
    ...extra,
  };
}

test("calls go to the page in the order they were made, each with its arguments", () => {
  const { api, posted } = bridge();
  api.setSessions([]);
  api.select("a1");
  api.event({ sess: "a1", type: "edit" });
  api.focusProject("team");
  api.setMachine(null);
  expect(posted).toEqual([
    { call: "setSessions", args: [[]] },
    { call: "select", args: ["a1"] },
    { call: "event", args: [{ sess: "a1", type: "edit" }] },
    { call: "focusProject", args: ["team"] },
    { call: "setMachine", args: [null] },
  ]);
});

test("the optional calls and the theme and the board rows go too", () => {
  const { api, posted } = bridge();
  api.setTheme({ dark: true, colors: {} as never });
  api.setBoardRows([]);
  api.setDuties?.([]);
  api.clearSessions?.();
  api.changeFloor?.({ from: 1, to: 2, count: 2, title: "Floor 2", name: "build-box" });
  api.setIncidents?.([]);
  api.setWeather?.({ kind: "season" });
  api.meet?.();
  api.gather?.();
  expect(posted.map((message) => message.call)).toEqual([
    "setTheme",
    "setBoardRows",
    "setDuties",
    "clearSessions",
    "changeFloor",
    "setIncidents",
    "setWeather",
    "meet",
    "gather",
  ]);
});

test("start sends its options without the callbacks, and the names of those given", () => {
  const { api, posted } = bridge();
  api.start(options({ onOpen: () => undefined, photo: false }));
  const [start] = posted;
  const sent = start.args[0] as Record<string, unknown>;
  expect(start.call).toBe("start");
  expect(sent.plan).toBe("pro");
  expect(sent.photo).toBe(false);
  expect(sent.callbacks).toEqual(["onSelect", "onBoard", "onProblem", "onOpen"]);
  expect(Object.keys(sent).filter((key) => key.startsWith("on"))).toEqual([]);
});

test("a callback the page posts calls the real one with its arguments", () => {
  const { api, receive } = bridge();
  const onSelect = vi.fn();
  const onBoard = vi.fn();
  const onLife = vi.fn();
  api.start(options({ onSelect, onBoard, onLife }));
  receive(JSON.stringify({ callback: "onLife", args: ["stairs", { id: "a1" }] }));
  expect(onLife).toHaveBeenCalledWith("stairs", { id: "a1" });
  receive(JSON.stringify({ callback: "onSelect", args: ["a1"] }));
  receive(JSON.stringify({ callback: "onBoard", args: [null] }));
  expect(onSelect).toHaveBeenCalledWith("a1");
  expect(onBoard).toHaveBeenCalledWith(null);
});

test("a problem the page reports goes to onProblem", () => {
  const { api, receive } = bridge();
  const onProblem = vi.fn();
  api.start(options({ onProblem }));
  receive(JSON.stringify({ problem: "Unexpected office build" }));
  expect(onProblem).toHaveBeenCalledWith("Unexpected office build");
});

test("text that is not a reply, and a callback nobody gave, are ignored", () => {
  const { api, receive } = bridge();
  const onSelect = vi.fn();
  api.start(options({ onSelect }));
  receive("not json");
  receive(JSON.stringify({ callback: "onOpen", args: ["a1"] }));
  receive(JSON.stringify({ other: true }));
  expect(onSelect).not.toHaveBeenCalled();
});

test("a logo that is not a data URL is dropped, and the sign shows the name alone", () => {
  const { api, posted } = bridge();
  api.start(options({ brand: { name: "Acme", logoUrl: "https://example.com/logo.png" } }));
  api.start(options({ brand: { name: "Acme", logoUrl: "data:image/png;base64,AAAA" } }));
  expect(posted.map((message) => (message.args[0] as { brand: unknown }).brand)).toEqual([
    { name: "Acme", logoUrl: null },
    { name: "Acme", logoUrl: "data:image/png;base64,AAAA" },
  ]);
});

test("stop sends its message", () => {
  const { api, posted } = bridge();
  api.stop();
  expect(posted).toEqual([{ call: "stop", args: [] }]);
});

test("the bridge speaks the contract's version", () => {
  expect(bridge().api.version).toBe(1);
});

test("setSound goes to the page as a call, and the scene's onSound comes back as a callback", () => {
  const { api, posted, receive } = bridge();
  const onSound = vi.fn();
  api.start(options({ onSound }));
  api.setSound?.(true);
  expect(posted.map((m) => m.call)).toEqual(["start", "setSound"]);
  expect(posted[1]).toEqual({ call: "setSound", args: [true] });
  const started = posted[0]?.args[0] as { callbacks: string[] };
  expect(started.callbacks).toContain("onSound");
  receive(JSON.stringify({ callback: "onSound", args: [true] }));
  expect(onSound).toHaveBeenCalledWith(true);
});

test("start sends the requested language and its JSON to the WebView", () => {
  const { api, posted } = bridge();
  const language = { language: "vi" as const, words: '{"dict":{}}' };
  api.start(options(language));
  expect(posted).toMatchObject([{ call: "start", args: [language] }]);
});

test("posts a full-sized street kit intact as start data", () => {
  const kit = "x".repeat(430_000);
  const { api, posted } = bridge();
  api.start(options({ street: { kit } }));
  expect(posted[0].args[0]).toMatchObject({ street: { kit } });
});

test("the tenure list and the lift go to the page as calls, and the scenes' lines come back as callbacks", () => {
  const { api, posted, receive } = bridge();
  const onLife = vi.fn();
  const onTenure = vi.fn();
  api.start(options({ onLife, onTenure }));
  const tenure = { days: 30, choices: [30], projects: [] };
  const lift = { left: 1, total: 2, newBuild: false, sticker: null };
  api.setTenure?.(tenure);
  api.setLiftService?.(lift);
  expect(posted.slice(1)).toEqual([
    { call: "setTenure", args: [tenure] },
    { call: "setLiftService", args: [lift] },
  ]);
  expect(posted[0]).toEqual({
    call: "start",
    args: [expect.objectContaining({ callbacks: expect.arrayContaining(["onLife", "onTenure"]) })],
  });
  receive(JSON.stringify({ callback: "onLife", args: ["tea", {}] }));
  receive(JSON.stringify({ callback: "onTenure", args: [{ op: "official", name: "web" }] }));
  expect(onLife).toHaveBeenCalledWith("tea", {});
  expect(onTenure).toHaveBeenCalledWith({ op: "official", name: "web" });
});

test("a native renderer advertises group photos after startup and releases a pending capture on close", async () => {
  const ready = vi.fn();
  const post = vi.fn();
  const b = createWorldBridge(post, ready);
  b.api.start(options());
  expect(ready).not.toHaveBeenCalled();
  b.receive(JSON.stringify({ callback: "onCaptureReady", args: [] }));
  const capture = ready.mock.calls[0]?.[0];
  const image = capture();
  const { args } = JSON.parse(post.mock.lastCall?.[0] ?? "");
  b.receive(JSON.stringify({ callback: "onCaptured", args: [args[0], "jpeg"] }));
  await expect(image).resolves.toBe("jpeg");
  const waiting = capture();
  b.api.stop();
  await expect(waiting).resolves.toBeNull();
  expect(ready).toHaveBeenLastCalledWith(null);
});

const RECAP = {
  name: "build-box",
  logo: null,
  from: 0,
  to: 1,
  workMs: 0,
  turns: 0,
  edits: 0,
  commands: 0,
  costUsd: null,
  busiestDay: null,
  busiestTeam: null,
  days: [],
  streamer: false,
};

test("openRecap is forwarded to the page with the week", () => {
  const { api, posted } = bridge();
  expect(api.openRecap?.(RECAP)).toBe(true);
  expect(posted).toEqual([{ call: "openRecap", args: [RECAP] }]);
});

test("a recap picture posted from the page reaches onRecapPost, and is offered only when it was given", () => {
  const posted: { call: string; args: { callbacks: string[] }[] }[] = [];
  const b = createWorldBridge((text) => posted.push(JSON.parse(text)));
  const onRecapPost = vi.fn();
  b.api.start(options({ onRecapPost }));
  expect(posted[0]?.args[0]?.callbacks).toContain("onRecapPost");
  b.receive(JSON.stringify({ callback: "onRecapPost", args: ["data:image/jpeg;base64,/9j/AA=="] }));
  expect(onRecapPost).toHaveBeenCalledWith("data:image/jpeg;base64,/9j/AA==");
  b.api.start(options());
  expect(posted[1]?.args[0]?.callbacks).not.toContain("onRecapPost");
});

test("recordStart and recordStop are forwarded to the page", () => {
  const { api, posted } = bridge();
  expect(api.recordStart?.()).toBe(true);
  api.recordStop?.(true);
  api.recordStop?.(false);
  expect(posted).toEqual([
    { call: "recordStart", args: [] },
    { call: "recordStop", args: [true] },
    { call: "recordStop", args: [false] },
  ]);
});

test("the page's recording states reach onRecord, and the callback is offered only when given", () => {
  const posted: { call: string; args: { callbacks: string[] }[] }[] = [];
  const b = createWorldBridge((text) => posted.push(JSON.parse(text)));
  const onRecord = vi.fn();
  b.api.start(options({ onRecord }));
  expect(posted[0]?.args[0]?.callbacks).toContain("onRecord");
  for (const state of ["recording", "saved", "failed", "unsupported"]) {
    b.receive(JSON.stringify({ callback: "onRecord", args: [state] }));
  }
  expect(onRecord.mock.calls).toEqual([["recording"], ["saved"], ["failed"], ["unsupported"]]);
  b.api.start(options());
  expect(posted[1]?.args[0]?.callbacks).not.toContain("onRecord");
});

test("a refused start comes back from the page as failed, though recordStart answered true", () => {
  const b = createWorldBridge(() => undefined);
  const onRecord = vi.fn();
  b.api.start(options({ onRecord }));
  expect(b.api.recordStart?.()).toBe(true);
  b.receive(JSON.stringify({ callback: "onRecord", args: ["failed"] }));
  expect(onRecord).toHaveBeenCalledWith("failed");
});
