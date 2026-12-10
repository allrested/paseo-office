import type { GroupPhotoCapture } from "../use-group-photo.js";
import { WORLD_API_VERSION, type WorldApi, type WorldStartOptions } from "./world-api.js";

/** From the plugin to the page: a call of `PaseoOfficeWorld`. */
export interface BridgeCall {
  call: string;
  args: unknown[];
}

/**
 * From the page to the plugin: it is ready (its scene ran and it listens), a callback the plugin
 * gave `start`, or a problem.
 */
export type BridgeReply =
  | { ready: true }
  | { callback: string; args: unknown[] }
  | { problem: string };

export interface WorldBridge {
  api: WorldApi;
  /** A reply the page posted, already read from the frame's own encoding (see `world-transport.ts`). */
  receive(value: unknown): void;
}

type Handler = (...args: unknown[]) => void;

/**
 * How many one-shot calls wait for the page. HtmlFrame itself holds only 50 before its page has
 * loaded, so more would be lost there.
 */
const MAX_WAITING = 50;

/**
 * A start message past this is sent without the logo: HtmlFrame refuses a message over 4 MB, and
 * a refused start would lose the floor. The logo is the one part of it a person supplies.
 */
const MAX_START_BYTES = 3_500_000;

/**
 * Calls that set what the scene shows, so only the latest matters, and a reloaded page needs it
 * again. Each is kept (the latest args) and replayed after `start`, in the order first sent.
 * `clearSessions` shares a slot with `setSessions`. The other calls are one-shots: an event, a
 * recap, a recording, a floor change, a camera move.
 */
const STATE_SLOTS: Record<string, string> = {
  setTheme: "setTheme",
  setSessions: "sessions",
  clearSessions: "sessions",
  select: "select",
  setBoardRows: "setBoardRows",
  setDuties: "setDuties",
  setClaudeVersion: "setClaudeVersion",
  setTenure: "setTenure",
  setTrophies: "setTrophies",
  setLiftService: "setLiftService",
  setMachine: "setMachine",
  setLimits: "setLimits",
  setStreamer: "setStreamer",
  setGraphics: "setGraphics",
  setNotes: "setNotes",
  setIncidents: "setIncidents",
  setWeather: "setWeather",
  setSound: "setSound",
};

/** The bytes of `text` in UTF-8, which is what a message is measured in. */
function utf8Length(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}

/** The page's reply in `value`, or null for a value that is not one. */
function parseReply(value: unknown): BridgeReply | null {
  if (typeof value !== "object" || value === null) return null;
  const { callback, args, problem, ready } = value as Record<string, unknown>;
  if (ready === true) return { ready: true };
  if (typeof problem === "string") return { problem };
  if (typeof callback === "string" && Array.isArray(args)) return { callback, args };
  return null;
}

/** The sign shows a logo only from a `data:` URL: the page's policy refuses any other image. */
function brandForPage(brand: WorldStartOptions["brand"]): WorldStartOptions["brand"] {
  if (brand === undefined) return undefined;
  return {
    ...brand,
    logoUrl: brand.logoUrl?.startsWith("data:") ? brand.logoUrl : null,
  };
}

/**
 * The scene's API over messages. Each call becomes `{ call, args }` for `post`; the page answers
 * with `{ callback, args }` for a callback `start` was given, or `{ problem }`. A photo request waits
 * for its matching JPEG or the capture timeout.
 *
 * Nothing goes to the page until it has answered `{ ready: true }`. Until then `start` waits, the
 * latest of each state call waits (see STATE_SLOTS), and the one-shot calls wait in order, up to 50
 * (the oldest go first). At each ready, the first or a reload's, `start` goes, then the state, so a
 * reloaded page is whole again; the one-shots wait only for the first. `onReady` is told each time.
 */
export function createWorldBridge(
  post: (message: BridgeCall) => void,
  onPhotoReady?: (capture: GroupPhotoCapture | null) => void,
  onReady?: () => void,
): WorldBridge {
  const handlers = new Map<string, Handler>();
  let ready = false;
  let waiting: BridgeCall[] = [];
  let lastStart: BridgeCall | null = null;
  const state = new Map<string, BridgeCall>();
  const send = (message: BridgeCall) => {
    if (message.call === "start") {
      lastStart = message;
      state.clear();
      waiting = [];
    } else if (message.call === "stop") {
      lastStart = null;
      state.clear();
    } else if (message.call in STATE_SLOTS) {
      state.set(STATE_SLOTS[message.call], message);
      if (ready) post(message);
      return;
    }
    if (ready) {
      post(message);
      return;
    }
    if (message.call === "start") return;
    waiting.push(message);
    if (waiting.length > MAX_WAITING) waiting.shift();
  };
  const open = () => {
    const first = !ready;
    ready = true;
    if (lastStart !== null) {
      post(lastStart);
      for (const message of state.values()) post(message);
    }
    if (first) {
      const held = waiting;
      waiting = [];
      for (const message of held) post(message);
    }
    onReady?.();
  };
  const sender =
    (call: string) =>
    (...args: unknown[]) =>
      send({ call, args });

  let pendingPhoto: {
    id: number;
    timer: ReturnType<typeof setTimeout>;
    resolve(data: string | null): void;
  } | null = null;
  let photoId = 0;
  const finishPhoto = (data: string | null) => {
    if (!pendingPhoto) return;
    clearTimeout(pendingPhoto.timer);
    const { resolve } = pendingPhoto;
    pendingPhoto = null;
    resolve(data);
  };
  const capture = (): Promise<string | null> => {
    finishPhoto(null);
    const id = ++photoId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => finishPhoto(null), 10_000);
      pendingPhoto = { id, resolve, timer };
      try {
        send({ call: "captureGroupPhoto", args: [id] });
      } catch {
        finishPhoto(null);
      }
    });
  };

  const api: WorldApi = {
    version: WORLD_API_VERSION,
    start(options) {
      handlers.clear();
      const data: Record<string, unknown> = {};
      const callbacks: string[] = [];
      for (const [key, value] of Object.entries(options)) {
        if (typeof value === "function") {
          handlers.set(key, value as Handler);
          callbacks.push(key);
        } else if (key !== "brand") {
          data[key] = value;
        }
      }
      if (onPhotoReady) {
        handlers.set("onCaptureReady", () => onPhotoReady(capture));
        handlers.set("onCaptured", (id, photo) => {
          if (pendingPhoto && id === pendingPhoto.id)
            finishPhoto(typeof photo === "string" ? photo : null);
        });
        callbacks.push("onCaptureReady", "onCaptured");
      }
      const brand = brandForPage(options.brand);
      const start = (page: WorldStartOptions["brand"]): BridgeCall => ({
        call: "start",
        args: [{ ...data, ...(page === undefined ? {} : { brand: page }), callbacks }],
      });
      let message = start(brand);
      if (brand?.logoUrl && utf8Length(JSON.stringify(message)) > MAX_START_BYTES) {
        message = start({ ...brand, logoUrl: null });
      }
      send(message);
    },
    stop() {
      handlers.clear();
      finishPhoto(null);
      onPhotoReady?.(null);
      send({ call: "stop", args: [] });
    },
    setTheme: sender("setTheme"),
    setSessions: sender("setSessions"),
    clearSessions: sender("clearSessions"),
    changeFloor: sender("changeFloor"),
    event: sender("event"),
    select: sender("select"),
    focusProject: sender("focusProject"),
    setBoardRows: sender("setBoardRows"),
    setDuties: sender("setDuties"),
    photoRelease: sender("photoRelease"),
    setClaudeVersion: sender("setClaudeVersion"),
    setTenure: sender("setTenure"),
    setTrophies: sender("setTrophies"),
    setLiftService: sender("setLiftService"),
    setMachine: sender("setMachine"),
    meet: sender("meet"),
    gather: sender("gather"),
    setWeather: sender("setWeather"),
    setIncidents: sender("setIncidents"),
    setSound: sender("setSound"),
    setLimits: sender("setLimits"),
    setStreamer: sender("setStreamer"),
    setGraphics: sender("setGraphics"),
    setNotes: sender("setNotes"),
    recordStart() {
      send({ call: "recordStart", args: [] });
      return true;
    },
    recordStop: sender("recordStop"),
    openRecap(recap) {
      send({ call: "openRecap", args: [recap] });
      return true;
    },
  };

  return {
    api,
    receive(value) {
      const reply = parseReply(value);
      if (reply === null) return;
      if ("ready" in reply) open();
      else if ("problem" in reply) handlers.get("onProblem")?.(reply.problem);
      else handlers.get(reply.callback)?.(...reply.args);
    },
  };
}
