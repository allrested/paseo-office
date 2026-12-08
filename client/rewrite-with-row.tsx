import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "./text.js";
import { SegmentPill } from "./segment-pill.js";
import type { ProviderOption } from "./new-agent-model.js";
import type { OfficeStyles } from "./styles.js";

/** The setting's label, and the one a refused save names. */
export const REWRITE_WITH_LABEL = "Rewrite with";
const MODEL_GROUP = "Model for Rewrite";
const NONE = "None";
const DEFAULT_CHOICE = "Provider's default";
const HINT = "The draft goes to that provider and counts against its plan.";

export interface Rewriter {
  provider: string;
  model: string;
}

export interface RewriteWithRowProps {
  /** The stored choice; null while the settings are read or cannot be read. */
  value: Rewriter | null;
  /** The ready providers with the models they offer. */
  providers: readonly ProviderOption[];
  /** Why the providers could not be read, said instead of an empty list; null otherwise. */
  providersProblem?: string | null;
  /** Resolves once the host has answered, and never rejects. */
  onSave(next: Rewriter): Promise<unknown>;
  problem: string | null;
  styles: OfficeStyles;
}

/**
 * Which provider and model the Rewrite button sends a draft to: None (the default, which switches
 * it off), or a provider and one of its models. A press saves both fields, a provider's own
 * default model for a new provider; the row takes no other press until the host has answered.
 */
export function RewriteWithRow({
  value,
  providers,
  providersProblem = null,
  onSave,
  problem,
  styles,
}: RewriteWithRowProps) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [wanted, setWanted] = useState<Rewriter | null>(null);
  const shown = wanted ?? value;
  const choose = useCallback(
    (next: Rewriter) => {
      if (shown === null || wanted !== null) return;
      if (next.provider === shown.provider && next.model === shown.model) return;
      setWanted(next);
      void onSave(next).finally(() => {
        if (mounted.current) setWanted(null);
      });
    },
    [shown, wanted, onSave],
  );
  const pickProvider = useCallback((provider: string) => choose({ provider, model: "" }), [choose]);
  const pickModel = useCallback(
    (model: string) => shown && choose({ provider: shown.provider, model }),
    [choose, shown],
  );
  const disabled = shown === null || wanted !== null;
  const provider = shown?.provider ?? "";
  const stored = shown?.model ?? "";
  const chosen = providers.find((item) => item.id === provider);
  // A stored provider or model the host no longer lists still shows, so what is stored can be seen.
  const providerGone = provider !== "" && chosen === undefined;
  const modelGone =
    stored !== "" && chosen !== undefined && !chosen.models.some((model) => model.id === stored);
  const group = disabled ? styles.notesDaysDisabled : styles.notesDays;
  return (
    <View style={styles.headerFieldWide}>
      <Text style={styles.sheetLabel}>{REWRITE_WITH_LABEL}</Text>
      <View role="group" aria-label={REWRITE_WITH_LABEL} style={group}>
        <SegmentPill
          value=""
          name={NONE}
          on={provider === ""}
          disabled={disabled}
          onPress={pickProvider}
          styles={styles}
        />
        {providers.map((item) => (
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
        {providerGone ? (
          <SegmentPill
            value={provider}
            name={provider}
            on
            disabled={disabled}
            onPress={pickProvider}
            styles={styles}
          />
        ) : null}
      </View>
      {chosen === undefined ? null : (
        <View role="group" aria-label={MODEL_GROUP} style={group}>
          <SegmentPill
            value=""
            name={DEFAULT_CHOICE}
            on={stored === ""}
            disabled={disabled}
            onPress={pickModel}
            styles={styles}
          />
          {chosen.models.map((model) => (
            <SegmentPill
              key={model.id}
              value={model.id}
              name={model.label}
              on={stored === model.id}
              disabled={disabled}
              onPress={pickModel}
              styles={styles}
            />
          ))}
          {modelGone ? (
            <SegmentPill
              value={stored}
              name={stored}
              on
              disabled={disabled}
              onPress={pickModel}
              styles={styles}
            />
          ) : null}
        </View>
      )}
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
