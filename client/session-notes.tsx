import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Text, TextInput } from "./text.js";
import { useRpc } from "@getpaseo/plugin/client";
import { sessionNotesRpc } from "../shared/contracts.js";
import { SESSION_NOTES_MAX, type SessionNote } from "../shared/session-notes.js";
import { ActionButton } from "./action-button.js";
import { SessionButton } from "./session-panel-detail.js";
import type { OfficeStyles } from "./styles.js";

// The plugin kit has no confirm dialog; as in the janitor, a second press within this window is
// the yes.
const CONFIRM_MS = 5000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "Said just now", "Said 12m ago", "Said 2h ago", "Said 3d ago". */
export function saidText(said: number, now: number): string {
  const ms = Math.max(0, now - said);
  if (ms < MINUTE) return "Said just now";
  if (ms < HOUR) return `Said ${Math.floor(ms / MINUTE)}m ago`;
  if (ms < DAY) return `Said ${Math.floor(ms / HOUR)}h ago`;
  return `Said ${Math.floor(ms / DAY)}d ago`;
}

interface Listed {
  notes: SessionNote[];
  host: string;
  can: boolean;
}

/** What a change sends: the rest of the RPC's input is this panel's agent. */
type Change =
  | { op: "add"; text: string }
  | { op: "edit"; id: string; text: string }
  | { op: "delete"; id: string }
  | { op: "say"; id: string; confirm: boolean };

type Apply = (change: Change) => Promise<boolean>;

interface RowProps {
  note: SessionNote;
  resting: boolean;
  apply: Apply;
  styles: OfficeStyles;
}

function NoteRow({ note, resting, apply, styles }: RowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.text);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  const { id } = note;
  const say = useCallback(async () => {
    // A resting agent is given a prompt, which starts a turn: the first press only asks.
    if (resting && !armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    await apply({ op: "say", id, confirm: resting });
  }, [resting, armed, apply, id]);
  const startEdit = useCallback(() => {
    setDraft(note.text);
    setEditing(true);
  }, [note.text]);
  const cancel = useCallback(() => setEditing(false), []);
  const save = useCallback(async () => {
    if (await apply({ op: "edit", id, text: draft })) setEditing(false);
  }, [apply, id, draft]);
  const remove = useCallback(async () => {
    await apply({ op: "delete", id });
  }, [apply, id]);
  if (editing) {
    return (
      <View style={styles.sheetField}>
        <TextInput
          accessibilityLabel="Edit note"
          value={draft}
          onChangeText={setDraft}
          multiline
          style={styles.input}
        />
        <View style={styles.actions}>
          <ActionButton label="Save" pendingLabel="Saving..." onPress={save} styles={styles} />
          <ActionButton label="Cancel" pendingLabel="Cancel" onPress={cancel} styles={styles} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.sheetField}>
      <Text style={styles.sheetText} selectable>
        {note.text}
      </Text>
      {note.said === undefined ? null : (
        <Text style={styles.rowMeta}>{saidText(note.said, Date.now())}</Text>
      )}
      <View style={styles.actions}>
        <ActionButton
          label={resting ? "Say now (starts a turn)" : "Say now"}
          pendingLabel="Sending..."
          name="Say now"
          target={note.text}
          onPress={say}
          styles={styles}
        />
        <ActionButton
          label="Edit"
          pendingLabel="Edit"
          name="Edit"
          target={note.text}
          onPress={startEdit}
          styles={styles}
        />
        <ActionButton
          label="Delete"
          pendingLabel="Deleting..."
          name="Delete"
          target={note.text}
          onPress={remove}
          styles={styles}
        />
      </View>
      {armed ? (
        <Text accessibilityRole="alert" style={styles.rowMeta}>
          {`Press again within ${CONFIRM_MS / 1000} s. The agent is at rest, so this starts a turn.`}
        </Text>
      ) : null}
    </View>
  );
}

export interface SessionNotesProps {
  agentId: string;
  /** Not working now: Say now starts a turn. */
  resting: boolean;
  /** Absent where the surface cannot open Settings. */
  onOpenSettings: (() => void) | undefined;
  styles: OfficeStyles;
}

/**
 * The Notes tab: the host's pinned notes as they are, read-only, then this session's own notes
 * with what can be done to each, and a field for a new one. The host owns the rules (500
 * characters, 12 notes); a refusal is shown as it answers.
 */
export function SessionNotes({ agentId, resting, onOpenSettings, styles }: SessionNotesProps) {
  const call = useRpc(sessionNotesRpc);
  const [listed, setListed] = useState<Listed | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [text, setText] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Kept in a ref: the list is read again for another agent, not when the call's identity changes.
  const calling = useRef(call);
  calling.current = call;
  // A reply for an agent the tab has moved on from is not shown.
  const current = useRef(agentId);
  current.current = agentId;
  const ask = useCallback(
    async (input: { op: "list" } | Change): Promise<boolean> => {
      try {
        const answer = await calling.current({ ...input, agentId } as Parameters<typeof call>[0]);
        if (!mounted.current || current.current !== agentId) return false;
        if (answer.ok) {
          setListed({ notes: answer.notes, host: answer.host, can: answer.can });
          setProblem(null);
        } else {
          setProblem(answer.problem);
        }
        return answer.ok;
      } catch (failure) {
        if (mounted.current && current.current === agentId) {
          setProblem(failure instanceof Error ? failure.message : String(failure));
        }
        return false;
      }
    },
    [agentId],
  );
  useEffect(() => {
    setListed(null);
    setProblem(null);
    setText("");
    void ask({ op: "list" });
  }, [ask]);
  const add = useCallback(async () => {
    if (await ask({ op: "add", text })) setText("");
  }, [ask, text]);
  if (listed === null) {
    return problem === null ? (
      <Text style={styles.muted}>Loading...</Text>
    ) : (
      <Text accessibilityRole="alert" style={styles.actionError}>
        {problem}
      </Text>
    );
  }
  return (
    <View style={styles.sheet}>
      <View style={styles.sheetField}>
        <Text accessibilityRole="header" style={styles.sheetLabel}>
          Pinned by the host
        </Text>
        <Text style={listed.host === "" ? styles.muted : styles.sheetText} selectable>
          {listed.host === "" ? "No pinned notes on this host." : listed.host}
        </Text>
        {onOpenSettings ? (
          <SessionButton
            label="Open settings"
            icon="Settings"
            caption="plain"
            onPress={onOpenSettings}
            styles={styles}
          />
        ) : null}
      </View>
      {listed.can ? (
        <>
          <Text accessibilityRole="header" style={styles.sheetLabel}>
            This session&apos;s notes
          </Text>
          {listed.notes.length === 0 ? (
            <Text style={styles.muted}>No notes on this session yet.</Text>
          ) : null}
          {listed.notes.map((note) => (
            <NoteRow key={note.id} note={note} resting={resting} apply={ask} styles={styles} />
          ))}
          <View style={styles.sheetField}>
            <TextInput
              accessibilityLabel="New note"
              placeholder="A note for this session"
              placeholderTextColor={styles.placeholderColor}
              value={text}
              onChangeText={setText}
              multiline
              style={styles.input}
            />
            <Text style={styles.rowMeta}>{`${listed.notes.length} of ${SESSION_NOTES_MAX}`}</Text>
            <View style={styles.actions}>
              <ActionButton label="Add" pendingLabel="Adding..." onPress={add} styles={styles} />
            </View>
          </View>
        </>
      ) : (
        <Text style={styles.muted}>This host cannot keep notes on a session.</Text>
      )}
      {problem === null ? null : (
        <Text accessibilityRole="alert" style={styles.actionError}>
          {problem}
        </Text>
      )}
    </View>
  );
}
