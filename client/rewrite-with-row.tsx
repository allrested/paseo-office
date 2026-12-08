import { useCallback, useState } from "react";
import { View } from "react-native";
import { Text } from "./text.js";
import { SegmentPill } from "./segment-pill.js";
import { ModelPills } from "./model-pills.js";
import { useMounted } from "./task-card.js";
import { rewriteCapable } from "../shared/rewrite-text.js";
import type { ProviderOption } from "./new-agent-model.js";
import type { OfficeStyles } from "./styles.js";

/** The setting's label, and the one a refused save names. */
export const REWRITE_WITH_LABEL = "Rewrite with";
const MODEL_GROUP = "Model for Rewrite";
const NONE = "None";
const HINT = "The draft goes to that provider and counts against its plan.";
const NEEDS_CLAUDE = "Rewrite needs Claude on this host.";

export interface Rewriter {
  provider: string;
  model: string;
}

export interface RewriteWithRowProps {
  /** The stored choice; null while the settings are read or cannot be read. */
  value: Rewriter | null;
  /** The ready providers with the models they offer; only one that can rewrite is offered. */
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
 * it off), or a provider that can rewrite and one of its models. A press saves both fields; the
 * row takes no other press until the host has answered. A stored provider that cannot rewrite
 * shows as None, and the next save clears it.
 */
export function RewriteWithRow({
  value,
  providers,
  providersProblem = null,
  onSave,
  problem,
  styles,
}: RewriteWithRowProps) {
  const mounted = useMounted();
  const [wanted, setWanted] = useState<Rewriter | null>(null);
  const raw = wanted ?? value;
  const choose = useCallback(
    (next: Rewriter) => {
      if (raw === null || wanted !== null) return;
      if (next.provider === raw.provider && next.model === raw.model) return;
      setWanted(next);
      void onSave(next).finally(() => {
        if (mounted.current) setWanted(null);
      });
    },
    [raw, wanted, onSave, mounted],
  );
  const pickProvider = useCallback((provider: string) => choose({ provider, model: "" }), [choose]);
  const pickModel = useCallback(
    (model: string) => raw && choose({ provider: raw.provider, model }),
    [choose, raw],
  );
  const offered = providers.filter((item) => rewriteCapable(item.id));
  // One that cannot rewrite is shown as not set; pressing None saves over it.
  const provider = raw !== null && rewriteCapable(raw.provider) ? raw.provider : "";
  const chosen = offered.find((item) => item.id === provider);
  const disabled = raw === null || wanted !== null;
  const showPicker = offered.length > 0 || (raw !== null && raw.provider !== "");
  return (
    <View style={styles.headerFieldWide}>
      <Text style={styles.sheetLabel}>{REWRITE_WITH_LABEL}</Text>
      {showPicker ? (
        <View
          role="group"
          aria-label={REWRITE_WITH_LABEL}
          style={disabled ? styles.notesDaysDisabled : styles.notesDays}
        >
          <SegmentPill
            value=""
            name={NONE}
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
      ) : null}
      {chosen === undefined ? null : (
        <ModelPills
          label={MODEL_GROUP}
          models={chosen.models}
          stored={raw?.model ?? ""}
          disabled={disabled}
          onPick={pickModel}
          styles={styles}
        />
      )}
      {providersProblem === null && offered.length === 0 ? (
        <Text style={styles.fieldHint}>{NEEDS_CLAUDE}</Text>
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
