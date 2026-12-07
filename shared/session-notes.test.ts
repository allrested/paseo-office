import { expect, test } from "vitest";
import {
  NOTES_KEY,
  SESSION_NOTES_MAX,
  SESSION_NOTE_MAX,
  addNote,
  deleteNote,
  editNote,
  markSaid,
  storedNotes,
  type SessionNote,
} from "./session-notes.js";
import { pinnedNote } from "./alerts.js";

const list = (count: number): SessionNote[] =>
  Array.from({ length: count }, (_, index) => ({ id: `n${index}`, text: `note ${index}` }));

test("the limits and the key are the ones stored notes go by", () => {
  expect(NOTES_KEY).toBe("office.notes");
  expect(SESSION_NOTE_MAX).toBe(500);
  expect(SESSION_NOTES_MAX).toBe(12);
});

test("stored notes keep the notes and drop what is no note", () => {
  const stored = {
    [NOTES_KEY]: {
      v: 1,
      notes: [
        { id: "a", text: "  Run the tests  ", said: 5 },
        { id: "b", text: "   " },
        { id: "", text: "no id" },
        { text: "no id at all" },
        "not an object",
        null,
        { id: "c", text: 7 },
        { id: "d", text: "bad time", said: -1 },
        { id: "a", text: "same id again" },
      ],
    },
  };
  expect(storedNotes(stored)).toEqual([
    { id: "a", text: "Run the tests", said: 5 },
    { id: "d", text: "bad time" },
  ]);
});

test("stored notes of anything else than the version-1 list are none", () => {
  expect(storedNotes(undefined)).toEqual([]);
  expect(storedNotes({})).toEqual([]);
  for (const value of [
    null,
    "x",
    3,
    [],
    { v: 2, notes: list(1) },
    { v: 1 },
    { v: 1, notes: "x" },
  ]) {
    expect(storedNotes({ [NOTES_KEY]: value })).toEqual([]);
  }
});

test("stored notes cut a long text and keep at most twelve", () => {
  const long = { id: "a", text: "x".repeat(900) };
  expect(storedNotes({ [NOTES_KEY]: { v: 1, notes: [long] } })[0]?.text).toHaveLength(500);
  expect(storedNotes({ [NOTES_KEY]: { v: 1, notes: list(20) } })).toHaveLength(12);
});

test("a note is added to the end, tidied", () => {
  expect(addNote([], "  Never push to main.\r\n", "a")).toEqual([
    { id: "a", text: "Never push to main." },
  ]);
  expect(addNote(list(1), "next", "z")).toEqual([...list(1), { id: "z", text: "next" }]);
});

test("a note is refused when empty, over 500 characters, a 13th or its id is taken", () => {
  expect(addNote([], "   ", "a")).toEqual({ problem: "Write the note first" });
  expect(addNote([], "x".repeat(501), "a")).toEqual({
    problem: "A note is at most 500 characters",
  });
  expect(addNote([], "x".repeat(500), "a")).toEqual([{ id: "a", text: "x".repeat(500) }]);
  expect(addNote(list(12), "one more", "z")).toEqual({ problem: "A session has at most 12 notes" });
  expect(addNote(list(11), "the last", "z")).toHaveLength(12);
  expect(addNote(list(1), "again", "n0")).toEqual({ problem: "That note exists already" });
});

test("an edit changes the text and forgets when it was said", () => {
  const notes: SessionNote[] = [
    { id: "a", text: "old", said: 9 },
    { id: "b", text: "other" },
  ];
  expect(editNote(notes, "a", " new ")).toEqual([
    { id: "a", text: "new" },
    { id: "b", text: "other" },
  ]);
  expect(editNote(notes, "a", "")).toEqual({ problem: "Write the note first" });
  expect(editNote(notes, "a", "x".repeat(501))).toEqual({
    problem: "A note is at most 500 characters",
  });
  expect(editNote(notes, "nope", "text")).toEqual({ problem: "That note is gone" });
});

test("a delete drops the note, and an unknown id is refused", () => {
  expect(deleteNote(list(2), "n0")).toEqual([{ id: "n1", text: "note 1" }]);
  expect(deleteNote(list(2), "nope")).toEqual({ problem: "That note is gone" });
});

test("said sets when the note was last said", () => {
  expect(markSaid(list(2), "n1", 1234)).toEqual([
    { id: "n0", text: "note 0" },
    { id: "n1", text: "note 1", said: 1234 },
  ]);
  expect(markSaid(list(1), "nope", 1)).toEqual({ problem: "That note is gone" });
});

test("the reminder after a compaction carries the host's notes and the session's", () => {
  const both = pinnedNote("Never push to main.", ["Run the tests", "Ask before deleting"]);
  expect(both).toContain("just compacted");
  expect(both).toContain("Never push to main.");
  expect(both).toContain("- Run the tests\n- Ask before deleting");
  const host = pinnedNote("Never push to main.", []);
  expect(host).toContain("Never push to main.");
  expect(host).not.toContain("- ");
  expect(pinnedNote("", ["Run the tests"])).toContain("- Run the tests");
});
