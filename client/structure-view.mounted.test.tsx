/**
 * @vitest-environment jsdom
 */
// The List view, mounted: its bar of tabs and search over the room cards, and each row's context,
// time and cost. The kit's scroller and field are the host's, so React Native's stand in.
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { OfficeAgent, Post } from "../shared/contracts.js";
import type { OfficeRoom, OfficeRow } from "../shared/model.js";
import type { SessionRow } from "./sessions-text.js";
import { StructureView } from "./structure-view.js";
import { CacheClockContext } from "./cache-clock-context.js";
import { useOfficeStyles } from "./styles.js";
import type { AgentActions } from "./use-agent-actions.js";

vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { ScrollView, TextInput } = await import("react-native");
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
  return { ScrollView, TextInput, ExternalLink, Icon: () => null };
});

// The team name's call: what was sent is recorded, and `renameAnswer` is the host's reply.
let renames: unknown[] = [];
let renameAnswer: { ok: true; name: string } | { ok: false; problem: string } = {
  ok: true,
  name: "",
};
vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: () => async (input: unknown) => {
    renames.push(input);
    return renameAnswer;
  },
}));

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

// The interface's language, chosen per test; English unless a test says otherwise.
const language = vi.hoisted(() => ({ now: "en" }));
vi.mock("./ui-language.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./ui-language.js")>();
  return {
    ...real,
    useT: () => (text: string) => real.translate(language.now as "en", text),
  };
});

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const AT = Date.parse("2026-11-17T09:00:00.000Z");
const ago = (seconds: number) => new Date(AT - seconds * 1000).toISOString();

function agent(overrides: Partial<OfficeAgent>): OfficeAgent {
  return {
    id: "a1",
    title: "Ali",
    provider: "claude",
    model: null,
    status: "idle",
    workspaceId: "w1",
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-11-17T08:00:00.000Z",
    ...overrides,
  };
}

function row(overrides: Partial<OfficeAgent>, depth: 0 | 1 = 0): OfficeRow {
  return { agent: agent(overrides), depth, activity: null, step: null, waitingOn: 0 };
}

function shop(rows: OfficeRow[]): OfficeRoom {
  return {
    id: "w1",
    name: "shop-api",
    baseName: "shop-api",
    subtitle: "Shop",
    lobby: false,
    workspace: { id: "w1", name: "shop-api", projectName: "Shop", branch: "feat/cart" },
    rows,
    posts: [],
    todos: [],
    done: [],
  };
}

function lobby(rows: OfficeRow[]): OfficeRoom {
  return {
    id: "lobby",
    name: "Lobby",
    baseName: "Lobby",
    subtitle: null,
    lobby: true,
    workspace: null,
    rows,
    posts: [],
    todos: [],
    done: [],
  };
}

const ALI = row({
  id: "a1",
  title: "Ali",
  status: "running",
  context: { usedTokens: 62, maxTokens: 100 },
  promptedAt: ago(4 * 60 + 12),
  costUsd: 0.42,
});
const SARA = row({ id: "a2", title: "Sara", status: "idle", idleSince: ago(5 * 60) });
const BOB = row({ id: "a3", title: "Bob", status: "error", workspaceId: null });
const OFFICE = [lobby([BOB]), shop([ALI, SARA])];

const nameOf = (author: string) => author;
const teamIdOf = (id: string) => id;
const ignore = () => undefined;
const ACTIONS: AgentActions = {
  send: async () => undefined,
  respond: async () => undefined,
  cancel: async () => undefined,
};

// What a press on a row chose, and which session a press opened.
let selected: string[] = [];
let opened: string[] = [];
const select = (agentId: string) => {
  selected.push(agentId);
};
const open = (agentId: string) => {
  opened.push(agentId);
};
const NOBODY_HOME: readonly SessionRow[] = [];

interface HarnessProps {
  rooms: readonly OfficeRoom[];
  home?: readonly SessionRow[];
  compact?: boolean;
}

function Harness({ rooms, home = NOBODY_HOME, compact = false }: HarnessProps) {
  const styles = useOfficeStyles(THEME, compact, false);
  return (
    <StructureView
      rooms={rooms}
      home={home}
      styles={styles}
      actions={ACTIONS}
      name={nameOf}
      teamName={teamIdOf}
      compact={compact}
      onSelectAgent={select}
      onOpenSession={open}
      onOpenBoard={ignore}
      onOpenDuties={ignore}
    />
  );
}

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  selected = [];
  opened = [];
  // The row's clock reads the time and ticks on an interval: both are the test's.
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(AT);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const mount = (rooms: readonly OfficeRoom[], rest: Omit<HarnessProps, "rooms"> = {}) =>
  act(async () => root.render(<Harness rooms={rooms} {...rest} />));

/** Every line of text the view shows, in order; the button's hidden width spacer is left out. */
function lines(): string[] {
  return [...container.querySelectorAll("*")]
    .filter((element) => element.childElementCount === 0 && element.textContent !== "")
    .filter((element) => element.closest('[aria-hidden="true"]') === null)
    .map((element) => element.textContent ?? "");
}

function labelled(label: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`Nothing is labelled "${label}"`);
  return found;
}

const search = () => labelled("Search agents") as HTMLInputElement;

async function type(text: string): Promise<void> {
  const input = search();
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Presses a key on an element; true when nothing took it (its default was not prevented). */
async function key(target: Element, name: string): Promise<boolean> {
  let typed = true;
  await act(async () => {
    typed = target.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    );
  });
  return typed;
}

const BAR = ["All", "3", "Needs you", "1", "Working", "1", "Resting", "1"];
const LOBBY_CARD = [
  "Lobby",
  "Bob",
  "Error",
  "claude",
  "To-do",
  "No to-dos",
  "Open board",
  "Duty board",
];

test("a room card's copy of a ticket's task shows the ticket's chip, found on its lobby task", async () => {
  const at = "2026-11-17T08:30:00.000Z";
  // As the server keeps them: the lobby task has the source, the room's copy only its link.
  const task: Post = {
    id: "p7",
    seq: 7,
    board: "lobby",
    kind: "task",
    text: "PROJ-12 Checkout fails",
    author: "user",
    state: "claimed",
    claimedBy: "a1",
    link: "p17",
    source: { kind: "jira", key: "PROJ-12", url: "https://acme.atlassian.net/browse/PROJ-12" },
    createdAt: at,
    updatedAt: at,
  };
  const copy: Post = { ...task, id: "p17", seq: 17, board: "w1", link: "p7" };
  delete copy.source;
  const rooms = [
    { ...lobby([BOB]), todos: [task] },
    { ...shop([ALI, SARA]), posts: [copy] },
  ];
  await mount(rooms);
  const chip = () => container.querySelector<HTMLElement>('[aria-label="Open PROJ-12 in Jira"]');
  expect(chip()?.getAttribute("href")).toBe("https://acme.atlassian.net/browse/PROJ-12");
  expect(chip()?.textContent).toBe("PROJ-12");
  // Working leaves the lobby's card out; the copy on the shop's card keeps its chip.
  await act(async () => labelled("Working (1)").click());
  expect(lines()).not.toContain("Lobby");
  expect(chip()?.getAttribute("href")).toBe("https://acme.atlassian.net/browse/PROJ-12");
});

test("a tab's name for a screen reader is in the interface's language", async () => {
  language.now = "id";
  try {
    await mount(OFFICE);
    expect(labelled("Semua (3)").getAttribute("role")).toBe("tab");
    expect(labelled("Bekerja (1)").getAttribute("aria-selected")).toBe("false");
  } finally {
    language.now = "en";
  }
});

test("the tabs show their counts, and a tab leaves out rooms with no match", async () => {
  await mount(OFFICE);
  expect(labelled("All (3)").getAttribute("role")).toBe("tab");
  expect(labelled("All (3)").getAttribute("aria-selected")).toBe("true");
  expect(labelled("Working (1)").getAttribute("aria-selected")).toBe("false");
  expect(labelled("Resting (1)").getAttribute("aria-selected")).toBe("false");
  expect(lines()).toContain("shop-api");

  await act(async () => labelled("Needs you (1)").click());

  expect(labelled("Needs you (1)").getAttribute("aria-selected")).toBe("true");
  expect(labelled("All (3)").getAttribute("aria-selected")).toBe("false");
  expect(lines()).toEqual([...BAR, ...LOBBY_CARD]);
});

test("Space on a focused tab selects it and filters the cards", async () => {
  await mount(OFFICE);
  const needsYou = labelled("Needs you (1)");
  needsYou.focus();

  expect(await key(needsYou, " ")).toBe(false);

  expect(labelled("Needs you (1)").getAttribute("aria-selected")).toBe("true");
  expect(labelled("All (3)").getAttribute("aria-selected")).toBe("false");
  expect(lines()).toEqual([...BAR, ...LOBBY_CARD]);
});

test("a search keeps a matching sub-agent at the top level when its parent does not match", async () => {
  const child = row(
    { id: "a4", name: "Ali-1", title: "Fix the tests", status: "idle", parentAgentId: "a1" },
    1,
  );
  await mount([shop([ALI, child])]);
  // A child's text starts on its parent's text rail: the row pads 16 and the dot's rail 20 more.
  const indent = () => getComputedStyle(labelled("Ali-1: Idle")).paddingLeft;
  expect(indent()).toBe("36px");

  await type("tests");

  expect(lines()).not.toContain("Ali");
  expect(lines()).toContain("Ali-1");
  expect(indent()).toBe("16px");
});

test("nothing found says No agent matches.", async () => {
  await mount(OFFICE);
  await type("nobody here");
  expect(lines()).toEqual([...BAR, "No agent matches."]);
});

test("Escape in the search clears it", async () => {
  await mount(OFFICE);
  await type("bob");
  expect(lines()).not.toContain("shop-api");

  await key(search(), "Escape");

  expect(search().value).toBe("");
  expect(lines()).toContain("shop-api");
});

test("a slash typed in the search field is typed, not taken", async () => {
  await mount(OFFICE);
  // Outside a field, the slash goes to the search.
  expect(await key(document.body, "/")).toBe(false);
  expect(document.activeElement).toBe(search());

  // In the field, it is the field's.
  expect(await key(search(), "/")).toBe(true);
  expect(document.activeElement).toBe(search());
});

test("a row shows its context, time and cost, and says them in its label", async () => {
  await mount([shop([ALI])]);
  const ali = labelled("Ali: Running, context 62%, 4:12, $0.42");
  expect(ali.getAttribute("role")).toBe("button");
  expect(lines()).toEqual([
    "All",
    "1",
    "Needs you",
    "0",
    "Working",
    "1",
    "Resting",
    "0",
    "shop-api",
    "Shop",
    "Rename team",
    "Ali",
    "Running",
    "claude · feat/cart",
    "62%",
    "4:12",
    "$0.42",
    "Board",
    "No posts",
    "Open board",
  ]);
});

test("a running row with no prompt time shows no time and starts no clock", async () => {
  await mount([shop([row({ id: "a1", title: "Ali", status: "running" })])]);
  expect(labelled("Ali: Running").getAttribute("role")).toBe("button");
  expect(vi.getTimerCount()).toBe(0);

  await mount([shop([ALI])]);
  expect(vi.getTimerCount()).toBe(1);
});

async function pressNamed(name: string): Promise<void> {
  const button = container.querySelector<HTMLElement>(`[role="button"][aria-label="${name}"]`);
  if (!button) throw new Error(`No button is named "${name}"`);
  await act(async () => button.click());
}

async function typeTeamName(text: string): Promise<void> {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Team name"]');
  if (!input) throw new Error("No team name field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("a workspace's team can be renamed from its card, and the lobby's cannot", async () => {
  renames = [];
  renameAnswer = { ok: true, name: "Payments" };
  await mount(OFFICE);
  expect(container.querySelector('[aria-label="Rename team Lobby"]')).toBeNull();
  await pressNamed("Rename team shop-api");
  await typeTeamName("Payments");
  await pressNamed("Save team name");
  expect(renames).toEqual([{ workspaceId: "w1", name: "Payments" }]);
  // Saved: the field is gone again.
  expect(container.querySelector('input[aria-label="Team name"]')).toBeNull();
});

test("a team that goes by its own name says which workspace it is, and a refused rename stays open", async () => {
  renames = [];
  renameAnswer = { ok: false, problem: "This host does not keep plugin data on workspaces" };
  const room = shop([ALI]);
  const named: OfficeRoom = {
    ...room,
    name: "Payments",
    baseName: "Payments",
    workspace: room.workspace && { ...room.workspace, name: "Payments", workspaceName: "shop-api" },
  };
  await mount([named]);
  const rename = container.querySelector('[aria-label="Rename team Payments"]')!;
  expect(container.textContent).toContain("Workspace shop-api");
  // The workspace is a caption; only the words of the action are on the button.
  expect(rename.textContent).toBe("Rename team");
  await pressNamed("Rename team Payments");
  expect(container.querySelector<HTMLInputElement>('input[aria-label="Team name"]')?.value).toBe(
    "Payments",
  );
  await pressNamed("Save team name");
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Unable to save team name: This host does not keep plugin data on workspaces",
  );
  expect(container.querySelector('input[aria-label="Team name"]')).not.toBeNull();
});

test("Rename team is a button a finger can hit: 44px tall in the phone's layout, outlined, and in the tab order", async () => {
  await mount(OFFICE, { compact: true });
  const rename = container.querySelector<HTMLElement>('[aria-label="Rename team shop-api"]')!;
  const style = getComputedStyle(rename);
  expect(style.minHeight).toBe("44px");
  expect(style.borderTopWidth).toBe("1px");
  expect(rename.tabIndex).toBe(0);
});

/** The cards' titles, in the order they are drawn. */
const cards = () => lines().filter((line) => ["Lobby", "shop-api", "At home"].includes(line));

test("on a phone a lobby with no agent and no unfinished to-do goes below the teams", async () => {
  const done: Post = {
    id: "p1",
    seq: 1,
    board: "lobby",
    kind: "task",
    text: "Old",
    author: "user",
    state: "done",
    createdAt: ago(60),
    updatedAt: ago(60),
  };
  const team = shop([ALI, SARA]);
  await mount([{ ...lobby([]), todos: [done] }, team], { compact: true });
  expect(cards()).toEqual(["shop-api", "Lobby"]);

  // It holds something to read or someone to answer: first, as on a desktop.
  await mount([{ ...lobby([]), todos: [{ ...done, state: "open" }] }, team], { compact: true });
  expect(cards()).toEqual(["Lobby", "shop-api"]);
  await mount([lobby([BOB]), team], { compact: true });
  expect(cards()).toEqual(["Lobby", "shop-api"]);
  await mount([lobby([]), team]);
  expect(cards()).toEqual(["Lobby", "shop-api"]);
});

const ZED = row({
  id: "z1",
  title: "Zed",
  status: "closed",
  idleSince: ago(3 * 3600),
  context: { usedTokens: 40, maxTokens: 100 },
});
const home = (...rows: OfficeRow[]): SessionRow[] =>
  rows.map((each) => ({ row: each, room: shop([]) }));

test("the sessions at home have a card of their own after the rooms, counted under All and Resting", async () => {
  await mount(OFFICE, { home: home(ZED) });
  expect(labelled("All (4)").getAttribute("aria-selected")).toBe("true");
  expect(labelled("Resting (2)")).toBeTruthy();
  expect(cards()).toEqual(["Lobby", "shop-api", "At home"]);
  const at = lines().indexOf("At home");
  expect(lines().slice(at)).toEqual([
    "At home",
    "A task or a reply brings one back",
    "Zed",
    "shop-api · claude · feat/cart",
    "40%",
    "3h ago",
  ]);
  expect(labelled("Zed: At home, context 40%, 3h ago").getAttribute("role")).toBe("button");

  // They rest: Resting keeps the card, Needs you and Working leave it out.
  await act(async () => labelled("Resting (2)").click());
  expect(cards()).toEqual(["shop-api", "At home"]);
  await act(async () => labelled("Working (1)").click());
  expect(cards()).toEqual(["shop-api"]);
  await act(async () => labelled("Needs you (1)").click());
  expect(cards()).toEqual(["Lobby"]);
});

test("a press on a session at home opens its session, where a reply brings it back", async () => {
  await mount(OFFICE, { home: home(ZED) });
  await act(async () => labelled("Zed: At home, context 40%, 3h ago").click());
  expect(opened).toEqual(["z1"]);
  expect(selected).toEqual([]);
  // A seated agent's row still chooses the agent.
  await act(async () => labelled("Sara: Idle, 5m ago").click());
  expect(selected).toEqual(["a2"]);
});

test("a search finds a session at home by its name or its team, and one found alone shows no room", async () => {
  await mount(OFFICE, { home: home(ZED) });
  await type("zed");
  expect(cards()).toEqual(["At home"]);
  await type("nobody");
  expect(lines()).toContain("No agent matches.");
  expect(cards()).toEqual([]);
});

test("the card shows the five whose turn ended last, and Show all the rest", async () => {
  const many = Array.from({ length: 7 }, (_, index) =>
    row({
      id: `h${index}`,
      title: `Home ${index}`,
      status: "closed",
      idleSince: ago(3600 * (index + 1)),
    }),
  );
  await mount(OFFICE, { home: home(...many) });
  const names = () => lines().filter((line) => line.startsWith("Home "));
  expect(names()).toEqual(["Home 0", "Home 1", "Home 2", "Home 3", "Home 4"]);
  await act(async () => labelled("Show all 7").click());
  expect(names()).toHaveLength(7);
  await act(async () => labelled("Show fewer").click());
  expect(names()).toHaveLength(5);
});

test("an office with nobody seated still shows who is at home", async () => {
  await mount([lobby([]), shop([])], { home: home(ZED) });
  expect(labelled("All (1)")).toBeTruthy();
  expect(cards()).toEqual(["Lobby", "shop-api", "At home"]);
});

const WAITING = { id: "p1", kind: "tool", title: "Bash", detail: "npm test" } as const;
const asked = (minutesAgo: number) =>
  row({
    status: "running",
    permissions: [WAITING],
    permissionSince: new Date(AT - minutesAgo * 60_000).toISOString(),
  });

/** The list with the host's Prompt cache setting given, as the surface gives it. */
const withCache = (rooms: OfficeRoom[], on: boolean) =>
  act(async () =>
    root.render(
      <CacheClockContext.Provider value={on ? "1h" : "off"}>
        <Harness rooms={rooms} />
      </CacheClockContext.Provider>,
    ),
  );

test("a row that waits on its owner says when its prompt cache is about to go cold", async () => {
  await withCache([shop([asked(56)])], true);
  expect(container.textContent).toContain("Prompt cache cold in about 4 min (estimated)");
});

test("a waiting row says nothing of the cache with time to spare, or with the host's setting off", async () => {
  await withCache([shop([asked(20)])], true);
  expect(container.textContent).not.toContain("Prompt cache");
  await withCache([shop([asked(56)])], false);
  expect(container.textContent).not.toContain("Prompt cache");
});

const filters = () => [...container.querySelectorAll<HTMLElement>('[role="tab"]')];

test("on a phone the four filters share the row's width, so none sits past its edge", async () => {
  await mount(OFFICE, { compact: true });
  const list = container.querySelector<HTMLElement>('[role="tablist"]')!;
  expect(filters()).toHaveLength(4);
  for (const filter of filters()) {
    const style = getComputedStyle(filter);
    expect(style.flexGrow).toBe("1");
    expect(style.paddingLeft).toBe("4px");
    expect(style.paddingRight).toBe("4px");
    // (still a finger's target)
    expect(style.minHeight).toBe("44px");
    expect(style.minWidth).toBe("44px");
  }
  // The row fills the strip it scrolls in; a strip too narrow for it still scrolls sideways.
  expect(getComputedStyle(list).flexGrow).toBe("1");
  expect(getComputedStyle(list.parentElement!).flexGrow).toBe("1");
});

test("on a desktop the filters keep their own width beside the search", async () => {
  await mount(OFFICE);
  for (const filter of filters()) {
    const style = getComputedStyle(filter);
    expect(style.flexGrow).not.toBe("1");
    expect(style.paddingLeft).toBe("12px");
  }
});
