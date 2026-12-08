import { useCallback, useState } from "react";
import { View } from "react-native";
import { Text } from "./text.js";
import { ModelPills } from "./model-pills.js";
import { useMounted } from "./task-card.js";
import type { ProviderOption } from "./new-agent-model.js";
import type { OfficeStyles } from "./styles.js";

/** The section's label, and the setting a refused save names. */
export const AGENT_MODELS_LABEL = "Model for agents the office starts";
const HINT =
  "For the stand-up writer, a branch of a session that reports no model, an agent given forgotten work and the new-agent form's first choice. A model its provider no longer lists starts on the provider's default. The model of a provider's own sub-agents cannot be set.";

/** An entry of the stored record, never an inherited one. */
function own(record: Readonly<Record<string, string>>, key: string): string | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export interface AgentModelsRowProps {
  /** The stored model id per provider id; null while the settings are read or cannot be read. */
  value: Readonly<Record<string, string>> | null;
  /** The ready providers with the models they offer. */
  providers: readonly ProviderOption[];
  /** Why the providers could not be read, said instead of an empty list; null otherwise. */
  providersProblem?: string | null;
  /** Resolves once the host has answered, and never rejects. */
  onSave(next: Record<string, string>): Promise<unknown>;
  problem: string | null;
  styles: OfficeStyles;
}

/**
 * Each ready provider with a pill for its default and one per model it offers. A press saves the
 * whole record, with the provider's entry removed for the default; a press shows, and the row
 * takes no other, until the host has answered.
 */
export function AgentModelsRow({
  value,
  providers,
  providersProblem = null,
  onSave,
  problem,
  styles,
}: AgentModelsRowProps) {
  const mounted = useMounted();
  const [wanted, setWanted] = useState<Record<string, string> | null>(null);
  const shown = wanted ?? value;
  const choose = useCallback(
    (provider: string, model: string) => {
      if (shown === null || wanted !== null || (own(shown, provider) ?? "") === model) return;
      const { [provider]: _dropped, ...rest } = shown;
      const next = model === "" ? rest : { ...rest, [provider]: model };
      setWanted(next);
      void onSave(next).finally(() => {
        if (mounted.current) setWanted(null);
      });
    },
    [shown, wanted, onSave, mounted],
  );
  const disabled = shown === null || wanted !== null;
  return (
    <View style={styles.headerFieldWide}>
      <Text style={styles.sheetLabel}>{AGENT_MODELS_LABEL}</Text>
      {providers.map((provider) => (
        <ProviderModels
          key={provider.id}
          provider={provider}
          stored={(shown && own(shown, provider.id)) ?? ""}
          disabled={disabled}
          choose={choose}
          styles={styles}
        />
      ))}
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

interface ProviderModelsProps {
  provider: ProviderOption;
  stored: string;
  disabled: boolean;
  choose(provider: string, model: string): void;
  styles: OfficeStyles;
}

function ProviderModels({ provider, stored, disabled, choose, styles }: ProviderModelsProps) {
  const press = useCallback((model: string) => choose(provider.id, model), [choose, provider.id]);
  return (
    <View style={styles.headerFieldWide}>
      <Text style={styles.fieldHint}>{provider.label}</Text>
      <ModelPills
        label={provider.label}
        models={provider.models}
        stored={stored}
        disabled={disabled}
        onPick={press}
        styles={styles}
      />
    </View>
  );
}
