import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "./text.js";
import { TextInput } from "./text.js";
import { OfficeModal as Modal } from "./office-modal.js";
import { AppearanceEditor } from "./agent-appearance.js";
import { BranchButton } from "./branch-button.js";
import { SessionNotes } from "./session-notes.js";
import { SessionButton } from "./session-panel-detail.js";
import type { AgentStatus, OfficeAgent } from "../shared/contracts.js";
import { ActionButton, failureText } from "./action-button.js";
import { reasonLabel } from "./attention-strip.js";
import { contextLine } from "./context-text.js";
import {
  agentMeta,
  agentTask,
  agentTitle,
  answerableInOffice,
  attentionReason,
} from "../shared/model.js";
import { PermissionActions } from "./permission-actions.js";
import type { OfficeStyles } from "./styles.js";
import type { AgentActions } from "./use-agent-actions.js";

export const STATUS_LABELS: Record<AgentStatus, string> = {
  initializing: "Starting",
  idle: "Idle",
  running: "Running",
  error: "Error",
  closed: "Closed",
};

/** The agent's state in words, the same in a row and in the card: what it needs comes first. */
export function stateLabel(agent: OfficeAgent): string {
  const reason = attentionReason(agent);
  return reason === null ? STATUS_LABELS[agent.status] : reasonLabel(reason);
}

/** The box after a send: cleared only if it still holds what was sent, so later typing stays. */
export function textAfterSend(current: string, sent: string): string {
  return current.trim() === sent ? "" : current;
}

/** The agent's runs seen by the card: each start of a run is a new turn. */
export interface TurnCount {
  turns: number;
  running: boolean;
}

/** A Stop that failed, with the turn it was meant to stop. */
export interface StopFailure {
  turn: number;
  text: string;
}

/** The count after a render; the same object while the agent neither starts nor ends a run. */
export function countTurns(previous: TurnCount | null, running: boolean): TurnCount {
  if (previous === null) return { turns: running ? 1 : 0, running };
  if (previous.running === running) return previous;
  return { turns: previous.turns + (running ? 1 : 0), running };
}

/**
 * The Stop failure to show: only under the turn it was for, while that turn runs. A rejection
 * that comes back after its turn ended is never shown under the next one.
 */
export function shownStopError(failure: StopFailure | null, turn: TurnCount): string | null {
  if (failure === null || !turn.running || failure.turn !== turn.turns) return null;
  return failure.text;
}

interface AgentCardBodyProps {
  agent: OfficeAgent;
  activity: string | null;
  actions: AgentActions;
  /** Shows the agent's session in the office; the card leaves as it does. */
  onOpenSession(agentId: string): void;
  styles: OfficeStyles;
  onClose(): void;
  /** The office's settings, for the notes' link; absent where the surface cannot open them. */
  onOpenSettings?: (() => void) | undefined;
  /** In a browser, where Branch can take images. */
  web?: boolean;
  /** The phone's layout, where the card offers the More row. */
  compact: boolean;
}

/**
 * What a desktop's session header and tabs have and a phone's card would leave out: the notes,
 * the character, and a branch.
 */
function More({
  agent,
  actions,
  onOpenSession,
  styles,
  onClose,
  onOpenSettings,
  web = false,
}: Omit<AgentCardBodyProps, "compact">) {
  const [notes, setNotes] = useState(false);
  const toggleNotes = useCallback(() => setNotes((now) => !now), []);
  const [editing, setEditing] = useState(false);
  const edit = useCallback(() => setEditing(true), []);
  const closeEditor = useCallback(() => setEditing(false), []);
  // The branch's session opens in the column or the sheet, which the card would cover.
  const openBranch = useCallback(
    (agentId: string) => {
      onOpenSession(agentId);
      onClose();
    },
    [onOpenSession, onClose],
  );
  const openSettings = useMemo(
    () =>
      onOpenSettings &&
      (() => {
        onClose();
        onOpenSettings();
      }),
    [onClose, onOpenSettings],
  );
  return (
    <View style={styles.sheetField}>
      <Text style={styles.sheetLabel}>More</Text>
      <View style={styles.sessions.sheetActionRow}>
        <SessionButton
          label="Notes"
          icon="StickyNote"
          caption="button"
          expanded={notes}
          onPress={toggleNotes}
          styles={styles}
        />
        <SessionButton
          label="Customize agent"
          icon="Pencil"
          caption="button"
          onPress={edit}
          styles={styles}
        />
        <BranchButton
          agentId={agent.id}
          actions={actions}
          web={web}
          onOpenAgent={openBranch}
          caption="button"
          styles={styles}
        />
      </View>
      {notes ? (
        <SessionNotes
          agentId={agent.id}
          resting={agent.status !== "running"}
          onOpenSettings={openSettings}
          styles={styles}
        />
      ) : null}
      {editing ? <AppearanceEditor agent={agent} styles={styles} close={closeEditor} /> : null}
    </View>
  );
}

function AgentCardBody({
  agent,
  activity,
  actions,
  onOpenSession,
  styles,
  onClose,
  onOpenSettings,
  web,
  compact,
}: AgentCardBodyProps) {
  const [text, setText] = useState("");
  // The session opens in the column or the phone's sheet, which the card would cover.
  const openSession = useCallback(() => {
    onOpenSession(agent.id);
    onClose();
  }, [onOpenSession, agent.id, onClose]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Stop shares its row with Open session, so its error goes under the row, at the row's width.
  const [stopFailure, setStopFailure] = useState<StopFailure | null>(null);
  const running = agent.status === "running";
  const cancel = actions.cancel;
  const canStop = running && cancel !== null;
  // Counted during render (React's "state from the previous render"), so a failure of the last
  // turn never shows for a frame under the next one. Once the turn ended, so has its failure.
  const [counted, setCounted] = useState<TurnCount>(() => countTurns(null, running));
  const turn = countTurns(counted, running);
  if (turn !== counted) setCounted(turn);
  const stopError = shownStopError(stopFailure, turn);
  const stoppedTurn = turn.turns;
  const stop = useCallback(async () => {
    if (cancel === null) return;
    setStopFailure(null);
    try {
      await cancel(agent.id);
    } catch (caught) {
      if (mounted.current) setStopFailure({ turn: stoppedTurn, text: failureText("Stop", caught) });
    }
  }, [cancel, agent.id, stoppedTurn]);
  const send = useCallback(async () => {
    const sent = text.trim();
    await actions.send(agent.id, sent);
    if (mounted.current) setText((current) => textAfterSend(current, sent));
  }, [actions, agent.id, text]);
  // One accent button per sheet (docs/design.md section 3): while Approve is on it, Send is plain.
  const approving = agent.permissions.some((permission) => answerableInOffice(permission.kind));
  const context = contextLine(agent);
  const task = agentTask(agent);
  return (
    <View style={styles.sheet}>
      <View style={styles.sheetStatus}>
        {task ? <Text style={styles.sheetText}>{task}</Text> : null}
        <Text style={styles.muted}>
          {agentMeta(agent)} · {stateLabel(agent)}
        </Text>
        {context ? <Text style={styles.muted}>{context}</Text> : null}
        {activity ? <Text style={styles.sheetText}>{activity}</Text> : null}
      </View>
      {agent.permissions.map((permission) => (
        <PermissionActions
          key={permission.id}
          agentId={agent.id}
          permission={permission}
          actions={actions}
          styles={styles}
          front
        />
      ))}
      <View style={styles.sheetActions}>
        <View style={styles.actions}>
          <ActionButton
            label="Open session"
            pendingLabel="Opening..."
            onPress={openSession}
            styles={styles}
          />
          {canStop ? (
            <ActionButton label="Stop" pendingLabel="Stopping..." onPress={stop} styles={styles} />
          ) : null}
        </View>
        {stopError ? (
          <Text accessibilityRole="alert" style={styles.actionError}>
            {stopError}
          </Text>
        ) : null}
      </View>
      <View style={styles.sheetField}>
        <Text style={styles.sheetLabel}>Send a prompt</Text>
        <TextInput
          accessibilityLabel="Send a prompt"
          value={text}
          onChangeText={setText}
          placeholder="Message"
          placeholderTextColor={styles.placeholderColor}
          multiline
          style={styles.input}
        />
      </View>
      <ActionButton
        label="Send"
        pendingLabel="Sending..."
        onPress={send}
        disabled={text.trim().length === 0}
        styles={styles}
        primary={!approving}
      />
      {compact ? (
        <More
          agent={agent}
          activity={activity}
          actions={actions}
          onOpenSession={onOpenSession}
          styles={styles}
          onClose={onClose}
          onOpenSettings={onOpenSettings}
          web={web}
        />
      ) : null}
    </View>
  );
}

export interface AgentCardProps {
  agent: OfficeAgent | null;
  activity: string | null;
  actions: AgentActions;
  /** Shows the agent's session in the office; the card leaves as it does. */
  onOpenSession(agentId: string): void;
  styles: OfficeStyles;
  onClose(): void;
  onOpenSettings?: (() => void) | undefined;
  web?: boolean;
  /** The phone's layout, where the card offers the More row. */
  compact: boolean;
}

/** Open session, send a prompt, answer a permission, stop the running turn. */
export function AgentCard({
  agent,
  activity,
  actions,
  onOpenSession,
  styles,
  onClose,
  onOpenSettings,
  web,
  compact,
}: AgentCardProps) {
  const change = useCallback(
    (open: boolean) => {
      if (!open) onClose();
    },
    [onClose],
  );
  return (
    <Modal title={agent ? agentTitle(agent) : "Agent"} open={agent !== null} onOpenChange={change}>
      <Modal.Content>
        {agent ? (
          <AgentCardBody
            key={agent.id}
            agent={agent}
            activity={activity}
            actions={actions}
            onOpenSession={onOpenSession}
            styles={styles}
            onClose={onClose}
            onOpenSettings={onOpenSettings}
            web={web}
            compact={compact}
          />
        ) : null}
      </Modal.Content>
    </Modal>
  );
}
