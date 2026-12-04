import { expect, test } from "vitest";
import { notesDay, notesFileName, notesPrompt } from "./notes-prompt.js";

test("the day is the notes time zone's", () => {
  // 2026-11-15T22:30:00Z is 16 November in Riyadh and 15 November in UTC
  expect(notesDay(Date.parse("2026-11-15T22:30:00Z"), "Asia/Riyadh")).toEqual({
    month: "202611",
    header: "16 November 2026",
  });
  expect(notesDay(Date.parse("2026-11-15T22:30:00Z"), "UTC").header).toBe("15 November 2026");
});

test("a single-digit day has two digits", () => {
  expect(notesDay(Date.parse("2026-12-01T09:00:00Z"), "UTC")).toEqual({
    month: "202612",
    header: "01 December 2026",
  });
});

test("the month's file is named after it", () => {
  expect(notesFileName("202611")).toBe("daily-standup-202611.md");
});

test("the prompt names the day, the file and carries the report", () => {
  const text = notesPrompt({
    header: "16 November 2026",
    fileName: "daily-standup-202611.md",
    earlierFileName: "daily-standup-202610.md",
    report: "REPORT",
  });
  expect(text).toContain("note for 16 November 2026 in daily-standup-202611.md");
  expect(text).toContain("Edit only daily-standup-202611.md. Do not commit.");
  expect(text.endsWith("REPORT")).toBe(true);
});

test("the prompt stands alone: the instructions given for the folder if any, else the office's shape", () => {
  const text = notesPrompt({
    header: "16 November 2026",
    fileName: "daily-standup-202611.md",
    earlierFileName: "daily-standup-202610.md",
    report: "REPORT",
  });
  expect(text).not.toContain("Standup Notes");
  expect(text).toContain("AGENTS.md or CLAUDE.md");
  // A notes folder inside a project gets the project's instructions from a folder above it.
  expect(text).toContain("this folder's or a parent folder's AGENTS.md or CLAUDE.md");
  // what entryWritten (notes-files.ts) looks for: the header starting a line of the month's file
  expect(text).toContain(`the entry's header line is "## 16 November 2026"`);
  expect(text).toContain("daily-standup-202611.md, directly in this folder");
});

test("the prompt keeps a writer nobody watches from a step that asks for permission", () => {
  const text = notesPrompt({
    header: "16 November 2026",
    fileName: "daily-standup-202611.md",
    earlierFileName: "daily-standup-202610.md",
    report: "REPORT",
  });
  // A step that waits for an answer at 8:00 leaves the day without a note, and the writer is told.
  expect(text).toContain("Nobody watches this run");
  // A real writer went looking for instruction files in the folders above with a shell loop, and
  // waited on that command. The instructions it follows are the ones its provider loaded.
  expect(text).toContain("do not look for or open AGENTS.md or CLAUDE.md files");
  // A read outside the folder asks, and so does a shell command; a provider with no tool for
  // reading files (Codex) still reads with its shell.
  expect(text).toContain(
    "Read only files in this folder, with your file-reading tools where you have them rather than shell commands:",
  );
});

test("the prompt keeps the shape of the entries before it, over a new month too", () => {
  const text = notesPrompt({
    header: "01 December 2026",
    fileName: "daily-standup-202612.md",
    earlierFileName: "daily-standup-202611.md",
    report: "REPORT",
  });
  // Told only to stay in the folder, a real writer wrote a new month's first entry in a shape of
  // its own: the month's file held no entry to follow, and it read no other. Told of "the newest
  // other file", one listed the folder with a shell command to find it, so the office names it.
  expect(text).toContain("what comes next, in the shape of the entries before it.");
  expect(text).toContain(
    "daily-standup-202612.md for what is written, and when it holds no earlier entry, daily-standup-202611.md for that shape.",
  );
});

test("a folder with no earlier month's file names only the month's own", () => {
  const text = notesPrompt({
    header: "01 December 2026",
    fileName: "daily-standup-202612.md",
    earlierFileName: null,
    report: "REPORT",
  });
  expect(text).toContain(
    "rather than shell commands: daily-standup-202612.md for what is written.",
  );
  expect(text).not.toContain("for that shape");
});

test("the prompt is the writer's instructions, a blank line, then the report", () => {
  const text = notesPrompt({
    header: "16 November 2026",
    fileName: "daily-standup-202611.md",
    earlierFileName: "daily-standup-202610.md",
    report: "REPORT",
  });
  expect(text).toBe(
    [
      "Write today's stand-up note for 16 November 2026 in daily-standup-202611.md, directly in this folder; create the file if it is not there.",
      "Follow the stand-up notes instructions you have been given for this folder, whether they come from this folder's or a parent folder's AGENTS.md or CLAUDE.md. Only when there are none, write the entry as a line \"## 16 November 2026\" followed by a short note, from the report below, of what was done, what blocks it, and what comes next, in the shape of the entries before it.",
      "Either way the entry's header line is \"## 16 November 2026\", in daily-standup-202611.md: the office finds the day's entry by that line.",
      "If the entry for 16 November 2026 is already in daily-standup-202611.md, bring it up to date in place: keep what is still true and keep the file's Contents list right, if it has one.",
      "Edit only daily-standup-202611.md. Do not commit.",
      "Nobody watches this run, so a step that asks for permission stops it and the day gets no note. Any stand-up notes instructions for this folder are already loaded for you: do not look for or open AGENTS.md or CLAUDE.md files. Read only files in this folder, with your file-reading tools where you have them rather than shell commands: daily-standup-202611.md for what is written, and when it holds no earlier entry, daily-standup-202610.md for that shape.",
      "",
      "The office's stand-up report, for what the agents did and what blocks them:",
      "",
      "REPORT",
    ].join("\n"),
  );
});
