import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, StyleSheet } from "react-native";
import { copyText, useToast } from "@getpaseo/plugin/client/ui";
import { Text, TextInput } from "./text.js";
import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import {
  helperCancelRpc,
  helperCloseRpc,
  helperFollowUpRpc,
  helperSubscription,
  type HelperEvent,
  type HelperView,
} from "../shared/contracts.js";
import { HELPER_FOLLOW_UP_MAX } from "../shared/helper-text.js";
import { ActionButton } from "./action-button.js";
import { applyView, claimOf, dropClaim, patchClaim, type Claim } from "./helper-claims.js";
import {
  atBlocksUse,
  atPaths,
  draftUnchanged,
  elapsedText,
  ended,
  heldFrom,
  inTurn,
  sourceGroups,
  sourceLines,
  SOURCE_KIND_WORD,
} from "./helper-text.js";
import type { OfficeStyles } from "./styles.js";
import { useLanguage, useT } from "./ui-language.js";

const NO_INPUT = {};

const layout = StyleSheet.create({
  card: { padding: 12, gap: 12 },
  columns: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  column: { flexGrow: 1, flexShrink: 1, flexBasis: 240, minWidth: 0, gap: 4 },
  line: { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" },
  box: { minHeight: 120 },
  announce: { position: "absolute", width: 1, height: 1, overflow: "hidden", opacity: 0 },
});

// The words the card says; each has its place in the three language tables.
export const HELPER_TITLE = "Prompt helper";
const WORKING = "Writing the prompt...";
const APPROVAL =
  "The helper is waiting for your approval. Answer it where approvals show, in the Sessions tab or in its session: this card does not answer it.";
const READY = "The prompt is ready.";
const YOUR_DRAFT = "Your draft";
const PROPOSAL = "Proposal";
const SOURCES = "Sources";
const NOTHING_READ = "Nothing was read, so this proposal is a guess from your draft alone.";
const STREAMER_SOURCES =
  "Streamer mode is on, so only the kinds of what was read are shown, not their names.";
const STREAMER_NOTES =
  "Streamer mode is on, so the helper's notes are hidden. Turn it off in the office's settings to read them.";
const NOTES = "The helper's notes";
const HELPER_SAID = "The helper's answer";
const NO_PROPOSAL = "The helper did not write a prompt.";
const CUT_NOTE = "The proposal was longer than 8,000 characters and is cut.";
const AT_WARNING = "This prompt mentions a file with @; an agent will attach it.";
const AT_BLOCKED = "This prompt mentions a file with @, so it cannot be used. Remove the @ first.";
const DRAFT_CHANGED =
  "Your draft has changed since the helper started, so Use will not replace it.";
const KEPT_NOTE =
  "Your draft changed while the helper worked, so the proposal was not put into the composer. Copy it from here.";
const ASK_LABEL = "What should change?";
const ASK_PLACEHOLDER = "For example: shorter, or name the test file";
const MODEL = "Model";
const OPEN_SESSION = "Open the helper's session";
const COPIED = "Copied";
const UNKNOWN_PROBLEM = "That prompt helper is not known. It may have been closed.";

/** A helper's events go to the claim that holds it; one for a helper nobody holds is dropped. */
function useHelperEvents(composerKey: string, helperId: string) {
  const onEvent = useCallback(
    (event: HelperEvent) => {
      if (event.type === "helper") {
        applyView(event.helper, (before) => heldFrom(event.helper, before));
        return;
      }
      const view = event.helpers.find((entry) => entry.helperId === helperId);
      if (view !== undefined) {
        applyView(view, (before) => heldFrom(view, before));
        return;
      }
      // The office forgot it (a restart, or 30 minutes after it ended): say so, once.
      const claim = claimOf(composerKey);
      if (claim !== null && !ended(claim.view.state)) {
        patchClaim(composerKey, {
          view: { ...claim.view, state: "failed", pending: 0, problem: UNKNOWN_PROBLEM },
        });
      }
    },
    [composerKey, helperId],
  );
  useSubscription(helperSubscription, NO_INPUT, onEvent);
}

/** The elapsed time of the turn in hand, ticking every second while the helper works. */
function useElapsed(view: HelperView): number {
  const [received, setReceived] = useState(() => Date.now());
  const [now, setNow] = useState(received);
  useEffect(() => {
    const arrived = Date.now();
    setReceived(arrived);
    setNow(arrived);
    if (!inTurn(view.state)) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [view]);
  return Math.max(0, view.now - view.startedAt) + Math.max(0, now - received);
}

interface StyleProps {
  styles: OfficeStyles;
}

function Sources({ view, streamer, styles }: StyleProps & { view: HelperView; streamer: boolean }) {
  const lines = useMemo(() => sourceLines(view.sources, streamer), [view.sources, streamer]);
  const groups = useMemo(() => sourceGroups(view.sources), [view.sources]);
  const t = useT();
  let body;
  if (lines.length === 0) body = <Text style={styles.muted}>{NOTHING_READ}</Text>;
  else if (streamer) {
    body = (
      <>
        {groups.map((group) => (
          <View key={group.kind} style={layout.line}>
            <Text style={styles.muted}>{SOURCE_KIND_WORD[group.kind]}</Text>
            <Text style={styles.muted}>{group.count}</Text>
          </View>
        ))}
        <Text style={styles.fieldHint}>{STREAMER_SOURCES}</Text>
      </>
    );
  } else {
    body = lines.map((line) => (
      <View key={line.key} style={layout.line}>
        <Text style={styles.fieldHint}>{SOURCE_KIND_WORD[line.kind]}</Text>
        <Text style={styles.muted}>{line.label ?? ""}</Text>
      </View>
    ));
  }
  return (
    <View style={layout.column} role="group" aria-label={t(SOURCES)}>
      <Text style={styles.sheetLabel}>{SOURCES}</Text>
      {body}
    </View>
  );
}

/** Text the helper wrote after the prompt, or all it said: hidden with Streamer mode, as it names what was read. */
function Words({
  title,
  text,
  streamer,
  styles,
}: StyleProps & { title: string; text: string; streamer: boolean }) {
  return (
    <View style={layout.column}>
      <Text style={styles.sheetLabel}>{title}</Text>
      {streamer ? (
        <Text style={styles.fieldHint}>{STREAMER_NOTES}</Text>
      ) : (
        <Text selectable style={styles.muted}>
          {text}
        </Text>
      )}
    </View>
  );
}

interface CompareProps extends StyleProps {
  view: HelperView;
  draft: string;
  edited: string;
  setEdited(next: string): void;
  streamer: boolean;
}

/** The owner's draft and the proposal, side by side; stacked where the card is narrow. */
function Compare({ view, draft, edited, setEdited, streamer, styles }: CompareProps) {
  const box = useMemo(() => [styles.input, layout.box], [styles]);
  const answer = view.state === "no_proposal";
  return (
    <View style={layout.columns}>
      <View style={layout.column}>
        <Text style={styles.sheetLabel}>{YOUR_DRAFT}</Text>
        <TextInput
          accessibilityLabel={YOUR_DRAFT}
          multiline
          editable={false}
          value={draft}
          style={box}
        />
      </View>
      {answer ? (
        <Words title={HELPER_SAID} text={view.text ?? ""} streamer={streamer} styles={styles} />
      ) : (
        <View style={layout.column}>
          <Text style={styles.sheetLabel}>{PROPOSAL}</Text>
          {/* Plain text in a box: never drawn as markdown or HTML. */}
          <TextInput
            accessibilityLabel={PROPOSAL}
            multiline
            editable={view.state === "proposal"}
            value={edited}
            onChangeText={setEdited}
            style={box}
          />
        </View>
      )}
    </View>
  );
}

function Working({
  view,
  onCancel,
  styles,
}: StyleProps & { view: HelperView; onCancel(): Promise<void> }) {
  const elapsed = useElapsed(view);
  return (
    <View style={layout.line}>
      <Text style={styles.muted}>{WORKING}</Text>
      <Text style={styles.muted} accessibilityLiveRegion="none">
        {elapsedText(elapsed)}
      </Text>
      <ActionButton
        label="Cancel"
        pendingLabel="Cancelling..."
        onPress={onCancel}
        styles={styles}
      />
    </View>
  );
}

interface ActionsInput {
  composerKey: string;
  claim: Claim;
  text: string;
  setText(next: string): void;
  edited: string;
  request: string;
  setRequest(next: string): void;
  focusComposer(): void;
  onOpenSession: ((agentId: string) => void) | undefined;
}

/** What the card's buttons do: the calls to the office, and what each leaves of the claim. */
function useHelperActions({
  composerKey,
  claim,
  text,
  setText,
  edited,
  request,
  setRequest,
  focusComposer,
  onOpenSession,
}: ActionsInput) {
  const followUp = useRpc(helperFollowUpRpc);
  const cancel = useRpc(helperCancelRpc);
  const close = useRpc(helperCloseRpc);
  const language = useLanguage();
  const toast = useToast();
  const t = useT();
  const { helperId } = claim;
  const finish = useCallback(() => {
    dropClaim(composerKey);
    focusComposer();
  }, [composerKey, focusComposer]);
  // A helper the office no longer knows has nothing left to archive.
  const archive = useCallback(
    async (action: "use" | "discard") => {
      await close({ helperId, action }).catch(() => undefined);
    },
    [close, helperId],
  );
  const use = useCallback(async () => {
    const unchanged = draftUnchanged(text, claim.draft);
    await archive("use");
    if (unchanged) {
      setText(edited);
      finish();
    } else patchClaim(composerKey, { kept: edited });
  }, [text, claim.draft, archive, setText, edited, finish, composerKey]);
  const discard = useCallback(async () => {
    await archive("discard");
    finish();
  }, [archive, finish]);
  const state = claim.view.state;
  const dismiss = useCallback(async () => {
    // The office archives a refused or cancelled helper itself; a failed one may still be open.
    if (state === "failed") await archive("discard");
    finish();
  }, [state, archive, finish]);
  const stop = useCallback(async () => {
    const result = await cancel({ helperId });
    if (!result.ok) throw new Error(result.problem);
    applyView(result.helper, (before) => heldFrom(result.helper, before));
  }, [cancel, helperId]);
  const ask = useCallback(async () => {
    const result = await followUp({ helperId, text: request.trim(), language });
    if (!result.ok) throw new Error(result.problem);
    applyView(result.helper, (before) => heldFrom(result.helper, before));
    setRequest("");
  }, [followUp, helperId, request, language, setRequest]);
  const copy = useCallback(async () => {
    await copyText(claim.kept ?? edited);
    toast.show(t(COPIED));
  }, [claim.kept, edited, toast, t]);
  const openSession = useCallback(() => {
    patchClaim(composerKey, { hidden: true });
    onOpenSession?.(helperId);
  }, [composerKey, onOpenSession, helperId]);
  return { use, discard, dismiss, stop, ask, copy, finish, openSession };
}

/** The proposal kept to copy, after Use found the draft changed. */
function Kept({
  proposal,
  onCopy,
  onDismiss,
  styles,
}: StyleProps & { proposal: string; onCopy(): Promise<void>; onDismiss(): void }) {
  const t = useT();
  return (
    <View style={styles.card} role="region" aria-label={t(HELPER_TITLE)}>
      <View style={layout.card}>
        <Text style={styles.sheetLabel}>{PROPOSAL}</Text>
        <Text style={styles.composerWarning}>{KEPT_NOTE}</Text>
        <TextInput
          accessibilityLabel={PROPOSAL}
          multiline
          editable={false}
          value={proposal}
          style={styles.input}
        />
        <View style={styles.actions}>
          <ActionButton
            label="Copy"
            pendingLabel="Copying..."
            primary
            onPress={onCopy}
            styles={styles}
          />
          <ActionButton
            label="Dismiss"
            pendingLabel="Dismissing..."
            onPress={onDismiss}
            styles={styles}
          />
        </View>
      </View>
    </View>
  );
}

/** What is said of an `@` file in the proposal and of a draft that has moved on. */
function Cautions({ edited, changed, styles }: StyleProps & { edited: string; changed: boolean }) {
  const mentions = useMemo(() => atPaths(edited), [edited]);
  return (
    <>
      {mentions.length > 0 && (
        <Text accessibilityRole="alert" style={styles.composerWarning}>
          {atBlocksUse(edited) ? AT_BLOCKED : AT_WARNING}
        </Text>
      )}
      {changed && <Text style={styles.composerWarning}>{DRAFT_CHANGED}</Text>}
    </>
  );
}

/** Focus and a polite announcement when the answer arrives; nothing for a card that was only reopened. */
function useArrival(state: HelperView["state"]) {
  const top = useRef<View>(null);
  const [announce, setAnnounce] = useState("");
  const before = useRef(state);
  useEffect(() => {
    const was = before.current;
    before.current = state;
    if (was === state) return;
    if (state === "proposal" || state === "no_proposal") {
      setAnnounce(READY);
      top.current?.focus();
    } else setAnnounce("");
  }, [state]);
  return { top, announce };
}

interface CardProps extends StyleProps {
  composerKey: string;
  claim: Claim;
  /** The composer's text now; Use needs it to be what the helper was given. */
  text: string;
  setText(next: string): void;
  focusComposer(): void;
  onOpenSession: ((agentId: string) => void) | undefined;
  streamer: boolean;
}

export function HelperCard(props: CardProps) {
  const { composerKey, claim, text, streamer, styles } = props;
  const { view, held } = claim;
  useHelperEvents(composerKey, claim.helperId);
  const t = useT();
  // A new proposal replaces the box's text, edits and all: it is a different answer.
  const proposalText = view.proposal ?? held?.proposal ?? "";
  const [edited, setEdited] = useState(proposalText);
  useEffect(() => setEdited(proposalText), [proposalText]);
  const [request, setRequest] = useState("");
  const { top, announce } = useArrival(view.state);
  // Archived somewhere else: there is nothing left to show.
  useEffect(() => {
    if (view.state === "closed") dropClaim(composerKey);
  }, [view.state, composerKey]);
  const run = useHelperActions({ ...props, edited, request, setRequest });

  if (claim.kept !== null) {
    return <Kept proposal={claim.kept} onCopy={run.copy} onDismiss={run.finish} styles={styles} />;
  }
  const working = inTurn(view.state);
  const atRest = view.state === "proposal" || view.state === "no_proposal";
  // While a request for changes is out the old proposal stays in sight, read-only.
  const compare = working ? proposalText !== "" : atRest;
  const proposed = view.state === "proposal";
  const blocked = atBlocksUse(edited);
  return (
    <View style={styles.card} role="region" aria-label={t(HELPER_TITLE)} aria-busy={working}>
      <View style={layout.card}>
        {/* Focus lands here when the proposal arrives; it is not a stop in the tab order. */}
        <View ref={top} tabIndex={-1}>
          <Text accessibilityRole="header" style={styles.sheetLabel}>
            {HELPER_TITLE}
          </Text>
        </View>
        {/* Said once when the answer arrives, never on a reopened card. */}
        <Text accessibilityLiveRegion="polite" style={layout.announce}>
          {announce}
        </Text>
        {working && <Working view={view} onCancel={run.stop} styles={styles} />}
        <Status view={view} styles={styles} />
        {compare && (
          <Compare
            view={view}
            draft={claim.draft}
            edited={edited}
            setEdited={setEdited}
            streamer={streamer}
            styles={styles}
          />
        )}
        {view.state === "no_proposal" && <Text style={styles.muted}>{NO_PROPOSAL}</Text>}
        {view.cut && proposed && <Text style={styles.fieldHint}>{CUT_NOTE}</Text>}
        {(compare || working) && (
          <View style={layout.columns}>
            <Sources view={view} streamer={streamer} styles={styles} />
            {view.notes !== null && proposed && (
              <Words title={NOTES} text={view.notes} streamer={streamer} styles={styles} />
            )}
          </View>
        )}
        {proposed && (
          <Cautions edited={edited} changed={!draftUnchanged(text, claim.draft)} styles={styles} />
        )}
        {atRest && <AskField request={request} setRequest={setRequest} styles={styles} />}
        <Buttons
          state={view.state}
          useDisabled={edited.trim() === "" || blocked}
          askDisabled={request.trim() === ""}
          run={run}
          canOpen={props.onOpenSession !== undefined}
          styles={styles}
        />
        <View style={layout.line}>
          <Text style={styles.fieldHint}>{MODEL}</Text>
          <Text style={styles.muted}>{view.provider}</Text>
        </View>
      </View>
    </View>
  );
}

/** A request waiting in the approval UI, or why the helper ended. */
function Status({ view, styles }: StyleProps & { view: HelperView }) {
  return (
    <>
      {view.pending > 0 && <Text style={styles.composerWarning}>{APPROVAL}</Text>}
      {ended(view.state) && view.problem !== null && (
        <Text accessibilityRole="alert" style={styles.actionError}>
          {view.problem}
        </Text>
      )}
    </>
  );
}

function AskField({
  request,
  setRequest,
  styles,
}: StyleProps & { request: string; setRequest(next: string): void }) {
  return (
    <View style={styles.sheetField}>
      <Text style={styles.sheetLabel}>{ASK_LABEL}</Text>
      <TextInput
        accessibilityLabel={ASK_LABEL}
        placeholder={ASK_PLACEHOLDER}
        placeholderTextColor={styles.placeholderColor}
        multiline
        value={request}
        onChangeText={setRequest}
        maxLength={HELPER_FOLLOW_UP_MAX}
        style={styles.fieldInput}
      />
    </View>
  );
}

interface ButtonsProps extends StyleProps {
  state: HelperView["state"];
  useDisabled: boolean;
  askDisabled: boolean;
  run: ReturnType<typeof useHelperActions>;
  canOpen: boolean;
}

function Buttons({ state, useDisabled, askDisabled, run, canOpen, styles }: ButtonsProps) {
  const atRest = state === "proposal" || state === "no_proposal";
  return (
    <View style={styles.actions}>
      {state === "proposal" && (
        <ActionButton
          label="Use"
          pendingLabel="Using..."
          primary
          disabled={useDisabled}
          onPress={run.use}
          styles={styles}
        />
      )}
      {atRest && (
        <>
          <ActionButton
            label="Ask for changes"
            pendingLabel="Asking..."
            disabled={askDisabled}
            onPress={run.ask}
            styles={styles}
          />
          <ActionButton
            label="Discard"
            pendingLabel="Discarding..."
            onPress={run.discard}
            styles={styles}
          />
        </>
      )}
      {ended(state) && (
        <ActionButton
          label="Dismiss"
          pendingLabel="Dismissing..."
          onPress={run.dismiss}
          styles={styles}
        />
      )}
      {canOpen && !ended(state) && (
        <ActionButton
          label={OPEN_SESSION}
          pendingLabel={OPEN_SESSION}
          onPress={run.openSession}
          styles={styles}
        />
      )}
    </View>
  );
}
