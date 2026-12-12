import { View } from "react-native";
import { SegmentPill } from "./segment-pill.js";
import type { ModelOption } from "./new-agent-model.js";
import type { OfficeStyles } from "./styles.js";

/** The pill that stands for a provider's own default model. */
export const DEFAULT_MODEL = "Provider's default";

interface ModelPillsProps {
  /** The group's name for a screen reader. */
  label: string;
  models: readonly ModelOption[];
  /** The stored model id; empty is the provider's default. */
  stored: string;
  /** What the pill for "no model chosen" is called; the provider's default when absent. */
  defaultName?: string;
  disabled: boolean;
  onPick(model: string): void;
  styles: OfficeStyles;
}

/**
 * A pill for a provider's default and one per model it offers. A stored model the provider no
 * longer lists still shows, so what is stored can be seen.
 */
export function ModelPills({
  label,
  models,
  stored,
  defaultName = DEFAULT_MODEL,
  disabled,
  onPick,
  styles,
}: ModelPillsProps) {
  const gone = stored !== "" && !models.some((model) => model.id === stored);
  return (
    <View
      role="group"
      aria-label={label}
      style={disabled ? styles.notesDaysDisabled : styles.notesDays}
    >
      <SegmentPill
        value=""
        name={defaultName}
        on={stored === ""}
        disabled={disabled}
        onPress={onPick}
        styles={styles}
      />
      {models.map((model) => (
        <SegmentPill
          key={model.id}
          value={model.id}
          name={model.label}
          on={stored === model.id}
          disabled={disabled}
          onPress={onPick}
          styles={styles}
        />
      ))}
      {gone ? (
        <SegmentPill
          value={stored}
          name={stored}
          on
          disabled={disabled}
          onPress={onPick}
          styles={styles}
        />
      ) : null}
    </View>
  );
}
