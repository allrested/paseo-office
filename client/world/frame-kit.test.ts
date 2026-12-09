import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("@getpaseo/plugin/client/ui");
});

async function kitWith(members: Record<string, unknown>) {
  vi.doMock("@getpaseo/plugin/client/ui", () => members);
  return import("./frame-kit.js");
}

test("an app whose kit has neither frame reads as without them, and nothing throws", async () => {
  const kit = await kitWith({ useToast: () => ({}) });
  expect([
    kit.hasScriptFrame(),
    kit.kitScriptFrame(),
    kit.hasHtmlFrame(),
    kit.kitHtmlFrame(),
  ]).toEqual([false, null, false, null]);
  expect(kit.pickFrame()).toBeNull();
});

test("an app whose kit has ScriptFrame offers it", async () => {
  const Fake = () => null;
  const kit = await kitWith({ ScriptFrame: Fake });
  expect(kit.hasScriptFrame()).toBe(true);
  expect(kit.kitScriptFrame()).toBe(Fake);
  expect(kit.pickFrame()).toEqual({ kind: "script", Frame: Fake });
});

test("an app whose kit has HtmlFrame offers it", async () => {
  const Fake = () => null;
  const kit = await kitWith({ HtmlFrame: Fake });
  expect([kit.hasHtmlFrame(), kit.kitHtmlFrame()]).toEqual([true, Fake]);
  expect(kit.pickFrame()).toEqual({ kind: "html", Frame: Fake });
});

test("HtmlFrame wins over ScriptFrame when the kit has both", async () => {
  const Html = () => null;
  const Script = () => null;
  const kit = await kitWith({ HtmlFrame: Html, ScriptFrame: Script });
  expect(kit.pickFrame()).toEqual({ kind: "html", Frame: Html });
});

test("an older app that exports HtmlFrame as undefined falls back to ScriptFrame, or to nothing", async () => {
  const Script = () => null;
  let kit = await kitWith({ HtmlFrame: undefined, ScriptFrame: Script });
  expect([kit.hasHtmlFrame(), kit.pickFrame()]).toEqual([false, { kind: "script", Frame: Script }]);
  vi.resetModules();
  kit = await kitWith({ HtmlFrame: undefined });
  expect([kit.hasHtmlFrame(), kit.pickFrame()]).toEqual([false, null]);
});

test("an app can draw a frame when its kit has either one", async () => {
  expect((await kitWith({ useToast: () => ({}) })).hasAppFrame()).toBe(false);
  vi.resetModules();
  expect((await kitWith({ ScriptFrame: () => null })).hasAppFrame()).toBe(true);
  vi.resetModules();
  expect((await kitWith({ HtmlFrame: () => null })).hasAppFrame()).toBe(true);
});
