/**
 * @vitest-environment jsdom
 */
// The Notes tab, mounted: the host is a stand-in that keeps the list by the real rules of
// shared/session-notes.ts, so a refusal reads as the server words it.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  addNote,
  deleteNote,
  editNote,
  markSaid,
  type SessionNote,
} from "../shared/session-notes.js";
import { SessionNotes, saidText, type SessionNotesProps } from "./session-notes.js";
import { useOfficeStyles } from "./styles.js";

interface Input {
  op: "list" | "add" | "edit" | "delete" | "say";
  agentId: string;
  id?: string;
  text?: string;
  confirm?: boolean;
}

let notes: SessionNote[];
let can: boolean;
let host: string;
let calls: Input[];
let nextId: number;
const NOW = Date.parse("2026-12-08T10:00:00.000Z");

/** What the office's RPC answers, by the shared rules. */
async function server(input: Input) {
  calls.push(input);
  if (input.op === "list") return { ok: true, notes, host, can };
  let next: SessionNote[] | { problem: string } = notes;
  if (input.op === "add") next = addNote(notes, input.text ?? "", `n${nextId++}`);
  if (input.op === "edit") next = editNote(notes, input.id ?? "", input.text ?? "");
  if (input.op === "delete") next = deleteNote(notes, input.id ?? "");
  if (input.op === "say") next = markSaid(notes, input.id ?? "", Date.now());
  if (!Array.isArray(next)) return { ok: false, problem: next.problem };
  notes = next;
  return { ok: true, notes, host, can };
}
/** Held back, a reply for the agent it names is answered when the test lets it. */
let hold: { agentId: string; release(): void } | null = null;
async function maybeLate(input: Input) {
  const answer = await server(input);
  if (hold !== null && hold.agentId === input.agentId && input.op === "list") {
    await new Promise<void>((release) => {
      if (hold) hold.release = release;
    });
  }
  return answer;
}
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => maybeLate }));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { TextInput } = await import("react-native");
  return { TextInput, Icon: () => null };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
let container: HTMLElement;
let root: Root;
let onOpenSettings: () => void;

function Harness(props: Partial<SessionNotesProps>) {
  const styles = useOfficeStyles(THEME, true, false);
  return createElement(SessionNotes, {
    agentId: "a1",
    resting: false,
    onOpenSettings,
    styles,
    ...props,
  });
}
const draw = (props: Partial<SessionNotesProps> = {}) =>
  act(async () => root.render(createElement(Harness, props)));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: NOW });
  notes = [];
  can = true;
  host = "Run the tests before you say done.";
  calls = [];
  nextId = 1;
  hold = null;
  onOpenSettings = vi.fn();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const maybe = (label: string) => container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
function labelled(label: string): HTMLElement {
  const found = maybe(label);
  if (!found) throw new Error(`Nothing is labelled "${label}"`);
  return found;
}
const press = (label: string) => act(async () => labelled(label).click());
const alerts = () =>
  [...container.querySelectorAll('[role="alert"]')].map((element) => element.textContent);

async function type(label: string, text: string): Promise<void> {
  const field = labelled(label) as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const note = (id: string, text: string, said?: number): SessionNote => ({
  id,
  text,
  ...(said === undefined ? {} : { said }),
});

test("the host's notes are read-only, with a link to Settings", async () => {
  await draw();
  expect(container.textContent).toContain("Run the tests before you say done.");
  expect(container.textContent).toContain("0 of 12");
  await press("Open settings");
  expect(onOpenSettings).toHaveBeenCalledTimes(1);
});

test("without a way to Settings the link is not drawn", async () => {
  await draw({ onOpenSettings: undefined });
  expect(maybe("Open settings")).toBeNull();
});

test("a note is added, edited and deleted", async () => {
  await draw();
  await type("New note", "Use pnpm");
  await press("Add");
  expect(container.textContent).toContain("Use pnpm");
  expect(container.textContent).toContain("1 of 12");
  expect((labelled("New note") as HTMLTextAreaElement).value).toBe("");

  await press("Edit: Use pnpm");
  await type("Edit note", "Use npm");
  await press("Save");
  expect(notes.map((item) => item.text)).toEqual(["Use npm"]);
  expect(maybe("Edit note")).toBeNull();

  await press("Delete: Use npm");
  expect(notes).toEqual([]);
  expect(container.textContent).toContain("0 of 12");
});

test("a 13th note and a 501-character note show the server's problem and keep the text", async () => {
  notes = Array.from({ length: 12 }, (_, index) => note(`x${index}`, `Note ${index}`));
  await draw();
  await type("New note", "One too many");
  await press("Add");
  expect(alerts()).toContain("A session has at most 12 notes");
  expect((labelled("New note") as HTMLTextAreaElement).value).toBe("One too many");

  notes = [];
  await draw({ agentId: "a2" });
  await type("New note", "x".repeat(501));
  await press("Add");
  expect(alerts()).toContain("A note is at most 500 characters");
  expect(notes).toEqual([]);
});

test("Say now to a working agent says the note at once, without confirm", async () => {
  notes = [note("n0", "Mind the lint")];
  await draw();
  await press("Say now: Mind the lint");
  expect(calls.at(-1)).toMatchObject({ op: "say", id: "n0", confirm: false });
  expect(container.textContent).toContain("Said just now");
});

test("Say now to a resting agent starts a turn and takes a second press", async () => {
  notes = [note("n0", "Mind the lint")];
  await draw({ resting: true });
  expect(container.textContent).toContain("Say now (starts a turn)");
  await press("Say now: Mind the lint");
  expect(calls.some((call) => call.op === "say")).toBe(false);
  expect(alerts().join()).toContain("Press again");
  await press("Say now: Mind the lint");
  expect(calls.find((call) => call.op === "say")).toMatchObject({ id: "n0", confirm: true });
  expect(alerts()).toEqual([]);
});

test("a first press that is not followed within the window is forgotten", async () => {
  notes = [note("n0", "Mind the lint")];
  await draw({ resting: true });
  await press("Say now: Mind the lint");
  await act(async () => vi.advanceTimersByTime(5001));
  await press("Say now: Mind the lint");
  expect(calls.some((call) => call.op === "say")).toBe(false);
});

test("a note shows when it was said", async () => {
  notes = [note("n0", "Mind the lint", NOW - 12 * 60_000)];
  await draw();
  expect(container.textContent).toContain("Said 12m ago");
  expect(saidText(NOW - 30_000, NOW)).toBe("Said just now");
  expect(saidText(NOW - 3 * 3_600_000, NOW)).toBe("Said 3h ago");
  expect(saidText(NOW - 2 * 86_400_000, NOW)).toBe("Said 2d ago");
});

test("a host that cannot keep notes shows the host's notes and no fields", async () => {
  can = false;
  notes = [note("n0", "Hidden")];
  await draw();
  expect(container.textContent).toContain("Run the tests before you say done.");
  expect(container.textContent).toContain("This host cannot keep notes on a session.");
  expect(maybe("New note")).toBeNull();
  expect(maybe("Add")).toBeNull();
  expect(container.textContent).not.toContain("Hidden");
});

test("a refused edit keeps the row in edit mode with its text", async () => {
  notes = [note("n0", "Use pnpm")];
  await draw();
  await press("Edit: Use pnpm");
  await type("Edit note", "");
  await press("Save");
  expect(alerts()).toContain("Write the note first");
  expect(maybe("Edit note")).not.toBeNull();
  await type("Edit note", "Use bun");
  await press("Save");
  expect(maybe("Edit note")).toBeNull();
  expect(notes.map((item) => item.text)).toEqual(["Use bun"]);
});

test("a late reply for the previous agent is dropped, and the new-note draft is cleared", async () => {
  notes = [note("n0", "Belongs to a1")];
  hold = { agentId: "a1", release: () => undefined };
  await draw();
  await act(async () => undefined);
  const late = hold.release;
  notes = [note("n1", "Belongs to a2")];
  hold = null;
  await draw({ agentId: "a2" });
  expect(container.textContent).toContain("Belongs to a2");
  await type("New note", "half written");
  await draw({ agentId: "a3" });
  expect((labelled("New note") as HTMLTextAreaElement).value).toBe("");
  await act(async () => late());
  expect(container.textContent).not.toContain("Belongs to a1");
});
