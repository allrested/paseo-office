/**
 * @vitest-environment jsdom
 */
// The offer to bring kept settings back, mounted. The offer is the office state's, handed in; the
// settings hook and the calls are the host's, so stand-ins hold what the host would answer and
// record what was saved.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import type { SettingsState } from "@getpaseo/plugin/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { KeptOffer } from "../shared/contracts.js";
import { officeHostSettings } from "../shared/settings.js";
import { KeptSettingsBanner, keptWhen } from "./kept-settings.js";
import { useOfficeStyles } from "./styles.js";
import { translate } from "./ui-language.js";

type HostSettings = SettingsState<typeof officeHostSettings.schema>;
type HostValues = Extract<HostSettings, { status: "ready" }>["values"];

const DEFAULTS: HostValues = officeHostSettings.schema.parse({});
const KEPT_AT = Date.UTC(2026, 10, 27, 1, 14);

let offer: KeptOffer | null;
/** What the host answers to "Bring them back", in turn; the last one is given again. */
let restoreAnswers: unknown[];
let asked: string[];
let saved: { values: HostValues; revision: string }[];
let saveAnswer: boolean;
let resets: number;
let resetAnswer: boolean;
let revision: string;
let status: "ready" | "invalid";
/** Set to have the host's calls fail, as when it went away. */
let hostDown: boolean;

vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: (contract: { name: string }) => async () => {
    asked.push(contract.name);
    if (hostDown) throw new Error("The host went away");
    if (contract.name === "office.settings.kept.restore.request") {
      return restoreAnswers.length > 1 ? restoreAnswers.shift() : restoreAnswers[0];
    }
    return { ok: true };
  },
  useSettings: (): HostSettings => ({
    ...(status === "ready"
      ? { status, values: DEFAULTS, revision }
      : { status, error: "Unexpected token", revision }),
    saving: false,
    saveError: null,
    save: async (values: HostValues, against: string) => {
      saved.push({ values, revision: against });
      return saveAnswer;
    },
    reset: async () => {
      resets += 1;
      return resetAnswer;
    },
    reload: async () => undefined,
  }),
}));

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

function Harness() {
  const styles = useOfficeStyles(THEME, false, false);
  return <KeptSettingsBanner offer={offer} styles={styles} />;
}

/** The host's answer to "Bring them back": the folder is back, to be saved over that reading. */
function back(over: string, more: { dropped?: string[]; unreadable?: boolean } = {}) {
  return {
    ok: true,
    values: { ...DEFAULTS, notesFolder: "/notes" },
    dropped: more.dropped ?? [],
    revision: over,
    unreadable: more.unreadable ?? false,
  };
}

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  offer = { keptAt: KEPT_AT, lost: 12, unreadable: false };
  restoreAnswers = [back("host-r1")];
  asked = [];
  saved = [];
  saveAnswer = true;
  resets = 0;
  resetAnswer = true;
  revision = "r1";
  status = "ready";
  hostDown = false;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const mount = () => act(async () => root.render(<Harness />));

function button(words: string): HTMLElement {
  const all = [...container.querySelectorAll<HTMLElement>('[role="button"]')];
  const found = all.find((one) => (one.textContent ?? "").startsWith(words));
  if (found === undefined) throw new Error(`No button "${words}" in: ${container.textContent}`);
  return found;
}

const press = (words: string) =>
  act(async () => {
    button(words).click();
    // The call, the save and what follows them each take a turn.
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
  });

test("nothing shows while the host offers nothing", async () => {
  offer = null;
  await mount();
  expect(container.textContent).toBe("");
});

test("an offer says when the copy was taken and how many settings are gone", async () => {
  await mount();
  expect(container.textContent).toContain("These settings look reset");
  expect(container.textContent).toContain(
    `The office kept the settings of ${keptWhen(KEPT_AT)}. 12 of them are back at their defaults here.`,
  );
  expect(button("Bring them back")).toBeDefined();
  expect(button("Keep these")).toBeDefined();
});

test("one setting gone is said as one", async () => {
  offer = { keptAt: KEPT_AT, lost: 1, unreadable: false };
  await mount();
  expect(container.textContent).toContain("1 of them is back at its default here.");
});

test("Bring them back saves what the host gives over the reading the host names, and the offer goes", async () => {
  await mount();
  await press("Bring them back");
  expect(saved).toEqual([{ values: { ...DEFAULTS, notesFolder: "/notes" }, revision: "host-r1" }]);
  expect(resets).toBe(0);

  // The save is read: the settings have a new revision, and the host offers nothing now.
  offer = null;
  revision = "r2";
  await mount();
  expect(container.textContent).toBe("");
});

test("a save the host refuses is said under the button, and the offer stays", async () => {
  saveAnswer = false;
  await mount();
  await press("Bring them back");
  expect(container.textContent).toContain(
    "Unable to bring them back: The host refused the settings",
  );
  expect(container.textContent).toContain("These settings look reset");
  // Settings that can be read are never reset.
  expect(resets).toBe(0);
});

test("a copy the host cannot bring back says why", async () => {
  restoreAnswers = [{ ok: false, problem: "Nothing is kept to bring back" }];
  await mount();
  await press("Bring them back");
  expect(saved).toEqual([]);
  expect(container.textContent).toContain(
    "Unable to bring them back: Nothing is kept to bring back",
  );
});

test("Keep these has the host keep the settings as they are, and the offer goes with its state", async () => {
  await mount();
  await press("Keep these");
  expect(asked).toEqual(["office.settings.kept.dismiss.request"]);
  expect(saved).toEqual([]);
  // The host tells every open office: the state has no offer any more.
  offer = null;
  await mount();
  expect(container.textContent).toBe("");
});

test("a host that cannot keep them says so under the button", async () => {
  hostDown = true;
  await mount();
  await press("Keep these");
  expect(container.textContent).toContain("Unable to keep these: The host went away");
  expect(container.textContent).toContain("These settings look reset");
});

test("settings that cannot be read offer only to bring the copy back", async () => {
  status = "invalid";
  offer = { keptAt: KEPT_AT, lost: 12, unreadable: true };
  await mount();
  expect(container.textContent).toContain("These settings cannot be read");
  expect(container.textContent).toContain(`The office kept the settings of ${keptWhen(KEPT_AT)}.`);
  expect(container.textContent).not.toContain("back at their defaults");
  expect(container.textContent).not.toContain("Keep these");
});

test("settings that cannot be read are reset first, then the copy is saved over them", async () => {
  status = "invalid";
  offer = { keptAt: KEPT_AT, lost: 12, unreadable: true };
  // Paseo saves over such a document only once it is reset; the host then reads the defaults.
  restoreAnswers = [back("x", { unreadable: true }), back("r-reset")];
  await mount();
  await press("Bring them back");
  expect(resets).toBe(1);
  expect(saved).toEqual([{ values: { ...DEFAULTS, notesFolder: "/notes" }, revision: "r-reset" }]);
  expect(container.textContent).not.toContain("Unable to");
});

test("a reset the host refuses is said, and nothing is saved", async () => {
  status = "invalid";
  offer = { keptAt: KEPT_AT, lost: 12, unreadable: true };
  restoreAnswers = [back("x", { unreadable: true }), back("r-reset")];
  resetAnswer = false;
  await mount();
  await press("Bring them back");
  expect(saved).toEqual([]);
  expect(container.textContent).toContain(
    "Unable to bring them back: The host refused the settings",
  );
});

test("settings this device can read are not reset, whatever the host says of them", async () => {
  // An office left open over a change: its settings are of before the document broke.
  restoreAnswers = [back("x", { unreadable: true })];
  await mount();
  await press("Bring them back");
  expect(resets).toBe(0);
  expect(saved).toEqual([]);
  expect(container.textContent).toContain(
    "Unable to bring them back: The host refused the settings",
  );
});

test("settings this version no longer accepts are named once the rest is back", async () => {
  restoreAnswers = [back("host-r1", { dropped: ["telegramUsers", "notifyUrl"] })];
  await mount();
  await press("Bring them back");
  offer = null;
  revision = "r2";
  await mount();
  expect(container.textContent).toContain(
    "The settings are back, except 2 this version no longer accepts: telegramUsers, notifyUrl.",
  );
  await press("Dismiss");
  expect(container.textContent).toBe("");
});

/** Every text the banner draws, each as it is handed to the interface's language. */
function lines(): string[] {
  const leaves = [...container.querySelectorAll<HTMLElement>("*")].filter(
    (one) => one.children.length === 0,
  );
  return leaves.map((one) => one.textContent ?? "").filter((text) => text !== "");
}

test("every line the offer can show is in the interface's language", async () => {
  const seen = new Set<string>();
  const look = () => {
    for (const line of lines()) seen.add(line);
  };
  await mount();
  look();
  saveAnswer = false;
  await press("Bring them back");
  look();

  offer = { keptAt: KEPT_AT, lost: 1, unreadable: false };
  revision = "r2";
  await mount();
  look();

  offer = { keptAt: KEPT_AT, lost: 12, unreadable: true };
  revision = "r3";
  await mount();
  look();

  saveAnswer = true;
  restoreAnswers = [back("r3", { dropped: ["notifyUrl"] })];
  await press("Bring them back");
  offer = null;
  revision = "r4";
  await mount();
  look();

  const when = keptWhen(KEPT_AT);
  expect([...seen]).toEqual(
    expect.arrayContaining([
      "These settings look reset",
      `The office kept the settings of ${when}. 12 of them are back at their defaults here.`,
      `The office kept the settings of ${when}. 1 of them is back at its default here.`,
      "Bring them back",
      "Keep these",
      "Unable to bring them back: The host refused the settings",
      "These settings cannot be read",
      `The office kept the settings of ${when}.`,
      "The settings are back, except 1 this version no longer accepts: notifyUrl.",
      "Dismiss",
    ]),
  );
  for (const language of ["id", "vi", "th"] as const) {
    for (const line of seen) {
      expect(translate(language, line), `${language}: ${line}`).not.toBe(line);
    }
    const refused = translate(language, "Unable to bring them back: The host refused the settings");
    expect(refused, language).not.toContain("The host refused");
    expect(translate(language, "Bringing them back..."), language).not.toBe(
      "Bringing them back...",
    );
    expect(translate(language, "Nothing is kept to bring back"), language).not.toBe(
      "Nothing is kept to bring back",
    );
  }
});

test("the copy's day and time read the same in every language", () => {
  expect(keptWhen(KEPT_AT, "UTC")).toBe("27 Nov 2026, 01:14");
  expect(keptWhen(KEPT_AT, "Asia/Jakarta")).toBe("27 Nov 2026, 08:14");
});
