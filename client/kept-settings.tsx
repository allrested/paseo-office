import { useCallback, useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import {
  settingsKeptDismissRpc,
  settingsKeptRestoreRpc,
  type KeptOffer,
} from "../shared/contracts.js";
import { officeHostSettings } from "../shared/settings.js";
import { ActionButton } from "./action-button.js";
import { Text } from "./text.js";
import type { OfficeStyles } from "./styles.js";

/**
 * The day and time a copy was taken, as "27 Nov 2026, 08:14": written the same in every
 * language, in the device's zone unless one is given.
 */
export function keptWhen(at: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    ...(timeZone === undefined ? {} : { timeZone }),
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}

/** The offer's second line: when the copy was taken, and how much of it is gone. */
function offerLine(offer: KeptOffer): string {
  const kept = `The office kept the settings of ${keptWhen(offer.keptAt)}.`;
  if (offer.unreadable) return kept;
  return offer.lost === 1
    ? `${kept} 1 of them is back at its default here.`
    : `${kept} ${offer.lost} of them are back at their defaults here.`;
}

interface KeptSettings {
  /** The settings the last "Bring them back" left out: this version no longer accepts them. */
  dropped: readonly string[];
  /** Saves the settings with the lost ones back. Rejects with the reason. */
  restore(): Promise<void>;
  /** Has the host keep the settings as they are; the offer then goes from the office's state. */
  dismiss(): Promise<void>;
  /** The left-out settings were read. */
  seen(): void;
}

function useKeptSettings(): KeptSettings {
  const settings = useSettings(officeHostSettings);
  const askRestore = useRpc(settingsKeptRestoreRpc);
  const askDismiss = useRpc(settingsKeptDismissRpc);
  const [dropped, setDropped] = useState<readonly string[]>([]);
  const { save, reset } = settings;
  const unreadableHere = settings.status === "invalid";
  const restore = useCallback(async () => {
    const kept = async () => {
      const answer = await askRestore({});
      if (!answer.ok) throw new Error(answer.problem);
      return answer;
    };
    // The save's own reason stays with the settings form; here it is enough that it was refused.
    const refused = new Error("The host refused the settings");
    let answer = await kept();
    if (answer.unreadable) {
      // Paseo saves over a document it cannot read only once it is reset. Never where this
      // device still reads the settings: the reset would wipe a document that can be read.
      if (!unreadableHere || !(await reset())) throw refused;
      answer = await kept();
    }
    // Over the reading the host built them on, which after a reset is not the one shown here.
    const saved = await save(officeHostSettings.schema.parse(answer.values), answer.revision);
    if (!saved) throw refused;
    setDropped(answer.dropped);
  }, [askRestore, save, reset, unreadableHere]);
  const dismiss = useCallback(async () => {
    await askDismiss({});
  }, [askDismiss]);
  const seen = useCallback(() => setDropped([]), []);
  return { dropped, restore, dismiss, seen };
}

/**
 * The office's offer to bring back the host settings it kept, shown when the stored ones read
 * as wiped or cannot be read (server/settings-kept.ts). `offer` is the office state's, so an
 * answer on one device ends it on every one. Nothing while the host offers nothing, so
 * `slotStyle`, the padding of the place it is shown in, is drawn only around a banner.
 */
export function KeptSettingsBanner({
  offer,
  styles,
  slotStyle,
}: {
  offer: KeptOffer | null;
  styles: OfficeStyles;
  slotStyle?: StyleProp<ViewStyle>;
}) {
  const { dropped, restore, dismiss, seen } = useKeptSettings();
  if (offer === null && dropped.length === 0) return null;
  const banner =
    offer === null ? (
      <View style={styles.banner}>
        <Text accessibilityRole="alert" style={styles.muted}>
          {`The settings are back, except ${dropped.length} this version no longer accepts: ${dropped.join(", ")}.`}
        </Text>
        <View style={styles.actions}>
          <ActionButton label="Dismiss" pendingLabel="Dismiss" onPress={seen} styles={styles} />
        </View>
      </View>
    ) : (
      <View style={styles.banner}>
        <Text accessibilityRole="alert" style={styles.cardTitle}>
          {offer.unreadable ? "These settings cannot be read" : "These settings look reset"}
        </Text>
        <Text style={styles.muted}>{offerLine(offer)}</Text>
        <View style={styles.actions}>
          <ActionButton
            label="Bring them back"
            pendingLabel="Bringing them back..."
            primary
            onPress={restore}
            styles={styles}
          />
          {offer.unreadable ? null : (
            <ActionButton
              label="Keep these"
              pendingLabel="Keeping..."
              onPress={dismiss}
              styles={styles}
            />
          )}
        </View>
      </View>
    );
  return slotStyle === undefined ? banner : <View style={slotStyle}>{banner}</View>;
}
