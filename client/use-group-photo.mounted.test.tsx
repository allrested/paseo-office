/**
 * @vitest-environment jsdom
 */
// The group photo's post, shared with the recap picture: one action at a time, the same RPC.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useGroupPhoto } from "./use-group-photo.js";

const call = vi.hoisted(() => vi.fn());
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => call }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const JPEG = "data:image/jpeg;base64,/9j/AAAA";
let photo: ReturnType<typeof useGroupPhoto>;
let root: Root;
function Probe() {
  photo = useGroupPhoto();
  return null;
}

beforeEach(async () => {
  call.mockReset().mockResolvedValue({ ok: true });
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));
});
afterEach(() => act(() => root.unmount()));

test("a picture posted by its data goes as a photo with a request ID of its own", async () => {
  await photo.postPhoto(JPEG);
  await photo.postPhoto(JPEG);
  expect(call).toHaveBeenCalledTimes(2);
  const [first, second] = call.mock.calls.map(([input]) => input);
  expect(first).toMatchObject({ op: "photo", data: JPEG });
  expect(first.requestId).not.toBe(second.requestId);
});

test("a refusal is thrown with the host's text", async () => {
  call.mockResolvedValue({ ok: false, error: "No." });
  await expect(photo.postPhoto(JPEG)).rejects.toThrow("No.");
});

test("while one post is unanswered another picture is refused, not mixed in", async () => {
  let answer: (value: { ok: true }) => void = () => undefined;
  call.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const first = photo.postPhoto(JPEG);
  await expect(photo.postPhoto(JPEG)).rejects.toThrow("Another photo is still being sent.");
  answer({ ok: true });
  await first;
});

test("a new post is accepted after a refusal and after a success", async () => {
  call.mockResolvedValueOnce({ ok: false, error: "No." });
  await expect(photo.postPhoto(JPEG)).rejects.toThrow("No.");
  await expect(photo.postPhoto(JPEG)).resolves.toBeUndefined();
  await expect(photo.postPhoto(JPEG)).resolves.toBeUndefined();
  expect(call).toHaveBeenCalledTimes(3);
});

test("a group photo pressed while a recap post is pending is refused, not reported as sent", async () => {
  await act(async () => photo.onPhotoReady(() => JPEG));
  let answer: (value: { ok: true }) => void = () => undefined;
  call.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const recap = photo.postPhoto(JPEG);
  await expect(photo.onGroupPhoto?.()).rejects.toThrow("Another photo is still being sent.");
  expect(call).toHaveBeenCalledTimes(1);
  answer({ ok: true });
  await recap;
});
