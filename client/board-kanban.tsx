import { useCallback, useMemo, useState } from "react";
import {
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import type { Post } from "../shared/contracts.js";
import { fadeShown, type StripScroll } from "./attention-strip.js";
import { NoteCard } from "./board-sheet.js";
import { repliesOf, type TeamNamer } from "./board-text.js";
import {
  DONE_SHOWN,
  kanbanColumns,
  kanbanLayout,
  kanbanNotes,
  type KanbanColumn,
  type KanbanColumnId,
} from "./kanban-model.js";
import { CountHeading, FoldHeading } from "./lane-heading.js";
import type { OfficeStyles } from "./styles.js";
import { ClearFinished, TaskCard, ThreadButton } from "./task-card.js";
import { Text } from "./text.js";
import { useT } from "./ui-language.js";
import type { BoardActions } from "./use-board-actions.js";

export interface KanbanBoardProps {
  posts: readonly Post[];
  /** The posts of every board: a task can wait on one of another's, and a copy's replies are its lobby task's. */
  all: readonly Post[];
  /** Follow-up on a card: the board's form posts a task after it. */
  onFollowUp(id: string): void;
  name(author: string): string;
  teamName: TeamNamer;
  actions: BoardActions;
  /** The line over the Backlog on whether the office starts tasks by itself; none while it does not. */
  startLine?: string | null | undefined;
  styles: OfficeStyles;
}

interface ColumnProps {
  column: KanbanColumn;
  /** Every board's posts, replies included: a card shows the ones under its task, or its lobby task. */
  all: readonly Post[];
  onFollowUp(id: string): void;
  name(author: string): string;
  teamName: TeamNamer;
  actions: BoardActions;
  startLine?: string | null | undefined;
  styles: OfficeStyles;
}

/** What an empty lane says. Only To do and In progress show while empty, so only they have one. */
const EMPTY_LINES: Partial<Record<KanbanColumnId, string>> = {
  todo: "No to-dos waiting",
  progress: "No task is being worked on",
};

/** Done's "Clear finished". Done shows only while it holds a task, so there is one to clear. */
function ColumnClear({
  column,
  actions,
  styles,
}: Pick<ColumnProps, "column" | "actions" | "styles">) {
  const first = column.posts[0];
  if (column.id !== "done" || first === undefined) return null;
  return (
    <ClearFinished
      board={first.board}
      done={column.posts.length}
      actions={actions}
      styles={styles}
    />
  );
}

/** The Backlog's line on starting by itself, under its heading; no other lane has one. */
function ColumnLine({
  column,
  startLine,
  styles,
}: Pick<ColumnProps, "column" | "startLine" | "styles">) {
  const t = useT();
  if (column.id !== "backlog" || startLine === null || startLine === undefined) return null;
  return <Text style={styles.muted}>{t(startLine)}</Text>;
}

/**
 * A lane's cards. An empty lane says so in a line. Done shows its newest few, and Show all the
 * rest: finished work is looked up now and then, not read through.
 */
function ColumnCards({ column, all, onFollowUp, name, teamName, actions, styles }: ColumnProps) {
  const [everything, setEverything] = useState(false);
  const toggle = useCallback(() => setEverything((current) => !current), []);
  const empty = EMPTY_LINES[column.id];
  if (column.posts.length === 0) {
    return empty === undefined ? null : <Text style={styles.kanbanEmpty}>{empty}</Text>;
  }
  const limited = column.id === "done" && column.posts.length > DONE_SHOWN;
  const shown = limited && !everything ? column.posts.slice(0, DONE_SHOWN) : column.posts;
  return (
    <View style={styles.kanbanCards}>
      {shown.map((post) => (
        <TaskCard
          key={post.id}
          post={post}
          replies={repliesOf(post, all)}
          name={name}
          teamName={teamName}
          all={all}
          onFollowUp={onFollowUp}
          actions={actions}
          styles={styles}
        />
      ))}
      {limited ? (
        <ThreadButton
          label={everything ? "Show fewer" : `Show all ${column.posts.length}`}
          expanded={everything}
          onPress={toggle}
          styles={styles}
        />
      ) : null}
    </View>
  );
}

/** Side by side: a tray, sharing the width or at its own while the row scrolls. */
function SideColumn({ scrolled, ...props }: ColumnProps & { scrolled: boolean }) {
  const { column, actions, startLine, styles } = props;
  return (
    <View
      testID={`lane-${column.id}`}
      style={scrolled ? styles.kanbanLaneScrolled : styles.kanbanLane}
    >
      <View style={styles.kanbanHeading}>
        <CountHeading
          title={column.title}
          count={column.posts.length}
          needs={column.id === "needs"}
          styles={styles}
        />
        <ColumnClear column={column} actions={actions} styles={styles} />
      </View>
      <ColumnLine column={column} startLine={startLine} styles={styles} />
      <ColumnCards {...props} />
    </View>
  );
}

/**
 * Narrow: a section whose heading folds it, its cards on the sheet with no tray. Done starts
 * folded, since what is finished waits below, and so does Backlog, since what is held is not for
 * now.
 */
function StackedColumn(props: ColumnProps) {
  const { column, actions, startLine, styles } = props;
  const [open, setOpen] = useState(column.id !== "done" && column.id !== "backlog");
  const toggle = useCallback(() => setOpen((current) => !current), []);
  return (
    <View style={styles.kanbanSection}>
      <View style={styles.kanbanHeading}>
        <FoldHeading
          title={column.title}
          count={column.posts.length}
          needs={column.id === "needs"}
          open={open}
          onToggle={toggle}
          styles={styles}
        />
        <ColumnClear column={column} actions={actions} styles={styles} />
      </View>
      {/* Folded too: why the gate waits is read without unfolding what it holds. */}
      <ColumnLine column={column} startLine={startLine} styles={styles} />
      {open ? <ColumnCards {...props} /> : null}
    </View>
  );
}

const NO_SCROLL: StripScroll = { viewport: 0, content: 0, offset: 0 };

/**
 * Lanes that do not fit, in a row that scrolls. Its edge fades into the sheet on each side that
 * holds more, the trailing one until the end is reached and the leading one once it has moved,
 * so a cut lane reads as more that way and not as a fault.
 */
function ScrolledColumns({
  columns,
  ...props
}: Omit<ColumnProps, "column"> & { columns: KanbanColumn[] }) {
  const { styles } = props;
  const [scroll, setScroll] = useState<StripScroll>(NO_SCROLL);
  const layout = useCallback((event: LayoutChangeEvent) => {
    const viewport = event.nativeEvent.layout.width;
    setScroll((current) => ({ ...current, viewport }));
  }, []);
  const sized = useCallback((content: number) => {
    setScroll((current) => ({ ...current, content }));
  }, []);
  const scrolled = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offset = event.nativeEvent.contentOffset.x;
    setScroll((current) => ({ ...current, offset }));
  }, []);
  return (
    <View style={styles.kanbanScrollFrame}>
      <ScrollView
        horizontal
        style={styles.kanbanScroll}
        contentContainerStyle={styles.kanbanColumns}
        onLayout={layout}
        onContentSizeChange={sized}
        onScroll={scrolled}
        scrollEventThrottle={16}
      >
        {columns.map((column) => (
          <SideColumn key={column.id} column={column} scrolled {...props} />
        ))}
      </ScrollView>
      {scroll.offset > 1 ? (
        <View style={styles.kanbanFadeStart}>
          {styles.kanbanFadeStartSteps.map((step) => (
            // (the kit has no gradient: a few strips of the surface, each less opaque)
            <View key={step.opacity} style={step.style} />
          ))}
        </View>
      ) : null}
      {fadeShown(scroll) ? (
        <View style={styles.kanbanFadeEnd}>
          {styles.stripFadeSteps.map((step) => (
            <View key={step.opacity} style={step.style} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

interface NotesSectionProps {
  notes: readonly Post[];
  name(author: string): string;
  actions: BoardActions;
  styles: OfficeStyles;
}

/** The board's notes under the lanes, at every width, in the reading column. */
function NotesSection({ notes, name, actions, styles }: NotesSectionProps) {
  if (notes.length === 0) return null;
  return (
    <View style={styles.kanbanNotes}>
      <View style={styles.kanbanHeading}>
        <CountHeading title="Notes" count={notes.length} styles={styles} />
      </View>
      {notes.map((post) => (
        <NoteCard key={post.id} post={post} name={name} actions={actions} styles={styles} />
      ))}
    </View>
  );
}

/**
 * A board as lanes, one per state of a task (kanban-model.ts), with its notes under them. It
 * measures its own width: under 720, and until the first measure, the lanes stack as sections;
 * from 720 they sit side by side, sharing the width while each can be 224, and in a row that
 * scrolls when they cannot. A card moves by its buttons, never a drag, which would fight the
 * scroll on a phone.
 */
export function KanbanBoard({
  posts,
  all,
  onFollowUp,
  name,
  teamName,
  actions,
  startLine,
  styles,
}: KanbanBoardProps) {
  const [width, setWidth] = useState(0);
  const measure = useCallback(
    (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width),
    [],
  );
  const columns = useMemo(() => kanbanColumns(posts, all), [posts, all]);
  const notes = useMemo(() => kanbanNotes(posts), [posts]);
  const mode = kanbanLayout(width, columns.length);
  const shared = { all, onFollowUp, name, teamName, actions, startLine, styles };
  return (
    <View style={styles.kanban} onLayout={measure}>
      {mode === "scroll" ? <ScrolledColumns columns={columns} {...shared} /> : null}
      {mode === "fit" ? (
        <View style={styles.kanbanLanes}>
          {columns.map((column) => (
            <SideColumn key={column.id} column={column} scrolled={false} {...shared} />
          ))}
        </View>
      ) : null}
      {mode === "stacked"
        ? columns.map((column) => <StackedColumn key={column.id} column={column} {...shared} />)
        : null}
      <NotesSection notes={notes} name={name} actions={actions} styles={styles} />
    </View>
  );
}
