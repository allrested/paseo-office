import { type Appearance, AVATARS, shirtColor } from "../shared/appearance.js";
import { memo, useCallback, useContext, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./text.js";
import { Icon, Markdown } from "@getpaseo/plugin/client/ui";
import { readLobbyAssignment, type LobbyAssignment } from "../shared/lobby-assignment.js";
import { APP_FRAME_SANDBOX, appPage } from "../shared/app-page.js";
import { GenuiBlock, GenuiSessionContext } from "./genui-card.js";
import { splitUiBlocks, type UiPiece } from "../shared/ui-blocks.js";
import type { ConversationRow } from "./conversation-model.js";
import {
  NOTHING_SAID,
  UI_APP_HINT,
  UI_CARD_FAILED,
  UI_CARD_HINT,
  UI_CARD_WRITING,
  rowLabel,
  uiCardTitle,
} from "./session-text.js";
import { SentImages } from "./sent-images.js";
import { avatarInitials } from "./sessions-text.js";
import type { OfficeStyles } from "./styles.js";
import { useT } from "./ui-language.js";

type Tool = Extract<ConversationRow, { kind: "tool" }>;
interface RowProps {
  appearance?: Appearance;
  row: ConversationRow;
  name: string;
  /** A `ui` or `app` block of a reply is a card, not its source. */
  uiCards?: boolean;
  styles: OfficeStyles;
}

/** A fixed height; a taller page scrolls inside it. */
const APP_FRAME_STYLE = {
  width: "100%",
  height: 360,
  border: 0,
  borderRadius: 6,
} as const;

/** The card that names a block and says where it is drawn instead, or why it is not drawn here. */
function TitleCard({
  piece,
  hint,
  reason,
  page,
  styles,
}: {
  piece: Extract<UiPiece, { kind: "block" }>;
  hint: string;
  reason?: string | null;
  page?: string | null;
  styles: OfficeStyles;
}) {
  const s = styles.transcript;
  return (
    <View style={page ? s.uiAppCard : s.uiCard}>
      <View style={s.uiCardHead}>
        <Icon
          name={piece.language === "app" ? "AppWindow" : "LayoutGrid"}
          size={16}
          color={styles.brandIcon.color}
        />
        <View style={s.uiCardText}>
          <Text numberOfLines={2} style={s.stepTitle}>
            {uiCardTitle(piece)}
          </Text>
          <Text style={s.uiCardHint}>{hint}</Text>
          {reason ? <Text style={s.uiCardHint}>{reason}</Text> : null}
        </View>
      </View>
      {page ? (
        <iframe
          title={uiCardTitle(piece)}
          sandbox={APP_FRAME_SANDBOX}
          referrerPolicy="no-referrer"
          srcDoc={page}
          style={APP_FRAME_STYLE}
        />
      ) : null}
    </View>
  );
}

/**
 * Where a reply holds a block the Generative UI plugin draws in Paseo's own chat. A complete `ui`
 * block is drawn here by the vendored renderer; it keeps the title card while that loads and when
 * it cannot parse. An `app` block runs in a sandboxed frame in a browser.
 */
function UiCard({
  piece,
  blockKey,
  styles,
}: {
  piece: Extract<UiPiece, { kind: "block" }>;
  blockKey: string;
  styles: OfficeStyles;
}) {
  const session = useContext(GenuiSessionContext);
  const renderTitle = useCallback(
    (reason: string | null) => (
      <TitleCard
        piece={piece}
        hint={reason === null ? UI_CARD_HINT : UI_CARD_FAILED}
        reason={reason}
        styles={styles}
      />
    ),
    [piece, styles],
  );
  if (piece.language === "ui" && piece.complete) {
    const key = `office:${session?.agentId ?? ""}:${blockKey}`;
    return (
      <GenuiBlock
        source={piece.source}
        blockKey={key}
        theme={styles.theme}
        fallback={renderTitle}
      />
    );
  }
  // Only a browser can open a frame; a phone's page may run no script, so it keeps the title.
  const page =
    piece.language === "app" && piece.complete && Platform.OS === "web"
      ? appPage(piece.source)
      : null;
  let hint = UI_APP_HINT;
  if (!piece.complete) hint = UI_CARD_WRITING;
  else if (page === null) hint = UI_CARD_HINT;
  return <TitleCard piece={piece} hint={hint} page={page} styles={styles} />;
}

/** A reply's text; with `uiCards`, its `ui` and `app` blocks as cards between the prose. */
function Reply({
  text,
  rowKey,
  uiCards,
  styles,
}: {
  text: string;
  rowKey: string;
  uiCards: boolean;
  styles: OfficeStyles;
}) {
  const pieces = useMemo(() => (uiCards ? splitUiBlocks(text) : null), [text, uiCards]);
  if (pieces === null) return <Markdown>{text}</Markdown>;
  return (
    <>
      {pieces.map((piece, index) =>
        piece.kind === "text" ? (
          // Pieces keep their order while a reply streams: the index names one.
          // eslint-disable-next-line react/no-array-index-key
          <Markdown key={index}>{piece.text}</Markdown>
        ) : (
          // eslint-disable-next-line react/no-array-index-key
          <UiCard key={index} piece={piece} blockKey={`${rowKey}:${index}`} styles={styles} />
        ),
      )}
    </>
  );
}

/** One of the office's blocks under an assignment's text: other people's words, under its heading. */
function AssignmentBlock({
  heading,
  text,
  styles,
}: {
  heading: string;
  text: string;
  styles: OfficeStyles;
}) {
  const s = styles.transcript;
  return (
    <View style={s.block}>
      <Text style={s.stepTitle}>{heading}</Text>
      <Text selectable style={s.text}>
        {text}
      </Text>
    </View>
  );
}

function Assignment({
  task,
  original,
  styles,
}: {
  task: LobbyAssignment;
  original: string;
  styles: OfficeStyles;
}) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded((current) => !current), []);
  const s = styles.transcript;
  const what = task.kind === "duty" ? "Duty" : "Lobby task";
  return (
    <View style={s.assignment}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${what} ${task.id}, original message`}
        aria-expanded={expanded}
        onPress={toggle}
        style={s.disclosure}
      >
        <Icon name="ClipboardList" size={15} color={styles.brandIcon.color} />
        <Text style={s.stepTitle}>{what}</Text>
        <Text style={s.taskId}>{task.id}</Text>
        <Icon
          name={expanded ? "ChevronUp" : "ChevronDown"}
          size={14}
          color={styles.placeholderColor}
        />
      </Pressable>
      <Text selectable style={s.text}>
        {task.body}
      </Text>
      {task.waited !== undefined && (
        <AssignmentBlock heading="It waited on" text={task.waited} styles={styles} />
      )}
      {task.soFar !== undefined && (
        <AssignmentBlock heading="So far on this task" text={task.soFar} styles={styles} />
      )}
      {expanded && (
        <View style={s.raw}>
          <Text selectable style={s.code}>
            {original}
          </Text>
        </View>
      )}
    </View>
  );
}

function imageList(row: ConversationRow) {
  return row.kind === "you" ? row.imageUrls?.join("\n") : undefined;
}

function sameRow(before: RowProps, after: RowProps): boolean {
  const [a, b] = [before.row, after.row];
  return (
    before.name === after.name &&
    before.appearance?.avatar === after.appearance?.avatar &&
    before.appearance?.color === after.appearance?.color &&
    before.styles === after.styles &&
    before.uiCards === after.uiCards &&
    a.kind === b.kind &&
    a.key === b.key &&
    a.text === b.text &&
    imageList(a) === imageList(b) &&
    (a.kind !== "notice" || (b.kind === "notice" && a.tone === b.tone)) &&
    (a.kind !== "tool" || (b.kind === "tool" && a.outcome === b.outcome))
  );
}

/** Streamed messages update only their own row. Tool lines retain their accessibility labels. */
const Row = memo(function Row({ row, name, appearance, uiCards, styles }: RowProps) {
  const s = styles.transcript;
  const label = rowLabel(row, name);
  const borderColor = shirtColor(appearance);
  const avatarStyle = useMemo(
    () => [s.avatar, borderColor && { borderColor, borderWidth: 2 }],
    [s.avatar, borderColor],
  );
  switch (row.kind) {
    case "tool": {
      const status = row.outcome === "failed" ? s.danger : s.warning;
      return (
        <Text
          accessibilityLabel={label}
          selectable
          numberOfLines={1}
          style={row.outcome ? StyleSheet.compose(s.code, status) : s.code}
        >
          {row.text}
        </Text>
      );
    }
    case "notice": {
      const danger = row.tone === "danger";
      return (
        <View style={danger ? StyleSheet.compose(s.notice, s.errorNotice) : s.notice}>
          <Text
            accessibilityLabel={label}
            accessibilityRole={danger ? "alert" : undefined}
            selectable
            style={danger ? StyleSheet.compose(s.text, s.danger) : styles.chatMeta}
          >
            {row.text}
          </Text>
        </View>
      );
    }
    case "you": {
      const task = readLobbyAssignment(row.text);
      if (task && !row.imageUrls?.length)
        return <Assignment task={task} original={row.text} styles={styles} />;
      return (
        <View accessibilityLabel={label} style={s.outgoing}>
          <Text style={s.name}>You</Text>
          {row.imageUrls && <SentImages urls={row.imageUrls} styles={styles} />}
          <Text selectable style={s.text}>
            {row.text}
          </Text>
        </View>
      );
    }
    case "agent":
      return (
        <View accessibilityLabel={label} style={s.assistant}>
          <View style={s.speaker}>
            <View aria-hidden style={avatarStyle}>
              <Text style={s.initials}>
                {appearance?.avatar ? AVATARS[appearance.avatar] : avatarInitials(name)}
              </Text>
            </View>
            <Text style={s.name}>{name}</Text>
          </View>
          <Reply text={row.text} rowKey={row.key} uiCards={uiCards === true} styles={styles} />
        </View>
      );
  }
}, sameRow);

export function ToolRun({
  rows,
  name,
  styles,
}: {
  rows: Tool[];
  name: string;
  styles: OfficeStyles;
}) {
  const [expanded, setExpanded] = useState(false);
  const [hovered, setHovered] = useState(false);
  const t = useT();
  const toggle = useCallback(() => setExpanded((current) => !current), []);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  const s = styles.transcript;
  return (
    <View style={s.steps}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(`${rows.length} tool steps`)}
        aria-expanded={expanded}
        onPress={toggle}
        onHoverIn={enter}
        onHoverOut={leave}
        style={hovered ? StyleSheet.compose(s.stepButton, s.pressed) : s.stepButton}
      >
        <Icon name="Terminal" size={14} color={styles.placeholderColor} />
        <Text style={s.stepTitle}>{`${rows.length} tool steps`}</Text>
        <Icon
          name={expanded ? "ChevronUp" : "ChevronDown"}
          size={14}
          color={styles.placeholderColor}
        />
      </Pressable>
      {expanded && (
        <View style={s.stepList}>
          {rows.map((row) => (
            <Row key={row.key} row={row} name={name} styles={styles} />
          ))}
        </View>
      )}
    </View>
  );
}

/** Errors and canceled steps remain in chronological order even when the surrounding run is folded. */
function displayRows(
  rows: readonly ConversationRow[],
  steps: boolean,
): (ConversationRow | Tool[])[] {
  if (steps) return rows.filter((row) => row.kind === "tool" || row.kind === "notice");
  const result: (ConversationRow | Tool[])[] = [];
  let run: Tool[] | null = null;
  for (const row of rows) {
    if (row.kind === "tool" && !row.outcome) {
      if (run === null) {
        run = [];
        result.push(run);
      }
      run.push(row);
    } else {
      run = null;
      result.push(row);
    }
  }
  return result;
}

export function SessionTranscript({
  appearance,
  rows,
  steps,
  name,
  uiCards,
  styles,
}: {
  rows: readonly ConversationRow[];
  appearance?: Appearance;
  steps: boolean;
  name: string;
  uiCards?: boolean;
  styles: OfficeStyles;
}) {
  const entries = useMemo(() => displayRows(rows, steps), [rows, steps]);
  if (!entries.length)
    return (
      <Text style={styles.muted}>{steps ? "No steps in the loaded history." : NOTHING_SAID}</Text>
    );
  return (
    <View style={steps ? styles.transcript.steps : styles.transcript.messages}>
      {entries.map((entry) => {
        if (Array.isArray(entry) && entry.length > 1)
          return <ToolRun key={entry[0].key} rows={entry} name={name} styles={styles} />;
        const row = Array.isArray(entry) ? entry[0] : entry;
        return (
          <Row
            appearance={appearance}
            key={row.key}
            row={row}
            name={name}
            uiCards={uiCards}
            styles={styles}
          />
        );
      })}
    </View>
  );
}
