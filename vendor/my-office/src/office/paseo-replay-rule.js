// PASEO: what decides a recording of a replay (paseo-replay-record.js), with no scene in it so that
// client/world/replay-record.test.ts can run it. The host holds the same limits (client/floor-replay.ts).

export const RECORD_FPS = 30;
export const RECORD_MAX_MS = 180_000;
// the replay ends on the host's tick, a quarter second at a time, so its end can come a little after three minutes
export const RECORD_GRACE_MS = 2_000;
// a finished video waits behind its Save this long, then is dropped (it is held in memory)
export const READY_MS = 10 * 60_000;

/** Where the floor can be recorded: the browser has the recorder and a canvas that streams, and it is not a touch screen or a WebView. */
export function canRecord({ recorder, capture, finePointer, photo }) {
  return !!(recorder && capture && finePointer && photo);
}

/** A recording that has run this long is cut off, whatever else is going on. */
export function overCap(elapsedMs) {
  return elapsedMs > RECORD_MAX_MS + RECORD_GRACE_MS;
}

/**
 * What becomes of a recording that has stopped: 'save' only when the replay reached its own end (`save`), the recorder
 * never failed, it is within the cap and something was recorded. A partial video is never kept.
 */
export function stopOutcome({ save, failed, elapsedMs, bytes }) {
  if (!save || failed || overCap(elapsedMs) || !(bytes > 0)) return 'discard';
  return 'save';
}

const two = (n) => String(n).padStart(2, '0');
/** office-replay-2026-12-08-09-05.mp4: named for the office as the clip's and photo mode's files are. */
export function recordFileName(date, mime) {
  const ext = String(mime).includes('mp4') ? 'mp4' : 'webm';
  return `office-replay-${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}-${two(date.getHours())}-${two(date.getMinutes())}.${ext}`;
}
