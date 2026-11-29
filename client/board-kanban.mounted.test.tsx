/**
 * @vitest-environment jsdom
 */
// The board as a kanban, mounted: lanes that share the width when they fit, a row that scrolls when
// they do not, sections that stack and fold when narrow, and the notes under them all.
// The scroller and the icon are the host's, so plain stand-ins show what the board asked of them.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Post } from "../shared/contracts.js";
import { KanbanBoard } from "./board-kanban.js";
import { useOfficeStyles } from "./styles.js";
import type { BoardActions } from "./use-board-actions.js";

vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { TextInput, View } = await import("react-native");
  const ScrollView = (props: { horizontal?: boolean; children: ReactNode }) =>
    createElement(
      "div",
      { "data-scroll": props.horizontal ? "horizontal" : "vertical" },
      createElement(View, null, props.children),
    );
  const Icon = () => null;
  return { Icon, ScrollView, TextInput };
});

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
// jsdom lays nothing out: react-native-web reads a view's layout through a ResizeObserver, and this
// one reports what a test says, when it says it.
let resized: (entries: Array<{ target: Element }>) => void = () => {
  throw new Error("No view has asked for its layout");
};
/** The views that asked for their layout, in order. */
let observed: Element[] = [];
vi.stubGlobal(
  "ResizeObserver",
  class {
    constructor(callback: (entries: Array<{ target: Element }>) => void) {
      resized = callback;
    }
    observe(target: Element) {
      observed.push(target);
    }
    unobserve() {}
    disconnect() {}
  },
);

// One grey for every colour but the warning one, so a heading in it can be told apart.
const WARNING = "#aa5500";
const THEME = {
  colors: new Proxy({}, { get: (_, key) => (key === "statusWarning" ? WARNING : "#808080") }),
} as unknown as PluginTheme;

function post(seq: number, fields: Partial<Post>): Post {
  const at = `2026-11-17T09:00:${String(seq).padStart(2, "0")}.000Z`;
  return {
    id: `p${seq}`,
    seq,
    board: "lobby",
    kind: "task",
    text: `To-do ${seq}`,
    author: "user",
    state: "open",
    createdAt: at,
    updatedAt: at,
    ...fields,
  };
}

const BOARD: Post[] = [
  post(1, { text: "Rotate keys" }),
  post(2, { text: "Check the build", state: "claimed", claimedBy: "a1" }),
  post(3, { text: "Update the README", state: "done" }),
  post(4, { kind: "note", state: undefined, text: "The demo is on Thursday" }),
  post(5, { text: "Write the release notes" }),
];

/** The board changes asked of the host, in order: "markDone p1", "clearDone lobby". */
let asked: string[];

async function change(request: string): Promise<void> {
  asked.push(request);
}

const ACTIONS: BoardActions = {
  post: async () => undefined,
  markDone: (id) => change(`markDone ${id}`),
  reopen: (id) => change(`reopen ${id}`),
  remove: (id) => change(`remove ${id}`),
  reply: (task, text) => change(`reply ${task.id} ${text}`),
  clearDone: (board) => change(`clearDone ${board}`),
  start: (id) => change(`start ${id}`),
  handOver: (id) => change(`handOver ${id}`),
  setWakesPaused: async () => undefined,
};
const nameOf = (author: string) => author;
const teamIdOf = (id: string) => id;

/** The cards whose Follow-up was pressed. */
let followed: string[];
const onFollowUp = (id: string) => {
  followed.push(id);
};

function Harness({
  posts,
  all = posts,
  startLine,
}: {
  posts: Post[];
  all?: Post[];
  startLine?: string | null;
}) {
  const styles = useOfficeStyles(THEME, false, false);
  return (
    <KanbanBoard
      posts={posts}
      all={all}
      onFollowUp={onFollowUp}
      name={nameOf}
      teamName={teamIdOf}
      actions={ACTIONS}
      startLine={startLine}
      styles={styles}
    />
  );
}

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  asked = [];
  followed = [];
  observed = [];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const mount = (posts: Post[], all?: Post[], startLine?: string | null) =>
  act(async () => root.render(<Harness posts={posts} all={all} startLine={startLine} />));
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));

/** The board's view reports `width`, as a sheet of that width would. */
async function sizeBoard(width: number): Promise<void> {
  const target = observed.at(-1);
  if (!(target instanceof HTMLElement)) throw new Error("The board did not ask for its layout");
  Object.defineProperty(target, "offsetWidth", { configurable: true, value: width });
  resized([{ target }]);
  // react-native-web measures on the next tick.
  await settle();
}

function byLabel(label: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`Nothing is labelled "${label}"`);
  return found;
}

async function press(label: string): Promise<void> {
  await act(async () => byLabel(label).click());
  await settle();
}

/** Every line of text the board shows, in order; a button's hidden width spacer is left out. */
function lines(): string[] {
  return [...container.querySelectorAll("*")]
    .filter((element) => element.childElementCount === 0 && element.textContent !== "")
    .filter((element) => element.closest('[aria-hidden="true"]') === null)
    .map((element) => element.textContent ?? "");
}

const sideways = () => container.querySelector('[data-scroll="horizontal"]') !== null;

/** A lane side by side, by its id. */
function lane(id: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[data-testid="lane-${id}"]`);
  if (!found) throw new Error(`No lane ${id}`);
  return found;
}

const LONG_NOTE = `${"Staging is restored from Sunday's snapshot this afternoon. ".repeat(8)}Thanks.`;

test("lanes that fit share the width, with no sideways scroll, and the notes sit under them", async () => {
  await mount(BOARD);
  await sizeBoard(900);

  expect(sideways()).toBe(false);
  expect(lines()).toEqual([
    "To do",
    "2",
    "Rotate keys",
    "Reply",
    "Follow-up",
    "Write the release notes",
    "Reply",
    "Follow-up",
    "In progress",
    "1",
    "Check the build",
    "claimed by a1",
    "Reply",
    "Follow-up",
    "Hand over",
    "Done",
    "1",
    "Clear finished",
    "Update the README",
    "Reply",
    "Follow-up",
    "Notes",
    "1",
    "user",
    "The demo is on Thursday",
    "Delete",
  ]);
  expect(lane("todo").textContent).toContain("Write the release notes");
  expect(lane("todo").textContent).not.toContain("Check the build");
  expect(lane("progress").textContent).toContain("Check the build");
  expect(lane("done").textContent).toContain("Update the README");
  expect(container.querySelector('[data-testid="lane-notes"]')).toBeNull();
  // Each lane takes an equal share and none goes under 224.
  const style = getComputedStyle(lane("todo"));
  expect(style.minWidth).toBe("224px");
  expect(style.flexGrow).toBe("1");
  // A heading names its lane and its count, read out as "To do, 2".
  expect(byLabel("To do, 2").getAttribute("role")).toBe("heading");
  expect(byLabel("Notes, 1").getAttribute("role")).toBe("heading");
  expect(byLabel("Rotate keys").getAttribute("role")).toBe("checkbox");
  expect(byLabel("Update the README").getAttribute("aria-checked")).toBe("true");
});

test("lanes that do not fit scroll sideways, 280 px each", async () => {
  await mount([...BOARD, post(6, { text: "Pick a region", state: "claimed", blocked: "Which?" })]);
  // Four lanes need 932 to share the width.
  await sizeBoard(931);
  expect(sideways()).toBe(true);
  expect(getComputedStyle(lane("todo")).width).toBe("280px");
  await sizeBoard(932);
  expect(sideways()).toBe(false);
});

test("Needs you's heading is in the warning colour, and the others are not", async () => {
  await mount([post(6, { text: "Pick a region", state: "claimed", blocked: "Which?" })]);
  await sizeBoard(900);
  const words = (text: string) =>
    [...container.querySelectorAll<HTMLElement>("*")].find(
      (element) => element.childElementCount === 0 && element.textContent === text,
    );
  expect(getComputedStyle(words("Needs you")!).color).toBe("rgb(170, 85, 0)");
  expect(getComputedStyle(words("To do")!).color).not.toBe("rgb(170, 85, 0)");
});

test("To do and In progress stay when empty and say so, and an empty Done or Notes is left out", async () => {
  await mount([]);
  await sizeBoard(900);
  expect(lines()).toEqual([
    "To do",
    "0",
    "No to-dos waiting",
    "In progress",
    "0",
    "No task is being worked on",
  ]);
});

test("narrow, and before it is measured, the lanes stack with Done folded; a press unfolds it", async () => {
  await mount(BOARD);

  expect(sideways()).toBe(false);
  expect(byLabel("To do, 2").getAttribute("aria-expanded")).toBe("true");
  expect(byLabel("In progress, 1").getAttribute("aria-expanded")).toBe("true");
  expect(byLabel("Done, 1").getAttribute("aria-expanded")).toBe("false");
  expect(container.querySelector('[data-testid^="lane-"]')).toBeNull();
  expect(lines()).toEqual([
    "To do",
    "2",
    "Rotate keys",
    "Reply",
    "Follow-up",
    "Write the release notes",
    "Reply",
    "Follow-up",
    "In progress",
    "1",
    "Check the build",
    "claimed by a1",
    "Reply",
    "Follow-up",
    "Hand over",
    "Done",
    "1",
    "Clear finished",
    "Notes",
    "1",
    "user",
    "The demo is on Thursday",
    "Delete",
  ]);
  // A heading is a touch target.
  expect(getComputedStyle(byLabel("Done, 1")).minHeight).toBe("44px");

  await press("Done, 1");
  expect(byLabel("Done, 1").getAttribute("aria-expanded")).toBe("true");
  expect(lines()).toContain("Update the README");

  await press("To do, 2");
  expect(byLabel("To do, 2").getAttribute("aria-expanded")).toBe("false");
  expect(lines()).not.toContain("Rotate keys");
});

test("narrow, an empty lane says its line under its heading while it is open", async () => {
  await mount([]);
  expect(lines()).toEqual([
    "To do",
    "0",
    "No to-dos waiting",
    "In progress",
    "0",
    "No task is being worked on",
  ]);
  await press("To do, 0");
  expect(lines()).not.toContain("No to-dos waiting");
});

test("the board stacks under 720 and goes side by side from 720", async () => {
  await mount(BOARD);
  await sizeBoard(719);
  expect(container.querySelector('[data-testid^="lane-"]')).toBeNull();
  await sizeBoard(720);
  lane("todo");
  await sizeBoard(400);
  expect(container.querySelector('[data-testid^="lane-"]')).toBeNull();
});

/** Twelve done tasks, done a minute apart: p1 first, p12 last. */
const TWELVE: Post[] = Array.from({ length: 12 }, (_, i) =>
  post(i + 1, {
    text: `Done task ${i + 1}`,
    state: "done",
    doneAt: `2026-11-17T10:${String(i).padStart(2, "0")}:00.000Z`,
  }),
);

test("Done shows its 5 newest first; Show all shows the rest and Show fewer puts them back", async () => {
  await mount(TWELVE);
  await sizeBoard(900);
  const shown = () => lines().filter((line) => line.startsWith("Done task"));
  expect(shown()).toEqual([
    "Done task 12",
    "Done task 11",
    "Done task 10",
    "Done task 9",
    "Done task 8",
  ]);
  expect(byLabel("Show all 12").getAttribute("aria-expanded")).toBe("false");

  await press("Show all 12");
  expect(shown()).toHaveLength(12);
  expect(shown().at(-1)).toBe("Done task 1");
  expect(byLabel("Show fewer").getAttribute("aria-expanded")).toBe("true");

  await press("Show fewer");
  expect(shown()).toHaveLength(5);
  // Five or fewer need no Show all.
  await mount(TWELVE.slice(0, 5));
  expect(container.querySelector('[aria-label^="Show all"]')).toBeNull();
});

test("Show all is in a stacked Done too, once it is unfolded", async () => {
  await mount(TWELVE);
  await press("Done, 12");
  expect(lines().filter((line) => line.startsWith("Done task"))).toHaveLength(5);
  await press("Show all 12");
  expect(lines().filter((line) => line.startsWith("Done task"))).toHaveLength(12);
});

test("a note shows who wrote it and its text cut at 400 with More; Delete is quiet and asks first", async () => {
  await mount([post(1, { kind: "note", state: undefined, author: "a2", text: LONG_NOTE })]);
  await sizeBoard(900);
  const start = `${LONG_NOTE.slice(0, 400).trimEnd()}…`;
  expect(lines()).toContain("a2");
  expect(lines()).toContain(start);
  expect(lines()).not.toContain(LONG_NOTE);
  await press("More");
  expect(lines()).toContain(LONG_NOTE);
  await press("Less");
  expect(lines()).toContain(start);

  // A text button, not a pill: it names the note it deletes.
  await press(`Delete note: ${LONG_NOTE}`);
  expect(asked).toEqual([]);
  expect(container.textContent).toContain("Delete this post?");
  await press("Delete");
  expect(asked).toEqual(["remove p1"]);
});

test("the Notes section is under the stacked lanes too, never folded", async () => {
  await mount(BOARD);
  expect(container.querySelector('[aria-label="Notes, 1"]')?.getAttribute("aria-expanded")).toBe(
    null,
  );
  expect(lines().indexOf("Notes")).toBeGreaterThan(lines().indexOf("Done"));
});

test("Done's heading has Clear finished, which asks first; with nothing done there is none", async () => {
  await mount([post(1, { text: "Rotate keys" })]);
  expect(container.querySelector('[aria-label="Clear finished"]')).toBeNull();

  await mount(BOARD);
  await press("Clear finished");
  expect(asked).toEqual([]);
  expect(container.textContent).toContain("Delete 1 finished to-do?");
  await press("Delete");

  expect(asked).toEqual(["clearDone lobby"]);
});

test("a task's card ticks, unticks and deletes as the list's row does", async () => {
  await mount([post(1, { text: "Rotate keys" }), post(2, { text: "Old", state: "done" })]);
  await sizeBoard(900);

  await press("Rotate keys");
  await press("Old");
  await press("Delete task: Rotate keys");
  expect(container.textContent).toContain("Delete this post?");
  await press("Delete");

  expect(asked).toEqual(["markDone p1", "reopen p2", "remove p1"]);
});

test("a task waiting on another board's task is in Waiting, with its line, and moves when released", async () => {
  const elsewhere = post(9, { board: "w1", text: "Build the API" });
  const waits = post(6, { text: "Write the docs", after: ["p9"] });
  await mount([waits], [elsewhere, waits]);
  byLabel("Waiting, 1");
  expect(container.textContent).toContain("Waiting on p9");
  const done = { ...elsewhere, state: "done" as const };
  await mount([waits], [done, waits]);
  expect(container.querySelector('[aria-label="Waiting, 1"]')).toBeNull();
  expect(container.textContent).toContain("After p9");
});

test("Follow-up on a card names its task", async () => {
  await mount(BOARD);
  await act(async () => byLabel("Follow-up: Rotate keys").click());
  expect(followed).toEqual(["p1"]);
});

const HELD: Post[] = [post(6, { text: "Plan the audit", backlog: true }), ...BOARD];

test("wide, Backlog is the first lane, with Start on its cards, and is left out when empty", async () => {
  await mount(HELD);
  await sizeBoard(1000);
  expect(lines().slice(0, 6)).toEqual([
    "Backlog",
    "1",
    "Plan the audit",
    "Start",
    "Reply",
    "Follow-up",
  ]);
  expect(lane("backlog").textContent).toContain("Plan the audit");
  expect(lane("todo").textContent).not.toContain("Plan the audit");

  await press("Start task: Plan the audit");
  expect(asked).toEqual(["start p6"]);

  await mount(BOARD);
  expect(container.querySelector('[data-testid="lane-backlog"]')).toBeNull();
});

test("narrow, Backlog starts folded like Done, and a press unfolds it", async () => {
  await mount(HELD);
  expect(sideways()).toBe(false);
  expect(byLabel("Backlog, 1").getAttribute("aria-expanded")).toBe("false");
  expect(lines().slice(0, 3)).toEqual(["Backlog", "1", "To do"]);
  expect(lines()).not.toContain("Plan the audit");

  await press("Backlog, 1");
  expect(byLabel("Backlog, 1").getAttribute("aria-expanded")).toBe("true");
  expect(lines()).toContain("Plan the audit");
});

test("wide, the line sits under the Backlog heading, and only there", async () => {
  await mount(HELD, undefined, "Starting by itself");
  await sizeBoard(1000);
  expect(lines().slice(0, 4)).toEqual(["Backlog", "1", "Starting by itself", "Plan the audit"]);
  expect(lane("backlog").textContent).toContain("Starting by itself");
  expect(lane("todo").textContent).not.toContain("Starting by itself");
  expect(lines().filter((line) => line === "Starting by itself")).toHaveLength(1);
});

test("narrow, the line shows under the Backlog heading while it is folded, and stays once unfolded", async () => {
  await mount(HELD, undefined, "Starting by itself");
  // Folded: the heading and the line, none of the held tasks.
  expect(byLabel("Backlog, 1").getAttribute("aria-expanded")).toBe("false");
  expect(lines().slice(0, 4)).toEqual(["Backlog", "1", "Starting by itself", "To do"]);
  expect(lines()).not.toContain("Plan the audit");
  await press("Backlog, 1");
  expect(lines().slice(0, 4)).toEqual(["Backlog", "1", "Starting by itself", "Plan the audit"]);
  expect(lines().filter((line) => line === "Starting by itself")).toHaveLength(1);
});

test("there is no line while the gate is off, or where there is no Backlog", async () => {
  await mount(HELD, undefined, null);
  await sizeBoard(1000);
  expect(lines().some((line) => line.startsWith("Starting by itself"))).toBe(false);
  await mount(BOARD, undefined, "Starting by itself");
  expect(lines().some((line) => line.startsWith("Starting by itself"))).toBe(false);
});
