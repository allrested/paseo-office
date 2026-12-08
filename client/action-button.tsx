import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, View, type PressableStateCallbackType, type ViewStyle } from "react-native";
import { Text } from "./text.js";
import type { OfficeStyles } from "./styles.js";
import { useT } from "./ui-language.js";

export interface ActionButtonProps {
  label: string;
  /** Shown while the action runs, e.g. "Sending...". */
  pendingLabel: string;
  onPress(): void | Promise<void>;
  styles: OfficeStyles;
  primary?: boolean;
  disabled?: boolean;
  /** Its name for a screen reader, where the label alone does not say what it acts on. */
  name?: string;
  /** The element's id, where something finds the button by it (the answer keys). */
  id?: string;
  /** The key that presses it, shown after its label: "Approve (Y)". */
  hint?: string;
  /** Takes the keyboard focus when it appears, for a button that replaces the one just pressed. */
  focusOnMount?: boolean;
}

// Same as server/errors.ts errorMessage; client code may not import server/.
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * A label is imperative ("Send"), so its failure reads "Unable to send: ...". A message that
 * already starts "Unable to" (the board service's errors) is shown as it is, not prefixed twice,
 * and an error that says nothing leaves no colon behind.
 */
export function failureText(label: string, error: unknown): string {
  const message = messageOf(error).trim();
  if (message.startsWith("Unable to")) return message;
  const failure = `Unable to ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  return message === "" ? failure : `${failure}: ${message}`;
}

function buttonStyle(
  styles: OfficeStyles,
  primary: boolean,
  dim: boolean,
  pressed: boolean,
): ViewStyle {
  if (primary) {
    if (dim) return styles.buttonPrimaryDisabled;
    return pressed ? styles.buttonPrimaryPressed : styles.buttonPrimary;
  }
  if (dim) return styles.buttonDisabled;
  return pressed ? styles.buttonPressed : styles.button;
}

/** A button that shows its own pending state and keeps its error in place (docs/testing.md). */
export function ActionButton({
  label,
  pendingLabel,
  onPress,
  styles,
  primary = false,
  disabled = false,
  name,
  id,
  hint,
  focusOnMount = false,
}: ActionButtonProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  // Set before the first await, so a second tap before the re-render cannot fire twice.
  const inFlight = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const button = useRef<View>(null);
  useEffect(() => {
    if (focusOnMount) button.current?.focus();
  }, [focusOnMount]);
  const press = useCallback(() => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    Promise.resolve()
      .then(() => onPress())
      .then(
        () => {
          inFlight.current = false;
          if (mounted.current) setPending(false);
          return undefined;
        },
        (failure: unknown) => {
          inFlight.current = false;
          if (!mounted.current) return;
          setPending(false);
          setError(failureText(label, failure));
        },
      );
  }, [label, onPress]);
  const dim = disabled || pending;
  const style = useCallback(
    ({ pressed }: PressableStateCallbackType) => buttonStyle(styles, primary, dim, pressed),
    [styles, primary, dim],
  );
  const t = useT();
  const shown = t(pending ? pendingLabel : label);
  const key = hint === undefined ? "" : ` (${hint})`;
  return (
    <View style={styles.actionButton}>
      <Pressable
        ref={button}
        nativeID={id}
        accessibilityRole="button"
        accessibilityLabel={pending || name === undefined ? `${shown}${key}` : t(name)}
        aria-busy={pending || undefined}
        disabled={dim}
        onPress={press}
        style={style}
      >
        {primary ? null : <View style={styles.buttonFill} />}
        <Text style={primary ? styles.buttonPrimaryText : styles.buttonText} numberOfLines={1}>
          {`${shown}${key}`}
        </Text>
        {/* "Approve" turning into "Approving..." would widen the button and move its neighbour. */}
        <Text aria-hidden style={styles.buttonSpacer} numberOfLines={1}>
          {`${t(pending ? label : pendingLabel)}${key}`}
        </Text>
      </Pressable>
      {error ? (
        <Text accessibilityRole="alert" style={styles.actionError}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
