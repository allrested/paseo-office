// PASEO: a replay on the floor, recorded as a video (upstream records the whole tab, which asks the browser's
// screen-share question; the frame cannot ask it, so this records the floor's own canvas). It uses the clip's recorder
// (ui/timelapse.js) for the format: MP4 where the browser can, WebM otherwise.
//
// The host starts it (recordStart) when the replay starts again from its beginning and ends it (recordStop): `true`
// when the replay reached its own end, `false` for anything else, and then nothing is kept. A partial video is never
// downloaded, so every other way a recording ends (a recorder error, the cap, a change of floor, a hidden tab, the scene stopping)
// drops its chunks, stops its stream's tracks and says it was not saved.
//
// A finished video is not downloaded by itself: the replay ends minutes after the press that started it, and a
// download from a timer is one a browser may refuse. The scene shows a small bar with Save, so the download is started
// by a press inside the frame, as Photo mode's and the recap card's are. It is dropped if not pressed in ten minutes. The video is made here and goes nowhere but
// that download: no network call.
import { fp } from './interact/first-person.js';
import { camera, fpCam, renderer } from './scene/renderer.js';
import { drawFrame } from './scene/quality.js';
import { recorder as makeRecorder } from './ui/timelapse.js';
import { host } from './paseo-host.js';
import { el } from './core/env.js';
import { num, t as tr } from '../i18n/index.js';
import { RECORD_FPS, RECORD_MAX_MS, RECORD_GRACE_MS, READY_MS, canRecord, recordFileName, stopOutcome } from './paseo-replay-rule.js';

// a size as the Save bar says it: KB under a megabyte (at least 1 KB), MB with one decimal above
const fmtBytes = (b) => (b < 1024 ** 2 ? tr('paseo.record.kb', { n: num(Math.max(1, Math.round(b / 1024))) }) : tr('paseo.record.mb', { n: num(b / 1024 ** 2, 1) }));
const LONG_SIDE = 1920;   // (a recording's longest side, as the floor's canvas is scaled to it)
let rec = null;           // the recording under way: { mr, stream, chunks, out, g, t0, ... }
let ready = null;         // a finished video waiting for Save: { url, root, timer }

/** Whether this page can record the floor: asked once at the scene's start. */
export function recordingSupported() {
  return canRecord({
    recorder: !!window.MediaRecorder,
    capture: !!window.HTMLCanvasElement?.prototype.captureStream,
    finePointer: !!window.matchMedia?.('(pointer: fine)').matches,
    photo: host.photo !== false,
  });
}

export function closeReady() {
  if (!ready) return;
  clearTimeout(ready.timer);
  URL.revokeObjectURL(ready.url);
  ready.root.remove();
  ready = null;
}

function button(label, onClick) {
  const b = el('button', 'recap-btn', label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function showReady(blob, mime, onState) {
  closeReady();
  const url = URL.createObjectURL(blob), name = recordFileName(new Date(), mime), ext = name.split('.').pop().toUpperCase();
  const root = el('div', 'record-ready'), line = el('span', 'record-line', tr('paseo.record.ready', { size: fmtBytes(blob.size) }));
  root.setAttribute('role', 'group'); root.setAttribute('aria-label', tr('paseo.record.label'));
  const save = button(tr('ui.wrapped.save'), () => {
    const a = el('a'); a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    clearTimeout(ready?.timer); root.remove(); ready = null;
    setTimeout(() => URL.revokeObjectURL(url), 60e3);
    host.toast(tr('ui.clip.saved', { ext, size: fmtBytes(blob.size) }));
    onState?.('saved');
  });
  root.append(line, save, button(tr('paseo.record.close'), closeReady));
  document.getElementById('stage-wrap').append(root);
  // held in memory, so not for ever
  ready = { url, root, timer: setTimeout(closeReady, READY_MS) };
}

// the recording is over (`r` is no longer `rec`): the video is kept only when the outcome says so
function settle(r) {
  if (r.settled) return;
  r.settled = true;
  r.stream.getTracks().forEach((x) => x.stop());
  const bytes = r.chunks.reduce((n, c) => n + c.size, 0), mime = r.mr.mimeType || r.type || 'video/webm';
  const outcome = stopOutcome({ save: r.save, failed: r.failed, elapsedMs: r.end - r.t0, bytes });
  const chunks = r.chunks.splice(0);
  // (an abort has already said so, and a quiet one has nobody to tell)
  if (r.quiet || r.say) return;
  if (outcome === 'discard') {
    // the host asked for no save and knows it; a save that could not be made is told
    if (r.save) tell(r, 'paseo.record.notSaved');
    return;
  }
  showReady(new Blob(chunks, { type: mime }), mime, r.onState);
}

// the host's callback is told and says it in its own words; with none the scene says it
function tell(r, say) {
  if (r.onState) r.onState('failed'); else host.toast(tr(say));
}

// ends the recorder; the rest follows in settle() once its last data has come. The recording is let go at once, so
// that another can start and a late stop or abort cannot reach this one.
function halt() {
  const r = rec;
  rec = null;
  clearTimeout(r.cap); cancelAnimationFrame(r.raf); document.removeEventListener('visibilitychange', r.onHide);
  r.end = performance.now();
  try { if (r.mr.state !== 'inactive') { r.mr.stop(); return; } } catch { /* settled below */ }
  settle(r);
}

/** Ends the recording the scene's own way: nothing kept, and told (`say` is an OURS key). Not while none runs. */
export function abortRecording(say, quiet = false) {
  if (!rec) return;
  const r = rec;
  r.save = false; r.say = say; r.quiet = quiet;
  if (!quiet) tell(r, say);
  halt();
}

/** The host's end of it: `save` is the replay reaching its own end, anything else keeps nothing. */
export function stopRecording(save) {
  if (!rec) return;
  rec.save = save === true;
  halt();
}

// the floor drawn again now and copied into the canvas the recorder watches, in the same task as it was drawn
function frame(now) {
  if (!rec) return;
  rec.raf = requestAnimationFrame(frame);
  if (now - rec.last < 1000 / RECORD_FPS - 3) return;
  if (!renderer || renderer.getContext().isContextLost()) { abortRecording('paseo.record.failed'); return; }
  rec.last = now;
  const source = renderer.domElement;
  if (!source.width || !source.height) return;
  drawFrame(fp.on ? fpCam : camera);
  const { g, out } = rec, k = Math.min(out.width / source.width, out.height / source.height);
  const w = source.width * k, h = source.height * k;
  g.fillStyle = '#000'; g.fillRect(0, 0, out.width, out.height);
  g.drawImage(source, (out.width - w) / 2, (out.height - h) / 2, w, h);
}

/**
 * Starts recording the floor. False when it cannot, or when one is already running (which is left as it was).
 * `onState` is options.onRecord.
 */
export function startRecording(onState) {
  if (rec || !recordingSupported() || !renderer || renderer.getContext().isContextLost()) return false;
  const source = renderer.domElement;
  if (!source.width || !source.height) return false;
  const k = Math.min(1, LONG_SIDE / Math.max(source.width, source.height));
  const out = document.createElement('canvas');
  out.width = Math.max(2, Math.round(source.width * k)); out.height = Math.max(2, Math.round(source.height * k));
  const g = out.getContext('2d');
  if (!g) return false;
  let stream, made;
  try {
    stream = out.captureStream(RECORD_FPS);
    made = makeRecorder(stream, null);
  } catch {
    stream?.getTracks().forEach((x) => x.stop());
    return false;
  }
  const r = { mr: made.mr, type: made.type, stream, chunks: [], out, g, onState, t0: performance.now(), last: 0, raf: 0, cap: 0, save: false, failed: false };
  r.onHide = () => { if (document.hidden) abortRecording('paseo.record.hidden'); };
  r.mr.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data); };
  r.mr.onstop = () => settle(r);
  r.mr.onerror = () => { r.failed = true; if (rec === r) abortRecording('paseo.record.failed'); };
  try { r.mr.start(1000); } catch { stream.getTracks().forEach((x) => x.stop()); return false; }
  // every check has passed: a finished video still waiting for Save gives way only now
  closeReady();
  rec = r;
  // a hidden tab draws no frames (nor do its animation frames run) while the replay goes on: the video would freeze
  document.addEventListener('visibilitychange', r.onHide);
  // a hard stop, so that memory cannot grow without bound whatever the host does (a timer runs in a hidden tab too)
  r.cap = setTimeout(() => abortRecording('paseo.record.cap'), RECORD_MAX_MS + RECORD_GRACE_MS);
  r.raf = requestAnimationFrame(frame);
  onState?.('recording');
  return true;
}

/** The scene is stopping: whatever runs is dropped without a word (nobody is left to hear it), and so is a video waiting for Save. */
export function closeRecording() {
  abortRecording('paseo.record.notSaved', true);
  closeReady();
}
