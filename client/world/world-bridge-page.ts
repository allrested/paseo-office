import { WORLD_API_VERSION } from "./world-api.js";

/**
 * The page's side of the bridge. It runs inside the frame, before the scene's own script: it
 * listens for the plugin's calls and forwards each to `PaseoOfficeWorld`, which the scene sets when
 * it loads. Callbacks given to `start` become stand-ins that post `{ callback, args }`. A scene that
 * throws, or one that is not the contract's version, posts `{ problem }`, which the office shows as
 * any other failure. Once the scene has run and the page has loaded it posts `{ ready: true }`: the
 * plugin sends nothing before that, and sends `start` again if it comes twice.
 *
 * Two frames carry it, with the same JSON values. ScriptFrame (a fork build) sets
 * `window.paseoFrame`, which moves text, so each value goes as its JSON. HtmlFrame (Paseo 0.20)
 * has `window.parent.postMessage(value, "*")` and `message` events, which move the value itself;
 * only an event whose source is `window.parent` and whose data is a call is heard.
 *
 * Older scene bundles decide whether to show Full screen from the WebView document.
 * Keep it off there as well as omitting the web surface's fullscreen callback.
 */
export function bridgePageScript(scene: string): string {
  return `(function () {
  var frame = window.paseoFrame;
  var tell = frame
    ? function (message) { frame.post(JSON.stringify(message)); }
    : function (message) { window.parent.postMessage(message, "*"); };
  var problem = function (error) { tell({ problem: String((error && error.message) || error) }); };
  try { Object.defineProperty(document, "fullscreenEnabled", { value: false }); } catch (e) {}
  // (a WebView page never takes the app's keys, so for the scene's loop focus here means on screen)
  document.hasFocus = function () { return document.visibilityState === "visible"; };
  function standIns(options) {
    var names = options.callbacks || [];
    delete options.callbacks;
    names.forEach(function (name) {
      options[name] = function () {
        tell({ callback: name, args: Array.prototype.slice.call(arguments) });
      };
    });
    return options;
  }
  var reportPhoto;
  function hear(message) {
    var world = window.PaseoOfficeWorld;
    if (!message || typeof message !== "object" || typeof message.call !== "string") return;
    if (message.args !== undefined && !Array.isArray(message.args)) return;
    if (!world || !Object.prototype.hasOwnProperty.call(world, message.call)) return;
    if (typeof world[message.call] !== "function") return;
    var args = message.args || [];
    if (message.call === "start" && args[0]) args[0] = standIns(args[0]);
    if (message.call === "captureGroupPhoto" && reportPhoto) {
      try { reportPhoto(args[0], world.captureGroupPhoto()); } catch (error) { reportPhoto(args[0], null); }
      return;
    }
    try {
      world[message.call].apply(world, args);
      if (message.call === "start" && args[0].onCaptureReady && typeof world.captureGroupPhoto === "function") {
        reportPhoto = args[0].onCaptured;
        args[0].onCaptureReady();
      }
    } catch (error) { problem(error); }
  }
  if (frame) {
    frame.onMessage = function (text) {
      var message;
      try { message = JSON.parse(text); } catch (e) { return; }
      hear(message);
    };
  } else {
    window.addEventListener("message", function (event) {
      if (event.source === window.parent) hear(event.data);
    });
  }
  try {
${scene}
  } catch (error) { problem(error); return; }
  var world = window.PaseoOfficeWorld;
  if (!world || world.version !== ${WORLD_API_VERSION}) { problem("Unexpected office build"); return; }
  var announce = function () { tell({ ready: true }); };
  if (document.readyState === "complete") announce();
  else window.addEventListener("load", announce);
})();`;
}
