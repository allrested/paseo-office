// PASEO: the week's picture card, after upstream's ui/wrapped.js draw(): 1080 × 1350, the office as it stands on top,
// then the hours, tiles for turns, edits, commands and cost, the busiest day and team, and a bar for each day. Nothing
// of the scene is in here, so a test runs it with a canvas stand-in (client/world/recap.test.ts); paseo-recap.js takes
// the shot of the office and shows the card.
//
// The numbers are the host's (WorldRecap in client/world/world-api.ts), not upstream's /api/wrapped. The cost is the
// providers' own and shows as "Not reported" without one: it is never worked out here. With `streamer` the busiest
// team's name is not drawn, and so is not in the copy posted either.
import { locale, num, t as tr } from '../i18n/index.js';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;
const POST_WIDTH = 288, POST_HEIGHT = 360;
// What the group photo takes (GROUP_PHOTO_MAX and GroupPhotoSchema in shared/contracts.ts, which the host checks again).
const POST_MAX = 96000;
const POST_FORM = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/;
const QUALITIES = [0.85, 0.7, 0.55, 0.4, 0.3, 0.2, 0.1];
const DAY_MS = 86400000;
const FONT = '"Be Vietnam Pro", system-ui, sans-serif';

const pad = (n) => String(n).padStart(2, '0');
const dateText = (ms) => new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
// the day a window of 24 hours ends in (the last window ends now)
const weekday = (from, style) => new Date(from + DAY_MS - 1).toLocaleDateString(locale(), { weekday: style });
// the window's end: its weekday and its date are both the day the window ends in, as the By day rows have it
const endOf = (from) => from + DAY_MS - 1;
// hours as shown (one decimal): the number that picks the plural is the one on the card
const hours = (ms) => { const n = Math.round((ms / 3600000) * 10) / 10; return { n, h: num(n, 1) }; };

/** The PNG's name, for the last day the week holds: office-week-2026-10-27.png. */
export function recapFileName(to) {
  const d = new Date(to - 1);   // (`to` is the end left out: a week that ends at midnight ends the day before)
  return `office-week-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.png`;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// text cut to a width, with an ellipsis, so a long name cannot run off the card; never more than 200 characters are
// measured (cut by code points, so no character is split)
function fit(g, text, width) {
  let cut = [...String(text)];
  if (cut.length > 200) cut = cut.slice(0, 200);
  if (cut.length === [...String(text)].length && g.measureText(text).width <= width) return text;
  while (cut.length > 1 && g.measureText(`${cut.join('')}…`).width > width) cut.pop();
  return `${cut.join('')}…`;
}

// Sets the font and gives the text that fits `width`: the size steps down from `size` to 60% of it first, and only
// then is the text cut with an ellipsis (at that smallest size, which stays set).
function fitText(g, text, width, size, weight) {
  const floor = size * 0.6, step = size * 0.04;
  let s = size;
  g.font = `${weight} ${s}px ${FONT}`;
  while (s > floor && g.measureText(String(text)).width > width) { s = Math.max(floor, s - step); g.font = `${weight} ${s}px ${FONT}`; }
  return fit(g, text, width);
}

// A tile label as one line, or as two when it does not fit one at the smallest size: broken at a space where there is
// one (Thai has none: at the width), the second line cut with an ellipsis only if it too is too long.
function labelLines(g, text, width, size) {
  const one = fitText(g, text, width, size, 600);
  if (!one.endsWith('…') || one === text) return [one];
  const chars = [...String(text)];
  let n = chars.length;
  while (n > 1 && g.measureText(chars.slice(0, n).join('')).width > width) n--;
  const space = chars[n] === ' ' ? n : chars.slice(0, n).lastIndexOf(' ');
  const cut = space > 0 ? space : n;
  return [chars.slice(0, cut).join('').trimEnd(), fit(g, chars.slice(cut).join('').trim(), width)];
}

/**
 * Sets `canvas` to the card's size and draws the week into it. `shot` is the office as a drawable (a canvas) or null,
 * `logo` the office's logo as an image or null.
 */
export function paintRecap(canvas, recap, shot, logo) {
  canvas.width = CARD_WIDTH; canvas.height = CARD_HEIGHT;
  const g = canvas.getContext('2d'), W = CARD_WIDTH, H = CARD_HEIGHT;
  if (!g) return;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1C1638'); bg.addColorStop(0.55, '#121A2E'); bg.addColorStop(1, '#0D1322');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.textBaseline = 'middle'; g.textAlign = 'left';
  // header: the logo, the office's name, the week
  let x = 60;
  if (logo && logo.width && logo.height) {
    const k = Math.min(64 / logo.width, 64 / logo.height), lw = logo.width * k, lh = logo.height * k;
    g.drawImage(logo, 60 + (64 - lw) / 2, 52 + (64 - lh) / 2, lw, lh); x = 144;
  }
  g.fillStyle = '#F6EFE4';
  g.fillText(fitText(g, recap.name, 470, 34, 800), x, 84);
  // `to` is the end left out: the last day shown is the one holding its last moment
  g.fillStyle = '#A9B1C4'; g.font = `600 28px ${FONT}`; g.textAlign = 'right';
  g.fillText(`${dateText(recap.from)} – ${dateText(recap.to - 1)}`, W - 60, 84); g.textAlign = 'left';
  g.fillStyle = '#FFFFFF'; g.fillText(fitText(g, tr('paseo.recap.title'), W - 120, 64, 800), 60, 178);
  // the office as it stands, cropped to fill its frame
  const fx = 60, fy = 236, fw = W - 120, fh = 470;
  g.save(); roundRect(g, fx, fy, fw, fh, 28); g.clip();
  if (shot && shot.width && shot.height) {
    const s = Math.max(fw / shot.width, fh / shot.height), sw = fw / s, sh = fh / s;
    g.drawImage(shot, (shot.width - sw) / 2, (shot.height - sh) / 2, sw, sh, fx, fy, fw, fh);
  }
  g.restore(); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 2; roundRect(g, fx, fy, fw, fh, 28); g.stroke();
  // the headline number
  g.fillStyle = '#FFB86B'; g.fillText(fitText(g, tr('paseo.recap.hours', hours(recap.workMs)), W - 120, 96, 800), 60, 790);
  // four tiles
  const cost = recap.costUsd === null ? tr('paseo.recap.notReported') : `$${recap.costUsd.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const tiles = [
    [num(recap.turns), tr('paseo.recap.turns')], [num(recap.edits), tr('paseo.recap.edits')],
    [num(recap.commands), tr('paseo.recap.commands')], [cost, tr('paseo.recap.cost')],
  ];
  tiles.forEach(([value, label], i) => {
    const tx = 60 + i * 245, ty = 850;
    roundRect(g, tx, ty, 225, 150, 22); g.fillStyle = 'rgba(255,255,255,.06)'; g.fill(); g.strokeStyle = 'rgba(255,255,255,.10)'; g.stroke();
    g.fillStyle = '#FFFFFF'; g.fillText(fitText(g, value, 190, value.length > 10 ? 28 : value.length > 6 ? 36 : 50, 800), tx + 22, ty + 60);
    const rows = labelLines(g, label, 190, 24);   // (the font stays at the size the label settled on)
    g.fillStyle = '#A9B1C4';
    rows.forEach((row, r) => g.fillText(row, tx + 22, rows.length === 1 ? ty + 112 : ty + 100 + r * 26));
  });
  // the busiest day and team (no team line in streamer mode: not even its label)
  const lines = [
    recap.busiestDay === null ? null : tr('paseo.recap.busiestDay', { day: weekday(recap.busiestDay, 'long'), date: dateText(endOf(recap.busiestDay)) }),
    recap.streamer || !recap.busiestTeam ? null : tr('paseo.recap.busiestTeam', { name: recap.busiestTeam }),
  ].filter(Boolean);
  g.fillStyle = '#E6EBF5'; g.font = `600 30px ${FONT}`;
  lines.forEach((text, i) => g.fillText(fit(g, text, W - 120), 60, 1050 + i * 48));
  // a bar for each day, the longest as tall as the room allows
  const days = recap.days.slice(-7), most = Math.max(1, ...days.map((d) => d.workMs));
  const gap = 16, bw = days.length ? (W - 120 - gap * (days.length - 1)) / days.length : 0, base = 1290, room = 130;
  days.forEach((d, i) => {
    const bx = 60 + i * (bw + gap), bh = Math.max(4, (d.workMs / most) * room);
    roundRect(g, bx, base - bh, bw, bh, 8); g.fillStyle = d.workMs === 0 ? 'rgba(255,184,107,.25)' : '#FFB86B'; g.fill();
    g.fillStyle = '#8D97AA'; g.font = `500 22px ${FONT}`; g.textAlign = 'center'; g.fillText(weekday(d.from, 'short'), bx + bw / 2, base + 24); g.textAlign = 'left';
  });
}

/**
 * A JPEG of the card, 288 × 360, for the team chat: the best quality that fits the group photo's limit, or null when
 * none does (or the browser makes no JPEG). `make` gives a blank canvas.
 */
export function postCopy(card, make = () => document.createElement('canvas')) {
  const out = make();
  out.width = POST_WIDTH; out.height = POST_HEIGHT;
  const g = out.getContext('2d');
  if (!g) return null;
  try { g.drawImage(card, 0, 0, POST_WIDTH, POST_HEIGHT); } catch { return null; }
  for (const quality of QUALITIES) {
    let data;
    try { data = out.toDataURL('image/jpeg', quality); } catch { return null; }   // (a canvas the browser marks tainted throws)
    if (data.length <= POST_MAX && POST_FORM.test(data)) return data;
  }
  return null;
}
