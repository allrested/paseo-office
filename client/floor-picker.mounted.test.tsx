/**
 * @vitest-environment jsdom
 */
// The floor picker, its note and the page of every host, mounted in each of the office's languages:
// every word the office writes there is in the chosen language, and a host's or agent's own name
// is left as it is. The floors' readings are stand-ins.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { OfficeAgent, OfficeSnapshot } from "../shared/contracts.js";
import { AllHostsList } from "./all-hosts.js";
import { FloorPicker } from "./floor-picker.js";
import type { Floor } from "./floors.js";
import { useOfficeStyles } from "./styles.js";
import { UiLanguage } from "./ui-language.js";
import type { FloorChoice } from "./use-floor.js";

let choice = "id";
vi.mock("@getpaseo/plugin/client", () => ({
  useSettings: () => ({ status: "ready", values: { choice } }),
}));
vi.mock("./app-locale.js", () => ({ useAppLocale: () => "en" }));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { TextInput } = await import("react-native");
  return { TextInput, Icon: () => null };
});
const agent = (id: string, title: string, status: string): OfficeAgent =>
  ({ id, title, status, provider: "mock", cwd: "/w", permissions: [] }) as unknown as OfficeAgent;
const OTHER: OfficeSnapshot = {
  agents: [agent("b1", "Deploy bot", "running")],
} as unknown as OfficeSnapshot;
vi.mock("./use-floor.js", () => ({
  useFloorsWaiting: () => new Map([["box", 2]]),
  useFloorOfficesKnown: () => new Map([["box", { state: OTHER, status: "live" }]]),
}));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const HOME: Floor = { id: "desk", label: "desk", number: 1, home: true, online: true };
const BOX: Floor = { id: "box", label: "build-box", number: 2, home: false, online: true };
const GONE: Floor = { id: "gone", label: "old-mac", number: 3, home: false, online: false };
const FLOORS = [HOME, BOX, GONE];
const HOME_STATE = { agents: [] } as unknown as OfficeSnapshot;

function Picker({ touch }: { touch: boolean }) {
  const floorChoice: FloorChoice = {
    floors: FLOORS,
    floor: BOX,
    choose: () => undefined,
    overview: false,
    showOverview: () => undefined,
  };
  return createElement(
    UiLanguage,
    null,
    createElement(FloorPicker, { choice: floorChoice, homeWaiting: 0, touch, theme: THEME }),
  );
}

function Everyone() {
  const styles = useOfficeStyles(THEME, false, false);
  return createElement(
    UiLanguage,
    null,
    createElement(AllHostsList, {
      floors: FLOORS,
      home: HOME_STATE,
      touch: false,
      theme: THEME,
      styles,
      onOpen: () => undefined,
    }),
  );
}

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  choice = "id";
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const labels = () =>
  [...container.querySelectorAll("[aria-label]")].map((each) => each.getAttribute("aria-label"));
const text = () => container.textContent ?? "";

const WORDS = {
  id: {
    all: "Semua",
    allHosts: "Semua host",
    floors: "Lantai",
    about: "Tentang lantai host lain",
    note: "Lantai host lain menampilkan agennya",
    floorWaiting: "Lantai 2 · build-box, 2 butuh Anda",
    floorOffline: "Lantai 3 · old-mac, luring",
    page: "Agen di setiap host",
    group: "Lantai 2 · build-box",
    groupNote: "1 agen",
    homeNote: "Tidak ada agen",
    row: "Deploy bot, Bekerja, Lantai 2 · build-box",
    offline: "Luring: 3 · old-mac",
  },
  vi: {
    all: "Tất cả",
    allHosts: "Tất cả host",
    floors: "Các tầng",
    about: "Về tầng của host khác",
    note: "Tầng của host khác hiển thị các agent của nó",
    floorWaiting: "Tầng 2 · build-box, 2 cần bạn",
    floorOffline: "Tầng 3 · old-mac, ngoại tuyến",
    page: "Agent trên mọi host",
    group: "Tầng 2 · build-box",
    groupNote: "1 agent",
    homeNote: "Không có agent",
    row: "Deploy bot, Đang làm, Tầng 2 · build-box",
    offline: "Ngoại tuyến: 3 · old-mac",
  },
  th: {
    all: "ทั้งหมด",
    allHosts: "ทุกโฮสต์",
    floors: "ชั้น",
    about: "เกี่ยวกับชั้นของโฮสต์อื่น",
    note: "ชั้นของโฮสต์อื่นแสดง agent ของโฮสต์นั้น",
    floorWaiting: "ชั้น 2 · build-box, 2 ต้องการคุณ",
    floorOffline: "ชั้น 3 · old-mac, ออฟไลน์",
    page: "agent บนทุกโฮสต์",
    group: "ชั้น 2 · build-box",
    groupNote: "1 agent",
    homeNote: "ไม่มี agent",
    row: "Deploy bot, ทำงาน, ชั้น 2 · build-box",
    offline: "ออฟไลน์: 3 · old-mac",
  },
} as const;

for (const language of ["id", "vi", "th"] as const) {
  const words = WORDS[language];

  test(`${language}: the floor picker and its note are in the chosen language`, async () => {
    choice = language;
    await act(async () => root.render(createElement(Picker, { touch: true })));
    expect(labels()).toEqual(
      expect.arrayContaining([
        words.floors,
        words.allHosts,
        words.floorWaiting,
        words.floorOffline,
        words.about,
      ]),
    );
    expect(text()).toContain(words.all);
    expect(text()).toContain(words.note);
    // A host's own name is not the office's to translate.
    expect(text()).toContain("build-box");
    // With a pointer the note is plain text, in the same language.
    await act(async () => root.render(createElement(Picker, { touch: false })));
    expect(text()).toContain(words.note);
  });

  test(`${language}: the page of every host is in the chosen language`, async () => {
    choice = language;
    await act(async () => root.render(createElement(Everyone)));
    expect(labels()).toEqual(expect.arrayContaining([words.page, words.row]));
    expect(text()).toContain(words.group);
    expect(text()).toContain(words.groupNote);
    expect(text()).toContain(words.homeNote);
    expect(text()).toContain(words.offline);
  });
}

test("in English nothing changes", async () => {
  choice = "en";
  await act(async () => root.render(createElement(Picker, { touch: true })));
  expect(labels()).toEqual(
    expect.arrayContaining(["Floors", "All hosts", "Floor 2 · build-box, 2 need you"]),
  );
  await act(async () => root.render(createElement(Everyone)));
  expect(text()).toContain("Offline: 3 · old-mac");
  expect(labels()).toContain("Deploy bot, Working, Floor 2 · build-box");
});

test("a host or an agent named like one of the office's words keeps its name", async () => {
  choice = "id";
  const named: Floor = { ...BOX, label: "All" };
  function Named() {
    const floorChoice: FloorChoice = {
      floors: [HOME, named],
      floor: HOME,
      choose: () => undefined,
      overview: false,
      showOverview: () => undefined,
    };
    return createElement(
      UiLanguage,
      null,
      createElement(FloorPicker, {
        choice: floorChoice,
        homeWaiting: 0,
        touch: true,
        theme: THEME,
      }),
    );
  }
  await act(async () => root.render(createElement(Named)));
  // The All button says "Semua"; the host named "All" still reads "All".
  const words = [...container.querySelectorAll("div")]
    .filter((each) => each.childElementCount === 0)
    .map((each) => each.textContent);
  expect(words).toContain("Semua");
  expect(words).toContain("All");
});
