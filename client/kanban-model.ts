import { waitingOn } from "../shared/board-rules.js";
import type { Post } from "../shared/contracts.js";

/**
 * The kanban's lanes, in the order they show left to right. A note is in none: it is an
 * announcement to read, not work that moves, so it sits in the Notes section under the lanes.
 */
export type KanbanColumnId = "backlog" | "waiting" | "todo" | "progress" | "needs" | "done";

export interface KanbanColumn {
  id: KanbanColumnId;
  title: string;
  /** In board order (by seq); Done's newest first (`newestDoneFirst`). */
  posts: Post[];
}

const TITLES: Record<KanbanColumnId, string> = {
  backlog: "Backlog",
  waiting: "Waiting",
  todo: "To do",
  progress: "In progress",
  needs: "Needs you",
  done: "Done",
};

const ORDER: readonly KanbanColumnId[] = [
  "backlog",
  "waiting",
  "todo",
  "progress",
  "needs",
  "done",
];

/** To do and In progress stay on the board even when empty, so the lanes never vanish. */
const ALWAYS_SHOWN: ReadonlySet<KanbanColumnId> = new Set(["todo", "progress"]);

/**
 * Whether a task waits: it is open, and a task it is after is not done. A claimed or done task
 * never waits, whatever its `after`: the user, or an agent already holding it, went ahead.
 */
export function isWaiting(post: Post, all: readonly Post[]): boolean {
  return post.kind === "task" && post.state === "open" && waitingOn(post, all).length > 0;
}

/**
 * The lane a post belongs in; null for a note, which is in none. `all` is the posts of every
 * board, not only this one's: what a task waits on can be a task on another.
 */
export function columnOf(post: Post, all: readonly Post[]): KanbanColumnId | null {
  if (post.kind === "note") return null;
  if (post.state === "done") return "done";
  if (post.state === "claimed") return post.blocked === undefined ? "progress" : "needs";
  // Held wins over waiting: the owner has to start it whatever it is after.
  if (post.backlog === true) return "backlog";
  return isWaiting(post, all) ? "waiting" : "todo";
}

/**
 * The board's columns in order; empty ones left out except To do and In progress. A reply is in
 * none of them: it shows on its task's card. `all` is the posts of every board (`allPosts`), for
 * the tasks that wait on one; it is the board's own when the board is all there is.
 */
export function kanbanColumns(
  posts: readonly Post[],
  all: readonly Post[] = posts,
): KanbanColumn[] {
  const bySeq = posts.filter((post) => post.replyTo === undefined).sort((a, b) => a.seq - b.seq);
  const grouped = new Map<KanbanColumnId, Post[]>();
  for (const post of bySeq) {
    const id = columnOf(post, all);
    if (id === null) continue;
    const column = grouped.get(id);
    if (column === undefined) grouped.set(id, [post]);
    else column.push(post);
  }
  return ORDER.filter((id) => grouped.has(id) || ALWAYS_SHOWN.has(id)).map((id) => ({
    id,
    title: TITLES[id],
    posts: id === "done" ? newestDoneFirst(grouped.get(id) ?? []) : (grouped.get(id) ?? []),
  }));
}

/**
 * Done, newest first: what was just finished is what the owner looks for. A task done before the
 * board kept when (it has no `doneAt`) is older than any that has one, and among those the
 * board's order stands for when.
 */
function newestDoneFirst(posts: readonly Post[]): Post[] {
  return [...posts].sort((a, b) => {
    if (a.doneAt !== undefined && b.doneAt !== undefined && a.doneAt !== b.doneAt) {
      return b.doneAt.localeCompare(a.doneAt);
    }
    if ((a.doneAt === undefined) !== (b.doneAt === undefined)) {
      return a.doneAt === undefined ? 1 : -1;
    }
    return b.seq - a.seq;
  });
}

/** The board's notes, oldest first, for the section under the lanes; a reply shows under its task. */
export function kanbanNotes(posts: readonly Post[]): Post[] {
  return posts
    .filter((post) => post.kind === "note" && post.replyTo === undefined)
    .sort((a, b) => a.seq - b.seq);
}

/** The width from which the board shows its lanes side by side. */
export const KANBAN_WIDE = 720;
/** The narrowest a lane gets while the lanes share the width. */
export const LANE_MIN = 224;
/** Between two lanes side by side. */
export const LANE_GAP = 12;
/** A lane's width while the row scrolls, so a card's words wrap at the same place in each. */
export const LANE_SCROLLED = 280;
/** How many done tasks the Done lane shows before "Show all". */
export const DONE_SHOWN = 5;

/**
 * How a board this wide lays out this many lanes. Under 720 they stack as sections. From 720 they
 * sit side by side, sharing the width while none is narrower than 224 (three fit from 720, four
 * from 932), and in a row that scrolls sideways when they do not.
 */
export function kanbanLayout(width: number, lanes: number): "stacked" | "fit" | "scroll" {
  if (width < KANBAN_WIDE) return "stacked";
  return lanes * LANE_MIN + (lanes - 1) * LANE_GAP <= width ? "fit" : "scroll";
}
