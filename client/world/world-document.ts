/**
 * An empty page in standards mode: without the doctype the scene's `height: 100%` rules do not
 * hold. The scene builds its own elements (`#stage-wrap` and the rest, in `paseo-entry.js`) when it
 * starts; the page only has to have a head and a body.
 */
export function pageShell(body = ""): string {
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${body}</body></html>`;
}

/**
 * Script text safe to put in a `<script>` element: a closing tag or a comment opener inside it
 * would end the element or change how the parser reads it. `\/` and `\!` mean `/` and `!` in a
 * string, a template and a regular expression without the `u` flag, which is where such text lives.
 */
function inScriptElement(script: string): string {
  return script.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

/**
 * The document HtmlFrame runs: the shell with the page's script inline. HtmlFrame puts its own
 * doctype, policy meta and bootstrap before this, so ours repeats the doctype (ignored by the
 * parser there) and brings no policy of its own.
 */
export function worldHtmlDocument(script: string): string {
  return pageShell(`<script>${inScriptElement(script)}</script>`);
}
