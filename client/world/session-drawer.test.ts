// @vitest-environment jsdom
// ui/session-drawer.js, the stand-in: a chosen person goes to Paseo; with opts.open, their session opens.
import { beforeEach, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({
  sessions: new Map<string, object>([
    ["ada", {}],
    ["bo", {}],
  ]),
  /** The camera's place as the camera bar gives it, and what it was asked to go back to. */
  cameraPlace: vi.fn(() => ({ kept: true })),
  returnTo: vi.fn(),
}));
vi.mock("../../vendor/my-office/src/office/scene/renderer.js", () => ({ BASE_ZOOM: 1 }));
vi.mock("../../vendor/my-office/src/office/core/loop.js", () => ({ focusTarget: { set() {} } }));
vi.mock("../../vendor/my-office/src/office/people/workers.js", () => ({
  sessions: h.sessions,
  workers: new Map(),
}));
vi.mock("../../vendor/my-office/src/office/ui/camera-bar.js", () => ({
  setView() {},
  cameraPlace: h.cameraPlace,
  returnTo: h.returnTo,
}));

// @ts-expect-error vendored JavaScript has no declarations
const { state } = await import("../../vendor/my-office/src/office/core/state.js");
// @ts-expect-error vendored JavaScript has no declarations
const { host } = await import("../../vendor/my-office/src/office/paseo-host.js");
const { closeSession, openSession } =
  // @ts-expect-error vendored JavaScript has no declarations
  await import("../../vendor/my-office/src/office/ui/session-drawer.js");

beforeEach(() => {
  closeSession({ tell: false });
  h.cameraPlace.mockClear();
  h.returnTo.mockClear();
  state.selectedId = null;
  host.open = null;
  host.select = vi.fn();
});

test("opts.open asks Paseo to open the session and chooses no one", () => {
  const open = vi.fn();
  host.open = open;
  openSession("ada", { open: true });
  expect(open).toHaveBeenCalledWith("ada");
  expect(host.select).not.toHaveBeenCalled();
  expect(state.selectedId).toBeNull();
});

test("opts.open with nothing to open it falls back to choosing the person", () => {
  openSession("ada", { open: true });
  expect(host.select).toHaveBeenCalledWith("ada");
});

test("a plain call still chooses the person", () => {
  openSession("ada");
  expect(state.selectedId).toBe("ada");
  expect(host.select).toHaveBeenCalledWith("ada");
});

test("someone the scene does not know opens nothing", () => {
  const open = vi.fn();
  host.open = open;
  openSession("nobody", { open: true });
  expect(open).not.toHaveBeenCalled();
});

test("the camera's place is kept when someone is chosen, and gone back to when nobody is", () => {
  openSession("ada");
  expect(h.cameraPlace).toHaveBeenCalledTimes(1);
  // another person chosen from the first: the place to go back to is still the one before anyone was
  openSession("bo");
  expect(h.cameraPlace).toHaveBeenCalledTimes(1);

  closeSession();
  expect(h.returnTo).toHaveBeenCalledWith({ kept: true });
  expect(state.selectedId).toBeNull();
  expect(host.select).toHaveBeenLastCalledWith(null);
});

test("choosing nobody a second time goes back nowhere", () => {
  openSession("ada");
  closeSession();
  h.returnTo.mockClear();
  closeSession();
  expect(h.returnTo).not.toHaveBeenCalled();
});
