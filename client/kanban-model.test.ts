import { describe, expect, it } from "vitest";
import type { Post } from "../shared/contracts.js";
import {
  columnOf,
  kanbanColumns,
  kanbanLayout,
  kanbanNotes,
  type KanbanColumn,
} from "./kanban-model.js";

const post = (id: string, extra: Partial<Post> = {}): Post => ({
  id,
  seq: Number(id.slice(1)),
  board: "lobby",
  kind: "task",
  text: id,
  author: "user",
  state: "open",
  createdAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
  ...extra,
});

/** Each column's id and its posts' ids. */
const layout = (columns: KanbanColumn[]) => columns.map((c) => [c.id, c.posts.map((p) => p.id)]);

describe("kanban columns", () => {
  it("puts each kind of post in its column", () => {
    const posts = [
      post("p1"),
      post("p2", { state: "claimed", claimedBy: "a1" }),
      post("p3", { state: "done" }),
      post("p4", { kind: "note", state: undefined }),
    ];
    // A note is in no lane: it is read in the Notes section under them.
    expect(posts.map((p) => columnOf(p, posts))).toEqual(["todo", "progress", "done", null]);
    expect(layout(kanbanColumns(posts)).map(([id]) => id)).toEqual(["todo", "progress", "done"]);
  });
  it("puts a claimed task with a block in Needs you, between In progress and Done", () => {
    const posts = [
      post("p1", { state: "claimed", claimedBy: "a1" }),
      post("p2", { state: "claimed", claimedBy: "a1", blocked: "Which region?" }),
      post("p3", { state: "done" }),
    ];
    expect(posts.map((p) => columnOf(p, posts))).toEqual(["progress", "needs", "done"]);
    expect(layout(kanbanColumns(posts))).toEqual([
      ["todo", []],
      ["progress", ["p1"]],
      ["needs", ["p2"]],
      ["done", ["p3"]],
    ]);
    expect(kanbanColumns([post("p1", { state: "claimed" })]).map((c) => c.id)).toEqual([
      "todo",
      "progress",
    ]);
  });
  it("keeps To do and In progress when empty and drops other empty columns", () => {
    expect(kanbanColumns([]).map((c) => c.id)).toEqual(["todo", "progress"]);
    expect(kanbanColumns([post("p3", { state: "done" })]).map((c) => c.id)).toEqual([
      "todo",
      "progress",
      "done",
    ]);
  });
  it("puts an open task that waits on an open task, on any board, in Waiting before To do", () => {
    const other = post("p1", { board: "w1" });
    const waits = post("p2", { after: ["p1"] });
    const all = [other, waits];
    expect(columnOf(waits, all)).toBe("waiting");
    expect(layout(kanbanColumns([waits], all))).toEqual([
      ["waiting", ["p2"]],
      ["todo", []],
      ["progress", []],
    ]);
  });
  it("releases a task when what it waited on is done or deleted", () => {
    const waits = post("p2", { after: ["p1"] });
    expect(columnOf(waits, [post("p1", { state: "done" }), waits])).toBe("todo");
    expect(columnOf(waits, [waits])).toBe("todo");
    expect(columnOf(waits, [post("p1", { state: "claimed" }), waits])).toBe("waiting");
  });
  it("never puts a claimed or done task in Waiting, whatever its after", () => {
    const open = post("p1");
    const claimed = post("p2", { after: ["p1"], state: "claimed", claimedBy: "a1" });
    const done = post("p3", { after: ["p1"], state: "done" });
    const all = [open, claimed, done];
    expect(columnOf(claimed, all)).toBe("progress");
    expect(columnOf(done, all)).toBe("done");
  });
  it("keeps board order inside a column", () => {
    const columns = kanbanColumns([post("p9"), post("p2")]);
    expect(columns[0]?.posts.map((p) => p.id)).toEqual(["p2", "p9"]);
  });
  it("leaves the notes out of the lanes, and a reply out of the notes: it shows under its task", () => {
    const posts = [
      post("p1"),
      post("p2", { kind: "note", state: undefined, replyTo: "p1" }),
      post("p5", { kind: "note", state: undefined }),
      post("p3", { kind: "note", state: undefined }),
    ];
    expect(layout(kanbanColumns(posts))).toEqual([
      ["todo", ["p1"]],
      ["progress", []],
    ]);
    expect(kanbanNotes(posts).map((p) => p.id)).toEqual(["p3", "p5"]);
    expect(kanbanNotes([post("p1")])).toEqual([]);
  });
  it("puts Done newest first by when each was done, and by the board's order where that is unknown", () => {
    const posts = [
      post("p1", { state: "done", doneAt: "2026-11-28T10:00:00.000Z" }),
      post("p2", { state: "done" }),
      post("p3", { state: "done", doneAt: "2026-11-28T12:00:00.000Z" }),
      post("p4", { state: "done" }),
      post("p5", { state: "done", doneAt: "2026-11-28T11:00:00.000Z" }),
    ];
    const done = kanbanColumns(posts).find((c) => c.id === "done");
    expect(done?.posts.map((p) => p.id)).toEqual(["p3", "p5", "p1", "p4", "p2"]);
  });
});

describe("the kanban's three widths", () => {
  it("stacks under 720, whatever it holds", () => {
    expect(kanbanLayout(0, 2)).toBe("stacked");
    expect(kanbanLayout(719, 2)).toBe("stacked");
  });
  it("puts the lanes side by side from 720 while each can be 224 with 12 between", () => {
    expect(kanbanLayout(720, 2)).toBe("fit");
    expect(kanbanLayout(720, 3)).toBe("fit");
    expect(kanbanLayout(720, 4)).toBe("scroll");
    expect(kanbanLayout(931, 4)).toBe("scroll");
    expect(kanbanLayout(932, 4)).toBe("fit");
  });
  it("scrolls the row when the lanes do not fit", () => {
    expect(kanbanLayout(1024, 6)).toBe("scroll");
    expect(kanbanLayout(1404, 6)).toBe("fit");
  });
});

describe("the backlog column", () => {
  it("is first, and holds an open held task, also one that waits", () => {
    const other = post("p1", { board: "w1" });
    const held = post("p2", { backlog: true });
    const heldAndWaiting = post("p3", { backlog: true, after: ["p1"] });
    const plain = post("p4");
    const all = [other, held, heldAndWaiting, plain];
    expect(all.map((p) => columnOf(p, all))).toEqual(["todo", "backlog", "backlog", "todo"]);
    expect(layout(kanbanColumns([held, heldAndWaiting, plain], all))).toEqual([
      ["backlog", ["p2", "p3"]],
      ["todo", ["p4"]],
      ["progress", []],
    ]);
  });
  it("is dropped when empty", () => {
    expect(kanbanColumns([post("p1")]).map((c) => c.id)).toEqual(["todo", "progress"]);
    expect(kanbanColumns([post("p1", { backlog: true })])[0]?.title).toBe("Backlog");
  });
});
