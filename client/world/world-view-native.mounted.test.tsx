/**
 * @vitest-environment jsdom
 */
// The 3D office's native view, mounted with ScriptFrame faked: what it posts to the page, in
// order, and what it does with what the page posts back.
import { act, forwardRef, useEffect, useImperativeHandle } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { OfficeModel } from "../../shared/model.js";
import type { OfficeStyles } from "../styles.js";
import type { WorldPlan } from "./adapter.js";
import { WorldViewNative } from "./world-view-native.js";

import type { SceneWords } from "./use-scene-words.js";
import { readWhereabouts } from "./whereabouts.js";
const words = vi.hoisted(() => ({ current: {} as SceneWords }));
vi.mock("./use-scene-words.js", () => ({ useSceneWords: () => words.current }));

const h = vi.hoisted(() => ({
  mounted: 0,
  unmounted: 0,
  kind: "script" as "script" | "html",
  readied: 0,
  posted: [] as { call: string; args: unknown[] }[],
  props: null as {
    script?: string;
    html?: string;
    fill?: boolean;
    title?: string;
    onMessage(raw: unknown): void;
    onError?(m: unknown): void;
  } | null,
  loaded: { status: "ready", script: "SCENE_SCRIPT" },
}));

let receiveStreet: (event: import("../../shared/contracts.js").StreetEvent) => void;
vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: () => async () => "car models",
  useSubscription: (
    contract: { name: string },
    _input: unknown,
    onEvent: (event: import("../../shared/contracts.js").StreetEvent) => void,
  ) => {
    if (contract.name === "office.street.events") receiveStreet = onEvent;
    return { status: "live" };
  },
  useSettings: () => ({ status: "loading" }),
}));
vi.mock("@getpaseo/plugin/client/ui", () => ({ useToast: () => ({ error: () => undefined }) }));
vi.mock("./frame-kit.js", async () => {
  const Frame = forwardRef((props: NonNullable<typeof h.props>, ref) => {
    h.props = props;
    useEffect(() => {
      h.mounted++;
      return () => {
        h.unmounted++;
      };
    }, []);
    useImperativeHandle(ref, () => ({
      post: (text: string) => h.posted.push(JSON.parse(text)),
      postMessage: (value: unknown) => h.posted.push(JSON.parse(JSON.stringify(value))),
    }));
    return null;
  });
  return { pickFrame: () => ({ kind: h.kind, Frame }) };
});
vi.mock("./world-loader.js", async (original) => ({
  ...(await original<typeof import("./world-loader.js")>()),
  messageOf: (error: unknown) => String(error),
  sharedWorldLoader: {
    subscribe: () => () => undefined,
    state: () => h.loaded,
    load: async () => undefined,
  },
}));

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

/** What the frame hands the plugin when the page posts `value`. */
const arrives = (value: unknown) => (h.kind === "script" ? JSON.stringify(value) : value);
const closeView = () => act(() => root.unmount());
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const fire = (value: unknown) => act(() => h.props?.onMessage(arrives(value)));

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const STYLES = new Proxy({}, { get: () => ({}) }) as OfficeStyles;
const MODEL: OfficeModel = {
  rooms: [],
  attention: [],
  agentTasks: [],
  agents: new Map(),
  home: new Map(),
  helpers: new Map(),
  roomOfAgent: new Map(),
  waitingOn: new Map(),
  dutyList: null,
  duties: [],
};
const ignore = () => undefined;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  words.current = { status: "ready", language: "en", words: undefined, note: null };
  h.mounted = 0;
  h.unmounted = 0;
  h.posted = [];
  h.readied = 0;
  h.props = null;
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

async function mount(
  overrides: Partial<Parameters<typeof WorldViewNative>[0]> & { notReady?: boolean } = {},
) {
  const props = {
    model: MODEL,
    theme: THEME,
    styles: STYLES,
    plan: "pro" as WorldPlan | null,
    focusRoomId: null,
    focusRequest: null,
    selectedAgentId: null,
    onSelectAgent: ignore,
    onSelectBoard: ignore,
    machine: null,
    onOpenMachine: ignore,
    onOpenResources: undefined,
    onOpenAgentWorkspace: undefined,
    onOpenLibrary: ignore,
    onOpenNotes: ignore,
    meeting: false,
    incidents: undefined,
    onOpenIncidents: ignore,
    onProblem: ignore,
    // The surface holds the switch: still being read here.
    sound: { on: null, unsaved: false, set: ignore },
    ...overrides,
  };
  delete (props as { notReady?: boolean }).notReady;
  await act(async () => root.render(<WorldViewNative {...props} />));
  // The page of each new frame says it is ready, as a real one does once its scene has run.
  if (h.props !== null && h.mounted > h.readied && !overrides.notReady) {
    h.readied = h.mounted;
    await fire({ ready: true });
  }
}

const calls = () => h.posted;

describe.each(["script", "html"] as const)("the native view on the %s frame", (kind) => {
  beforeEach(() => {
    h.kind = kind;
  });

  test("the frame runs the bridge's page with the scene's script", async () => {
    await mount();
    const page = h.kind === "script" ? h.props?.script : h.props?.html;
    expect(page).toContain("SCENE_SCRIPT");
    expect(page).toContain("PaseoOfficeWorld");
  });

  test("ScriptFrame has the office's title; HtmlFrame has a document, and fills its parent", async () => {
    await mount();
    if (h.kind === "script") {
      expect(h.props?.title).toBe("Office in 3D");
      expect(h.props?.html).toBeUndefined();
    } else {
      expect(h.props?.html).toMatch(/^<!doctype html>/);
      expect(h.props?.fill).toBe(true);
      expect(h.props?.script).toBeUndefined();
    }
  });

  test("nothing is posted until the page says it is ready, then start goes first", async () => {
    await mount({ notReady: true });
    expect(h.posted).toEqual([]);
    await fire({ ready: true });
    expect(calls()[0].call).toBe("start");
    const first = new Set(calls().map((message) => message.call));
    h.posted = [];
    // the frame reloaded: its page says ready again, and is given its start and its state
    await fire({ ready: true });
    const again = calls().map((message) => message.call);
    expect(again[0]).toBe("start");
    expect(again).toEqual(
      expect.arrayContaining(["setTheme", "setSessions", "setBoardRows", "setMachine", "select"]),
    );
    expect(again.indexOf("setSessions")).toBeLessThan(again.indexOf("select"));
    // none of the feed's one-shots went again
    expect(again.filter((name) => !first.has(name))).toEqual([]);
    expect(again).not.toContain("event");
  });

  test("the loading text stays until the page is ready", async () => {
    await mount({ notReady: true });
    expect(container.textContent).toContain("Loading the 3D view...");
    await fire({ ready: true });
    expect(container.textContent).not.toContain("Loading the 3D view...");
  });

  describe("when the page never says it is ready", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    test("after 15 s the surface is told, in a fixed text that has its translations", async () => {
      const onProblem = vi.fn();
      await mount({ notReady: true, onProblem });
      advance(14_999);
      expect(onProblem).not.toHaveBeenCalled();
      advance(1);
      expect(onProblem.mock.calls).toEqual([["The 3D view did not start in time."]]);
    });

    test("a ready in time, and closing the view, cancel it", async () => {
      const onProblem = vi.fn();
      await mount({ notReady: true, onProblem });
      await fire({ ready: true });
      advance(60_000);
      expect(onProblem).not.toHaveBeenCalled();
      closeView();
      advance(60_000);
      expect(onProblem).not.toHaveBeenCalled();
      root = createRoot(container);
    });

    test("closing the view before the page was ready cancels it too", async () => {
      const onProblem = vi.fn();
      await mount({ notReady: true, onProblem });
      closeView();
      advance(60_000);
      expect(onProblem).not.toHaveBeenCalled();
      root = createRoot(container);
    });
  });

  test("an uncaught error in the page before it is ready is a problem; after, it is not", async () => {
    if (kind !== "html") return;
    const onProblem = vi.fn();
    await mount({ notReady: true, onProblem });
    act(() => h.props?.onError?.({ type: "script", message: "boom" }));
    expect(onProblem.mock.calls).toEqual([["boom"]]);
    await fire({ ready: true });
    act(() => h.props?.onError?.({ type: "script", message: "late rejection" }));
    act(() => h.props?.onError?.({ type: "script", message: "another" }));
    expect(onProblem).toHaveBeenCalledTimes(1);
    // other failures still are
    act(() => h.props?.onError?.({ type: "load", message: "The page failed to load" }));
    expect(onProblem).toHaveBeenLastCalledWith("The page failed to load");
  });

  test("start is the first message; photo is off; the feed follows in order", async () => {
    await mount();
    const [start, ...rest] = calls();
    expect(start.call).toBe("start");
    const options = start.args[0] as Record<string, unknown>;
    expect(options.photo).toBe(false);
    expect(options.brand).toEqual({ name: "Paseo", logoUrl: null });
    expect(options.callbacks).toEqual(
      expect.arrayContaining([
        "onSelect",
        "onBoard",
        "onMachine",
        "onLibrary",
        "onBell",
        "onNotes",
        "onIncidents",
        "onProblem",
      ]),
    );
    expect(options.callbacks).not.toContain("onOpen");
    expect(options.callbacks).not.toContain("onResources");
    const names = rest.map((message) => message.call);
    expect(names).toEqual(
      expect.arrayContaining(["setTheme", "setSessions", "setBoardRows", "setMachine", "select"]),
    );
    // the people are seated before the view looks at any
    expect(names.indexOf("setSessions")).toBeLessThan(names.indexOf("select"));
  });

  test("onOpen is given where the office can open a session", async () => {
    await mount({ onOpenAgentWorkspace: ignore });
    expect((calls()[0].args[0] as { callbacks: string[] }).callbacks).toContain("onOpen");
  });

  test("a person chosen in the scene opens their card", async () => {
    const onSelectAgent = vi.fn();
    await mount({ onSelectAgent });
    fire({ callback: "onSelect", args: ["a1"] });
    expect(onSelectAgent).toHaveBeenCalledWith("a1");
  });

  test("a reply of a shape the bridge does not know does nothing", async () => {
    const onSelectAgent = vi.fn();
    const onProblem = vi.fn();
    await mount({ onSelectAgent, onProblem });
    await fire({ something: "else" });
    await act(async () => h.props?.onMessage(null));
    await act(async () => h.props?.onMessage(42));
    expect([onSelectAgent, onProblem].map((fn) => fn.mock.calls.length)).toEqual([0, 0]);
  });

  test("a problem the page posts, and a frame error, reach the surface", async () => {
    const onProblem = vi.fn();
    await mount({ onProblem });
    fire({ problem: "WebGL2 is not available" });
    act(() =>
      h.props?.onError?.(
        h.kind === "script"
          ? "The page's process ended"
          : { type: "load", message: "The page's process ended" },
      ),
    );
    expect(onProblem.mock.calls).toEqual([
      ["WebGL2 is not available"],
      ["The page's process ended"],
    ]);
  });

  test("what the page says of who is where is kept while the view is open, and gone when it closes", async () => {
    await mount();
    expect((calls()[0].args[0] as { callbacks: string[] }).callbacks).toContain("onWhereabouts");
    fire({ callback: "onWhereabouts", args: [{ a1: "Fetching the lunch" }] });
    expect(readWhereabouts()).toEqual({ a1: "Fetching the lunch" });
    act(() => root.unmount());
    expect(readWhereabouts()).toEqual({});
    root = createRoot(container);
  });

  test("closing the view tells the page to stop", async () => {
    await mount();
    h.posted = [];
    act(() => root.unmount());
    expect(calls().map((message) => message.call)).toEqual(["stop"]);
    root = createRoot(container);
  });

  test("the start names the Sound callback to the page", async () => {
    await mount();
    expect((calls()[0].args[0] as { callbacks: string[] }).callbacks).toContain("onSound");
  });

  test("with no plan yet nothing is posted", async () => {
    await mount({ plan: null });
    expect(h.posted).toEqual([]);
    expect(h.props).toBeNull();
  });

  test("a changed plan stops the page and starts a new one on the new plan", async () => {
    await mount({ plan: "pro" });
    h.posted = [];
    await mount({ plan: "cozy" });
    const names = calls().map((message) => message.call);
    expect(names[0]).toBe("stop");
    const start = calls().find((message) => message.call === "start");
    expect(start?.args[0]).toMatchObject({ plan: "cozy" });
    expect(names.filter((name) => name === "start")).toHaveLength(1);
  });

  test("starts a new phone frame with the car kit after the street is enabled", async () => {
    await mount({ streetOn: false });
    h.posted = [];
    await mount({ streetOn: true });
    const started = calls().find((m) => m.call === "start");
    expect(started?.args[0]).toMatchObject({ street: { kit: "car models" } });
    receiveStreet({ type: "release", tag: "v3.8.4" });
    receiveStreet({ type: "claude", reading: { version: "2.2.0", at: 123 } });
    expect(calls().slice(-2)).toEqual([
      { call: "photoRelease", args: ["v3.8.4"] },
      { call: "setClaudeVersion", args: [{ version: "2.2.0", at: 123 }] },
    ]);
  });

  test("the phone waits for words and remounts its frame in each chosen language", async () => {
    words.current.status = "loading";
    await mount();
    expect(h.mounted).toBe(0);
    expect(calls()).toEqual([]);
    words.current = { status: "ready", language: "vi", words: '{"dict":{}}', note: null };
    await mount();
    expect(calls()[0].args[0]).toMatchObject({ language: "vi", words: '{"dict":{}}' });
    words.current = { ...words.current, language: "th", words: "{}" };
    await mount();
    expect([h.mounted, h.unmounted]).toEqual([2, 1]);
    expect(
      calls()
        .filter((m) => m.call === "start")
        .map((m) => m.args[0]),
    ).toMatchObject([{ language: "vi" }, { language: "th", words: "{}" }]);
  });

  test("a language failure appears in the floor note after the phone starts", async () => {
    words.current.note = "ไทย text could not be loaded; the scene is in English";
    const agent = {
      id: "a1",
      title: "Agent",
      provider: "claude",
      model: null,
      status: "idle" as const,
      workspaceId: null,
      parentAgentId: null,
      permissions: [],
      createdAt: "2026-11-16T00:00:00Z",
    };
    await mount({ model: { ...MODEL, agents: new Map([[agent.id, agent]]) } });
    expect(container.textContent).toContain(words.current.note);
  });

  test("the phone starts directly on Beach, changes its lighting in place and remounts for Countryside", async () => {
    await mount({ scene: "beach", night: false, streetOn: true });
    expect(calls()[0]).toMatchObject({ call: "start", args: [{ scene: "beach", dark: false }] });
    expect(calls()[0].args[0]).not.toHaveProperty("street");
    h.posted = [];
    await mount({ scene: "beach", night: true, streetOn: true });
    expect(calls()).toContainEqual({ call: "setTheme", args: [{ dark: true, colors: {} }] });
    expect([h.mounted, h.unmounted]).toEqual([1, 0]);
    h.posted = [];
    await mount({ scene: "countryside", night: true, streetOn: true });
    const start = calls().find((c) => c.call === "start");
    expect(start?.args[0]).toMatchObject({ scene: "countryside", dark: true });
    expect(start?.args[0]).not.toHaveProperty("street");
    expect([h.mounted, h.unmounted]).toEqual([2, 1]);
  });
});
