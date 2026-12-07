// A session's own pinned notes, kept on the agent in its metadata (as `office.facts` is), so they
// go with it and a floor of another host can read them. Anything on the host may have written the
// key: what is read is cut down to what a note is.

/** On an agent: `{ v: 1, notes: SessionNote[] }`. */
export const NOTES_KEY = "office.notes";
export const SESSION_NOTE_MAX = 500;
export const SESSION_NOTES_MAX = 12;
const ID_MAX = 64;

/** One note: `said` is when it was last said into the agent's turn, in ms. */
export interface SessionNote {
  id: string;
  text: string;
  said?: number;
}
export interface NotesProblem {
  problem: string;
}
type Notes = SessionNote[] | NotesProblem;

/** A note's text as it is kept: trimmed, with the line ends of one system. */
function tidyNote(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}

function noteOf(value: unknown): SessionNote | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { id, text, said } = value as Record<string, unknown>;
  if (typeof id !== "string" || id === "" || id.length > ID_MAX) return undefined;
  const tidied = typeof text === "string" ? tidyNote(text).slice(0, SESSION_NOTE_MAX).trim() : "";
  if (tidied === "") return undefined;
  const when = typeof said === "number" && Number.isFinite(said) && said >= 0 ? said : undefined;
  return { id, text: tidied, ...(when === undefined ? {} : { said: when }) };
}

/** The notes stored in an agent's metadata: what is no note is dropped, at most 12 are kept. */
export function storedNotes(
  metadata: Readonly<Record<string, unknown>> | null | undefined,
): SessionNote[] {
  const stored = metadata?.[NOTES_KEY];
  if (typeof stored !== "object" || stored === null) return [];
  const { v, notes } = stored as Record<string, unknown>;
  if (v !== 1 || !Array.isArray(notes)) return [];
  const kept: SessionNote[] = [];
  for (const value of notes) {
    const note = noteOf(value);
    if (note === undefined || kept.some((other) => other.id === note.id)) continue;
    kept.push(note);
    if (kept.length === SESSION_NOTES_MAX) break;
  }
  return kept;
}

/** The text of a note to keep, or what is wrong with it. */
function checked(text: string): string | NotesProblem {
  const tidied = tidyNote(text);
  if (tidied === "") return { problem: "Write the note first" };
  if (tidied.length > SESSION_NOTE_MAX) {
    return { problem: `A note is at most ${SESSION_NOTE_MAX} characters` };
  }
  return tidied;
}

const gone: NotesProblem = { problem: "That note is gone" };

/** The list with a note at the end; `id` is the caller's, so that this stays pure. */
export function addNote(notes: readonly SessionNote[], text: string, id: string): Notes {
  const tidied = checked(text);
  if (typeof tidied !== "string") return tidied;
  if (notes.length >= SESSION_NOTES_MAX) {
    return { problem: `A session has at most ${SESSION_NOTES_MAX} notes` };
  }
  if (notes.some((note) => note.id === id)) return { problem: "That note exists already" };
  return [...notes, { id, text: tidied }];
}

/** The list with a note's text changed; it was not said in its new words, so `said` goes. */
export function editNote(notes: readonly SessionNote[], id: string, text: string): Notes {
  if (!notes.some((note) => note.id === id)) return gone;
  const tidied = checked(text);
  if (typeof tidied !== "string") return tidied;
  return notes.map((note) => (note.id === id ? { id, text: tidied } : note));
}

export function deleteNote(notes: readonly SessionNote[], id: string): Notes {
  if (!notes.some((note) => note.id === id)) return gone;
  return notes.filter((note) => note.id !== id);
}

/** The list with the time a note was said. */
export function markSaid(notes: readonly SessionNote[], id: string, at: number): Notes {
  if (!notes.some((note) => note.id === id)) return gone;
  return notes.map((note) => (note.id === id ? { ...note, said: at } : note));
}
