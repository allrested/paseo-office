import { expect, test } from "vitest";
import { pageShell, worldHtmlDocument } from "./world-document.js";

/** The text of the one inline script, read back the way the HTML parser reads script data. */
function scriptData(html: string): string {
  const start = html.indexOf("<script>") + "<script>".length;
  const end = html.search(/<\/script/i);
  return html.slice(start, end);
}

test("the shell is a standards-mode page with a head and an empty body", () => {
  expect(pageShell()).toBe(
    '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>',
  );
});

test("the document holds the script once, in the body", () => {
  const html = worldHtmlDocument("window.x = 1;");
  expect(html).toMatch(/^<!doctype html><html><head><meta charset="utf-8"><\/head><body>/);
  expect(html.match(/<script>/g)).toHaveLength(1);
  expect(html.match(/<\/script>/gi)).toHaveLength(1);
  expect(scriptData(html)).toBe("window.x = 1;");
});

test("a script that holds a closing script tag or a comment opener cannot end its element", () => {
  const source = 'var a = "</script><b>"; var b = "<!--"; var c = "</SCRIPT >"; /<\\/script/;';
  const html = worldHtmlDocument(source);
  expect(html.match(/<\/script/gi)).toHaveLength(1);
  expect(html).not.toContain("<!--");
  // what the JavaScript engine sees is the same string the source meant
  const data = scriptData(html);
  const run = new Function(`${data}; return [a, b, c];`);
  expect(run()).toEqual(["</script><b>", "<!--", "</SCRIPT >"]);
});

test("the document brings no policy of its own: the frame puts its own first", () => {
  expect(worldHtmlDocument("x")).not.toContain("Content-Security-Policy");
});

test("the built scene, in its page, fits one script element and is far under HtmlFrame's 4 MB message size", async () => {
  const { WORLD_SCRIPT } = await import("../../server/world.generated.js");
  const { bridgePageScript } = await import("./world-bridge-page.js");
  const html = worldHtmlDocument(bridgePageScript(WORLD_SCRIPT));
  expect(html.match(/<\/script/gi)).toHaveLength(1);
  expect(html).not.toContain("<!--");
  // the shell's own text and nothing else was added to the page
  expect(html.length).toBeLessThan(WORLD_SCRIPT.length + 20_000);
  expect(html.length).toBeLessThan(4 * 1024 * 1024);
  // it still parses as a script
  expect(() => new Function(scriptData(html))).not.toThrow();
});
