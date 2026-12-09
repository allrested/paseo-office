import type { BridgeCall } from "./world-bridge.js";

/**
 * How the bridge's messages cross a frame. Both carry the same JSON values, `{ call, args }` to
 * the page and `{ callback, args }`, `{ problem }` or `{ ready }` back. ScriptFrame can only move
 * text, so it moves the value's JSON; HtmlFrame moves the value.
 */
export interface WorldTransport {
  post(message: BridgeCall): void;
  /** What the page posted, as the frame delivered it, read as a value; undefined when it is none. */
  decode(raw: unknown): unknown;
}

export function scriptTransport(handle: { post(text: string): void }): WorldTransport {
  return {
    post: (message) => handle.post(JSON.stringify(message)),
    decode(raw) {
      if (typeof raw !== "string") return undefined;
      try {
        return JSON.parse(raw);
      } catch {
        return undefined;
      }
    },
  };
}

export function htmlTransport(handle: { postMessage(value: unknown): void }): WorldTransport {
  return {
    // The kit's handle, not `window.postMessage`: it takes no target origin.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    post: (message) => handle.postMessage(message),
    decode: (raw) => raw,
  };
}
