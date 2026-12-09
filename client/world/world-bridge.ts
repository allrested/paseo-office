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
 * How many messages wait for the page. HtmlFrame itself holds only 50 before its page has loaded,
 * so more would be lost there.
 */
const MAX_WAITING = 50;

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
 * Nothing goes to the page until it has answered `{ ready: true }`: calls made before wait, in
 * order, up to 50 (the oldest go first, but never `start`). A later `ready` means the frame
 * reloaded, a new page that knows nothing, so `start` is sent again. The state calls that followed
 * `start` are not: the feed sends them again as its data changes.
 */
export function createWorldBridge(
  post: (message: BridgeCall) => void,
  onPhotoReady?: (capture: GroupPhotoCapture | null) => void,
): WorldBridge {
  const handlers = new Map<string, Handler>();
  let ready = false;
  let waiting: BridgeCall[] = [];
  let lastStart: BridgeCall | null = null;
  const send = (message: BridgeCall) => {
    if (message.call === "start") lastStart = message;
    if (message.call === "stop") lastStart = null;
    if (ready) {
      post(message);
      return;
    }
    waiting.push(message);
    if (waiting.length > MAX_WAITING) {
      const oldest = waiting.findIndex((held) => held.call !== "start");
      waiting.splice(oldest === -1 ? 0 : oldest, 1);
    }
  };
  const open = () => {
    if (ready) {
      if (lastStart !== null) post(lastStart);
      return;
    }
    ready = true;
    const held = waiting;
    waiting = [];
    for (const message of held) post(message);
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
      send({
        call: "start",
        args: [{ ...data, ...(brand === undefined ? {} : { brand }), callbacks }],
      });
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
