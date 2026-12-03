// PASEO: stand-in for my-office's ui/camera-bar.js. Upstream's bar of named views, its zoom, its
// full screen and its Walk in button are taken; its automatic camera and list mode are not. One view
// is Paseo's own: the whole floor, fitted to the frame. Upstream's opening view is sized for its own
// page; Paseo's frame is a screen or a workspace tab of any shape, so Overview is that fitted view
// and the other three are upstream's places at a factor of its zoom, those of the floor plan in
// use.
// Photo mode's bar and the walk's overlay are built here too: upstream's PhotoBar.tsx and
// FirstPersonHud.tsx are React, and ui/photo.js and interact/first-person.js find their elements by id.
// The Sound button is Paseo's own: the switch is the host's device setting (paseo-sound.js).
// The toolbar uses upstream's labels in the scene's language.
import { t } from '../../i18n/index.js';
import * as THREE from '../../../three/three.module.min.js';
import { state } from '../core/state.js';
import { camera, controls, fpCam } from '../scene/renderer.js';
import { focusTarget } from '../core/loop.js';
import { exitFp, floorBounds, fp } from '../interact/first-person.js';
import { closeSession } from './session-drawer.js';
import { host } from '../paseo-host.js';
import { available, before, sound, whenProbed } from '../paseo-sound.js';

/** The floor's plinth past its walkable bounds, the foot of the plinth and the top of the walls. */
const PLINTH = 1.5, FOOT = -1.3, WALL = 3.4;
/** The share of the frame the floor fills: the rest is air around it. */
const FILL = 0.94;
/**
 * A frame much taller than the floor's shape (a phone held upright) would show the whole floor
 * small. There the floor fills the height, up to this many times its fitted size, and a finger
 * moves along it.
 */
const COVER = 1.9;

const $ = (id) => document.getElementById(id);

/** The view is still the fitted one: nobody moved the camera and no place took it. */
let home = false;
/** The fitted view's zoom: the percent and the other views' factors are read from it. */
let fitZoom = 0;
/** Where the fitted view looks. */
const fitTarget = new THREE.Vector3();
/** How far from a place, along the floor and as a share of the zoom, a camera still counts as standing there: a press that only chose something moves it less. */
const NEAR = 0.6, ZOOM_SLACK = 0.02;
const zoomNear = (zoom) => Math.abs((state.zoomGoal ?? camera.zoom) / zoom - 1) < ZOOM_SLACK;
/** The camera stands on the fitted view, marked or not: the press that chooses a person unmarks it first (core/loop.js, on the controls' start). */
const atFit = () => fitZoom > 0 && zoomNear(fitZoom) && controls.target.distanceToSquared(fitTarget) < NEAR * NEAR;

/* The automatic camera: upstream's ui/camera-bar.js lines 13 to 19, unchanged but for `endPan`. A permission asked glides
   the camera to the person for seven seconds, unless it is off, someone is walking, taking a photo or looking at a card, or
   the camera was moved in the last thirty. */
let panBack = null;
let panTimer = 0;
/** PASEO: the glide began on the fitted view. */
let panHome = false;
export const autoCam = () => state.camAuto && !fp.on && !state.photo && !state.selectedId && performance.now() - state.lastUserCam > 30000;
export function panTo(w) {
  if (!panBack) { panBack = focusTarget.clone(); panHome = home || atFit(); }
  focusTarget.set(w.pos.x, 0.9, w.pos.y);
  clearTimeout(panTimer); panTimer = setTimeout(() => { if (panBack && !state.selectedId) focusTarget.copy(panBack); panBack = null; }, 7000);
}
/** PASEO: upstream lets a glide's return undo a view the user chose meanwhile; here anything that takes the camera ends the glide. */
function endPan() { panBack = null; clearTimeout(panTimer); }

/**
 * PASEO: the camera's place, kept while code takes it (a person chosen, a place's card) and gone back to after. A glide
 * to a request under way has not moved it: where the glide began is the place, or choosing the person it looks at would
 * leave the camera at their desk for good. `home` is whether the place is the fitted view.
 */
export function cameraPlace() {
  return { target: panBack ?? focusTarget.clone(), zoom: state.zoomGoal ?? camera.zoom, home: panBack ? panHome : home || atFit() };
}
/** PASEO: the camera is still where a card sent it (`place.to`), flying there or arrived, at the zoom it had: no hand has moved it. */
export function cameraStill(place) {
  return focusTarget.distanceToSquared(place.to) < NEAR * NEAR && zoomNear(place.zoom);
}
/** PASEO: flies back to a kept place. The fitted view is fitted afresh (the frame may have changed shape meanwhile) and marked again. */
export function returnTo(place) {
  if (!place) return;
  if (!place.home) { focusTarget.copy(place.target); state.zoomGoal = place.zoom; return; }
  const fit = fitOf(); if (!fit) return;
  fitTarget.copy(controls.target).add(fit.move); fitZoom = fit.zoom;
  focusTarget.copy(fitTarget); state.zoomGoal = fit.zoom;
  setView('home');
}

/**
 * Upstream's views by floor plan, each a place to look at and a factor of the fitted zoom (upstream's
 * ui/camera-bar.js keeps the same places per plan). Overview is Paseo's own and is fitted, so it is not
 * in the tables.
 */
const VIEWS = {
  pro: { desks: { t: [2.3, 0.6, 3.6], z: 1.9 }, meeting: { t: [-1.2, 0.6, -5.4], z: 2.0 }, server: { t: [-5.6, 1.0, -0.6], z: 2.4 } },
  hq: { desks: { t: [3, 0.6, 18.2], z: 1.6 }, meeting: { t: [-1.2, 0.6, -5.4], z: 2.8 }, server: { t: [-5.6, 1.0, -0.6], z: 3.3 } },
  cozy: { desks: { t: [0, 0.6, 0.4], z: 1.75 }, meeting: { t: [5.2, 0.6, 2.4], z: 2.3 }, server: { t: [5.4, 1.0, -4.4], z: 2.2 } },
};

/**
 * The toolbar's, the walk's overlay's and the photo bar's markup, as upstream's CameraToolbar.tsx,
 * FirstPersonHud.tsx and PhotoBar.tsx draw them.
 */
const barMarkup = () => {
  const label = (key) => t(key).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return `
    <div class="toolbar" role="toolbar" aria-label="${label('ui.cameraToolbar.label')}">
      <div class="tb-seg">
        <button type="button" class="seg-btn" data-view="home" aria-label="${label('ui.cameraToolbar.home')}" title="${label('ui.cameraToolbar.home')}" aria-pressed="true"><span data-icon="home"></span><span>${label('ui.cameraToolbar.home')}</span></button>
        <button type="button" class="seg-btn" data-view="desks" aria-label="${label('ui.cameraToolbar.desks')}" title="${label('ui.cameraToolbar.desks')}" aria-pressed="false"><span data-icon="monitor"></span><span>${label('ui.cameraToolbar.desks')}</span></button>
        <button type="button" class="seg-btn" data-view="meeting" aria-label="${label('ui.cameraToolbar.meeting')}" title="${label('ui.cameraToolbar.meeting')}" aria-pressed="false"><span data-icon="users"></span><span>${label('ui.cameraToolbar.meeting')}</span></button>
        <button type="button" class="seg-btn" data-view="server" aria-label="${label('ui.cameraToolbar.server')}" title="${label('ui.cameraToolbar.server')}" aria-pressed="false"><span data-icon="server"></span><span>${label('ui.cameraToolbar.server')}</span></button>
      </div>
      <div class="tb-zoom"><button type="button" id="zoom-out" aria-label="${label('ui.cameraToolbar.zoomOut')}" title="${label('ui.cameraToolbar.zoomOut')}"><span data-icon="minus"></span></button><span id="zoom-val">100%</span><button type="button" id="zoom-in" aria-label="${label('ui.cameraToolbar.zoomIn')}" title="${label('ui.cameraToolbar.zoomIn')}"><span data-icon="plus"></span></button></div>
      <div class="tb-tools">
        <button type="button" class="tb-full" id="btn-full" aria-label="${label('ui.cameraToolbar.fullscreen')}" title="${label('ui.cameraToolbar.fullscreen')}"><span data-icon="maximize"></span></button>
        <button type="button" class="tb-full" id="btn-photo" aria-label="${label('ui.photo.label')}" title="${label('ui.photo.label')}"><span data-icon="camera"></span></button>
        <button type="button" class="tb-full" id="btn-sound" aria-pressed="false" aria-label="${label('ui.topBar.toggles.sound')}" title="${label('ui.topBar.toggles.sound')}"><span id="sound-ico"></span></button>
        <button type="button" class="tb-full" id="btn-workspace" hidden><svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/></svg></button>
      </div>
      <button type="button" class="tb-fp" id="btn-fp" aria-pressed="false" aria-label="${label('ui.cameraToolbar.walkIn')}" title="${label('ui.cameraToolbar.walkIn')}"><span data-icon="walk"></span><span>${label('ui.cameraToolbar.walkIn')}</span></button>
    </div>
    <div class="fp-hud" id="fp-hud" hidden>
      <i class="fp-cross" aria-hidden="true"></i>
      <button type="button" class="fp-near" id="fp-near" hidden></button>
      <div class="fp-help"><b>${label('ui.firstPersonHud.title')}</b><span>${label('ui.firstPersonHud.keys')}</span></div>
      <button type="button" class="fp-exit" id="fp-exit"><span data-icon="x"></span><span>${label('ui.firstPersonHud.exit')}</span></button>
      <div class="fp-joy" id="fp-joy" aria-hidden="true"><i></i></div>
    </div>
    <div class="photo-bar" id="photo-bar" hidden role="toolbar" aria-label="${label('ui.photo.label')}">
      <p class="photo-hint">${label('ui.photo.hint')}</p>
      <div class="pb-row">
        <button type="button" class="pb-tgl" id="ph-names" aria-pressed="true">${label('ui.photo.names')}</button>
        <button type="button" class="pb-tgl" id="ph-mark" aria-pressed="true">${label('ui.photo.mark')}</button>
        <span class="pb-sep"></span>
        <div class="pb-seg" title="Light for the photo: Auto follows the app's theme, Day and Night hold for this photo only"><button type="button" data-ph-time="auto" aria-pressed="true">${label('ui.topBar.auto')}</button><button type="button" data-ph-time="day" aria-pressed="false">${label('ui.topBar.day')}</button><button type="button" data-ph-time="night" aria-pressed="false">${label('ui.topBar.night')}</button></div>
        <span class="pb-sep"></span>
        <div class="pb-seg" title="${label('ui.photo.sizeTitle')}"><button type="button" data-ph-size="screen" aria-pressed="false">${label('ui.photo.screen')}</button><button type="button" data-ph-size="fhd" aria-pressed="true">Full HD</button><button type="button" data-ph-size="4k" aria-pressed="false">4K</button></div>
        <span class="pb-clipset" id="ph-clipset" hidden><span class="pb-sep"></span><div class="pb-seg" title="${label('ui.clip.shapeTitle')}"><button type="button" data-clip-shape="square" aria-pressed="true">${label('ui.clip.square')}</button><button type="button" data-clip-shape="tall" aria-pressed="false">${label('ui.clip.tall')}</button></div><button type="button" class="pb-tgl pb-music" id="ph-music" aria-pressed="true" title="${label('ui.clip.musicTitle')}"><span data-icon="music"></span><span>${label('ui.clip.music')}</span></button><button type="button" class="pb-clip" id="ph-clip" title="${label('ui.clip.buttonTitle')}"><span data-icon="rec"></span><span>${label('ui.clip.button')}</span></button></span>
        <button type="button" class="pb-shoot" id="ph-shoot"><span data-icon="camera"></span><span>${label('ui.photo.shoot')}</span></button>
        <button type="button" class="pb-exit" id="ph-exit" aria-label="${label('ui.photo.exit')}" title="${label('ui.photo.exit')}"><span data-icon="x"></span></button>
      </div>
    </div>`;
};

/**
 * Upstream's styles/stage.css lines 9 to 26, its walk (lines 32 to 56, with the pool table's score,
 * and places.css's two `.is-fp` rules) and its photo bar, with its colours as literals: Paseo's ink
 * and muted are dark in the light theme, and would not read on these near-black panels. Only the
 * accent is the app's, where it stays legible on them.
 */
const STYLE = `
.toolbar { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; padding: 6px; color: #E8ECF4; background: rgba(15, 20, 28, .84); -webkit-backdrop-filter: blur(16px) saturate(1.3); backdrop-filter: blur(16px) saturate(1.3); border: 1px solid rgba(255, 255, 255, .13); border-radius: 15px; box-shadow: 0 12px 32px rgba(0, 0, 0, .42), inset 0 1px 0 rgba(255, 255, 255, .05); z-index: 2; max-width: calc(100% - 24px); }
.toolbar.tb-pinned { left: auto; transform: none; }
.tb-seg, .tb-zoom, .tb-tools { display: flex; align-items: center; gap: 2px; height: 40px; padding: 3px; box-sizing: border-box; border-radius: 11px; background: rgba(255, 255, 255, .045); }
.seg-btn { all: unset; position: relative; height: 34px; display: inline-flex; align-items: center; padding: 0 10px; border-radius: 8px; font-size: .8rem; font-weight: 600; color: #8D97AA; cursor: pointer; white-space: nowrap; transition: background .18s, color .18s, padding .22s ease; }
/* the name slides out on hover (or keyboard focus) and stays out on the view you are on; the bar is centred, so the
   button grows round where it was and stays under the pointer */
.seg-btn > span:last-child { display: inline-block; max-width: 0; margin-left: 0; overflow: hidden; opacity: 0; transition: max-width .24s ease, margin-left .24s ease, opacity .16s ease; }
.seg-btn:hover > span:last-child, .seg-btn:focus-visible > span:last-child, .seg-btn[aria-pressed="true"] > span:last-child { max-width: 9em; margin-left: 7px; opacity: 1; }
.seg-btn:hover, .seg-btn:focus-visible { padding: 0 13px 0 10px; background: rgba(255, 255, 255, .07); color: #E8ECF4; }
.seg-btn[aria-pressed="true"] { padding: 0 13px 0 10px; background: #263040; color: #E8ECF4; box-shadow: 0 1px 2px rgba(0, 0, 0, .35), inset 0 0 0 1px rgba(255, 255, 255, .08); }
.seg-btn[aria-pressed="true"] svg { color: var(--o-accent, #EF8A5F); }
.seg-btn:focus-visible { outline: 2px solid var(--o-accent, #EF8A5F); }
.tb-zoom button, .tb-full { all: unset; width: 34px; height: 34px; display: grid; place-items: center; border-radius: 8px; cursor: pointer; color: #8D97AA; transition: background .15s, color .15s; }
.tb-zoom button:hover, .tb-full:hover { background: rgba(255, 255, 255, .07); color: #E8ECF4; }
#btn-workspace[hidden] { display: none; }
#btn-workspace { color: var(--o-accent, #EF8A5F); }
@media (max-width: 440px) {
  .toolbar:has(#btn-workspace:not([hidden])) { flex-wrap: wrap; justify-content: center; width: max-content; }
}
.tb-full[aria-pressed="true"] { background: #263040; color: var(--o-accent, #EF8A5F); }
/* (the icon is dimmed, not the button: an opacity on it would dim its tooltip too) */
#sound-ico { pointer-events: none; }
.tb-full[aria-disabled="true"] { cursor: not-allowed; }
.tb-full[aria-disabled="true"] > span { opacity: .45; }
.tb-full[aria-disabled="true"]:hover { background: none; color: #8D97AA; }
.tb-zoom button:focus-visible, .tb-full:focus-visible { outline: 2px solid var(--o-accent, #EF8A5F); }
.tb-zoom button, .tb-full { position: relative; }
.tb-zoom button::after, .tb-full::after { content: attr(aria-label); position: absolute; left: 50%; bottom: calc(100% + 12px); transform: translate(-50%, 4px); padding: 5px 9px; border-radius: 7px; background: #0B1018; border: 1px solid rgba(255, 255, 255, .13); color: #E8ECF4; font: 600 .72rem/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; white-space: nowrap; pointer-events: none; opacity: 0; transition: opacity .15s, transform .15s; box-shadow: 0 6px 16px rgba(0, 0, 0, .4); }
.tb-zoom button:hover::after, .tb-full:hover::after, .tb-zoom button:focus-visible::after, .tb-full:focus-visible::after { opacity: 1; transform: translate(-50%, 0); transition-delay: .25s; }
@media (hover: none) { .tb-zoom button::after, .tb-full::after { display: none; } }
/* (upstream's ".tb-zoom span" also matched the icons' own wrappers inside the zoom buttons and pushed them off centre;
   the one span it was written for is the percent) */
#zoom-val { min-width: 42px; text-align: center; font-size: .76rem; font-weight: 600; font-variant-numeric: tabular-nums; }
/* Paseo's svg.ic carries no size (each label sets its own); the bar's icons are upstream's 16 px. */
.toolbar .ic, .photo-bar .ic, .fp-hud .ic { width: 16px; height: 16px; flex: none; }
/* (a narrow frame has no room for the last tool's name: at 390 px it ran past the right edge) */
@media (max-width: 520px) { .tb-zoom button::after, .tb-full::after { display: none; } }
/* PASEO: Exit and the help line start at --corner-clear (set in paseo-style.js), below the host's controls over the
   stage's top right corner. */
/* Walk in: the button at the bar's end, and the overlay while walking (upstream's touch line and its fade to the
   street are not taken; the joystick stays hidden) */
.tb-fp { all: unset; height: 40px; display: inline-flex; align-items: center; gap: 8px; padding: 0 16px 0 13px; box-sizing: border-box; border-radius: 11px; background: var(--o-accent, #EF8A5F); color: #2A1307; font-size: .8rem; font-weight: 700; cursor: pointer; white-space: nowrap; box-shadow: 0 4px 14px rgba(239, 138, 95, .26), inset 0 1px 0 rgba(255, 255, 255, .28); transition: background .15s; }
.tb-fp:hover { background: #F5A07A; }
.tb-fp:focus-visible { outline: 2px solid var(--o-accent, #EF8A5F); outline-offset: 2px; }
.tb-fp[aria-pressed="true"] { background: rgba(239, 138, 95, .13); color: #F5A07A; box-shadow: inset 0 0 0 1px rgba(239, 138, 95, .6); }
.is-fp .tb-seg, .is-fp .tb-zoom { opacity: .35; }
.fp-hud { position: absolute; inset: 0; z-index: 3; pointer-events: none; }
.fp-cross { position: absolute; left: 50%; top: 50%; width: 6px; height: 6px; margin: -3px 0 0 -3px; border-radius: 50%; background: rgba(255, 255, 255, .85); box-shadow: 0 0 0 2px rgba(0, 0, 0, .35); }
.fp-help { position: absolute; left: 50%; top: calc(var(--corner-clear) + 2px); transform: translateX(-50%); display: flex; gap: 10px; align-items: center; max-width: calc(100% - 140px); padding: 8px 14px; border-radius: 12px; background: rgba(17, 23, 32, .8); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); border: 1px solid rgba(255, 255, 255, .13); font-size: .76rem; color: #8D97AA; }
.fp-help b { color: #F2B544; white-space: nowrap; }
/* (Paseo's incident banner is at the stage's top too, --corner-clear down and about 30 px tall: while it shows, the
   help line goes under it; at 520 px and narrower it is under it already) */
@media (min-width: 521px) { #stage-wrap:has(> #incident:not([hidden])) .fp-help { top: calc(var(--corner-clear) + 40px); } }
.fp-exit { all: unset; pointer-events: auto; position: absolute; right: 14px; top: var(--corner-clear); height: 36px; display: inline-flex; align-items: center; gap: 6px; padding: 0 12px; border-radius: 10px; background: rgba(17, 23, 32, .86); border: 1px solid rgba(255, 255, 255, .13); color: #E8ECF4; font-size: .78rem; font-weight: 700; cursor: pointer; }
.fp-exit:hover { background: #1E2734; }
.fp-near { all: unset; pointer-events: auto; position: absolute; left: 50%; top: calc(50% + 34px); transform: translateX(-50%); padding: 8px 14px; border-radius: 999px; background: rgba(17, 23, 32, .9); border: 1px solid #3DDC84; color: #E8ECF4; font-size: .8rem; font-weight: 600; cursor: pointer; white-space: nowrap; max-width: 80%; overflow: hidden; text-overflow: ellipsis; }
.is-gaming .fp-near, .is-gaming .fp-cross, .is-gaming .fp-help { display: none !important; }   /* (on the sofa with a controller: the TV is the view) */
/* first person at the pool table (people/billiards.js): the score, whose shot it is, the power while Space is held, the keys */
.bil-hud { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 6; display: grid; justify-items: center; gap: 6px; min-width: 260px; padding: 10px 16px; border-radius: 14px; background: rgba(10, 14, 22, .8); color: #FFFFFF; font-size: .8rem; pointer-events: none; }
.bil-hud .bil-score { font-size: .95rem; font-variant-numeric: tabular-nums; }
.bil-hud .bil-turn { color: #FFD27A; font-weight: 600; }
.bil-power { display: block; width: 220px; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, .18); overflow: hidden; }
.bil-power > i { display: block; width: 0; height: 100%; background: linear-gradient(90deg, #4ADE80, #FACC15, #EF4444); }
.bil-hud .bil-help { color: #C9D4E3; font-size: .7rem; }
.fp-near kbd { display: inline-grid; place-items: center; min-width: 20px; height: 20px; margin-right: 8px; border-radius: 6px; background: #3DDC84; color: #06210F; font: 800 .72rem/1 inherit; }
.fp-joy { display: none; pointer-events: auto; position: absolute; left: 22px; bottom: 96px; width: 116px; height: 116px; border-radius: 50%; background: rgba(17, 23, 32, .45); border: 1px solid rgba(255, 255, 255, .13); touch-action: none; }
.fp-joy i { position: absolute; left: 50%; top: 50%; width: 48px; height: 48px; margin: -24px 0 0 -24px; border-radius: 50%; background: var(--o-accent, #EF8A5F); opacity: .9; }
.is-fp .team-tag { display: none; }
.is-fp .zone { display: none; }
/* (upstream's 720 px rule for Walk in and the views: with Walk in's name, or a view's sliding out on hover or focus, the bar
   ran past the right edge at 530 px) */
@media (max-width: 720px) { .tb-fp span:last-child, .seg-btn > span:last-child { display: none !important; } .tb-fp { padding: 0 11px; } .seg-btn, .seg-btn:hover, .seg-btn[aria-pressed="true"] { padding: 0 10px; } }
/* (with it, at 390 px with a mouse Walk in still ran 30 px past the right edge: the buttons and the groups sit closer.
   At 390 px the bar's content may be 366 px: views 4 x 28 + 3 x 2 + 6 = 124, zoom 108, tools 90, Walk in 38, 3 gaps of 2) */
@media (max-width: 520px) { .toolbar { gap: 2px; } .seg-btn, .seg-btn:hover, .seg-btn:focus-visible, .seg-btn[aria-pressed="true"] { padding: 0 6px; transition-property: background, color; } .tb-tools { gap: 0; } .tb-zoom button, .tb-full { width: 28px; } .fp-help { top: calc(var(--corner-clear) + 44px); max-width: calc(100% - 24px); } }
body.is-photo .toolbar { display: none; }
/* Photo mode: the office alone, with one bar to frame and take the picture */
body.is-photo #stage-wrap > :not(#stage):not(#photo-bar):not(.clip-cover) { display: none !important; }
/* people's names only: no bubbles, chips, warnings or the cat's meow */
body.is-photo .labels > :not(.tag), body.is-photo .labels > .tag--lost, body.is-photo .labels > .cat-say, body.is-photo .labels > .tag--me { display: none !important; }
body.is-photo.photo-nonames .labels { display: none !important; }
.photo-bar { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 6; display: grid; gap: 8px; justify-items: center; width: max-content; max-width: calc(100% - 24px); }
.photo-hint { margin: 0; font-size: .74rem; color: #EEF1F7; background: rgba(14, 19, 27, .6); padding: 4px 10px; border-radius: 999px; text-align: center; }
.pb-row { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; background: rgba(14, 19, 27, .88); border: 1px solid rgba(255, 255, 255, .12); border-radius: 16px; padding: 8px; box-shadow: 0 14px 34px rgba(0, 0, 0, .45); backdrop-filter: blur(8px); }
.pb-sep { width: 1px; height: 26px; background: rgba(255, 255, 255, .12); }
.pb-tgl, .pb-seg button, .pb-exit { font: 600 .78rem/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #C9D1E0; background: transparent; border: 1px solid rgba(255, 255, 255, .14); border-radius: 10px; padding: 8px 11px; cursor: pointer; }
.pb-tgl[aria-pressed="true"], .pb-seg button[aria-pressed="true"] { color: #fff; background: rgba(232, 134, 95, .2); border-color: rgba(232, 134, 95, .7); }
.pb-seg { display: flex; gap: 4px; }
.pb-shoot { display: inline-flex; align-items: center; gap: 7px; font: 700 .84rem/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1A1206; background: #F2B33D; border: 0; border-radius: 11px; padding: 10px 16px; cursor: pointer; }
.pb-shoot:disabled { opacity: .6; cursor: progress; }
.pb-exit { display: inline-grid; place-items: center; padding: 7px; }
/* the clip (ui/timelapse.js): upstream's styles/photo.css, its variables as literals */
.pb-clipset { display: contents; }
.pb-clip { display: inline-flex; align-items: center; gap: 7px; font: 700 .84rem/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #F6EFE4; background: rgba(255, 255, 255, .08); border: 1px solid rgba(232, 134, 95, .7); border-radius: 11px; padding: 9px 14px; cursor: pointer; }
.pb-clip .ic { color: #FF6B5E; }
.pb-music { display: inline-flex; align-items: center; gap: 6px; }
.pb-music .ic { width: 14px; height: 14px; }
.pb-music:disabled { opacity: .45; cursor: not-allowed; }
/* the clip being made: a dark cover over the office with the picture as it is recorded, above the bar */
.clip-cover { position: absolute; inset: 0; z-index: 8; display: grid; place-content: center; justify-items: center; gap: 12px; background: rgba(8, 11, 17, .92); }
.clip-view { width: min(72vh, 82vw); height: min(72vh, 82vw); border-radius: 14px; box-shadow: 0 18px 48px rgba(0, 0, 0, .5); }
.clip-prog { width: min(72vh, 82vw); height: 5px; border-radius: 3px; background: rgba(255, 255, 255, .12); overflow: hidden; }
.clip-cover--tall .clip-view { height: min(72vh, 146vw); width: calc(min(72vh, 146vw) * 9 / 16); }
.clip-cover--tall .clip-prog { width: calc(min(72vh, 146vw) * 9 / 16); }
.clip-prog i { display: block; height: 100%; width: 0; background: #F2B33D; }
.clip-label { font: 600 .82rem/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #EEF1F7; }
.clip-stop { font: 700 .8rem/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #EEF1F7; background: rgba(255, 255, 255, .08); border: 1px solid rgba(255, 255, 255, .2); border-radius: 10px; padding: 8px 16px; cursor: pointer; }
.pb-tgl:focus-visible, .pb-seg button:focus-visible, .pb-shoot:focus-visible, .pb-clip:focus-visible, .clip-stop:focus-visible, .pb-exit:focus-visible { outline: 2px solid #F2B33D; outline-offset: 2px; }
@media (max-width: 720px) { .photo-hint { display: none; } .pb-sep { display: none; } }
`;

/** Marks the view the camera is on; `null` when it left it (a drag, a zoom, a person, a place's card). */
export function setView(view) {
  endPan();
  home = view === 'home';
  for (const b of document.querySelectorAll('.seg-btn')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
}

const corner = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), ahead = new THREE.Vector3();

/** Where the fitted view is from here: the move along the floor that centres the floor's box, and the zoom at which it is as large as fits (see COVER). Null while the frame has no size. */
function fitOf() {
  const b = floorBounds();
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const x of [b.x0 - PLINTH, b.x1 + PLINTH]) for (const y of [FOOT, WALL]) for (const z of [b.z0 - PLINTH, b.z1 + PLINTH]) {
    corner.set(x, y, z).project(camera);
    x0 = Math.min(x0, corner.x); x1 = Math.max(x1, corner.x); y0 = Math.min(y0, corner.y); y1 = Math.max(y1, corner.y);
  }
  if (!Number.isFinite(x1 - x0) || x1 <= x0 || y1 <= y0) return null;
  // the box's centre, from screen units to a move along the floor: sideways, and towards or away from the camera
  camera.matrixWorld.extractBasis(right, up, ahead);
  const halfW = (camera.right - camera.left) / 2 / camera.zoom, halfH = (camera.top - camera.bottom) / 2 / camera.zoom;
  ahead.set(up.x, 0, up.z).normalize();
  const move = right.multiplyScalar(((x0 + x1) / 2) * halfW).addScaledVector(ahead, (((y0 + y1) / 2) * halfH) / (ahead.dot(up) || 1));
  return { move, zoom: THREE.MathUtils.clamp(camera.zoom * Math.min(2 / (y1 - y0), (2 / (x1 - x0)) * COVER) * FILL, controls.minZoom, controls.maxZoom) };
}

/** Looks at the floor: its box, seen from the camera's side, centred and as large as fits (see COVER). */
export function fitFloor() {
  endPan();
  const fit = fitOf(); if (!fit) return;
  controls.target.add(fit.move); camera.position.add(fit.move);
  camera.zoom = fit.zoom;
  camera.updateProjectionMatrix(); controls.update();
  focusTarget.copy(controls.target); state.zoomGoal = null;
  fitTarget.copy(controls.target); fitZoom = camera.zoom;
  home = true;
}

/** Flies to a view: Overview is the fitted floor, the others are upstream's places at a factor of its zoom. */
export function goView(view) {
  if (view === 'home') { fitFloor(); setView('home'); return; }
  const V = (VIEWS[host.plan] || VIEWS.pro)[view];
  if (!V || !focusTarget) return;
  focusTarget.set(...V.t);
  state.zoomGoal = THREE.MathUtils.clamp(V.z * fitZoom, controls.minZoom, controls.maxZoom);
  setView(view);
}

/** Builds the bar's, the walk's overlay's and the photo bar's markup and styles, before the modules that fill and wire them. */
export function build() {
  const style = document.createElement('style');
  style.textContent = STYLE;
  const wrap = document.getElementById('stage-wrap');
  wrap.append(style);
  wrap.insertAdjacentHTML('beforeend', barMarkup());
}

const SVG = 'http://www.w3.org/2000/svg';
/** A speaker: with waves while sound is on, crossed out while it is off. Drawn here, since upstream's icon set has none. */
function speaker(on) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<polygon points="3 9 7 9 12 5 12 19 7 15 3 15"/>' + (on
    ? '<path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>'
    : '<line x1="16" y1="9" x2="22" y2="15"/><line x1="22" y1="9" x2="16" y2="15"/>');
  return svg;
}

/** Run by paseo-entry.js once the loop is set up. */
export function setup(onToggleFullscreen) {
  /* ---------- camera toolbar ---------- */
  fitFloor();
  // Upstream's switch for the automatic camera: on unless the device's storage says off.
  state.camAuto = true;
  try { state.camAuto = localStorage.getItem('office-autocam') !== 'off'; } catch { /* storage blocked */ }
  state.lastUserCam = -1e9;
  controls.addEventListener('start', () => { state.lastUserCam = performance.now(); endPan(); });
  // While the mouse is on the toolbar it is held by its right edge: a view's name sliding out (on hover) then grows it to
  // the left, and the zoom and the tools stay where the pointer expects them. Centred again once it has shrunk.
  const bar = document.querySelector('.toolbar'), wrap = bar.parentElement;
  let unpin = 0;
  bar.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(unpin);
    if (bar.classList.contains('tb-pinned')) return;
    bar.style.right = `${wrap.getBoundingClientRect().right - bar.getBoundingClientRect().right}px`; bar.classList.add('tb-pinned');
  });
  bar.addEventListener('pointerleave', () => { clearTimeout(unpin); unpin = setTimeout(() => { bar.classList.remove('tb-pinned'); bar.style.right = ''; }, 340); });
  document.querySelector('.tb-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]'); if (!b) return;
    if (fp.on) exitFp();
    if (state.selectedId) closeSession();
    goView(b.dataset.view);
  });
  $('zoom-in').addEventListener('click', () => {
    if (fp.on) { fpCam.fov = Math.max(40, fpCam.fov - 8); fpCam.updateProjectionMatrix(); return; }
    setView(null); state.zoomGoal = Math.min(controls.maxZoom, (state.zoomGoal ?? camera.zoom) * 1.2);
  });
  $('zoom-out').addEventListener('click', () => {
    if (fp.on) { fpCam.fov = Math.min(90, fpCam.fov + 8); fpCam.updateProjectionMatrix(); return; }
    setView(null); state.zoomGoal = Math.max(controls.minZoom, (state.zoomGoal ?? camera.zoom) / 1.2);
  });
  // The web host expands the whole office, including its Sessions and Activity sidebars.
  const full = $('btn-full');
  full.hidden = !onToggleFullscreen;
  if (onToggleFullscreen) full.addEventListener('click', onToggleFullscreen);
  // PASEO: the Sound button. The switch is the host's device setting (paseo-sound.js); a press asks for the opposite
  // of what the button showed when the press began. The press's own probe (it hears the pointerup or the key before
  // this click, and a key even before this button does) may change things first: it may find audio and turn sound on
  // by itself where it was asked for, or find none. So the press's meaning is taken at its start, from what the probe
  // met (`before`) where the probe has already run; the press waits for the probe, then asks for what it meant, and
  // says it cannot only if audio did not start. With no Web Audio it says so at once. The drawing takes no pointer
  // events (see the styles): it is replaced when the state changes, and a press that began on a node since removed
  // would make no click.
  const soundButton = $('btn-sound'), soundIcon = $('sound-ico');
  soundIcon.style.display = 'inline-grid';
  const showSound = () => {
    const label = available() ? t('ui.topBar.toggles.sound') : 'Sound is not available here';
    soundButton.setAttribute('aria-pressed', String(sound.on));
    soundButton.setAttribute('aria-disabled', String(!available()));
    soundButton.setAttribute('aria-label', label);
    soundButton.title = label;
    soundIcon.replaceChildren(speaker(sound.on));
  };
  const meant = (met) => { const was = met ?? { on: sound.on, can: available() }; return was.can ? !was.on : true; };
  let intent = null;
  const mark = (event) => { intent = meant(before(event)); };
  // (a press that ends off the button makes no click: its meaning must not wait for some later press)
  const unmark = () => setTimeout(() => { intent = null; });
  soundButton.addEventListener('pointerdown', (event) => {
    mark(event);
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, unmark, { capture: true, once: true });
  });
  soundButton.addEventListener('keydown', (event) => { if (!event.repeat && (event.key === ' ' || event.key === 'Enter')) mark(event); });
  soundButton.addEventListener('keyup', unmark);
  soundButton.addEventListener('blur', unmark);
  soundButton.addEventListener('click', () => {
    const want = intent ?? meant();
    intent = null;
    whenProbed(() => { if (available()) sound.request(want); else host.toast('This app does not let the office play sound.'); });
  });
  sound.subscribe(showSound);
  showSound();
  // (while walking, the percent is the field of view's zoom over the start's 70)
  setInterval(() => {
    // (the loop stops easing a zoom a hair off its goal, which reads 101% on a small frame: the fitted view is the fitted zoom)
    if (home && !fp.on && state.zoomGoal === null && camera.zoom !== fitZoom && Math.abs(camera.zoom - fitZoom) < 0.006) { camera.zoom = fitZoom; camera.updateProjectionMatrix(); }
    const v = `${Math.round((fp.on ? 70 / fpCam.fov : camera.zoom / (fitZoom || 1)) * 100)}%`, z = $('zoom-val'); if (z.textContent !== v) z.textContent = v;   // (written only when it changes: a write costs a style pass)
  }, 200);
  // (made after the renderer's own observer, so the frustum already has the frame's new shape)
  new ResizeObserver(() => { if (home && !state.selectedId) fitFloor(); }).observe(document.getElementById('stage'));
  // Walk in needs keys: shown for a fine pointer only (a phone could only look around). The first-visit tour (ui/tips.js)
  // says "click" and "WASD": it starts only where Walk in shows. Upstream calls that `state.isLocal`, "the user's own
  // machine"; here it is a pointer and keys.
  const fine = matchMedia('(pointer: fine)');
  const showWalk = () => { $('btn-fp').hidden = !fine.matches; state.isLocal = fine.matches; };
  showWalk(); fine.addEventListener('change', showWalk);
  // The clip needs a recorder, a canvas that can be captured, photo mode (a host that cannot keep a download has none) and
  // a pointer (a phone's browser would render 1080 px at four times the pace for fifteen seconds: memory and heat)
  const showClip = () => { $('ph-clipset').hidden = !(host.photo !== false && typeof MediaRecorder === 'function' && typeof HTMLCanvasElement.prototype.captureStream === 'function' && fine.matches); };
  showClip(); fine.addEventListener('change', showClip);
  // upstream leaves walk-in from ui/topbar.js, which is not taken: the place card goes first, as there
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !fp.on) return;
    const card = $('plc');
    if (card && !card.hidden) return;
    exitFp();
  });
}
