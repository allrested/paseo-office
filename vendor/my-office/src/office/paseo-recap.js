// PASEO: the week's picture card over the floor (the card itself is drawn by paseo-recap-card.js). Save, Copy and Post
// are buttons of the frame's own: a download and a clipboard write need a press inside the frame, as the clip's do
// (ui/timelapse.js). The picture is made here, in the browser, and goes nowhere until one of those is pressed: Post hands
// a small JPEG to the host's callback (options.onRecapPost) and has no other way out. Without that callback there is no
// Post button.
import { fp } from './interact/first-person.js';
import { camera, fpCam, renderer } from './scene/renderer.js';
import { drawFrame } from './scene/quality.js';
import { host } from './paseo-host.js';
import { el } from './core/env.js';
import { t as tr } from '../i18n/index.js';
import { paintRecap, postCopy, recapFileName } from './paseo-recap-card.js';

let open = null;

export function closeRecap() {
  if (!open) return;
  document.removeEventListener('keydown', open.onKey, true);
  open.root.remove();
  const back = open.back;
  open = null;
  if (back?.isConnected) back.focus();
}

// the office as it stands now, copied in the same task as the frame is drawn (the browser clears the canvas after)
function officeShot() {
  if (!renderer || renderer.getContext().isContextLost()) return null;
  const source = renderer.domElement;
  if (!source.width || !source.height) return null;
  drawFrame(fp.on ? fpCam : camera);
  const copy = document.createElement('canvas');
  copy.width = source.width; copy.height = source.height;
  copy.getContext('2d')?.drawImage(source, 0, 0);
  return copy;
}

// the logo is a data: raster image only (no SVG); anything else is left off
function loadLogo(url) {
  if (typeof url !== 'string' || !/^data:image\/(png|jpeg|webp|gif)[;,]/.test(url)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

function button(label, onClick) {
  const b = el('button', 'recap-btn', label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/**
 * Shows the card for `recap` (WorldRecap), with `onPost` for the Post button, or none. False where the scene cannot draw:
 * no frame to shoot, or the graphics context is gone.
 */
export function openRecap(recap, onPost) {
  if (!recap || typeof recap !== 'object') return false;
  const shot = officeShot();
  if (!shot) return false;
  closeRecap();
  const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const card = document.createElement('canvas');
  const root = el('div', 'recap-cover'), view = el('div', 'recap-card'), bar = el('div', 'recap-bar');
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', tr('paseo.recap.label'));
  card.className = 'recap-canvas';
  const saveLabel = tr('ui.wrapped.save');
  const blob = () => new Promise((resolve, reject) => card.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'));
  const save = () => {
    blob().then((b) => {
      const a = el('a'); a.href = URL.createObjectURL(b); a.download = recapFileName(recap.to);
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
    }, () => host.toast(tr('paseo.recap.drawFailed')));
  };
  // the write starts inside the press, with the picture still being made: Safari takes only that
  const copy = () => {
    try {
      navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]).then(
        () => host.toast(tr('paseo.recap.copied')),
        () => host.toast(tr('paseo.recap.copyFailed', { button: saveLabel })),
      );
    } catch { host.toast(tr('paseo.recap.copyFailed', { button: saveLabel })); }
  };
  const post = () => {
    const data = postCopy(card);
    if (!data) { host.toast(tr('paseo.recap.postFailed')); return; }
    onPost(data);
    host.toast(tr('paseo.recap.sending'));   // (sent, not posted: the host says how it went)
    closeRecap();
  };
  bar.append(button(saveLabel, save), button(tr('ui.wrapped.copy'), copy));
  if (typeof onPost === 'function') bar.append(button(tr('paseo.recap.post'), post));
  bar.append(button(tr('paseo.recap.close'), closeRecap));
  view.append(card, bar); root.append(view);
  root.addEventListener('click', (e) => { if (e.target === root) closeRecap(); });
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeRecap(); } };
  document.addEventListener('keydown', onKey, true);
  document.getElementById('stage-wrap').append(root);
  open = { root, onKey, back };
  // the card shows at once with the office in it; the logo, if there is one, is added when it has loaded
  paintRecap(card, recap, shot, null);
  // a logo that will not draw leaves the card as it was: paint again without it
  loadLogo(recap.logo).then((logo) => {
    if (!logo || open?.root !== root) return;
    try { paintRecap(card, recap, shot, logo); } catch { paintRecap(card, recap, shot, null); }
  }).catch(() => {});
  bar.querySelector('button')?.focus();
  return true;
}
