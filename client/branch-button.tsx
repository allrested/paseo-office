import { useCallback, useState } from "react";
import { BranchForm } from "./branch-form.js";
import { SessionButton } from "./session-panel-detail.js";
import type { OfficeStyles } from "./styles.js";
import type { AgentActions } from "./use-agent-actions.js";

/** **Branch** and its form, where the office can start the agent and the panel can open it. */
export function BranchButton({
  agentId,
  actions,
  web,
  onOpenAgent,
  caption,
  styles,
}: {
  agentId: string;
  actions: AgentActions;
  web: boolean;
  onOpenAgent: ((id: string) => void) | undefined;
  caption?: "plain" | "button";
  styles: OfficeStyles;
}) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  const { branch } = actions;
  if (!branch || !onOpenAgent) return null;
  return (
    <>
      <SessionButton
        label="Branch"
        icon="GitBranch"
        caption={caption}
        onPress={show}
        styles={styles}
      />
      {open && (
        <BranchForm
          agentId={agentId}
          branch={branch}
          web={web}
          onStarted={onOpenAgent}
          close={hide}
          styles={styles}
        />
      )}
    </>
  );
}
