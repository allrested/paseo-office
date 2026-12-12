import { AppearanceEditor } from "./agent-appearance.js";
import { BranchForm } from "./branch-form.js";
import { HelpMeWrite } from "./help-me-write.js";
import { isHelperAgent } from "../shared/helper-text.js";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  View,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  type TextInputKeyPressEventData,
} from "react-native";
import { Text } from "./text.js";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { TextInput } from "./text.js";
import type { OfficeAgent } from "../shared/contracts.js";
import { agentTitle, answerableInOffice } from "../shared/model.js";
import { ActionButton, failureText } from "./action-button.js";
import { ImageDrafts, ImagePicker } from "./chat-compose-tools.js";
import { textAfterSend } from "./agent-card.js";
import { enterSends } from "./chat-text.js";
import { useFollowEnd } from "./follow-end.js";
import { hasTouchScreen, readPointer } from "./office-surface.js";
import { PermissionActions } from "./permission-actions.js";
import { FileDrafts, FilePicker } from "./reply-file-picker.js";
import {
  canSendReply,
  filesAfterSend,
  imagesAfterSend,
  replySend,
  type ReplyFiles,
  type ReplyImages,
} from "./reply-send.js";
import { AskCard } from "./ask-card.js";
import { CacheClockContext } from "./cache-clock-context.js";
import { cacheLine } from "./cache-text.js";
import { CommandList, SessionOptions } from "./session-extras-view.js";
import { UndoTurn } from "./undo-turn.js";
import {
  SessionButton,
  SessionDetailTabs,
  SessionHeading,
  SessionMetadata,
  SubagentRow,
  type SessionDetailTab,
} from "./session-panel-detail.js";
import {
  ANSWER_IN_WORKSPACE,
  CANNOT_ANSWER_HERE,
  EARLIER_FAILED,
  LOADING,
  SENDING_DENIES,
  UNLISTED_LINE,
  composerPlaceholder,
} from "./session-text.js";
import { SessionNotes } from "./session-notes.js";
import { SessionTranscript } from "./session-transcript.js";
import type { OfficeStyles } from "./styles.js";
import type { AgentActions } from "./use-agent-actions.js";
import { useConversation, type Conversation } from "./use-conversation.js";
import { useUiCards } from "./use-ui-cards.js";

/** What is typed in the reply box and attached to it, kept by the surface. */
export interface ReplyDraft {
  text: string;
  /** Takes an updater as well: a send that returns keeps what was typed while it was away. */
  setText(next: SetStateAction<string>): void;
  images: ReplyImages;
  setImages(next: SetStateAction<ReplyImages>): void;
  files: ReplyFiles;
  setFiles(next: SetStateAction<ReplyFiles>): void;
}

export interface SessionPanelProps {
  /** Null while the office does not list the agent: the panel says so, with Close and the way on. */
  agent: OfficeAgent | null;
  agentId: string;
  /** The reply box's text: the surface's, so it outlives the panel. */
  draft: ReplyDraft;
  /** The room's name, for the header. */
  room: string | null;
  actions: AgentActions;
  styles: OfficeStyles;
  layout: PluginSurfaceProps["layout"];
  /** Leaves the office for the agent's workspace; absent where the host cannot. */
  onOpenWorkspace: (() => void) | undefined;
  /** Opens the office's settings, for the Notes tab's link; absent where the surface cannot. */
  onOpenSettings?: () => void;
  onClose(): void;
  /** The workspace dialog already provides a close control. */
  hideClose?: boolean;
  inSheet?: boolean;
  subagents?: readonly OfficeAgent[];
  onOpenSubagent?(id: string): void;
  /** Opens another session, for the agent a branch starts; Branch is offered only with it. */
  onOpenAgent?(id: string): void;
}

type KeyPress = NativeSyntheticEvent<
  TextInputKeyPressEventData & { shiftKey?: boolean; isComposing?: boolean }
>;

/** **Branch** and its form, where the office can start the agent and the panel can open it. */
function BranchButton({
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
  caption?: "plain";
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

function Header({
  agent,
  room,
  onOpenWorkspace,
  onClose,
  hideClose,
  inSheet,
  actions,
  web,
  onOpenAgent,
  styles,
}: Pick<
  SessionPanelProps,
  | "agent"
  | "room"
  | "onOpenWorkspace"
  | "onClose"
  | "hideClose"
  | "inSheet"
  | "actions"
  | "onOpenAgent"
  | "styles"
> & { web: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded((value) => !value), []);
  const [editing, setEditing] = useState(false);
  const edit = useCallback(() => setEditing(true), []);
  const closeEditor = useCallback(() => setEditing(false), []);
  if (inSheet) {
    return (
      <View style={styles.sessions.sheetTools}>
        {!agent && <Text style={styles.muted}>{UNLISTED_LINE}</Text>}
        <View style={styles.sessions.sheetActionRow}>
          {onOpenWorkspace && (
            <SessionButton
              label="Open in workspace"
              icon="PanelsTopLeft"
              caption="button"
              onPress={onOpenWorkspace}
              styles={styles}
            />
          )}
          {agent && (
            <SessionButton
              label="Session details"
              icon={expanded ? "ChevronUp" : "ChevronDown"}
              expanded={expanded}
              caption="plain"
              onPress={toggle}
              styles={styles}
            />
          )}
        </View>
        {expanded && agent && (
          <View style={styles.sessions.sheetDetails}>
            <SessionMetadata agent={agent} styles={styles} />
            <SessionButton
              label="Customize agent"
              icon="Pencil"
              caption="plain"
              onPress={edit}
              styles={styles}
            />
            <BranchButton
              agentId={agent.id}
              actions={actions}
              web={web}
              onOpenAgent={onOpenAgent}
              caption="plain"
              styles={styles}
            />
          </View>
        )}
        {agent && editing && (
          <AppearanceEditor key={agent.id} agent={agent} styles={styles} close={closeEditor} />
        )}
      </View>
    );
  }
  return (
    <View style={styles.sessions.deskHead}>
      <View style={styles.sessions.identityRow}>
        {agent === null ? (
          <View style={styles.columnBody}>
            <Text style={styles.muted}>{UNLISTED_LINE}</Text>
          </View>
        ) : (
          <View style={styles.sessions.identity}>
            <SessionHeading agent={agent} room={room} styles={styles} />
            <SessionMetadata agent={agent} styles={styles} />
          </View>
        )}
        {agent && (
          <SessionButton label="Customize agent" icon="Pencil" onPress={edit} styles={styles} />
        )}
        {agent && (
          <BranchButton
            agentId={agent.id}
            actions={actions}
            web={web}
            onOpenAgent={onOpenAgent}
            styles={styles}
          />
        )}
        {agent && editing && (
          <AppearanceEditor key={agent.id} agent={agent} styles={styles} close={closeEditor} />
        )}
        {!hideClose && <SessionButton label="Close" icon="X" onPress={onClose} styles={styles} />}
      </View>
      {onOpenWorkspace && (
        <SessionButton
          label="Open in workspace"
          icon="ArrowUpRight"
          caption="plain"
          onPress={onOpenWorkspace}
          styles={styles}
        />
      )}
    </View>
  );
}

function Alert({ text, styles }: { text: string; styles: OfficeStyles }) {
  return (
    <View style={styles.banner}>
      <Text accessibilityRole="alert" style={styles.bannerText}>
        {text}
      </Text>
    </View>
  );
}

interface RowsProps {
  appearance?: OfficeAgent["appearance"];
  conversation: Conversation;
  steps: boolean;
  name: string;
  uiCards: boolean;
  styles: OfficeStyles;
}

/** What the list holds: its state while it has none, else Show earlier and the rows. */
function Rows({ conversation, steps, name, appearance, uiCards, styles }: RowsProps): ReactNode {
  const { status, rows } = conversation;
  if (status === "loading") return <Text style={styles.muted}>{LOADING}</Text>;
  if (status === "error") {
    return (
      <>
        <Alert text={conversation.error ?? ""} styles={styles} />
        <ActionButton
          label="Retry"
          pendingLabel="Retrying..."
          onPress={conversation.retry}
          styles={styles}
        />
      </>
    );
  }
  return (
    <>
      {conversation.earlierFailed ? <Alert text={EARLIER_FAILED} styles={styles} /> : null}
      {conversation.hasEarlier ? (
        <View style={styles.actions}>
          <ActionButton
            label="Show earlier"
            pendingLabel="Loading..."
            onPress={conversation.loadEarlier}
            disabled={conversation.loadingEarlier}
            styles={styles}
          />
        </View>
      ) : null}
      <SessionTranscript
        appearance={appearance}
        rows={rows}
        steps={steps}
        name={name}
        uiCards={uiCards}
        styles={styles}
      />
    </>
  );
}

/**
 * What the session says of its prompt cache over its composer, read again each minute: how long
 * a reply stays cheap, or what the next message reads again. Nothing with the host's setting off
 * and for an agent at work.
 */
function CacheNote({ agent, styles }: { agent: OfficeAgent; styles: OfficeStyles }) {
  const cacheClock = useContext(CacheClockContext);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (cacheClock === "off") return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [cacheClock]);
  const line = cacheLine(agent, cacheClock, now);
  if (line === null) return null;
  return (
    <View style={styles.sessions.cacheRail}>
      <Text style={line.soon ? styles.cacheSoon : styles.cacheNote}>{line.text}</Text>
    </View>
  );
}

/**
 * The scroll handlers for the tab shown. The chat and steps follow their end: opening one goes to
 * the end and follows again. Notes are read from the top, so the tab opens there, and neither its
 * scrolling nor its content changes touch the chat's follow state.
 */
function useFollowTab(
  tab: SessionDetailTab,
  scroller: ReturnType<typeof useFollowEnd>["scroller"],
  {
    onScroll,
    followEnd,
    toEnd,
  }: Pick<ReturnType<typeof useFollowEnd>, "onScroll" | "followEnd" | "toEnd">,
) {
  useEffect(() => {
    if (tab === "notes") scroller.current?.scrollTo?.({ y: 0, animated: false });
    else toEnd();
  }, [tab, scroller, toEnd]);
  const notes = tab === "notes";
  return {
    onScroll: notes ? undefined : onScroll,
    followEnd: notes ? undefined : followEnd,
  };
}

/** The session's children, each a way to open it. */
function Subagents({
  subagents,
  onOpen,
  styles,
}: {
  subagents: readonly OfficeAgent[];
  onOpen(id: string): void;
  styles: OfficeStyles;
}) {
  return (
    <>
      {subagents.length === 0 && <Text style={styles.muted}>No subagents in this session.</Text>}
      {subagents.map((child) => (
        <SubagentRow key={child.id} agent={child} onOpen={onOpen} styles={styles} />
      ))}
    </>
  );
}

interface AsksProps {
  agent: OfficeAgent;
  actions: AgentActions;
  /** Whether the panel can send the user to the agent's workspace. */
  canOpenWorkspace: boolean;
  styles: OfficeStyles;
}

/** The requests waiting on the agent: Approve and Deny where the office can answer. */
function Asks({ agent, actions, canOpenWorkspace, styles }: AsksProps) {
  return agent.permissions.map((permission) =>
    answerableInOffice(permission.kind) ? (
      <PermissionActions
        key={permission.id}
        agentId={agent.id}
        permission={permission}
        actions={actions}
        styles={styles}
        front
      />
    ) : (
      <AskCard
        key={permission.id}
        agentId={agent.id}
        permission={permission}
        actions={actions}
        fallback={canOpenWorkspace ? ANSWER_IN_WORKSPACE : CANNOT_ANSWER_HERE}
        styles={styles}
      />
    ),
  );
}

interface ComposerProps {
  agent: OfficeAgent;
  draft: ReplyDraft;
  actions: AgentActions;
  touchScreen: boolean;
  /** Shows another session: the helper's own. */
  onOpenAgent: ((id: string) => void) | undefined;
  /** Where the image and file pickers work: the team chat offers images on the web only. */
  web: boolean;
  styles: OfficeStyles;
  focused: boolean;
  setFocused(value: boolean): void;
}

function Composer({
  agent,
  draft,
  actions,
  touchScreen,
  onOpenAgent,
  web,
  styles,
  focused,
  setFocused,
}: ComposerProps) {
  const { text, setText, images, setImages, files, setFiles } = draft;
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Enter and the Send button can both fire before the first send returns.
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const focus = useCallback(() => setFocused(true), [setFocused]);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const focusInput = useCallback(() => input.current?.focus(), []);
  const blur = useCallback(() => setFocused(false), [setFocused]);
  const shell = useMemo(
    () => [styles.sessions.replyShell, focused && styles.sessions.replyFocused],
    [styles, focused],
  );
  const agentId = agent.id;
  const send = useCallback(async () => {
    const sent = text.trim();
    if (!canSendReply(text, images, reading, files) || sending.current) return;
    sending.current = true;
    setPending(true);
    try {
      // A reply to a working agent joins its turn: a plain send makes the daemon interrupt it.
      const { prompt, options } = replySend(text, images, files);
      await actions.send(agentId, prompt, options);
      setError(null);
      setText((current) => textAfterSend(current, sent));
      setImages((current) => imagesAfterSend(current, images));
      setFiles((current) => filesAfterSend(current, files));
    } catch (failure) {
      setError(failureText("Send", failure));
    }
    sending.current = false;
    setPending(false);
  }, [text, setText, images, setImages, files, setFiles, reading, actions, agentId]);
  // A failure is said under the reply field, like a send's; the button shows it is at work.
  const stop = useCallback(async () => {
    if (actions.cancel === null) return;
    setError(null);
    try {
      await actions.cancel(agentId);
    } catch (failure) {
      setError(failureText("Stop", failure));
    }
  }, [actions, agentId]);
  // Stop sits over the reply row, in the options' row where the session has one: beside Send it
  // took a third of a phone's reply field.
  const stoppable = agent.status === "running" && actions.cancel !== null;
  const stopButton = useMemo(
    () =>
      stoppable ? (
        <ActionButton label="Stop" pendingLabel="Stopping..." onPress={stop} styles={styles} />
      ) : null,
    [stoppable, stop, styles],
  );
  const hasOptions = actions.controls !== undefined && actions.setOption !== undefined;
  const onKeyPress = useCallback(
    (event: KeyPress) => {
      const { nativeEvent } = event;
      // On a touch screen Enter is a new line; an IME's Enter picks a word.
      if (touchScreen || nativeEvent.isComposing === true || !enterSends(nativeEvent)) return;
      event.preventDefault();
      void send();
    },
    [touchScreen, send],
  );
  return (
    <View style={styles.sessions.deskComposer}>
      <SessionOptions agentId={agentId} actions={actions} styles={styles} trailing={stopButton} />
      {hasOptions || stopButton === null ? null : <View style={styles.actions}>{stopButton}</View>}
      <UndoTurn agentId={agentId} running={agent.status === "running"} styles={styles} />
      <CommandList
        agentId={agentId}
        text={text}
        actions={actions}
        onPick={setText}
        styles={styles}
      />
      {images.length > 0 && <ImageDrafts draft={draft} styles={styles} />}
      {files.length > 0 && <FileDrafts draft={draft} styles={styles} />}
      {isHelperAgent({ title: agent.title }) ? null : (
        <HelpMeWrite
          composerKey={`session:${agentId}`}
          text={text}
          setText={setText}
          workspaceId={agent.workspaceId}
          provider={agent.provider}
          focusComposer={focusInput}
          onOpenSession={onOpenAgent}
          styles={styles}
        />
      )}
      <View style={shell}>
        <TextInput
          ref={input}
          accessibilityLabel="Message"
          placeholder={composerPlaceholder(agent)}
          placeholderTextColor={styles.placeholderColor}
          value={text}
          onChangeText={setText}
          onKeyPress={onKeyPress}
          onFocus={focus}
          onBlur={blur}
          multiline
          numberOfLines={Math.min(4, text.split("\n", 4).length)}
          style={styles.sessions.replyInput}
        />
        {web && <ImagePicker draft={draft} styles={styles} onReading={setReading} />}
        {web && <FilePicker draft={draft} styles={styles} onReading={setReading} />}
        <SessionButton
          label={pending ? "Sending..." : "Send"}
          icon={pending ? "Ellipsis" : "ArrowUp"}
          onPress={send}
          disabled={!canSendReply(text, images, reading, files) || pending}
          primary
          styles={styles}
        />
      </View>
      {agent.permissions.length > 0 && <Text style={styles.composerWarning}>{SENDING_DENIES}</Text>}
      {error !== null && (
        <Text accessibilityRole="alert" style={styles.actionError}>
          {error}
        </Text>
      )}
    </View>
  );
}

/** One session in the column: its header, the conversation, the requests waiting, and a reply box. */
export function SessionPanel({
  agent,
  agentId,
  draft,
  room,
  actions,
  styles,
  layout,
  onOpenWorkspace,
  onOpenSettings,
  onClose,
  hideClose,
  inSheet,
  subagents,
  onOpenSubagent,
  onOpenAgent,
}: SessionPanelProps) {
  const conversation = useConversation(agentId);
  const uiCards = useUiCards();
  const [tab, setTab] = useState<SessionDetailTab>("chat");
  const { scroller, onScroll, followEnd, toEnd } = useFollowEnd();
  const touchScreen = useMemo(
    () => hasTouchScreen(layout.platform, layout.platform === "web" ? readPointer() : null),
    [layout.platform],
  );
  const follow = useFollowTab(tab, scroller, { onScroll, followEnd, toEnd });
  const nativeDialog = inSheet && layout.platform !== "web";
  const [focused, setFocused] = useState(false);
  const [short, setShort] = useState(false);
  const measureBody = useCallback((event: LayoutChangeEvent) => {
    // Keep room for the transcript and a four-line draft on a short keyboard-open sheet.
    setShort(event.nativeEvent.layout.height < 280);
  }, []);
  const name = agent === null ? `Agent ${agentId.slice(0, 8)}` : agentTitle(agent);
  const requests = agent && (
    <Asks
      agent={agent}
      actions={actions}
      canOpenWorkspace={onOpenWorkspace !== undefined}
      styles={styles}
    />
  );
  return (
    <View style={styles.screen} onLayout={nativeDialog ? measureBody : undefined}>
      <View style={short && focused ? styles.hidden : undefined}>
        <Header
          agent={agent}
          room={room}
          onOpenWorkspace={onOpenWorkspace}
          onClose={onClose}
          hideClose={hideClose}
          inSheet={inSheet}
          actions={actions}
          web={layout.platform === "web"}
          onOpenAgent={onOpenAgent}
          styles={styles}
        />
        <SessionDetailTabs
          tab={tab}
          setTab={setTab}
          childCount={onOpenSubagent ? subagents?.length : undefined}
          styles={styles}
        />
      </View>
      <ScrollView
        ref={scroller}
        contentContainerStyle={styles.sessionList}
        onScroll={follow.onScroll}
        onContentSizeChange={follow.followEnd}
        onLayout={follow.followEnd}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
      >
        {tab === "subagents" && subagents && onOpenSubagent ? (
          <Subagents subagents={subagents} onOpen={onOpenSubagent} styles={styles} />
        ) : (
          tab !== "notes" && (
            <Rows
              appearance={agent?.appearance}
              conversation={conversation}
              steps={tab === "steps"}
              name={name}
              uiCards={uiCards}
              styles={styles}
            />
          )
        )}
        {tab === "notes" && agent && (
          <SessionNotes
            agentId={agentId}
            resting={agent.status !== "running"}
            onOpenSettings={onOpenSettings}
            styles={styles}
          />
        )}
        {nativeDialog && requests}
      </ScrollView>
      {agent === null ? null : (
        <>
          {!nativeDialog && agent.permissions.length > 0 ? (
            <View style={styles.sessions.deskAsks}>{requests}</View>
          ) : null}
          <CacheNote agent={agent} styles={styles} />
          <Composer
            focused={focused}
            setFocused={setFocused}
            agent={agent}
            draft={draft}
            actions={actions}
            touchScreen={touchScreen}
            onOpenAgent={onOpenAgent}
            web={layout.platform === "web"}
            styles={styles}
          />
        </>
      )}
    </View>
  );
}
