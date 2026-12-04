import { describe, expect, test } from "vitest";
import { createSettingsKeeper, type SettingsKept, type SettingsReading } from "./settings-kept.js";

const T0 = Date.UTC(2026, 10, 27, 1, 0);
const DEFAULTS = { folder: "", zone: "", days: [1, 2, 3, 4, 5], tools: true, hidden: [] };
const SET_UP = {
  folder: "/notes",
  zone: "Asia/Jakarta",
  days: [1, 2, 3, 4],
  tools: false,
  hidden: [],
};
const WIPED = { ...DEFAULTS, hidden: ["copilot"] };

function ready(values: Record<string, unknown>, revision = "r"): SettingsReading {
  return { status: "ready", values, revision };
}

function setup(options: { stored?: SettingsKept | null; failSave?: boolean } = {}) {
  let stored = options.stored ?? null;
  const saves: SettingsKept[] = [];
  const logs: string[] = [];
  let now = T0;
  const keeper = createSettingsKeeper({
    file: {
      load: async () => stored,
      save: async (data) => {
        if (options.failSave) throw new Error("disk full");
        stored = data;
        saves.push(data);
      },
    },
    defaults: DEFAULTS,
    version: 18,
    parse: (values) => ({ ok: true, values }),
    now: () => now,
    log: (message) => logs.push(message),
  });
  return {
    keeper,
    saves,
    logs,
    later(ms: number) {
      now += ms;
    },
  };
}

describe("the settings keeper", () => {
  test("keeps the first settings that hold something", async () => {
    const { keeper, saves } = setup();
    await keeper.follow(ready(SET_UP));
    expect(saves).toEqual([{ keptAt: T0, version: 18, values: SET_UP }]);
    expect(await keeper.offer()).toBeNull();
  });

  test("keeps nothing of settings that are all defaults", async () => {
    const { keeper, saves } = setup();
    await keeper.follow(ready(DEFAULTS, "missing"));
    expect(saves).toEqual([]);
    expect(await keeper.offer()).toBeNull();
  });

  test("moves the copy on with an edit", async () => {
    const { keeper, saves, later } = setup();
    await keeper.follow(ready(SET_UP));
    later(60_000);
    await keeper.follow(ready({ ...SET_UP, folder: "/other" }));
    expect(saves.at(-1)).toEqual({
      keptAt: T0 + 60_000,
      version: 18,
      values: { ...SET_UP, folder: "/other" },
    });
  });

  test("leaves the copy and its time alone when the settings are as they were kept", async () => {
    const { keeper, saves, later } = setup({
      stored: { keptAt: T0, version: 18, values: SET_UP },
    });
    later(86_400_000);
    await keeper.follow(ready(SET_UP));
    expect(saves).toEqual([]);
  });

  test("a wipe leaves the copy alone and opens the offer", async () => {
    const { keeper, saves, later } = setup();
    await keeper.follow(ready(SET_UP));
    later(3_600_000);
    await keeper.follow(ready(WIPED));
    expect(saves).toHaveLength(1);
    expect(await keeper.offer()).toEqual({ keptAt: T0, lost: 4, unreadable: false });
  });

  test("a save made while the offer is open leaves the copy alone", async () => {
    const { keeper, saves } = setup();
    await keeper.follow(ready(SET_UP));
    await keeper.follow(ready(WIPED));
    await keeper.follow(ready({ ...WIPED, zone: "UTC" }));
    expect(saves).toHaveLength(1);
    expect(await keeper.offer()).toEqual({ keptAt: T0, lost: 3, unreadable: false });
  });

  test("a copy of an earlier run is read from its file", async () => {
    const { keeper } = setup({
      stored: { keptAt: T0, version: 17, values: { ...DEFAULTS, folder: "/notes" } },
    });
    // The plugin was removed and installed again: the stored document is gone.
    await keeper.follow(ready(DEFAULTS, "missing"));
    expect(await keeper.offer()).toEqual({ keptAt: T0, lost: 1, unreadable: false });
  });

  test("restore gives the settings as they are with the lost ones back", async () => {
    const { keeper } = setup();
    await keeper.follow(ready(SET_UP));
    await keeper.follow(ready(WIPED));
    expect(await keeper.restore()).toEqual({
      values: { ...SET_UP, hidden: ["copilot"] },
      dropped: [],
      revision: "r",
      unreadable: false,
    });
  });

  test("restore names the reading its settings are to be saved over", async () => {
    const { keeper } = setup();
    await keeper.follow(ready(SET_UP, "r1"));
    await keeper.follow(ready(WIPED, "r2"));
    expect((await keeper.restore())?.revision).toBe("r2");
  });

  test("restore is null while nothing is offered", async () => {
    const { keeper } = setup();
    await keeper.follow(ready(SET_UP));
    expect(await keeper.restore()).toBeNull();
  });

  test("following the restored settings closes the offer and keeps them", async () => {
    const { keeper, saves, later } = setup();
    await keeper.follow(ready(SET_UP));
    await keeper.follow(ready(WIPED));
    later(120_000);
    const restored = { ...SET_UP, hidden: ["copilot"] };
    await keeper.follow(ready(restored));
    expect(await keeper.offer()).toBeNull();
    expect(saves.at(-1)).toEqual({ keptAt: T0 + 120_000, version: 18, values: restored });
  });

  test("dismiss keeps the settings as they are now and closes the offer", async () => {
    const { keeper, saves, later } = setup();
    await keeper.follow(ready(SET_UP));
    await keeper.follow(ready(WIPED));
    later(5_000);
    await keeper.dismiss();
    expect(await keeper.offer()).toBeNull();
    expect(saves.at(-1)).toEqual({ keptAt: T0 + 5_000, version: 18, values: WIPED });
  });

  test("settings that cannot be read open the offer and leave the copy alone", async () => {
    const { keeper, saves } = setup();
    await keeper.follow(ready(SET_UP));
    await keeper.follow({ status: "invalid", revision: "x", error: "not JSON" });
    expect(saves).toHaveLength(1);
    expect(await keeper.offer()).toEqual({ keptAt: T0, lost: 4, unreadable: true });
    // What comes back is the copy itself: nothing of the stored document can be read.
    expect(await keeper.restore()).toEqual({
      values: SET_UP,
      dropped: [],
      revision: "x",
      unreadable: true,
    });
  });

  test("an open offer stays while one kept setting is still gone", async () => {
    const { keeper, saves } = setup();
    await keeper.follow(ready(SET_UP));
    await keeper.follow(ready(WIPED));
    // Typed in again by hand, all but the folder: one lost setting opens no offer, but it does not close one.
    await keeper.follow(ready({ ...SET_UP, folder: "", hidden: ["copilot"] }));
    expect(saves).toHaveLength(1);
    expect(await keeper.offer()).toEqual({ keptAt: T0, lost: 1, unreadable: false });
  });

  test("settings reset because they could not be read are still offered, even one", async () => {
    const one = { ...DEFAULTS, folder: "/notes" };
    const { keeper, saves } = setup({ stored: { keptAt: T0, version: 18, values: one } });
    await keeper.follow({ status: "invalid", revision: "x", error: "saved by a newer version" });
    expect(await keeper.offer()).toEqual({ keptAt: T0, lost: 1, unreadable: true });
    // Paseo saves over such a document only once it is reset: the defaults, under a new revision.
    await keeper.follow(ready(DEFAULTS, "r2"));
    expect(saves).toEqual([]);
    expect(await keeper.offer()).toEqual({ keptAt: T0, lost: 1, unreadable: false });
    expect(await keeper.restore()).toEqual({
      values: one,
      dropped: [],
      revision: "r2",
      unreadable: false,
    });
  });

  test("dismiss does nothing for settings that cannot be read", async () => {
    const { keeper, saves } = setup();
    await keeper.follow(ready(SET_UP));
    await keeper.follow({ status: "invalid", revision: "x", error: "not JSON" });
    await keeper.dismiss();
    expect(saves).toHaveLength(1);
    expect(await keeper.offer()).toEqual({ keptAt: T0, lost: 4, unreadable: true });
  });

  test("a copy that cannot be saved is logged and the keeper goes on", async () => {
    const { keeper, logs } = setup({ failSave: true });
    await keeper.follow(ready(SET_UP));
    expect(logs).toEqual(["[office] the settings copy could not be saved: disk full"]);
    expect(await keeper.offer()).toBeNull();
  });

  test("an answer waits for a reading that is still being followed", async () => {
    const { keeper } = setup({ stored: { keptAt: T0, version: 18, values: SET_UP } });
    void keeper.follow(ready(WIPED));
    expect(await keeper.offer()).toEqual({ keptAt: T0, lost: 4, unreadable: false });
  });
});
