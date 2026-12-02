// PASEO: the change of floor. The host shows another host's office in the same scene: the floor
// left turns to frosted glass and slides away, its people are changed for the other floor's
// while nothing of it shows, and the floor chosen slides in from the other side. Going up, the
// floor left sinks and the next one comes down; going down, the reverse.
//
// The steps are a small machine with no page in it (`show` draws a step), so a test runs it
// without a browser. The picture is CSS on `#stage-wrap[data-floor]` (paseo-style.js): transforms
// and opacity only, so the change stays smooth where the 3D floor itself draws a few frames a
// second.

/** The glass closing over the floor left, and opening on the floor chosen (ms). */
export const SHUT_MS = 420;
export const OPEN_MS = 520;
/** The glass stays shut this long at least, so the floor's name is read; and no longer than this for a floor whose people are not known yet. */
export const HOLD_MIN_MS = 320;
export const HOLD_MAX_MS = 3000;

const timer = (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); };

/**
 * `show(step, change)` draws a step: 'shutting', 'shut', 'opening' or 'open'. `later(ms, f)`
 * runs `f` after `ms` and returns what cancels it.
 */
export function floorSwitch(show, later = timer) {
  let step = 'open', change = null, swap = null, wanted = false, ready = false, cancel = null;
  const wait = (ms, f) => { cancel?.(); cancel = later(ms, () => { cancel = null; f(); }); };
  const draw = (next) => { step = next; show(step, change); };
  const opening = () => { wanted = false; draw('opening'); wait(OPEN_MS, () => draw('open')); };
  const hold = () => {
    ready = false;
    const f = swap; swap = null; f?.();   // (may ask for the glass to open at once: the floor chosen is known)
    wait(HOLD_MIN_MS, () => { ready = true; if (wanted) opening(); else wait(HOLD_MAX_MS - HOLD_MIN_MS, opening); });
  };
  return {
    get step() { return step; },
    /** Closes the glass over the floor shown; `onShut` runs once nothing of that floor shows. A change during a change takes its place. */
    shut(next, onShut) {
      change = next; swap = onShut; wanted = false;
      if (step === 'shutting') { show(step, change); return; }
      if (step === 'shut') { show(step, change); hold(); return; }
      draw('shutting'); wait(SHUT_MS, () => { draw('shut'); hold(); });
    },
    /** The floor chosen is seated: the glass opens, once it has been shut long enough to read. */
    open() {
      if (step === 'shutting' || (step === 'shut' && !ready)) wanted = true;
      else if (step === 'shut') opening();
    },
    /** The scene stops: nothing more is drawn. */
    reset() { cancel?.(); cancel = null; swap = null; wanted = false; step = 'open'; },
  };
}

/** At most this many plates in the picture of the building; a taller one shows the storeys round the change. */
const PLATES = 6;
/** The plates drawn for a building of `count` floors, lowest first, with the ones left and chosen in them. */
export function platesOf(from, to, count) {
  const n = Math.max(count, from, to, 1), shown = Math.min(n, PLATES);
  const low = Math.min(from, to);
  let first = Math.max(1, Math.min(low, n - shown + 1));
  if (to > first + shown - 1) first = to - shown + 1;   // (too far apart for one picture: the floor chosen is the one shown)
  return Array.from({ length: shown }, (_, i) => first + i);
}

/** Draws a step on the page: the glass pane's words and plates, and the step on `#stage-wrap`. */
export function showOnPage(step, change) {
  const wrap = document.getElementById('stage-wrap');
  if (!wrap) return;
  if (step === 'open' || !change) { wrap.removeAttribute('data-floor'); return; }
  let pane = wrap.querySelector('.floor-glass');
  if (!pane) {
    pane = document.createElement('div'); pane.className = 'floor-glass'; pane.setAttribute('aria-hidden', 'true');
    pane.innerHTML = '<div class="floor-card"><div class="floor-stack"></div><div class="floor-name"><b></b><span></span></div></div>';
    wrap.append(pane);
    void pane.offsetWidth;   // (drawn clear once, so the first change fades the glass in as the later ones do)
  }
  if (step === 'shutting' || step === 'shut') {
    const stack = pane.querySelector('.floor-stack');
    stack.replaceChildren(...platesOf(change.from, change.to, change.count).map((n) => {
      const plate = document.createElement('i');
      if (n === change.to) plate.className = 'is-to'; else if (n === change.from) plate.className = 'is-from';
      return plate;
    }));
    pane.querySelector('b').textContent = change.title || '';
    pane.querySelector('span').textContent = change.name || '';
  }
  wrap.style.setProperty('--floor-dir', change.to < change.from ? '-1' : '1');
  wrap.dataset.floor = step;
}
