/**
 * @vitest-environment jsdom
 */
// The recap picture's host side: it is offered only once a scene has said it can draw one, it
// follows Streamer mode (on until the host's settings are read), and a posted picture takes the
// group photo's way with the group photo's checks.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Timeline } from "../shared/timeline.js";
import { useRecap } from "./use-recap.js";

const host = vi.hoisted(() => ({ settings: { status: "loading" } as Record<string, unknown> }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@getpaseo/plugin/client", () => ({ useSettings: () => host.settings }));
vi.mock("@getpaseo/plugin/client/ui", () => ({ useToast: () => ({ show: toast }) }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const JPEG = "data:image/jpeg;base64,/9j/AAAA";
const TIMELINE: Timeline = { from: 0, to: 10, lanes: [] };
const post = vi.fn();
let recap: ReturnType<typeof useRecap>;
let root: Root;
let container: HTMLElement;

function Probe() {
  recap = useRecap(post);
  return null;
}
const mount = () => act(async () => root.render(<Probe />));

beforeEach(() => {
  host.settings = { status: "loading" };
  post.mockReset().mockResolvedValue(undefined);
  toast.mockReset();
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

test("the picture is offered only while a scene has said it can draw one", async () => {
  await mount();
  expect(recap.onRecapPicture).toBeUndefined();
  const open = vi.fn().mockReturnValue(true);
  await act(async () => recap.onRecapReady(open));
  expect(recap.onRecapPicture).toBeTypeOf("function");
  await act(async () => recap.onRecapReady(null));
  expect(recap.onRecapPicture).toBeUndefined();
});

test("the scene is given the timeline and Streamer mode, which is on until the settings are read", async () => {
  const open = vi.fn().mockReturnValue(true);
  await mount();
  await act(async () => recap.onRecapReady(open));
  recap.onRecapPicture?.(TIMELINE);
  expect(open).toHaveBeenLastCalledWith(TIMELINE, true);
  expect(recap.streamer).toBe(true);
  host.settings = { status: "ready", values: { streamerMode: false } };
  await mount();
  recap.onRecapPicture?.(TIMELINE);
  expect(open).toHaveBeenLastCalledWith(TIMELINE, false);
  expect(recap.streamer).toBe(false);
});

test("a posted picture goes to the team chat as a group photo does", async () => {
  await mount();
  recap.onRecapPost(JPEG);
  await act(async () => undefined);
  expect(post).toHaveBeenCalledWith(JPEG);
  expect(toast).toHaveBeenCalledTimes(1);
  expect(toast).toHaveBeenCalledWith("Posted to team chat");
});

test("a string that is not a group photo's form is never sent", async () => {
  await mount();
  for (const bad of [
    "https://host/a.jpg",
    "data:image/png;base64,/9j/AAAA",
    `${JPEG}${"A".repeat(96_000)}`,
  ]) {
    recap.onRecapPost(bad);
  }
  await act(async () => undefined);
  expect(post).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledTimes(3);
  expect(toast).toHaveBeenCalledWith(
    "The office could not take a photo. Try again when the 3D floor is ready.",
  );
});

test("a post the host refuses shows the host's own words", async () => {
  post.mockRejectedValue(new Error("The office photo is not a valid JPEG."));
  await mount();
  recap.onRecapPost(JPEG);
  await act(async () => undefined);
  expect(toast).toHaveBeenCalledTimes(1);
  expect(toast).toHaveBeenCalledWith("The office photo is not a valid JPEG.");
});
