import { expect, test, vi } from "vitest";
import { htmlTransport, scriptTransport } from "./world-transport.js";

const CALL = { call: "select", args: ["a1"] };

test("ScriptFrame carries a message as JSON text, and reads a reply from text", () => {
  const post = vi.fn();
  const transport = scriptTransport({ post });
  transport.post(CALL);
  expect(post).toHaveBeenCalledWith(JSON.stringify(CALL));
  expect(transport.decode('{"callback":"onSelect","args":[]}')).toEqual({
    callback: "onSelect",
    args: [],
  });
});

test("ScriptFrame text that is not JSON, or not text, decodes to nothing", () => {
  const transport = scriptTransport({ post: () => undefined });
  expect(transport.decode("not json")).toBeUndefined();
  expect(transport.decode({ callback: "x", args: [] })).toBeUndefined();
});

test("HtmlFrame carries the message itself, a value, and reads a reply as it comes", () => {
  const postMessage = vi.fn();
  const transport = htmlTransport({ postMessage });
  transport.post(CALL);
  expect(postMessage).toHaveBeenCalledWith(CALL);
  const reply = { callback: "onSelect", args: [] };
  expect(transport.decode(reply)).toBe(reply);
});
