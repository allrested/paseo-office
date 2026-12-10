import { describe, expect, test, vi } from "vitest";
import { createWorldBridge, type BridgeCall } from "./world-bridge.js";
import { htmlTransport, scriptTransport, type WorldTransport } from "./world-transport.js";
import type { GroupPhotoCapture } from "../use-group-photo.js";
import type { WorldStartOptions } from "./world-api.js";

/** A frame's side of the wire: what the page was sent, and what a reply looks like on arrival. */
interface Wire {
  transport: WorldTransport;
  /** Every message the page was sent so far, as the page reads it. */
  sent: BridgeCall[];
  /** What the frame hands the plugin when the page posts `value`. */
  arrives(value: unknown): unknown;
}

function scriptWire(): Wire {
  const sent: BridgeCall[] = [];
  return {
    transport: scriptTransport({ post: (text) => sent.push(JSON.parse(text)) }),
    sent,
    arrives: (value) => JSON.stringify(value),
  };
}

function htmlWire(): Wire {
  const sent: BridgeCall[] = [];
  return {
    transport: htmlTransport({
      postMessage: (value) => sent.push(JSON.parse(JSON.stringify(value))),
    }),
    sent,
    arrives: (value) => JSON.parse(JSON.stringify(value)),
  };
}

describe.each([
  ["ScriptFrame, as text", scriptWire],
  ["HtmlFrame, as values", htmlWire],
])("the bridge over %s", (_name, makeWire) => {
  function bridge(
    onPhotoReady?: (capture: GroupPhotoCapture | null) => void,
    open = true,
    onReady?: () => void,
  ) {
    const wire = makeWire();
    const made = createWorldBridge(
      (message) => wire.transport.post(message),
      onPhotoReady,
      onReady,
    );
    const receive = (value: unknown) => made.receive(wire.transport.decode(wire.arrives(value)));
    if (open) receive({ ready: true });
    return { ...made, receive, posted: wire.sent };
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
    receive({ callback: "onLife", args: ["stairs", { id: "a1" }] });
    expect(onLife).toHaveBeenCalledWith("stairs", { id: "a1" });
    receive({ callback: "onSelect", args: ["a1"] });
    receive({ callback: "onBoard", args: [null] });
    expect(onSelect).toHaveBeenCalledWith("a1");
    expect(onBoard).toHaveBeenCalledWith(null);
  });

  test("a problem the page reports goes to onProblem", () => {
    const { api, receive } = bridge();
    const onProblem = vi.fn();
    api.start(options({ onProblem }));
    receive({ problem: "Unexpected office build" });
    expect(onProblem).toHaveBeenCalledWith("Unexpected office build");
  });

  test("text that is not a reply, and a callback nobody gave, are ignored", () => {
    const { api, receive } = bridge();
    const onSelect = vi.fn();
    api.start(options({ onSelect }));
    receive("not json");
    receive({ callback: "onOpen", args: ["a1"] });
    receive({ other: true });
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
    receive({ callback: "onSound", args: [true] });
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
      args: [
        expect.objectContaining({ callbacks: expect.arrayContaining(["onLife", "onTenure"]) }),
      ],
    });
    receive({ callback: "onLife", args: ["tea", {}] });
    receive({ callback: "onTenure", args: [{ op: "official", name: "web" }] });
    expect(onLife).toHaveBeenCalledWith("tea", {});
    expect(onTenure).toHaveBeenCalledWith({ op: "official", name: "web" });
  });

  test("a native renderer advertises group photos after startup and releases a pending capture on close", async () => {
    const ready = vi.fn();
    const b = bridge(ready);
    b.api.start(options());
    expect(ready).not.toHaveBeenCalled();
    b.receive({ callback: "onCaptureReady", args: [] });
    const capture = ready.mock.calls[0]?.[0];
    const image = capture();
    const { args } = b.posted[b.posted.length - 1];
    b.receive({ callback: "onCaptured", args: [args[0], "jpeg"] });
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
    const b = bridge();
    const posted = b.posted as { call: string; args: { callbacks: string[] }[] }[];
    const onRecapPost = vi.fn();
    b.api.start(options({ onRecapPost }));
    expect(posted[0]?.args[0]?.callbacks).toContain("onRecapPost");
    b.receive({ callback: "onRecapPost", args: ["data:image/jpeg;base64,/9j/AA=="] });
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
    const b = bridge();
    const posted = b.posted as { call: string; args: { callbacks: string[] }[] }[];
    const onRecord = vi.fn();
    b.api.start(options({ onRecord }));
    expect(posted[0]?.args[0]?.callbacks).toContain("onRecord");
    for (const state of ["recording", "saved", "failed", "unsupported"]) {
      b.receive({ callback: "onRecord", args: [state] });
    }
    expect(onRecord.mock.calls).toEqual([["recording"], ["saved"], ["failed"], ["unsupported"]]);
    b.api.start(options());
    expect(posted[1]?.args[0]?.callbacks).not.toContain("onRecord");
  });

  test("a refused start comes back from the page as failed, though recordStart answered true", () => {
    const b = bridge();
    const onRecord = vi.fn();
    b.api.start(options({ onRecord }));
    expect(b.api.recordStart?.()).toBe(true);
    b.receive({ callback: "onRecord", args: ["failed"] });
    expect(onRecord).toHaveBeenCalledWith("failed");
  });

  test("nothing is sent before the page says it is ready, and the wait is flushed in order", () => {
    const b = bridge(undefined, false);
    b.api.start(options());
    b.api.setSessions([]);
    b.api.select("a1");
    expect(b.posted).toEqual([]);
    b.receive({ ready: true });
    expect(b.posted.map((message) => message.call)).toEqual(["start", "setSessions", "select"]);
    b.api.select("a2");
    expect(b.posted.map((message) => message.call)).toEqual([
      "start",
      "setSessions",
      "select",
      "select",
    ]);
  });

  test("a second ready, after the frame reloaded, sends start and then the latest of each state call, not the one-shots", () => {
    const b = bridge(undefined, false);
    b.api.start(options({ plan: "cozy" }));
    b.receive({ ready: true });
    b.api.setTheme({ dark: false, colors: {} as never });
    b.api.setSessions([{ id: "old" } as never]);
    b.api.setSessions([{ id: "a1" } as never]);
    b.api.setTheme({ dark: true, colors: {} as never });
    b.api.select("a1");
    b.api.setMachine(null);
    b.api.event({ sess: "a1", type: "edit" });
    b.api.openRecap?.({} as never);
    b.api.meet?.();
    b.posted.length = 0;
    b.receive({ ready: true });
    expect(b.posted).toEqual([
      expect.objectContaining({ call: "start" }),
      { call: "setTheme", args: [{ dark: true, colors: {} }] },
      { call: "setSessions", args: [[{ id: "a1" }]] },
      { call: "select", args: ["a1"] },
      { call: "setMachine", args: [null] },
    ]);
    // the callbacks still work after the reload
    const onSelect = vi.fn();
    b.api.start(options({ onSelect }));
    b.receive({ callback: "onSelect", args: ["a1"] });
    expect(onSelect).toHaveBeenCalledWith("a1");
  });

  test("every state call of the API is replayed, and clearSessions takes setSessions's place", () => {
    const b = bridge();
    b.api.start(options());
    const names = [
      "setTheme",
      "setSessions",
      "setBoardRows",
      "setDuties",
      "setClaudeVersion",
      "setTenure",
      "setTrophies",
      "setLiftService",
      "setMachine",
      "setLimits",
      "setStreamer",
      "setGraphics",
      "setNotes",
      "setIncidents",
      "setWeather",
      "setSound",
      "select",
    ] as const;
    for (const name of names) (b.api[name] as (v: unknown) => void)(1);
    b.api.clearSessions?.();
    b.posted.length = 0;
    b.receive({ ready: true });
    const replayed = b.posted.map((message) => message.call);
    expect(replayed[0]).toBe("start");
    expect(replayed.slice(1).sort()).toEqual(
      names
        .filter((name) => name !== "setSessions")
        .concat("clearSessions" as never)
        .sort(),
    );
  });

  test("a state call sent before ready is kept once, as the latest, and goes after start", () => {
    const b = bridge(undefined, false);
    b.api.setTheme({ dark: false, colors: {} as never });
    b.api.start(options());
    for (let n = 0; n < 80; n += 1) b.api.setTheme({ dark: n % 2 === 0, colors: {} as never });
    b.receive({ ready: true });
    expect(b.posted.map((message) => message.call)).toEqual(["start", "setTheme"]);
    expect(b.posted[1].args[0]).toMatchObject({ dark: false });
  });

  test("stop forgets the state, so a later ready replays nothing", () => {
    const b = bridge();
    b.api.start(options());
    b.api.setTheme({ dark: true, colors: {} as never });
    b.api.stop();
    b.posted.length = 0;
    b.receive({ ready: true });
    expect(b.posted).toEqual([]);
  });

  test("onReady is told at each ready, the first and a reload's", () => {
    const onReady = vi.fn();
    const b = bridge(undefined, false, onReady);
    b.receive({ ready: true });
    b.receive({ ready: true });
    expect(onReady).toHaveBeenCalledTimes(2);
  });

  test("a start whose logo would pass 3.5 MB goes without the logo; a smaller one keeps it", () => {
    const b = bridge();
    b.api.start(
      options({
        brand: { name: "Acme", logoUrl: `data:image/png;base64,${"A".repeat(4_000_000)}` },
      }),
    );
    b.api.start(options({ brand: { name: "Acme", logoUrl: "data:image/png;base64,AAAA" } }));
    expect(b.posted.map((m) => (m.args[0] as { brand: unknown }).brand)).toEqual([
      { name: "Acme", logoUrl: null },
      { name: "Acme", logoUrl: "data:image/png;base64,AAAA" },
    ]);
    expect(JSON.stringify(b.posted[0]).length).toBeLessThan(3_500_000);
  });

  test("after stop a ready does not start the page again", () => {
    const b = bridge();
    b.api.start(options());
    b.api.stop();
    b.receive({ ready: true });
    expect(b.posted.map((message) => message.call)).toEqual(["start", "stop"]);
  });

  test("one-shot calls wait in order, bounded at 50: the oldest go first, and the start is kept", () => {
    const b = bridge(undefined, false);
    b.api.start(options());
    for (let n = 0; n < 60; n += 1) b.api.event({ sess: `a${n}`, type: "edit" } as never);
    b.receive({ ready: true });
    expect(b.posted).toHaveLength(51);
    expect(b.posted[0].call).toBe("start");
    expect(b.posted[1].args[0]).toMatchObject({ sess: "a10" });
    expect(b.posted[50].args[0]).toMatchObject({ sess: "a59" });
  });

  test("the largest message the bridge sends, the start with a full street kit and words, is far under 4 MB", () => {
    const b = bridge();
    b.api.start(
      options({
        street: { kit: "x".repeat(430_000) },
        language: "vi",
        words: "y".repeat(400_000),
      }),
    );
    expect(JSON.stringify(b.posted[0]).length).toBeLessThan(1_000_000);
  });

  test("a reply that is not the bridge's own shape does nothing", () => {
    const b = bridge();
    const onSelect = vi.fn();
    b.api.start(options({ onSelect }));
    for (const reply of [
      null,
      7,
      "select",
      [],
      { callback: 5, args: [] },
      { callback: "onSelect" },
    ]) {
      b.receive(reply);
    }
    expect(onSelect).not.toHaveBeenCalled();
  });
});
