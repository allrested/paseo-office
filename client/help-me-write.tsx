import { useCallback } from "react";
import { View } from "react-native";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { helperStartRpc } from "../shared/contracts.js";
import { HELPER_DRAFT_MAX, helperCapable } from "../shared/helper-text.js";
import { useHelperProviders } from "./helper-providers.js";
import { officeHostSettings } from "../shared/settings.js";
import { ActionButton } from "./action-button.js";
import { Text } from "./text.js";
import { HelperCard, MovedNote } from "./helper-card.js";
import { patchClaim, setClaim, useClaim } from "./helper-claims.js";
import { heldFrom } from "./helper-text.js";
import type { OfficeStyles } from "./styles.js";
import { useLanguage } from "./ui-language.js";

const TOO_LONG = "The draft is longer than 4,000 characters. Shorten it to ask for help.";

export interface HelpMeWriteProps {
  /** Names the composer: the helper's card is kept under it, so it outlives the composer. */
  composerKey: string;
  /** The composer's text now, and where Use puts the proposal. */
  text: string;
  setText(next: string): void;
  /** The workspace the task is for: its id, or its folder where it is not open. */
  workspaceId: string | null;
  folder?: string;
  /** The workspace's provider, which the helper runs on unless the settings name another. */
  provider: string | null;
  focusComposer(): void;
  /** Shows the helper's own session; absent where the surface cannot. */
  onOpenSession?: ((agentId: string) => void) | undefined;
  styles: OfficeStyles;
}

/**
 * **Help me write this** under a composer, and the card of the helper it started. Offered only
 * where the provider the helper would run on can run it, else nothing is drawn; off until the draft
 * has text. A card already started stays whatever the draft or the provider became.
 */
export function HelpMeWrite({
  composerKey,
  text,
  setText,
  workspaceId,
  folder,
  provider,
  focusComposer,
  onOpenSession,
  styles,
}: HelpMeWriteProps) {
  const claim = useClaim(composerKey);
  const settings = useSettings(officeHostSettings);
  const startHelper = useRpc(helperStartRpc);
  const language = useLanguage();
  const ready = settings.status === "ready";
  const choice = ready ? settings.values.helperProvider.trim() : "";
  // Until the settings are read, Streamer mode is taken as on.
  const streamer = ready ? settings.values.streamerMode : true;
  const allowed = useHelperProviders();
  // The server falls back to the task's provider where the chosen one cannot run a helper.
  const runsOn = [choice, provider ?? ""].some(
    (id) => id !== "" && helperCapable(id) && allowed !== null && allowed.includes(id),
  );
  const placed = workspaceId !== null || folder !== undefined;
  const capable = ready && placed && runsOn;
  // The card follows its composer, but a helper is for one workspace: Use fits only there.
  const placeKey = workspaceId !== null ? `workspace:${workspaceId}` : `folder:${folder ?? ""}`;
  const start = useCallback(async () => {
    if (text.length > HELPER_DRAFT_MAX) throw new Error(TOO_LONG);
    const sent = text;
    const place = workspaceId !== null ? { workspaceId } : { folder };
    const result = await startHelper({
      draft: sent,
      ...place,
      provider: provider ?? choice,
      language,
    });
    // A refusal is thrown so the button shows it where it was pressed.
    if (!result.ok) throw new Error(result.problem);
    setClaim(composerKey, {
      helperId: result.helper.helperId,
      place: placeKey,
      provider,
      draft: sent,
      view: result.helper,
      held: heldFrom(result.helper, null),
      hidden: false,
      kept: null,
    });
  }, [text, startHelper, workspaceId, folder, provider, choice, language, composerKey, placeKey]);
  const show = useCallback(() => patchClaim(composerKey, { hidden: false }), [composerKey]);
  const setPlain = useCallback((next: string) => setText(next), [setText]);
  if (claim !== null && (claim.place !== placeKey || claim.provider !== provider)) {
    return <MovedNote composerKey={composerKey} claim={claim} styles={styles} />;
  }
  if (claim !== null && !claim.hidden) {
    return (
      <HelperCard
        composerKey={composerKey}
        claim={claim}
        text={text}
        setText={setPlain}
        focusComposer={focusComposer}
        onOpenSession={onOpenSession}
        streamer={streamer}
        styles={styles}
      />
    );
  }
  if (claim !== null) {
    return (
      <View style={styles.actions}>
        <ActionButton
          label="Show the prompt helper's card"
          pendingLabel="Showing..."
          onPress={show}
          styles={styles}
        />
      </View>
    );
  }
  if (!capable) return null;
  // Drawn before there is a draft too, so it is known to be there.
  const empty = text.trim() === "";
  return (
    <>
      {empty ? <Text style={styles.fieldHint}>Type a draft first.</Text> : null}
      <View style={styles.actions}>
        <ActionButton
          label="Help me write this"
          pendingLabel="Starting..."
          onPress={start}
          disabled={empty}
          styles={styles}
        />
      </View>
    </>
  );
}
