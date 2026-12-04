import { z } from "zod";
import {
  broughtBack,
  customised,
  looksWiped,
  lostSettings,
  type SettingsParse,
  type SettingValues,
} from "../shared/settings-kept.js";
import type { KeptOffer } from "../shared/contracts.js";
import { errorMessage } from "./errors.js";
import type { LifeFile } from "./life-store.js";

/** The host settings as they last were, kept in the office's own folder. */
export const SettingsKeptSchema = z.object({
  /** Epoch ms the copy was taken. */
  keptAt: z.number(),
  /** The settings version the values were saved under. */
  version: z.number().int().positive(),
  values: z.record(z.string(), z.unknown()),
});
export type SettingsKept = z.output<typeof SettingsKeptSchema>;

/** The host settings as the plugin's store reads them. */
export type SettingsReading =
  | { status: "ready"; values: SettingValues; revision: string }
  | { status: "invalid"; revision: string; error: string };

export interface SettingsKeeperPorts {
  file: LifeFile<SettingsKept>;
  defaults: SettingValues;
  /** The settings version of this build, written with the copy. */
  version: number;
  parse: SettingsParse<Record<string, unknown>>;
  now(): number;
  log(message: string): void;
}

/** The settings that bring the copy back, and the reading they are to be saved over. */
export interface KeptRestore {
  values: Record<string, unknown>;
  /** The copy's settings this version no longer accepts, left out. */
  dropped: string[];
  /** The revision of the reading the values were built on: the one a save of them goes against. */
  revision: string;
  /** That reading cannot be read, and Paseo saves over such a document only once it is reset. */
  unreadable: boolean;
}

export interface SettingsKeeper {
  /**
   * Follows a reading of the settings: the copy moves on with it, unless it reads as a wipe of
   * the copy, which opens the offer and leaves the copy as it is. An open offer stays open while
   * anything of the copy is still gone. Never rejects.
   */
  follow(reading: SettingsReading): Promise<void>;
  /** The offer, once every reading given so far was followed; null for none. */
  offer(): Promise<KeptOffer | null>;
  /** The settings to save to bring the copy back; null while nothing is offered. */
  restore(): Promise<KeptRestore | null>;
  /** Keeps the settings as they are now, which closes the offer. Settings that cannot be read are no settings to keep. */
  dismiss(): Promise<void>;
}

// Paseo's store says so for a host with no stored document (plugins/settings in the daemon).
const MISSING = "missing";

export function createSettingsKeeper(ports: SettingsKeeperPorts): SettingsKeeper {
  const { defaults } = ports;
  let kept: SettingsKept | null = null;
  let last: SettingsReading | null = null;
  let offered: KeptOffer | null = null;
  // One at a time, in order, after the copy was read: an answer never comes before a reading
  // that was given first.
  let queue: Promise<unknown> = ports.file.load().then(
    (stored) => {
      kept = stored;
      return undefined;
    },
    () => undefined,
  );
  function serial<T>(work: () => Promise<T> | T): Promise<T> {
    const run = queue.then(work);
    queue = run.catch(() => undefined);
    return run;
  }
  async function keep(values: SettingValues): Promise<void> {
    kept = { keptAt: ports.now(), version: ports.version, values: { ...values } };
    try {
      await ports.file.save(kept);
    } catch (error) {
      ports.log(`[office] the settings copy could not be saved: ${errorMessage(error)}`);
    }
  }
  async function followed(reading: SettingsReading): Promise<void> {
    last = reading;
    if (reading.status !== "ready") {
      const held = kept === null ? 0 : customised(kept.values, defaults).length;
      offered =
        kept === null || held === 0 ? null : { keptAt: kept.keptAt, lost: held, unreadable: true };
      return;
    }
    const lost = kept === null ? 0 : lostSettings(kept.values, reading.values, defaults).length;
    // One lost setting opens no offer, but it does not close one: a document reset because it
    // could not be read, or typed in again by hand, is still short of the copy.
    const wiped =
      offered === null
        ? kept !== null &&
          looksWiped(kept.values, reading.values, defaults, reading.revision === MISSING)
        : lost > 0;
    if (kept !== null && wiped) {
      offered = { keptAt: kept.keptAt, lost, unreadable: false };
      return;
    }
    offered = null;
    const unchanged =
      kept === null
        ? customised(reading.values, defaults).length === 0
        : JSON.stringify(kept.values) === JSON.stringify(reading.values);
    if (!unchanged) await keep(reading.values);
  }
  return {
    follow: (reading) => serial(() => followed(reading)),
    offer: () => serial(() => offered),
    restore: () =>
      serial(() => {
        if (kept === null || last === null || offered === null) return null;
        const now = last.status === "ready" ? last.values : defaults;
        const back = broughtBack(kept.values, now, defaults, ports.parse);
        if (back === null) return null;
        return { ...back, revision: last.revision, unreadable: last.status !== "ready" };
      }),
    dismiss: () =>
      serial(async () => {
        if (last?.status !== "ready") return;
        offered = null;
        await keep(last.values);
      }),
  };
}
