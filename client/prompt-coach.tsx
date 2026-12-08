import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Text } from "./text.js";
import { CHAT_TEXT_MAX, rewriteRpc } from "../shared/contracts.js";
import { REWRITE_PHOTOS_MAX, REWRITE_TEXT_MAX } from "../shared/rewrite-text.js";
import { officeHostSettings } from "../shared/settings.js";
import { coach, numberTasks, type PromptHint } from "../shared/upstream/prompt-coach.js";
import type { ChatDraft } from "./office-link.js";
import type { OfficeStyles } from "./styles.js";
import { ActionButton } from "./action-button.js";
import { useT, useUiLanguage } from "./ui-language.js";

const REWRITE = "Rewrite it clearly";
const TOO_LONG = "This draft is too long to rewrite: 2,000 characters at most.";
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
  const [problem, setProblem] = useState<string | null>(null);
  const t = useT();
  const language = useUiLanguage();
  const askRewrite = useRpc(rewriteRpc);
  // What the box holds now, and whether this helper is still on screen: a late answer reads both.
  const latest = useRef(text);
  const mounted = useRef(true);
  useEffect(() => {
    latest.current = text;
  }, [text]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // A suggestion appears after a pause. New input always takes precedence over an earlier one.
  useEffect(() => {
    const timer = setTimeout(() => setSettled({ text, photos, quoted }), 400);
    return () => clearTimeout(timer);
  }, [text, photos, quoted]);
  useEffect(() => {
    if (edit && edit.after !== text) setEdit(null);
  }, [edit, text]);
  // A refusal belongs to the text it was given for.
  useEffect(() => setProblem(null), [text]);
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
  const rewrite = useCallback(async () => {
    setProblem(null);
    if (text.length > REWRITE_TEXT_MAX) {
      setProblem(TOO_LONG);
      return;
    }
    const answer = await askRewrite({
      text,
      language,
      photos: Math.min(photos, REWRITE_PHOTOS_MAX),
    });
    // Only over the very text that was sent: anything typed, sent or switched since wins.
    if (!mounted.current || latest.current !== text) return;
    if (!answer.ok) {
      setProblem(answer.problem);
      return;
    }
    if (answer.text.length > CHAT_TEXT_MAX) {
      setProblem(TOO_BIG);
      return;
    }
    if (answer.text === text) return;
    setEdit({ before: text, after: answer.text });
    setText((now) => (now === text ? answer.text : now));
  }, [askRewrite, language, photos, text, setText]);
  if (edit?.after === text)
    return (
      <View style={styles.actions}>
        <ActionButton
          label="Undo suggestion"
          pendingLabel="Undoing…"
          onPress={undo}
          styles={styles}
        />
      </View>
    );
  const tip = next && next.text.length <= CHAT_TEXT_MAX ? next : null;
  const canRewrite = rewriteOn && text.trim() !== "";
  if (!tip && !canRewrite) return null;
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
        {canRewrite ? (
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
          {t(problem)}
        </Text>
      )}
    </View>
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
  const rewriteOn = settings.status === "ready" && settings.values.rewriteProvider.trim() !== "";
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
