import { useCallback } from "react";
import { ActionButton } from "./action-button.js";
import { requestSection, type Section } from "./section-request.js";
import type { OfficeStyles } from "./styles.js";

/** An empty card's way to the setting it lacks: closes the card and opens the tab that holds it. */
export function OpenSettings({
  section,
  close,
  open,
  styles,
}: {
  section: Section;
  close(): void;
  open(): void;
  styles: OfficeStyles;
}) {
  const press = useCallback(() => {
    close();
    requestSection(section);
    open();
  }, [section, close, open]);
  return (
    <ActionButton label="Open settings" pendingLabel="Opening..." onPress={press} styles={styles} />
  );
}
