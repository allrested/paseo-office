import { useCallback, useEffect, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { OfficeModal } from "./office-modal.js";
import type { NewAgentDraft, OfficeLink } from "./office-link.js";
import { DraftedNewAgentForm } from "./sessions-panel.js";
import type { OfficeStyles } from "./styles.js";

const layout = StyleSheet.create({
  body: { padding: 0, gap: 0 },
  form: { flex: 1, minHeight: 0 },
});

interface FormProps {
  newAgent: NewAgentDraft;
  link: OfficeLink;
  styles: OfficeStyles;
}

/** The form, focused as it arrives: the dialog would otherwise start on its Close button. */
function FocusedForm({ newAgent, link, styles }: FormProps) {
  const top = useRef<View>(null);
  useEffect(() => top.current?.focus(), []);
  const { setOpen } = newAgent;
  // A session shows behind the dialog, so the dialog leaves before it opens.
  const leaving = useMemo(
    (): OfficeLink => ({
      ...link,
      openSession(agentId) {
        setOpen(false);
        link.openSession(agentId);
      },
    }),
    [link, setOpen],
  );
  return (
    <View ref={top} tabIndex={-1} style={layout.form}>
      <DraftedNewAgentForm newAgent={newAgent} link={leaving} styles={styles} />
    </View>
  );
}

/**
 * New agent in a dialog, for the office expanded in the page, which has no Sessions rail. A layout
 * change that takes the dialog away closes the form too, so it does not come back by itself; what
 * was typed stays in the draft.
 */
export function NewAgentDialog({ railless, ...form }: FormProps & { railless: boolean }) {
  const { open, setOpen } = form.newAgent;
  const close = useCallback(() => setOpen(false), [setOpen]);
  const was = useRef(railless);
  useEffect(() => {
    if (was.current && !railless) close();
    was.current = railless;
  }, [railless, close]);
  return (
    <OfficeModal title="New agent" open={railless && open} onOpenChange={close}>
      <OfficeModal.Content scrollable={false} contentContainerStyle={layout.body}>
        <FocusedForm {...form} />
      </OfficeModal.Content>
    </OfficeModal>
  );
}
