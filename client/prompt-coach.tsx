import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Text } from "./text.js";
import { CHAT_TEXT_MAX, rewriteRpc } from "../shared/contracts.js";
import { REWRITE_PHOTOS_MAX, rewriteCapable } from "../shared/rewrite-text.js";
import { officeHostSettings } from "../shared/settings.js";
import { coach, numberTasks, type PromptHint } from "../shared/upstream/prompt-coach.js";
import type { ChatDraft } from "./office-link.js";
import type { OfficeStyles } from "./styles.js";
import { ActionButton } from "./action-button.js";
import { useMounted } from "./task-card.js";
import { useUiLanguage } from "./ui-language.js";

const REWRITE = "Rewrite it clearly";
const DONE = "Rewritten. Undo is available.";
const TOO_BIG = "The rewrite is longer than a message can hold, so it was not used.";

interface Suggestion {
  note: string;
  action: string;
  text: string;
}

function suggestion(hint: PromptHint, draft: string): Suggestion {
  const text = draft.trimEnd();
  switch (hint.id) {
    case "photoBare":
      return {
        note: "What should the session look for in the image?",
        action: "Describe the goal",
        text: `${text}\nIn the image, look for `.trimStart(),
      };
    case "dangling":
      return {
        note: `Where can the session find “${hint.phrase}”?`,
        action: "Add a reference",
        text: `${text}\nFile or section: `,
      };
    case "vague":
      return {
        note: `What would “${hint.phrase}” look like when it’s done?`,
        action: "Add criteria",
        text: `${text}\nDone when: `,
      };
    case "multi":
      return {
        note: `This message has ${hint.n} tasks.`,
        action: "Number the tasks",
        text: numberTasks(text),
      };
    case "tooShort":
      return {
        note: "What result would you like the session to produce?",
        action: "Add the result",
        text: `${text}\nExpected result: `,
      };
  }
}

interface DraftInput {
  text: string;
  photos: number;
  quoted: boolean;
}

interface Edit {
  before: string;
  after: string;
  /** Made by Rewrite: its Undo takes the focus, and a status says so. */
  rewritten?: true;
}

/**
 * Asks the host to rewrite the draft. The answer goes into the box only over the very text that
 * was sent: anything typed, sent or switched since wins, and says nothing. `applied` is told
 * what was replaced by what, for Undo.
 */
function useRewrite(
  text: string,
  photos: number,
  setText: ChatDraft["setText"],
  applied: (edit: Edit) => void,
) {
  const [problem, setProblem] = useState<string | null>(null);
  const language = useUiLanguage();
  const askRewrite = useRpc(rewriteRpc);
  // What the box holds now, and whether the helper is still on screen: a late answer reads both.
  const latest = useRef(text);
  const mounted = useMounted();
  useEffect(() => {
    latest.current = text;
  }, [text]);
  // A refusal belongs to the text it was given for.
  useEffect(() => setProblem(null), [text]);
  const rewrite = useCallback(async () => {
    setProblem(null);
    const answer = await askRewrite({
      text,
      language,
      photos: Math.min(photos, REWRITE_PHOTOS_MAX),
      // The composer holds this much: the model is told, so its answer fits.
      maxChars: CHAT_TEXT_MAX,
    });
    if (!mounted.current || latest.current !== text) return;
    if (!answer.ok) {
      setProblem(answer.problem);
      return;
    }
    // A backstop: the server cuts to `maxChars`.
    if (answer.text.length > CHAT_TEXT_MAX) {
      setProblem(TOO_BIG);
      return;
    }
    if (answer.text === text) return;
    applied({ before: text, after: answer.text, rewritten: true });
    setText((now) => (now === text ? answer.text : now));
  }, [askRewrite, language, photos, text, setText, applied, mounted]);
  return { rewrite, problem };
}

function DraftCoach({
  text,
  photos,
  quoted,
  setText,
  rewriteOn,
  styles,
}: DraftInput & Pick<ChatDraft, "setText"> & { rewriteOn: boolean; styles: OfficeStyles }) {
  const [settled, setSettled] = useState<DraftInput | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [edit, setEdit] = useState<Edit | null>(null);
  const { rewrite, problem } = useRewrite(text, photos, setText, setEdit);
  // A suggestion appears after a pause. New input always takes precedence over an earlier one.
  useEffect(() => {
    const timer = setTimeout(() => setSettled({ text, photos, quoted }), 400);
    return () => clearTimeout(timer);
  }, [text, photos, quoted]);
  useEffect(() => {
    if (edit && edit.after !== text) setEdit(null);
  }, [edit, text]);
  const ready = settled?.text === text && settled.photos === photos && settled.quoted === quoted;
  const hint = useMemo(
    () => (ready && settled ? coach(settled).find((item) => !dismissed.has(item.id)) : undefined),
    [ready, settled, dismissed],
  );
  const next = hint ? suggestion(hint, text) : null;
  const dismiss = useCallback(() => {
    if (hint) setDismissed((seen) => new Set(seen).add(hint.id));
  }, [hint]);
  const apply = useCallback(() => {
    if (!next) return;
    dismiss();
    setEdit({ before: text, after: next.text });
    setText((current) => (current === text ? next.text : current));
  }, [dismiss, next, text, setText]);
  const undo = useCallback(() => {
    if (edit) setText((current) => (current === edit.after ? edit.before : current));
    setEdit(null);
  }, [edit, setText]);
  const tip = next && next.text.length <= CHAT_TEXT_MAX ? next : null;
  const canRewrite = rewriteOn && text.trim() !== "";
  const undoable = edit?.after === text;
  const showHelper = tip !== null || canRewrite;
  if (!rewriteOn && !undoable && !showHelper) return null;
  return (
    <>
      {undoable ? (
        <View style={styles.actions}>
          <ActionButton
            label="Undo suggestion"
            pendingLabel="Undoing…"
            onPress={undo}
            focusOnMount={edit.rewritten === true}
            styles={styles}
          />
        </View>
      ) : null}
      {!undoable && showHelper ? (
        <HelperBlock
          tip={tip}
          apply={apply}
          dismiss={dismiss}
          rewrite={canRewrite ? rewrite : null}
          problem={problem}
          styles={styles}
        />
      ) : null}
      {rewriteOn ? (
        <RewriteStatus done={undoable && edit.rewritten === true} styles={styles} />
      ) : null}
    </>
  );
}

interface HelperBlockProps {
  tip: Suggestion | null;
  apply(): void;
  dismiss(): void;
  /** Null where Rewrite is not offered. */
  rewrite: (() => Promise<void>) | null;
  problem: string | null;
  styles: OfficeStyles;
}

/** A tip with its two buttons, Rewrite it clearly, and a refusal of the last rewrite. */
function HelperBlock({ tip, apply, dismiss, rewrite, problem, styles }: HelperBlockProps) {
  return (
    <View style={styles.sheetField}>
      {tip ? <Text style={styles.fieldHint}>{tip.note}</Text> : null}
      <View style={styles.actions}>
        {tip ? (
          <>
            <ActionButton
              label={tip.action}
              pendingLabel="Applying…"
              onPress={apply}
              styles={styles}
            />
            <ActionButton
              label="Dismiss tip"
              pendingLabel="Dismissing…"
              onPress={dismiss}
              styles={styles}
            />
          </>
        ) : null}
        {rewrite ? (
          <ActionButton
            label={REWRITE}
            pendingLabel="Rewriting…"
            onPress={rewrite}
            styles={styles}
          />
        ) : null}
      </View>
      {problem === null ? null : (
        <Text accessibilityRole="alert" style={styles.actionError}>
          {problem}
        </Text>
      )}
    </View>
  );
}

/** The live region is there before it has anything to say, so a screen reader hears the change. */
function RewriteStatus({ done, styles }: { done: boolean; styles: OfficeStyles }) {
  return (
    <Text role="status" aria-live="polite" style={styles.fieldHint}>
      {done ? DONE : ""}
    </Text>
  );
}

/** Analyze only a directed draft on this device. The composer remains usable while a tip is visible. */
export function PromptCoach({
  draft,
  styles,
}: {
  draft: Pick<ChatDraft, "text" | "recipient" | "replyTo" | "images" | "setText">;
  styles: OfficeStyles;
}) {
  const photos = draft.images.length;
  const settings = useSettings(officeHostSettings);
  // Until the host's settings are read it is off: nothing is offered and nothing is sent.
  const rewriteOn =
    settings.status === "ready" && rewriteCapable(settings.values.rewriteProvider.trim());
  if (!draft.recipient || (!draft.text.trim() && !photos)) return null;
  return (
    <DraftCoach
      key={draft.recipient}
      text={draft.text}
      photos={photos}
      quoted={draft.replyTo !== null}
      setText={draft.setText}
      rewriteOn={rewriteOn}
      styles={styles}
    />
  );
}
