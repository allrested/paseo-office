// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { bridgePageScript } from "./world-bridge-page.js";

type Posted = Record<string, unknown>;
let posted: Posted[];
let listeners: [string, EventListener][];

/** The page, as one frame runs it: how the plugin reaches it and how it answers. */
interface Page {
  install(): void;
  /** What the plugin sends: one call. */
  send(call: string, ...args: unknown[]): void;
  /** Something posted at the page that is not the plugin's call, as the frame would deliver it. */
  sendRaw(value: unknown): void;
}

const scriptPage: Page = {
  install() {
    Reflect.set(window, "paseoFrame", {
      post: (text: string) => posted.push(JSON.parse(text)),
      onMessage: null,
    });
  },
  send(call, ...args) {
    Reflect.get(window, "paseoFrame").onMessage?.(JSON.stringify({ call, args }));
  },
  sendRaw(value) {
    Reflect.get(window, "paseoFrame").onMessage?.(
      typeof value === "string" ? value : JSON.stringify(value),
    );
  },
};

function deliver(data: unknown, source: unknown = window.parent): void {
  window.dispatchEvent(new MessageEvent("message", { data, source: source as Window }));
}

const htmlPage: Page = {
  install() {
    Reflect.deleteProperty(window, "paseoFrame");
    // the frame's `window.parent`, which in a test page is the window itself
    vi.spyOn(window, "postMessage").mockImplementation(((value: unknown, target: unknown) => {
      expect(target).toBe("*");
      posted.push(JSON.parse(JSON.stringify(value)));
    }) as never);
  },
  send(call, ...args) {
    deliver({ call, args });
  },
  sendRaw(value) {
    deliver(value);
  },
};

beforeEach(() => {
  posted = [];
  listeners = [];
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation(((
    type: string,
    listener: EventListener,
    options?: unknown,
  ) => {
    listeners.push([type, listener]);
    add(type, listener, options as boolean);
  }) as never);
  Reflect.deleteProperty(window, "PaseoOfficeWorld");
});

afterEach(() => {
  for (const [type, listener] of listeners) window.removeEventListener(type, listener);
  vi.restoreAllMocks();
});

const SCENE = `
  window.sceneLog = [];
  window.PaseoOfficeWorld = {
    version: 1,
    start(options) { window.sceneLog.push(["start", options]); },
    setSessions(list) { window.sceneLog.push(["setSessions", list]); },
    select(id) { window.sceneLog.push(["select", id]); },
    stop() { window.sceneLog.push(["stop"]); },
  };`;

function run(scene: string): void {
  new Function(bridgePageScript(scene))();
}
const log = () => Reflect.get(window, "sceneLog") as unknown[][];
/** What the page said apart from announcing itself. */
const replies = () => posted.filter((message) => !("ready" in message));

describe.each([
  ["ScriptFrame", scriptPage],
  ["HtmlFrame", htmlPage],
])("the page in %s", (_name, page) => {
  beforeEach(() => page.install());
  const send = page.send;

  test("each message calls PaseoOfficeWorld, in order", () => {
    run(SCENE);
    send("setSessions", [{ id: "a1" }]);
    send("select", "a1");
    expect(log()).toEqual([
      ["setSessions", [{ id: "a1" }]],
      ["select", "a1"],
    ]);
  });

  test("start gets stand-ins for the callbacks it was told of, and no others", () => {
    run(SCENE);
    send("start", { plan: "pro", callbacks: ["onSelect", "onProblem"] });
    const [, options] = log()[0] as [string, Record<string, unknown>];
    expect(Object.keys(options).sort()).toEqual(["onProblem", "onSelect", "plan"]);
    (options.onSelect as (id: string) => void)("a1");
    (options.onProblem as (text: string) => void)("lost");
    expect(replies()).toEqual([
      { callback: "onSelect", args: ["a1"] },
      { callback: "onProblem", args: ["lost"] },
    ]);
  });

  test("the page announces itself once its scene has run, and not when the scene threw", () => {
    run(SCENE);
    expect(posted).toEqual([{ ready: true }]);
    posted.length = 0;
    run('throw new Error("scene broke");');
    expect(posted).toEqual([{ problem: "scene broke" }]);
  });

  test("the announcement waits for the page to finish loading", () => {
    vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
    run(SCENE);
    expect(posted).toEqual([]);
    window.dispatchEvent(new Event("load"));
    expect(posted).toEqual([{ ready: true }]);
  });

  test("a scene script that throws is a problem", () => {
    run('throw new Error("scene broke");');
    expect(posted).toEqual([{ problem: "scene broke" }]);
  });

  test("no PaseoOfficeWorld, or one of another version, is a problem and not ready", () => {
    run("window.other = 1;");
    expect(posted).toEqual([{ problem: "Unexpected office build" }]);
    posted.length = 0;
    Reflect.deleteProperty(window, "PaseoOfficeWorld");
    run("window.PaseoOfficeWorld = { version: 2 };");
    expect(posted).toEqual([{ problem: "Unexpected office build" }]);
  });

  test("a call the scene refuses, such as start with no WebGL, is a problem with its message", () => {
    run(
      `window.PaseoOfficeWorld = { version: 1, start() { throw new Error("WebGL2 is not available"); } };`,
    );
    posted.length = 0;
    send("start", { callbacks: [] });
    expect(posted).toEqual([{ problem: "WebGL2 is not available" }]);
  });

  test("a message that is not a call, or names no method, does nothing", () => {
    run(SCENE);
    page.sendRaw("not json");
    page.sendRaw(null);
    page.sendRaw(7);
    page.sendRaw({ call: 5, args: [] });
    page.sendRaw({ call: "select", args: "a1" });
    page.sendRaw({ call: "constructor", args: [] });
    page.sendRaw({ call: "toString", args: [] });
    send("nothingByThisName");
    expect(log()).toEqual([]);
    expect(replies()).toEqual([]);
  });

  test("Full screen is off in the page whatever the WebView says", () => {
    run(SCENE);
    expect(document.fullscreenEnabled).toBe(false);
  });

  test("the page counts as focused while it is on screen", () => {
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    run(SCENE);
    expect(document.hasFocus()).toBe(true);
    visibility = "hidden";
    expect(document.hasFocus()).toBe(false);
  });

  test("the native page advertises only a capable renderer and returns that renderer's capture", () => {
    window.eval(bridgePageScript(SCENE));
    send("start", { callbacks: ["onCaptureReady", "onCaptured"] });
    expect(replies()).toEqual([]);
    Reflect.set(Reflect.get(window, "PaseoOfficeWorld"), "captureGroupPhoto", () => "jpeg");
    send("start", { callbacks: ["onCaptureReady", "onCaptured"] });
    send("captureGroupPhoto", 4);
    expect(replies()).toEqual([
      { callback: "onCaptureReady", args: [] },
      { callback: "onCaptured", args: [4, "jpeg"] },
    ]);
  });
});

describe("the page in HtmlFrame listens only to its host", () => {
  beforeEach(() => htmlPage.install());

  test("a message event from another window is ignored", () => {
    run(SCENE);
    const other = document.createElement("iframe");
    document.body.append(other);
    deliver({ call: "select", args: ["a1"] }, other.contentWindow);
    deliver({ call: "select", args: ["a2"] }, null);
    expect(log()).toEqual([]);
    deliver({ call: "select", args: ["a3"] });
    expect(log()).toEqual([["select", "a3"]]);
    other.remove();
  });
});

test("with ScriptFrame's bridge present, the page speaks through it and does not listen for message events", () => {
  scriptPage.install();
  run(SCENE);
  deliver({ call: "select", args: ["a1"] });
  expect(log()).toEqual([]);
});
