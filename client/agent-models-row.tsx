import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Text } from "./text.js";
import { SegmentPill } from "./segment-pill.js";
import type { ProviderOption } from "./new-agent-model.js";
import type { OfficeStyles } from "./styles.js";
import { useT } from "./ui-language.js";

/** The section's label, and the setting a refused save names. */
export const AGENT_MODELS_LABEL = "Model for agents the office starts";
const DEFAULT_CHOICE = "Provider's default";
const HINT =
  "For the stand-up writer, a branch of a session that reports no model, an agent given forgotten work and the new-agent form's first choice. A model its provider no longer lists starts on the provider's default. The model of a provider's own sub-agents cannot be set.";

const layout = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  chosen: { flex: 1, minWidth: 0 },
});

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
 * A line per ready provider with its chosen model; **Change** opens a pill for the default and one
 * per model the provider offers, for one provider at a time. A press saves the whole record, with
 * the provider's entry removed for the default, and closes the pills; a press shows, and the row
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
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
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
    [shown, wanted, onSave],
  );
  const disabled = shown === null || wanted !== null;
  const [open, setOpen] = useState<string | null>(null);
  const toggle = useCallback(
    (provider: string) => setOpen((current) => (current === provider ? null : provider)),
    [],
  );
  const pick = useCallback(
    (provider: string, model: string) => {
      choose(provider, model);
      setOpen(null);
    },
    [choose],
  );
  return (
    <View style={styles.headerFieldWide}>
      <Text style={styles.sheetLabel}>{AGENT_MODELS_LABEL}</Text>
      {providers.map((provider) => (
        <ProviderModels
          key={provider.id}
          provider={provider}
          stored={(shown && own(shown, provider.id)) ?? ""}
          disabled={disabled}
          open={open === provider.id}
          toggle={toggle}
          choose={pick}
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
  open: boolean;
  toggle(provider: string): void;
  choose(provider: string, model: string): void;
  styles: OfficeStyles;
}

function ProviderModels({
  provider,
  stored,
  disabled,
  open,
  toggle,
  choose,
  styles,
}: ProviderModelsProps) {
  const t = useT();
  const change = useRef<ComponentRef<typeof View>>(null);
  const press = useCallback(
    (model: string) => {
      // The pills leave with the press: focus goes back to what opened them.
      change.current?.focus();
      choose(provider.id, model);
    },
    [choose, provider.id],
  );
  const disclose = useCallback(() => toggle(provider.id), [toggle, provider.id]);
  // A stored model the provider no longer lists still shows, so what is stored can be seen.
  const gone = stored !== "" && !provider.models.some((model) => model.id === stored);
  const chosen = provider.models.find((model) => model.id === stored)?.label ?? stored;
  return (
    <View style={styles.headerFieldWide}>
      <View style={layout.line}>
        <View style={layout.chosen}>
          <Text style={styles.fieldHint}>{provider.label}</Text>
          <Text style={styles.sheetText}>{stored === "" ? DEFAULT_CHOICE : chosen}</Text>
        </View>
        <Pressable
          ref={change}
          accessibilityRole="button"
          accessibilityLabel={`${t("Change the model for")} ${provider.label}`}
          aria-expanded={open}
          onPress={disclose}
          style={styles.quietButton}
        >
          <Text style={styles.sidebarButtonText}>Change</Text>
          <Icon name={open ? "ChevronUp" : "ChevronDown"} size={14} color={styles.iconColor} />
        </Pressable>
      </View>
      {open ? (
        <View
          role="group"
          aria-label={provider.label}
          style={disabled ? styles.notesDaysDisabled : styles.notesDays}
        >
          <SegmentPill
            value=""
            name={DEFAULT_CHOICE}
            on={stored === ""}
            disabled={disabled}
            onPress={press}
            styles={styles}
          />
          {provider.models.map((model) => (
            <SegmentPill
              key={model.id}
              value={model.id}
              name={model.label}
              on={stored === model.id}
              disabled={disabled}
              onPress={press}
              styles={styles}
            />
          ))}
          {gone ? (
            <SegmentPill
              value={stored}
              name={stored}
              on
              disabled={disabled}
              onPress={press}
              styles={styles}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
