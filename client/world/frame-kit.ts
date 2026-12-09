import type { ForwardRefExoticComponent, RefAttributes } from "react";
import * as kit from "@getpaseo/plugin/client/ui";

export interface ScriptFrameProps {
  /** JavaScript run once, in an empty standards-mode page with no network. */
  script: string;
  /** Text the page sent with `window.paseoFrame.post(text)`. */
  onMessage(text: string): void;
  /** The script threw, or the page could not start. */
  onError?(message: string): void;
  /** What a screen reader calls the frame. */
  title: string;
  testID?: string;
}

export interface ScriptFrameHandle {
  /** Sends text to `window.paseoFrame.onMessage`. Posts made before the page is ready wait, in order. */
  post(text: string): void;
}

/**
 * Paseo 0.20's `HtmlFrame`, as far as this plugin uses it. Typed here, not taken from the SDK: the
 * pinned 0.17.5 has no such type, and 0.20's types do not typecheck against the rest of this repo.
 */
export interface HtmlFrameProps {
  /** A document: Paseo puts a doctype, the policy (no network, no storage) and a bootstrap first. */
  html: string;
  /** Fill the parent, for a full-screen host. */
  fill?: boolean;
  /** Every JSON value the page posts with `window.parent.postMessage(value, "*")`. */
  onMessage?(value: unknown): void;
  /** A script error, a refused message, a load failure, a dropped policy entry. */
  onError?(event: { type: string; message: string }): void;
  onLoad?(): void;
  testID?: string;
}

export interface HtmlFrameHandle {
  /** Delivers a JSON value (4 MB at most) to the page as a `message` event. */
  postMessage(value: unknown): void;
}

/**
 * Some Paseo apps' kits have `ScriptFrame` (a fork build) and some `HtmlFrame` (the store app from
 * 0.20); the published SDK declares neither, so both are read through a view of the kit that does.
 */
type KitScriptFrame = ForwardRefExoticComponent<
  ScriptFrameProps & RefAttributes<ScriptFrameHandle>
>;
type KitHtmlFrame = ForwardRefExoticComponent<HtmlFrameProps & RefAttributes<HtmlFrameHandle>>;

const extras = kit as unknown as { ScriptFrame?: KitScriptFrame; HtmlFrame?: KitHtmlFrame };

/**
 * Whether this app's kit has `ScriptFrame`. The store build does not, whatever its version, and
 * the key is absent there. Ask with `in`, never by reading the property.
 */
export function hasScriptFrame(): boolean {
  return "ScriptFrame" in kit;
}

export function kitScriptFrame(): KitScriptFrame | null {
  return "ScriptFrame" in kit ? (extras.ScriptFrame ?? null) : null;
}

/**
 * An app older than 0.20 exports `HtmlFrame` as `undefined`, or not at all: the value is what
 * counts, not the key.
 */
export function kitHtmlFrame(): KitHtmlFrame | null {
  return "HtmlFrame" in kit ? (extras.HtmlFrame ?? null) : null;
}

export function hasHtmlFrame(): boolean {
  return kitHtmlFrame() !== null;
}

export type PickedFrame =
  | { kind: "html"; Frame: KitHtmlFrame }
  | { kind: "script"; Frame: KitScriptFrame };

/** The frame the 3D office runs in: HtmlFrame where the app has it, else ScriptFrame, else none. */
export function pickFrame(): PickedFrame | null {
  const html = kitHtmlFrame();
  if (html !== null) return { kind: "html", Frame: html };
  const script = kitScriptFrame();
  return script === null ? null : { kind: "script", Frame: script };
}

/** Whether this app can run the 3D office in a frame at all. */
export function hasAppFrame(): boolean {
  return pickFrame() !== null;
}
