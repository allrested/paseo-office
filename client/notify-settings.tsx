import { useCallback, useState } from "react";
import { View } from "react-native";
import { Text } from "./text.js";
import { TextInput } from "./text.js";
import { useRpc } from "@getpaseo/plugin/client";
import {
  hermesTestRpc,
  notifySecretRpc,
  notifyTestRpc,
  type NotifyState,
} from "../shared/contracts.js";
import { HERMES_TARGET } from "../shared/settings.js";
import { ActionButton } from "./action-button.js";
import { ChoicePills } from "./choice-pills.js";
import type { HostValues } from "./host-switches.js";
import { SettingField } from "./setting-field.js";
import type { OfficeStyles } from "./styles.js";

export type NotifySetting = "Webhook address" | "Notify for" | "Hermes target";

const LEVELS = [
  { value: "danger", label: "Danger only" },
  { value: "warning", label: "Warning and danger" },
] as const;
const LEVEL_HINT =
  "Danger is a loop, an incident, a plan limit used up and memory nearly full. Warning adds a refused call, two agents in one file, a taken port, failing checks, a plan limit at 80% or 95%, a session that has waited a minute for your answer and one about to go cold.";

const HINT =
  "The office posts a JSON message here when it raises an alert, opens an incident, a session waits for your answer, a plan limit runs low or the host runs out of memory, so you hear of it with no office open. https, or http on the host itself. Anyone who can open these settings can read the address.";
const SECRET_HINT =
  "Optional. With one saved, each message carries a timestamp and an HMAC-SHA256 signature the receiver can check, as a Hermes webhook route does. Stored on the host for its user only; never shown again.";
const HERMES_HINT =
  "Where the Hermes on this host sends the same messages: a platform it is set up for, such as telegram, or a platform and a chat, such as discord:#ops. Empty sends none.";
const TARGET_REFUSED =
  "A target is a platform, such as telegram, or a platform and a chat, such as discord:#ops";

/** Whether messages are signed, as the line under the secret says it; none before the host has said. */
function signedText(notify: NotifyState | undefined): string | null {
  if (notify === undefined) return null;
  return notify.signed ? "Saved. Messages are signed." : "None saved. Messages are not signed.";
}

/**
 * The webhook's signing secret, typed here and sent to the host once. It lives in this field only
 * until Save (or Remove) has answered, success or failure, and is never shown again: the line
 * under the field says whether the host holds one. No text built here holds it.
 */
function SigningSecret({
  notify,
  styles,
}: {
  notify: NotifyState | undefined;
  styles: OfficeStyles;
}) {
  const callSave = useRpc(notifySecretRpc);
  const [secret, setSecret] = useState("");
  const [asking, setAsking] = useState(false);
  const save = useCallback(async () => {
    const typed = secret.trim();
    try {
      await callSave({ secret: typed });
    } finally {
      // Gone whether the host took it or not: a failed one is typed again, not kept.
      setSecret("");
      // A new secret answers "Remove the saved secret?", so the question goes with it.
      setAsking(false);
    }
  }, [callSave, secret]);
  const ask = useCallback(() => setAsking(true), []);
  const keep = useCallback(() => setAsking(false), []);
  const remove = useCallback(async () => {
    setSecret("");
    // The question stays until the host has answered, so a refusal shows on its button.
    await callSave({ secret: "" });
    setAsking(false);
  }, [callSave]);
  const signed = signedText(notify);
  return (
    <View style={styles.headerField}>
      <Text style={styles.sheetLabel}>Signing secret</Text>
      <TextInput
        accessibilityLabel="Signing secret"
        accessibilityHint={SECRET_HINT}
        value={secret}
        onChangeText={setSecret}
        autoComplete="new-password"
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        maxLength={200}
        style={styles.fieldInput}
      />
      <Text style={styles.fieldHint}>{SECRET_HINT}</Text>
      {signed === null ? null : (
        <Text testID="notify-signed" style={styles.fieldHint}>
          {signed}
        </Text>
      )}
      {asking ? (
        <Text style={styles.fieldHint}>
          Remove the saved secret? Messages will go out unsigned.
        </Text>
      ) : null}
      {secret.trim() === "" ? (
        <Text style={styles.fieldHint}>Type a secret to save it.</Text>
      ) : null}
      <View style={styles.actions}>
        <ActionButton
          label="Save"
          pendingLabel="Saving..."
          name="Save signing secret"
          onPress={save}
          disabled={secret.trim() === ""}
          primary
          styles={styles}
        />
        {notify?.signed === true && !asking ? (
          <ActionButton
            label="Remove"
            pendingLabel="Removing..."
            name="Remove saved signing secret"
            onPress={ask}
            styles={styles}
          />
        ) : null}
        {asking ? (
          <>
            <ActionButton
              label="Remove"
              pendingLabel="Removing..."
              name="Confirm remove the saved signing secret"
              onPress={remove}
              styles={styles}
            />
            <ActionButton
              label="Keep it"
              pendingLabel="Keeping..."
              name="Keep the saved signing secret"
              onPress={keep}
              styles={styles}
            />
          </>
        ) : null}
      </View>
    </View>
  );
}

/** One message to a channel as it is saved, and a line that says it was taken. */
function ChannelTest({
  name,
  taken,
  send,
  styles,
}: {
  /** The button's name for a screen reader: both channels' buttons read "Send a test". */
  name: string;
  taken: string;
  send(): Promise<{ ok: true } | { ok: false; problem: string }>;
  styles: OfficeStyles;
}) {
  const [note, setNote] = useState<string | null>(null);
  const test = useCallback(async () => {
    setNote(null);
    const result = await send();
    // The host's own safe reason becomes the button's error.
    if (!result.ok) throw new Error(result.problem);
    setNote(taken);
  }, [send, taken]);
  return (
    <View style={styles.headerField}>
      {note === null ? null : <Text style={styles.fieldHint}>{note}</Text>}
      <View style={styles.actions}>
        <ActionButton
          label="Send a test"
          pendingLabel="Sending..."
          name={name}
          onPress={test}
          styles={styles}
        />
      </View>
    </View>
  );
}

interface Props {
  values: HostValues | null;
  /** Absent until the office's server has read the signing secret. */
  notify: NotifyState | undefined;
  change(setting: NotifySetting, patch: Partial<HostValues>): Promise<boolean>;
  saveProblem(setting: NotifySetting): string | null;
  styles: OfficeStyles;
}

/**
 * Where the office tells its owner of what it raises with no office open: a webhook, signed where
 * the host holds a secret, and the host's own Hermes. Each has a button that sends one message to
 * it as saved, and both follow one level. Each of the three is a row of its own, so on a wide
 * screen a test sits beside its own channel and the level beside neither.
 */
export function NotifyFields({ values, notify, change, saveProblem, styles }: Props) {
  const callTest = useRpc(notifyTestRpc);
  const callHermesTest = useRpc(hermesTestRpc);
  // Counts the targets refused in the field: a test's answer was for the saved target, so a
  // refused draft starts its test afresh rather than show that answer beside the refusal.
  const [refusedTargets, setRefusedTargets] = useState(0);
  const save = useCallback(
    (notifyUrl: string) => change("Webhook address", { notifyUrl }),
    [change],
  );
  const saveTarget = useCallback(
    async (hermesTarget: string) => {
      if (hermesTarget !== "" && !HERMES_TARGET.test(hermesTarget)) {
        setRefusedTargets((count) => count + 1);
        return { refused: TARGET_REFUSED };
      }
      return change("Hermes target", { hermesTarget });
    },
    [change],
  );
  const saveLevel = useCallback(
    (notifyLevel: HostValues["notifyLevel"]) => change("Notify for", { notifyLevel }),
    [change],
  );
  const testWebhook = useCallback(() => callTest({}), [callTest]);
  const testHermes = useCallback(() => callHermesTest({}), [callHermesTest]);
  return (
    <>
      <View style={styles.headerFields}>
        <SettingField
          label="Webhook address"
          hint={HINT}
          value={values?.notifyUrl ?? null}
          onSave={save}
          problem={saveProblem("Webhook address")}
          styles={styles}
        />
        {/* A saved secret stays in reach with the address gone, so it can still be removed. */}
        {values?.notifyUrl || notify?.signed ? (
          <SigningSecret notify={notify} styles={styles} />
        ) : null}
        {values?.notifyUrl ? (
          <ChannelTest
            // A test made for one address says nothing of the next.
            key={values.notifyUrl}
            name="Send a test message to the webhook"
            taken="The webhook took the test message"
            send={testWebhook}
            styles={styles}
          />
        ) : null}
      </View>
      <View style={styles.headerFields}>
        <SettingField
          label="Hermes target"
          hint={HERMES_HINT}
          value={values?.hermesTarget ?? null}
          onSave={saveTarget}
          problem={saveProblem("Hermes target")}
          maxLength={200}
          styles={styles}
        />
        {values?.hermesTarget ? (
          <ChannelTest
            key={`${values.hermesTarget}#${refusedTargets}`}
            name="Send a test message through Hermes"
            taken="Hermes took the test message"
            send={testHermes}
            styles={styles}
          />
        ) : null}
      </View>
      <View style={styles.headerFields}>
        <ChoicePills
          label="Notify for"
          hint={LEVEL_HINT}
          options={LEVELS}
          value={values?.notifyLevel ?? null}
          onSave={saveLevel}
          problem={saveProblem("Notify for")}
          styles={styles}
        />
      </View>
    </>
  );
}
