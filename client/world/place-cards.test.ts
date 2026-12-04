// @vitest-environment jsdom
// A place's card (interact/place-cards.js): when it fades away by itself and when it stays. Every
// module the card reads of the world is stood in with a plain object, as whiteboard.test.ts does:
// the test opens the library's card, which needs no person and no camera.
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({
  /** What the page's media queries answer; a query not named here does not match. */
  media: {} as Record<string, boolean>,
}));

vi.mock("../../vendor/my-office/src/office/core/state.js", () => ({
  state: { feed: [], stats: {}, selectedId: null, lastUserCam: 0 },
}));
vi.mock("../../vendor/my-office/src/office/core/env.js", () => ({
  $: (id: string) => document.getElementById(id),
  el(tag: string, cls?: string | null, text?: string) {
    const made = document.createElement(tag);
    if (cls) made.className = cls;
    if (text !== undefined) made.textContent = text;
    return made;
  },
  fmtAgo: () => "",
  hhmm: () => "",
  nowMs: () => 0,
  reduceMotion: false,
  short: (text: string) => text,
  // A phone's width: the card is a sheet and is not placed beside its room.
  small: { matches: true },
  stage: null,
}));
vi.mock("../../vendor/my-office/src/office/ui/event-text.js", () => ({
  lbl: () => "",
  verb: () => "",
}));
vi.mock("../../vendor/my-office/src/office/ui/icons.js", () => ({
  TYPE_ICON: {},
  icon: () => document.createElement("i"),
}));
vi.mock("../../vendor/my-office/src/office/scene/renderer.js", () => ({ camera: {}, fpCam: {} }));
vi.mock("../../vendor/my-office/src/office/world/entrance.js", () => ({ lift: {} }));
vi.mock("../../vendor/my-office/src/office/world/desks.js", () => ({ DESKS: [] }));
vi.mock("../../vendor/my-office/src/office/world/props/printer.js", () => ({ printPage() {} }));
vi.mock("../../vendor/my-office/src/office/people/workers.js", () => ({
  colorOf: () => "#000",
  dn: () => "",
  dnOf: () => "",
  sessions: new Map(),
  workers: new Map(),
}));
vi.mock("../../vendor/my-office/src/office/people/director.js", () => ({ director: null }));
vi.mock("../../vendor/my-office/src/office/life/trophies.js", () => ({
  TIER_METAL: {},
  trophyData: null,
}));
vi.mock("../../vendor/my-office/src/office/world/room-update.js", () => ({ launchRocket() {} }));
vi.mock("../../vendor/my-office/src/office/world/props/aquarium.js", () => ({ AQ: {} }));
vi.mock("../../vendor/my-office/src/office/world/props/arcade.js", () => ({ ARC: {} }));
vi.mock("../../vendor/my-office/src/office/world/props/cat.js", () => ({ SOFA: {} }));
vi.mock("../../vendor/my-office/src/office/world/furniture/rocket.js", () => ({ ROCKET_HOME: {} }));
vi.mock("../../vendor/my-office/src/office/paseo-leisure.js", () => ({
  availableInLounge: () => false,
  requestCoffee() {},
  requestLoungeAction: () => "",
}));
vi.mock("../../vendor/my-office/src/office/ui/activity.js", () => ({
  cap: (text: string) => text,
  toast() {},
}));
vi.mock("../../vendor/my-office/src/office/ui/session-drawer.js", () => ({ openSession() {} }));
vi.mock("../../vendor/my-office/src/office/ui/camera-bar.js", () => ({
  cameraPlace: () => ({}),
  cameraStill: () => false,
  returnTo() {},
  setView() {},
}));
vi.mock("../../vendor/my-office/src/office/interact/props.js", () => ({
  catToSofa() {},
  feedFish() {},
}));
vi.mock("../../vendor/my-office/src/office/interact/place-chips.js", () => ({
  EDIT_T: [],
  // No position: the card does not take the camera.
  PLACES: { library: {}, window: {} },
  READ_T: [],
  WEB_T: [],
  _a: {},
}));
vi.mock("../../vendor/my-office/src/office/ui/whiteboard.js", () => ({ boardContent: () => null }));
vi.mock("../../vendor/my-office/src/office/interact/first-person.js", () => ({
  fp: { on: false },
}));
vi.mock("../../vendor/my-office/src/office/audio/sfx.js", () => ({ sfx: { play() {} } }));
vi.mock("../../vendor/my-office/src/office/core/loop.js", () => ({
  focusTarget: { set() {}, clone: () => ({}) },
}));
vi.mock("../../vendor/my-office/src/i18n/index.js", () => ({
  t: (key: string) => key,
  num: String,
  locale: () => "en",
}));

const { closePlace, openPlace, setup } =
  // @ts-expect-error vendored JavaScript has no declarations
  await import("../../vendor/my-office/src/office/interact/place-cards.js");

/** The fade the card started, as the page's animation would be: what it was asked and its end. */
interface Fade {
  options: KeyframeAnimationOptions;
  cancel: ReturnType<typeof vi.fn>;
  onfinish: (() => void) | null;
}
let fades: Fade[];
let card: HTMLElement;

document.body.innerHTML = `
  <section id="plc" hidden>
    <span id="plc-ico"></span><h3 id="plc-title"></h3><p id="plc-sub"></p>
    <button type="button" id="plc-close"></button>
    <div id="plc-body"></div><footer id="plc-foot" hidden></footer>
  </section>`;
card = document.getElementById("plc") as HTMLElement;
// jsdom has no Web Animations: the card's fade is recorded, and a test ends it by hand.
card.animate = ((_frames: unknown, options: KeyframeAnimationOptions) => {
  const fade: Fade = { options, cancel: vi.fn(), onfinish: null };
  fades.push(fade);
  return fade;
}) as unknown as HTMLElement["animate"];
vi.stubGlobal("matchMedia", (query: string) => ({ matches: h.media[query] === true }));
setup();

/** A pointer coming onto the card or leaving it; jsdom has no PointerEvent. */
const pointer = (type: string) => card.dispatchEvent(new Event(type));

beforeEach(() => {
  fades = [];
  h.media = { "(hover: hover)": true, "(any-hover: hover)": true };
});

afterEach(() => {
  closePlace();
});

test("where the main pointer can hover, a card fades five seconds after it opens and closes", () => {
  openPlace("library");
  expect(card.hidden).toBe(false);
  expect(fades).toHaveLength(1);
  expect(fades[0]?.options).toMatchObject({ delay: 5000, duration: 3000 });

  // A pointer on the card keeps it; the fade starts again when the pointer leaves.
  pointer("pointerenter");
  expect(fades[0]?.cancel).toHaveBeenCalledTimes(1);
  pointer("pointerleave");
  expect(fades).toHaveLength(2);

  fades[1]?.onfinish?.();
  expect(card.hidden).toBe(true);
});

test("under a finger nothing can hover to keep a card, so it stays until it is closed", () => {
  h.media = {};
  openPlace("library");
  expect(card.hidden).toBe(false);
  expect(fades).toHaveLength(0);

  // A touch on the card and off it starts no fade either, nor does the same chip pressed again.
  pointer("pointerenter");
  pointer("pointerleave");
  pointer("pointercancel");
  openPlace("library");
  expect(fades).toHaveLength(0);
  expect(card.hidden).toBe(false);

  // Another place's card takes its place, and Close closes it.
  openPlace("window");
  expect(card.dataset.place).toBe("window");
  expect(fades).toHaveLength(0);
  document.getElementById("plc-close")?.click();
  expect(card.hidden).toBe(true);
});

test("a tablet with a mouse beside it is a finger's screen: its card stays", () => {
  h.media = { "(any-hover: hover)": true };
  openPlace("library");
  expect(fades).toHaveLength(0);
});
