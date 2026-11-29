/**
 * @vitest-environment jsdom
 */
// A task's result and its replies, mounted: on the to-do card the lobby and the kanban draw, and
// on a room's list row. The Reply field sends a note under the task.
import { act, useMemo, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Post } from "../shared/contracts.js";
import { PostWithActions } from "./board-sheet.js";
import { useOfficeStyles } from "./styles.js";
import { AfterField, type FollowUp } from "./follow-up.js";
import { TaskCard } from "./task-card.js";
import { PostRow } from "./room-board.js";
import { PlanUsageContext } from "./use-plan-usage.js";
import { UiLanguage } from "./ui-language.js";
import { UI_VI } from "../shared/ui-words-vi.js";
import type { BoardActions } from "./use-board-actions.js";

/** The device's choice of language for the interface; "auto" follows the app's, English here. */
const language = vi.hoisted(() => ({ choice: "auto" }));
vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: () => async () => ({ ok: true }),
  useSettings: () => ({ status: "ready", values: { choice: language.choice } }),
}));
vi.mock("./app-locale.js", () => ({ useAppLocale: () => "en" }));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { ScrollView, TextInput } = await import("react-native");
  const Icon = () => null;
  // The app opens the address; a link here is an anchor, so the address it would open is its href.
  const ExternalLink = (props: {
    href: string;
    accessibilityLabel?: string;
    children: ReactNode;
  }) => (
    <a href={props.href} aria-label={props.accessibilityLabel}>
      {props.children}
    </a>
  );
  return { Icon, ScrollView, TextInput, ExternalLink };
});

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

function post(seq: number, fields: Partial<Post>): Post {
  const at = `2026-11-17T09:00:${String(seq).padStart(2, "0")}.000Z`;
  return {
    id: `p${seq}`,
    seq,
    board: "w1",
    kind: "task",
    text: `To-do ${seq}`,
    author: "user",
    state: "open",
    createdAt: at,
    updatedAt: at,
    ...fields,
  };
}

const LONG = `${"The build passed on every target, and the release notes are in the PR. ".repeat(3)}Done.`;
const TASK = post(1, { text: "Ship the release", state: "done", result: "Shipped 1.4.2" });
const REPLIES = [
  post(2, { kind: "note", state: undefined, replyTo: "p1", author: "a1", text: "Which tag?" }),
  post(3, { kind: "note", state: undefined, replyTo: "p1", text: "v1.4.2" }),
];

/** The replies sent, as "p1: text". */
let replied: string[];
/** The tasks started, by id. */
let started: string[];
/** The tasks handed over, by id. */
let handedOver: string[];
/** Set to make the host refuse the reply. */
let refusal: Error | null;
/** While set, a reply waits for it: the host has not answered yet. */
let answer: Promise<void> | null;

const ACTIONS: BoardActions = {
  post: async () => undefined,
  reply: async (task, text) => {
    replied.push(`${task.id}: ${text}`);
    await answer;
    if (refusal) throw refusal;
  },
  start: async (id) => {
    started.push(id);
    await answer;
    if (refusal) throw refusal;
  },
  handOver: async (id) => {
    handedOver.push(id);
    await answer;
    if (refusal) throw refusal;
  },
  markDone: async () => undefined,
  reopen: async () => undefined,
  remove: async () => undefined,
  clearDone: async () => undefined,
  setWakesPaused: async () => undefined,
};
const nameOf = (author: string) => (author === "user" ? "You" : `Agent ${author}`);
const teamIdOf = (id: string) => id;

const NO_REPLIES: Post[] = [];

/** The cards whose Follow-up was pressed. */
let followed: string[];
const onFollowUp = (id: string) => {
  followed.push(id);
};

function Card({
  task = TASK,
  replies = REPLIES,
  others = NO_REPLIES,
}: {
  task?: Post;
  replies?: Post[];
  /** The other tasks on the boards, besides this one. */
  others?: Post[];
}) {
  const styles = useOfficeStyles(THEME, false, false);
  const all = useMemo(() => [...others, task], [others, task]);
  return (
    <TaskCard
      post={task}
      all={all}
      onFollowUp={onFollowUp}
      replies={replies}
      name={nameOf}
      teamName={teamIdOf}
      actions={ACTIONS}
      styles={styles}
    />
  );
}

const PENDING: FollowUp = {
  after: ["p1"],
  full: false,
  field: { current: null },
  add: () => undefined,
  clear: () => undefined,
};

function PendingAfter() {
  const styles = useOfficeStyles(THEME, false, false);
  return <AfterField followUp={PENDING} styles={styles} />;
}

function Row({
  item,
  replies = REPLIES,
  others = NO_REPLIES,
}: {
  item: Post;
  replies?: Post[];
  others?: Post[];
}) {
  const styles = useOfficeStyles(THEME, false, false);
  const all = useMemo(() => [...others, item], [others, item]);
  return (
    <PostWithActions
      post={item}
      all={all}
      onFollowUp={onFollowUp}
      replies={replies}
      name={nameOf}
      teamName={teamIdOf}
      actions={ACTIONS}
      styles={styles}
    />
  );
}

function StyledRow({ item, others = NO_REPLIES }: { item: Post; others?: Post[] }) {
  const styles = useOfficeStyles(THEME, false, false);
  const all = useMemo(() => [...others, item], [others, item]);
  return <PostRow post={item} all={all} name={nameOf} teamName={teamIdOf} styles={styles} brief />;
}

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  language.choice = "auto";
  followed = [];
  replied = [];
  started = [];
  handedOver = [];
  refusal = null;
  answer = null;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const mount = (node: ReactNode) => act(async () => root.render(node));
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));

function byLabel(label: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`Nothing is labelled "${label}"`);
  return found;
}
const has = (label: string) => container.querySelector(`[aria-label="${label}"]`) !== null;
const isOff = (label: string) => byLabel(label).getAttribute("aria-disabled") === "true";

async function press(label: string): Promise<void> {
  await act(async () => byLabel(label).click());
  await settle();
}

async function enter(label: string): Promise<void> {
  const field = byLabel(label);
  await act(async () => {
    field.focus();
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await settle();
}

async function type(label: string, text: string): Promise<void> {
  const field = byLabel(label);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Every line of text shown, in order; a button's hidden width spacer is left out. */
function lines(): string[] {
  return [...container.querySelectorAll("*")]
    .filter((element) => element.childElementCount === 0 && element.textContent !== "")
    .filter((element) => element.closest('[aria-hidden="true"]') === null)
    .map((element) => element.textContent ?? "");
}

test("a done task's card shows its result, then its replies oldest first, then Reply", async () => {
  await mount(<Card />);

  expect(lines()).toEqual([
    "Ship the release",
    "Result",
    "Shipped 1.4.2",
    "Agent a1 · Which tag?",
    "You · v1.4.2",
    "Reply",
    "Follow-up",
  ]);
  expect(has("More")).toBe(false);
  expect(has("Write a reply")).toBe(false);
});

test("a task with no result and no replies has only its Reply button under it", async () => {
  await mount(<Card task={PLAIN} replies={NO_REPLIES} />);
  expect(lines()).toEqual(["Rotate keys", "Reply", "Follow-up"]);
});

test("a long result shows its start, and More and Less show the whole of it and fold it again", async () => {
  await mount(<Card task={post(1, { state: "done", result: LONG })} replies={NO_REPLIES} />);
  const start = `${LONG.slice(0, 160).trimEnd()}…`;
  expect(lines()).toContain(start);
  expect(lines()).not.toContain(LONG);
  expect(byLabel("More").getAttribute("aria-expanded")).toBe("false");

  await press("More");
  expect(lines()).toContain(LONG);
  expect(lines()).not.toContain(start);
  expect(byLabel("Less").getAttribute("aria-expanded")).toBe("true");

  await press("Less");
  expect(lines()).toContain(start);
});

test("the thread's buttons are named in the interface's language", async () => {
  language.choice = "vi";
  await mount(
    <UiLanguage>
      <Card task={post(1, { state: "done", result: LONG })} />
    </UiLanguage>,
  );
  expect(has(UI_VI.Reply)).toBe(true);
  expect(has(UI_VI.More)).toBe(true);
  await press(UI_VI.More);
  expect(has(UI_VI.Less)).toBe(true);
  expect(has("Reply")).toBe(false);
});

test("Reply opens the field; Send waits for words and sends the reply under the task", async () => {
  await mount(<Card />);
  await press("Reply");
  expect(isOff("Send")).toBe(true);

  await type("Write a reply", "  Tagged it  ");
  expect(isOff("Send")).toBe(false);
  await press("Send");

  expect(replied).toEqual(["p1: Tagged it"]);
  expect((byLabel("Write a reply") as HTMLInputElement).value).toBe("");
});

test("Enter sends too, and Send is off while the reply is on its way", async () => {
  let release: () => void = () => undefined;
  answer = new Promise((done) => {
    release = done;
  });
  await mount(<Card />);
  await press("Reply");
  await type("Write a reply", "On it");
  await enter("Write a reply");

  expect(replied).toEqual(["p1: On it"]);
  expect(isOff("Send")).toBe(true);
  await enter("Write a reply");
  expect(replied).toEqual(["p1: On it"]);

  await act(async () => release());
  await settle();
  expect(isOff("Send")).toBe(true);
});

test("a refused reply says why and keeps its words", async () => {
  refusal = new Error("Task p1 is gone");
  await mount(<Card />);
  await press("Reply");
  await type("Write a reply", "Still there?");
  await press("Send");

  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Unable to send: Task p1 is gone",
  );
  expect((byLabel("Write a reply") as HTMLInputElement).value).toBe("Still there?");
});

test("a room's list row draws a task's result and replies, and replies under it", async () => {
  await mount(<Row item={post(1, { text: "Ship the release", result: "Shipped 1.4.2" })} />);

  const shown = lines();
  expect(shown.slice(shown.indexOf("Ship the release"))).toEqual([
    "Ship the release",
    "Result",
    "Shipped 1.4.2",
    "Agent a1 · Which tag?",
    "You · v1.4.2",
    "Reply",
    "Follow-up",
    "Mark done",
    "Delete",
  ]);
  await press("Reply");
  await type("Write a reply", "Thanks");
  await enter("Write a reply");
  expect(replied).toEqual(["p1: Thanks"]);
});

test("a note's row has no thread and no Reply", async () => {
  await mount(
    <Row item={post(4, { kind: "note", state: undefined, text: "Freeze" })} replies={NO_REPLIES} />,
  );
  expect(has("Reply")).toBe(false);
  expect(lines()).not.toContain("Result");
});

const BLOCKED = post(5, {
  text: "Rotate keys",
  state: "claimed",
  claimedBy: "a1",
  blocked: "Which key store?",
});

test("a blocked task's card says what it needs first, with the Answer field open and not focused", async () => {
  await mount(<Card task={BLOCKED} replies={NO_REPLIES} />);
  expect(lines()).toEqual([
    "Rotate keys",
    "claimed by Agent a1",
    "Needs you: Which key store?",
    "Send",
    "Follow-up",
  ]);
  // The field is open without a press on Reply, and it leaves the focus where it was.
  expect(has("Reply")).toBe(false);
  expect(document.activeElement).not.toBe(byLabel("Answer"));
  await type("Answer", "The vault");
  await press("Send");
  expect(replied).toEqual(["p5: The vault"]);
});

const BLOCKED_AFTER = { ...BLOCKED, after: ["p1"] };
const FIRST_DONE = [post(1, { state: "done" })];

test("the need comes before the line of what the task is after", async () => {
  await mount(<Card task={BLOCKED_AFTER} replies={NO_REPLIES} others={FIRST_DONE} />);
  const shown = lines();
  expect(shown.indexOf("Needs you: Which key store?")).toBeLessThan(shown.indexOf("After p1"));
});

test("a blocked task's list row says what it needs above its thread, with the field open", async () => {
  await mount(<Row item={BLOCKED} replies={NO_REPLIES} />);
  const shown = lines();
  expect(shown.slice(shown.indexOf("Needs you: Which key store?"))).toEqual([
    "Needs you: Which key store?",
    "Send",
    "Follow-up",
    "Mark done",
    "Delete",
  ]);
  byLabel("Answer");
});

const CLAIMED = post(5, { text: "Rotate keys", state: "claimed", claimedBy: "a1" });

test("a task that is not blocked has no Needs you line", async () => {
  await mount(<Card task={CLAIMED} replies={NO_REPLIES} />);
  expect(lines().some((line) => line.startsWith("Needs you"))).toBe(false);
});

const FIRST = post(1, { text: "Build the API" });
const WAITS = post(2, { text: "Write the docs", after: ["p1"] });
const OPEN_FIRST = [FIRST];
const DONE_FIRST = [{ ...FIRST, state: "done" as const }];
const CLAIMED_WAITS = { ...WAITS, state: "claimed" as const, claimedBy: "a1" };
const NEEDING = post(3, { state: "claimed", claimedBy: "a1", blocked: "Which tag?" });
const NOTE = post(4, { kind: "note", state: undefined });

test("a task that waits says on what, on its card and on its row", async () => {
  await mount(<Card task={WAITS} replies={NO_REPLIES} others={OPEN_FIRST} />);
  expect(container.textContent).toContain("Waiting on p1");
  await mount(<Row item={WAITS} replies={NO_REPLIES} others={OPEN_FIRST} />);
  expect(container.textContent).toContain("Waiting on p1");
});

test("a released task says After, and a claimed or done one never says Waiting", async () => {
  await mount(<Card task={WAITS} replies={NO_REPLIES} others={DONE_FIRST} />);
  expect(container.textContent).toContain("After p1");
  expect(container.textContent).not.toContain("Waiting on");
  await mount(<Row item={CLAIMED_WAITS} replies={NO_REPLIES} others={OPEN_FIRST} />);
  expect(container.textContent).toContain("After p1");
  expect(container.textContent).not.toContain("Waiting on");
});

test("a task after none has no such line", async () => {
  await mount(<Card task={FIRST} replies={NO_REPLIES} />);
  expect(container.textContent).not.toContain("After");
  expect(container.textContent).not.toContain("Waiting on");
});

test("Follow-up is on every task, open, claimed or done, and tells which one", async () => {
  await mount(<Card task={FIRST} replies={NO_REPLIES} />);
  await act(async () => byLabel("Follow-up: Build the API").click());
  expect(followed).toEqual(["p1"]);
  await mount(<Card task={NEEDING} replies={NO_REPLIES} />);
  await act(async () => byLabel(`Follow-up: ${NEEDING.text}`).click());
  await mount(<Row item={TASK} />);
  await act(async () => byLabel("Follow-up: Ship the release").click());
  expect(followed).toEqual(["p1", "p3", "p1"]);
});

test("a note has no Follow-up", async () => {
  await mount(<Row item={NOTE} replies={NO_REPLIES} />);
  expect(container.textContent).not.toContain("Follow-up");
});

test("Follow-up and the lines are in Vietnamese when the interface is", async () => {
  language.choice = "vi";
  await mount(
    <UiLanguage>
      <Card task={WAITS} replies={NO_REPLIES} others={OPEN_FIRST} />
    </UiLanguage>,
  );
  expect(container.textContent).toContain(UI_VI["Follow-up"]);
  expect(container.textContent).toContain("Đang chờ p1");
  byLabel(`${UI_VI["Follow-up"]}: Write the docs`);
  await mount(
    <UiLanguage>
      <PendingAfter />
    </UiLanguage>,
  );
  expect(has(UI_VI.Clear)).toBe(true);
  expect(has("Clear")).toBe(false);
});

const TOOK = {
  claimedAt: "2026-11-17T09:00:00.000Z",
  doneAt: "2026-11-17T09:23:00.000Z",
  spentUsd: 0.42,
};

test("a done task's card says what it took, under the result and over the replies", async () => {
  await mount(<Card task={post(1, { ...TASK, ...TOOK })} />);
  expect(lines()).toEqual([
    "Ship the release",
    "Result",
    "Shipped 1.4.2",
    "took 23 min · $0.42",
    "Agent a1 · Which tag?",
    "You · v1.4.2",
    "Reply",
    "Follow-up",
  ]);
});

test("a room's list row says it too, with the time alone when no cost is known", async () => {
  await mount(
    <Row item={post(1, { ...TASK, ...TOOK, spentUsd: undefined })} replies={NO_REPLIES} />,
  );
  const shown = lines();
  expect(shown.slice(shown.indexOf("Ship the release")).slice(0, 4)).toEqual([
    "Ship the release",
    "Result",
    "Shipped 1.4.2",
    "took 23 min",
  ]);
});

test("a task not done, or done with no claim time, says nothing of it", async () => {
  await mount(<Card task={post(1, { ...TASK, ...TOOK, state: "claimed" })} replies={NO_REPLIES} />);
  expect(lines().some((line) => line.startsWith("took"))).toBe(false);
  await mount(<Card task={post(1, { ...TASK, doneAt: TOOK.doneAt })} replies={NO_REPLIES} />);
  expect(lines().some((line) => line.startsWith("took"))).toBe(false);
});

test("the line takes the interface's language, its dollar amount as it is", async () => {
  language.choice = "vi";
  await mount(
    <UiLanguage>
      <Card task={post(1, { ...TASK, ...TOOK })} replies={NO_REPLIES} />
    </UiLanguage>,
  );
  expect(lines()).toContain("mất 23 phút · $0.42");
});

// A task's text as long as the real ones: an incident to analyse, with its address and its terms.
const SENTRY =
  "Analyze the Sentry incident FLAVOURS-API-H: ConnectError: [Errno -2] Name or service not known https://autocloud-mobile.sentry.io/issues/7869705728/ Find the likely cause in the code and say what you found, how sure you are and what fix you propose. Change nothing until the fix is agreed.";

describe("a card's text", () => {
  test("is cut at 280 characters with More, and Less folds it again; the box keeps the whole", async () => {
    await mount(<Card task={post(1, { text: SENTRY })} replies={NO_REPLIES} />);
    const start = `${SENTRY.slice(0, 280).trimEnd()}…`;
    expect(lines()[0]).toBe(start);
    expect(lines()).not.toContain(SENTRY);
    expect(byLabel(SENTRY).getAttribute("role")).toBe("checkbox");
    expect(byLabel("More").getAttribute("aria-expanded")).toBe("false");

    await press("More");
    expect(lines()[0]).toBe(SENTRY);
    expect(byLabel("Less").getAttribute("aria-expanded")).toBe("true");
    await press("Less");
    expect(lines()[0]).toBe(start);
  });

  test("is cut at 5 lines, and a short one has no More", async () => {
    const text = "One\nTwo\nThree\nFour\nFive\nSix";
    await mount(<Card task={post(1, { text })} replies={NO_REPLIES} />);
    expect(lines()[0]).toBe("One\nTwo\nThree\nFour\nFive…");
    await mount(<Card task={post(1, { text: "Rotate keys" })} replies={NO_REPLIES} />);
    expect(has("More")).toBe(false);
  });

  test("of a done task is 2 lines or 120 characters, muted and not struck through", async () => {
    await mount(<Card task={post(1, { text: SENTRY, state: "done" })} replies={NO_REPLIES} />);
    const start = `${SENTRY.slice(0, 120).trimEnd()}…`;
    expect(lines()[0]).toBe(start);
    const words = [...container.querySelectorAll<HTMLElement>("*")].find(
      (element) => element.childElementCount === 0 && element.textContent === start,
    );
    if (words === undefined) throw new Error("The done text is not drawn");
    expect(getComputedStyle(words).textDecorationLine ?? "").not.toContain("line-through");
    expect(getComputedStyle(words).textDecoration ?? "").not.toContain("line-through");
    expect(byLabel(SENTRY).getAttribute("aria-checked")).toBe("true");
  });
});

test("a done task on a room's list is not struck through either", async () => {
  await mount(<Row item={post(1, { text: "Tag it", state: "done" })} replies={NO_REPLIES} />);
  const words = [...container.querySelectorAll<HTMLElement>("*")].find(
    (element) => element.childElementCount === 0 && element.textContent === "Tag it",
  );
  if (words === undefined) throw new Error("The done row's text is not drawn");
  expect(getComputedStyle(words).textDecoration ?? "").not.toContain("line-through");
  expect(getComputedStyle(words).textDecorationLine ?? "").not.toContain("line-through");
});

describe("a card's action row", () => {
  test("ends with Delete, after the thread's buttons, and Delete still asks first", async () => {
    await mount(
      <Card task={post(1, { text: "Rotate keys", backlog: true })} replies={NO_REPLIES} />,
    );
    const row = byLabel("Delete task: Rotate keys").parentElement;
    if (row === null) throw new Error("Delete is in no row");
    // Two parts: the buttons, which wrap among themselves, then the bin beside them, so a narrow
    // lane wraps the buttons and keeps the bin at the end of the first line.
    const [buttons, bin, ...more] = [...row.children];
    expect(more).toEqual([]);
    expect(bin?.getAttribute("aria-label")).toBe("Delete task: Rotate keys");
    // Start is an action button, whose pressable sits in a wrapper of its own.
    const named = [...(buttons?.children ?? [])].map(
      (child) =>
        child.getAttribute("aria-label") ??
        child.querySelector("[aria-label]")?.getAttribute("aria-label"),
    );
    expect(named).toEqual(["Start task: Rotate keys", "Reply", "Follow-up: Rotate keys"]);
    await press("Delete task: Rotate keys");
    expect(container.textContent).toContain("Delete this post?");
  });
});

const HELD = post(1, { text: "Rotate keys", backlog: true });
const PLAIN = post(1, { text: "Rotate keys" });
const HELD_DONE = post(1, { text: "Rotate keys", backlog: true, state: "done" });
const HELD_WAITING = post(1, { text: "Rotate keys", backlog: true, after: ["p2"] });
const BLOCKER = [post(2, { text: "Build the API" })];

test("a held task's card has Start with its action line, and keeps its box, Delete and thread", async () => {
  await mount(<Card task={HELD} replies={NO_REPLIES} />);
  expect(lines()).toEqual(["Rotate keys", "Start", "Reply", "Follow-up"]);
  expect(byLabel("Rotate keys").getAttribute("role")).toBe("checkbox");
  byLabel("Delete task: Rotate keys");
  // A task that is not held has no Start, and neither has a held one that is claimed or done.
  await mount(<Card task={PLAIN} replies={NO_REPLIES} />);
  expect(has("Start task: Rotate keys")).toBe(false);
  await mount(<Card task={HELD_DONE} replies={NO_REPLIES} />);
  expect(has("Start task: Rotate keys")).toBe(false);
});

test("Start starts the task by its id and shows Starting... while it waits", async () => {
  let release: () => void = () => undefined;
  answer = new Promise((done) => {
    release = done;
  });
  await mount(<Card task={HELD} replies={NO_REPLIES} />);
  await press("Start task: Rotate keys");
  expect(started).toEqual(["p1"]);
  expect(lines()).toContain("Starting...");
  expect(lines()).not.toContain("Start");
  release();
  await settle();
  expect(lines()).toContain("Start");
});

test("a refused Start shows why under the button, like the other actions", async () => {
  refusal = new Error("Unable to start: it is not in the backlog");
  await mount(<Card task={HELD} replies={NO_REPLIES} />);
  await press("Start task: Rotate keys");
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Unable to start: it is not in the backlog",
  );
});

test("a held task that also waits still says what it waits on", async () => {
  await mount(<Card task={HELD_WAITING} replies={NO_REPLIES} others={BLOCKER} />);
  expect(lines()).toContain("Waiting on p2");
  expect(has("Start task: Rotate keys")).toBe(true);
});

// As the server keeps them: the ticket is on the lobby task, and the holder's room copy has only
// its link to that task.
const FROM_JIRA = post(7, {
  board: "lobby",
  text: "PROJ-12 Checkout fails",
  state: "claimed",
  claimedBy: "a1",
  link: "p17",
  source: { kind: "jira", key: "PROJ-12", url: "https://acme.atlassian.net/browse/PROJ-12" },
});
const JIRA_COPY = post(17, {
  board: "w1",
  text: "PROJ-12 Checkout fails",
  state: "claimed",
  claimedBy: "a1",
  link: "p7",
});
const FROM_GITHUB = post(8, {
  board: "lobby",
  text: "Fix the ledger",
  source: {
    kind: "github",
    key: "acme/ledger#41",
    url: "https://github.com/acme/ledger/issues/41",
  },
});

/** The chip's link, by its label: its text and the address it opens. */
function chip(label: string): { text: string | null; href: string | null } {
  const link = byLabel(label);
  return { text: link.textContent, href: link.getAttribute("href") };
}

// The boards beside the copy: its lobby task, that task with no ticket, and a room's task that
// carries a source though nothing on the lobby does.
const WITH_TICKET = [FROM_JIRA];
const NO_TICKET = post(7, { board: "lobby", state: "claimed", claimedBy: "a1", link: "p17" });
const WITHOUT_TICKET = [NO_TICKET];
const ONLY_A_ROOMS = [post(18, { board: "w2", link: "p17", source: FROM_JIRA.source })];

test("a task from a ticket shows its key as a link on the card, the row and the room's copy", async () => {
  const label = "Open PROJ-12 in Jira";
  const want = { text: "PROJ-12", href: "https://acme.atlassian.net/browse/PROJ-12" };
  await mount(<Card task={FROM_JIRA} replies={NO_REPLIES} />);
  expect(chip(label)).toEqual(want);
  await mount(<Row item={FROM_JIRA} replies={NO_REPLIES} />);
  expect(chip(label)).toEqual(want);
  // The copy has no source of its own: its chip is its lobby task's, found through its link.
  expect(JIRA_COPY).not.toHaveProperty("source");
  await mount(<Row item={JIRA_COPY} replies={NO_REPLIES} others={WITH_TICKET} />);
  expect(chip(label)).toEqual(want);
  await mount(<StyledRow item={JIRA_COPY} others={WITH_TICKET} />);
  expect(chip(label)).toEqual(want);
  // A room's kanban draws the copy as a card.
  await mount(<Card task={JIRA_COPY} replies={NO_REPLIES} others={WITH_TICKET} />);
  expect(chip(label)).toEqual(want);
});

test("a room's copy has no chip when its lobby task is gone or is no ticket's, and a lobby task never takes its copy's", async () => {
  await mount(<StyledRow item={JIRA_COPY} />);
  expect(container.querySelector("a")).toBeNull();
  await mount(<StyledRow item={JIRA_COPY} others={WITHOUT_TICKET} />);
  expect(container.querySelector("a")).toBeNull();
  await mount(<Card task={JIRA_COPY} replies={NO_REPLIES} others={WITHOUT_TICKET} />);
  expect(container.querySelector("a")).toBeNull();
  // A lobby task with no ticket, beside a room's task that has one.
  await mount(<StyledRow item={NO_TICKET} others={ONLY_A_ROOMS} />);
  expect(container.querySelector("a")).toBeNull();
});

test("an issue's chip names GitHub and keeps the key as it is", async () => {
  await mount(<Card task={FROM_GITHUB} replies={NO_REPLIES} />);
  expect(chip("Open acme/ledger#41 on GitHub")).toEqual({
    text: "acme/ledger#41",
    href: "https://github.com/acme/ledger/issues/41",
  });
});

test("a task without a source has no chip, and a press on the chip changes nothing", async () => {
  await mount(<Card task={post(9, { text: "Plain" })} replies={NO_REPLIES} />);
  expect(container.querySelector("a")).toBeNull();
  await mount(<Card task={FROM_JIRA} replies={NO_REPLIES} />);
  // jsdom does not navigate; the click is all that matters here.
  byLabel("Open PROJ-12 in Jira").addEventListener("click", (event) => event.preventDefault());
  await press("Open PROJ-12 in Jira");
  expect(started).toEqual([]);
});

test("an address that is not http or https is not opened", async () => {
  for (const url of ["javascript:alert(1)", "file:///etc/passwd", "//evil.test/x"]) {
    const task = post(10, { text: "Odd", source: { kind: "jira", key: "PROJ-1", url } });
    await mount(<Card task={task} replies={NO_REPLIES} />);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("PROJ-1");
  }
});

test("the chip's label is translated like the visible words", async () => {
  language.choice = "vi";
  await mount(
    <UiLanguage>
      <Card task={FROM_JIRA} replies={NO_REPLIES} />
    </UiLanguage>,
  );
  expect(container.querySelector("a")?.getAttribute("aria-label")).toBe("Mở PROJ-12 trong Jira");
});

const ASKED_JO = post(30, { text: "Asked Jo to check" });

test("a post whose text starts with Asked is left as it was written, in every language", async () => {
  for (const choice of ["id", "vi", "th"]) {
    language.choice = choice;
    await mount(
      <UiLanguage>
        <Card task={ASKED_JO} replies={NO_REPLIES} />
        <Row item={ASKED_JO} replies={NO_REPLIES} />
      </UiLanguage>,
    );
    const drawn = [...container.querySelectorAll("*")]
      .filter((element) => element.children.length === 0)
      .map((element) => element.textContent);
    expect(
      drawn.filter((text) => text === "Asked Jo to check"),
      choice,
    ).toHaveLength(2);
    expect(container.textContent, choice).not.toContain("Jo to check sudah ditanya");
    expect(container.textContent, choice).not.toContain("Đã hỏi Jo");
    expect(container.textContent, choice).not.toContain("ถาม Jo");
  }
});

const HANDABLE = { board: "lobby", state: "claimed", claimedBy: "a1", link: "p9" } as const;

describe("Hand over", () => {
  test("shows on a lobby task an agent holds, on the card and on the row", async () => {
    await mount(<Card task={post(12, HANDABLE)} replies={NO_REPLIES} />);
    expect(has("Hand over")).toBe(true);
    await mount(<Row item={post(12, HANDABLE)} replies={NO_REPLIES} />);
    expect(has("Hand over")).toBe(true);
  });

  test("shows on a room's copy of a lobby task, and on a lobby task without a copy yet", async () => {
    await mount(
      <Row
        item={post(12, { state: "claimed", claimedBy: "a1", link: "p9" })}
        replies={NO_REPLIES}
      />,
    );
    expect(has("Hand over")).toBe(true);
    await mount(
      <Card
        task={post(12, { board: "lobby", state: "claimed", claimedBy: "a1" })}
        replies={NO_REPLIES}
      />,
    );
    expect(has("Hand over")).toBe(true);
  });

  test("does not show on a room's own task, an open, held or done task, the owner's claim or a note", async () => {
    const hidden: Partial<Post>[] = [
      { state: "claimed", claimedBy: "a1" },
      { board: "lobby", state: "open" },
      { board: "lobby", state: "open", backlog: true },
      { board: "lobby", state: "done", claimedBy: "a1" },
      { board: "lobby", state: "claimed", claimedBy: "user" },
      { board: "lobby", state: "claimed" },
    ];
    for (const fields of hidden) {
      await mount(<Card task={post(12, fields)} replies={NO_REPLIES} />);
      expect(has("Hand over")).toBe(false);
      await mount(<Row item={post(12, fields)} replies={NO_REPLIES} />);
      expect(has("Hand over")).toBe(false);
    }
    await mount(
      <Row item={post(12, { kind: "note", state: undefined, link: "p9" })} replies={NO_REPLIES} />,
    );
    expect(has("Hand over")).toBe(false);
  });

  test("asks once, naming the task and its holder, and Keep it closes the question", async () => {
    await mount(<Card task={post(12, HANDABLE)} replies={NO_REPLIES} />);
    await press("Hand over");
    expect(lines()).toContain(
      "Hand p12 over to an agent of another provider? Agent a1 loses it, and a note says where it was left.",
    );
    expect(handedOver).toEqual([]);
    expect(has("Keep it")).toBe(true);
    await press("Keep it");
    expect(handedOver).toEqual([]);
    expect(has("Keep it")).toBe(false);
    expect(has("Hand over")).toBe(true);
  });

  test("Hand over calls handOver with the id once and shows Handing over... while it waits", async () => {
    let release: () => void = () => undefined;
    answer = new Promise((done) => {
      release = done;
    });
    await mount(<Card task={post(12, HANDABLE)} replies={NO_REPLIES} />);
    await press("Hand over");
    await press("Hand over");
    expect(handedOver).toEqual(["p12"]);
    expect(has("Handing over...")).toBe(true);
    await press("Handing over...");
    expect(handedOver).toEqual(["p12"]);
    await act(async () => release());
    await settle();
    expect(handedOver).toEqual(["p12"]);
  });

  test("a refusal is shown with its sentence and the question stays", async () => {
    refusal = new Error("Unable to hand over: the owner holds p12");
    await mount(<Card task={post(12, HANDABLE)} replies={NO_REPLIES} />);
    await press("Hand over");
    await press("Hand over");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Unable to hand over: the owner holds p12",
    );
    expect(has("Keep it")).toBe(true);
  });

  test("the question is for one holder: when the holder changes it closes and asks again by name", async () => {
    await mount(<Card task={post(12, HANDABLE)} replies={NO_REPLIES} />);
    await press("Hand over");
    expect(lines().some((line) => line.includes("Agent a1 loses it"))).toBe(true);

    await mount(<Card task={post(12, { ...HANDABLE, claimedBy: "a2" })} replies={NO_REPLIES} />);
    expect(has("Keep it")).toBe(false);
    expect(lines().some((line) => line.includes("loses it"))).toBe(false);
    await press("Hand over");
    expect(handedOver).toEqual([]);
    expect(lines().some((line) => line.includes("Agent a2 loses it"))).toBe(true);
  });

  test("after a hand-over the task reopens and a new claim does not bring the question back", async () => {
    const view = (fields: Partial<Post>) => (
      <Card task={post(12, { ...HANDABLE, ...fields })} replies={NO_REPLIES} />
    );
    await mount(view({}));
    await press("Hand over");
    await press("Hand over");
    expect(handedOver).toEqual(["p12"]);
    await mount(view({ state: "open", claimedBy: undefined }));
    expect(has("Hand over")).toBe(false);
    await mount(view({ claimedBy: "a2" }));
    expect(has("Keep it")).toBe(false);
    expect(handedOver).toEqual(["p12"]);
    expect(has("Hand over")).toBe(true);
  });

  test("the question and its buttons are translated", async () => {
    language.choice = "vi";
    await mount(
      <UiLanguage>
        <Card task={post(12, HANDABLE)} replies={NO_REPLIES} />
      </UiLanguage>,
    );
    await press(UI_VI["Hand over"]);
    expect(has(UI_VI["Keep it"])).toBe(true);
    expect(has("Keep it")).toBe(false);
  });
});

const KNOWN = [{ provider: "codex", name: "Codex", plan: null, windows: [] }];

describe("not for a provider", () => {
  const NOT = { board: "lobby", notProvider: "codex" } as const;

  test("the meta line says not for the provider's id when the client does not know it", async () => {
    await mount(<Card task={post(12, NOT)} replies={NO_REPLIES} />);
    expect(lines()).toContain("not for codex");
    await mount(<StyledRow item={post(12, NOT)} />);
    expect(lines().join(" ")).toContain("not for codex");
  });

  test("it says the provider's display name when the plan readings carry it", async () => {
    await mount(
      <PlanUsageContext.Provider value={KNOWN}>
        <Card task={post(12, NOT)} replies={NO_REPLIES} />
        <StyledRow item={post(13, NOT)} />
      </PlanUsageContext.Provider>,
    );
    expect(lines().filter((line) => line.includes("not for Codex"))).toHaveLength(2);
  });
});
