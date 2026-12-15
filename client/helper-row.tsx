import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "./text.js";
import { SegmentPill } from "./segment-pill.js";
import { ModelPills } from "./model-pills.js";
import type { HelperOff } from "../shared/contracts.js";
import { helperCapable } from "../shared/helper-text.js";
import type { ProviderOption } from "./new-agent-model.js";
import type { OfficeStyles } from "./styles.js";

/** The setting's label, and the one a refused save names. */
export const HELPER_ROW_LABEL = "Prompt helper runs on";
const MODEL_GROUP = "Model for the prompt helper";
const DEFAULT_CHOICE = "The workspace's provider, smallest model";
const SMALLEST = "Smallest model";
const HINT = "The draft and what the helper reads go to that provider and count against its plan.";
const NEEDS_CLAUDE = "The prompt helper needs Claude on this host.";
const OFF_NOT_CLAUDE = "Help me write this is off: this host has no Claude provider.";
const OFF_COMMAND = "Help me write this is off: this host starts Claude through its own command.";
const OFF_LAUNCHER =
  "Help me write this is off: the account switcher's launcher could not be checked.";
const OFF_SWITCHER_COMMAND =
  "Help me write this is off: the account switcher starts a command other than claude.";

/**
 * The one line that says why no provider can run the helper. The flag is a config key the server
 * has already cut to `[a-z0-9_-]`; the sentence is translated by a rule that takes only that.
 */
export function helperOffLine(off: HelperOff): string {
  switch (off.code) {
    case "notClaude":
      return OFF_NOT_CLAUDE;
    case "command":
      return OFF_COMMAND;
    case "missing":
    case "unsafe":
      return OFF_LAUNCHER;
    case "original-command":
      return OFF_SWITCHER_COMMAND;
    case "flag":
      return off.flag === undefined
        ? OFF_COMMAND
        : 'Help me write this is off: the Claude provider sets the flag "--' + off.flag + '".';
  }
}

export interface HelperChoice {
  provider: string;
  model: string;
}

export interface HelperRowProps {
  /** The stored choice; null while the settings are read or cannot be read. */
  value: HelperChoice | null;
  /** The ready providers with the models they offer; only one the helper can run on is offered. */
  providers: readonly ProviderOption[];
  providersProblem?: string | null;
  /**
   * The ids the server lets run a helper (it reads the host's provider config); null or absent
   * while unknown, when the id alone decides.
   */
  allowed?: readonly string[] | null;
  /** Why Claude is off on this host, as the server says; shown where no provider can run the helper. */
  off?: HelperOff | null;
  /** Resolves once the host has answered, and never rejects. */
  onSave(next: HelperChoice): Promise<unknown>;
  problem: string | null;
  styles: OfficeStyles;
}

/**
 * Which provider and model the prompt helper runs on: the default (both empty: the workspace's
 * provider, its smallest model) or a provider it can run on and one of its models. A press saves
 * both fields; the row takes no other press until the host has answered. A stored provider the
 * helper cannot run on shows as the default, and the next save clears it.
 */
export function HelperRow({
  value,
  providers,
  providersProblem = null,
  allowed = null,
  off = null,
  onSave,
  problem,
  styles,
}: HelperRowProps) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [wanted, setWanted] = useState<HelperChoice | null>(null);
  const raw = wanted ?? value;
  const choose = useCallback(
    (next: HelperChoice) => {
      if (raw === null || wanted !== null) return;
      if (next.provider === raw.provider && next.model === raw.model) return;
      setWanted(next);
      void onSave(next).finally(() => {
        if (mounted.current) setWanted(null);
      });
    },
    [raw, wanted, onSave],
  );
  const pickProvider = useCallback((provider: string) => choose({ provider, model: "" }), [choose]);
  const pickModel = useCallback(
    (model: string) => raw && choose({ provider: raw.provider, model }),
    [choose, raw],
  );
  const may = (id: string) =>
    helperCapable(id) && (allowed === null || allowed === undefined || allowed.includes(id));
  const offered = providers.filter((item) => may(item.id));
  const provider = raw !== null && may(raw.provider) ? raw.provider : "";
  const chosen = offered.find((item) => item.id === provider);
  const disabled = raw === null || wanted !== null;
  return (
    <View style={styles.headerFieldWide}>
      <Text style={styles.sheetLabel}>{HELPER_ROW_LABEL}</Text>
      <View
        role="group"
        aria-label={HELPER_ROW_LABEL}
        style={disabled ? styles.notesDaysDisabled : styles.notesDays}
      >
        <SegmentPill
          value=""
          name={DEFAULT_CHOICE}
          on={provider === ""}
          disabled={disabled}
          onPress={pickProvider}
          styles={styles}
        />
        {offered.map((item) => (
          <SegmentPill
            key={item.id}
            value={item.id}
            name={item.label}
            on={provider === item.id}
            disabled={disabled}
            onPress={pickProvider}
            styles={styles}
          />
        ))}
      </View>
      {chosen === undefined ? null : (
        <ModelPills
          label={MODEL_GROUP}
          models={chosen.models}
          stored={raw?.model ?? ""}
          defaultName={SMALLEST}
          disabled={disabled}
          onPick={pickModel}
          styles={styles}
        />
      )}
      {providersProblem === null && offered.length === 0 ? (
        <Text style={styles.fieldHint}>{off === null ? NEEDS_CLAUDE : helperOffLine(off)}</Text>
      ) : null}
      {providersProblem === null ? null : (
        <Text accessibilityRole="alert" style={styles.actionError}>
          {providersProblem}
        </Text>
      )}
      <Text style={styles.fieldHint}>{HINT}</Text>
      {problem === null ? null : (
        <Text accessibilityRole="alert" style={styles.actionError}>
          {problem}
        </Text>
      )}
    </View>
  );
}
