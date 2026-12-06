import { expect, test } from "vitest";
import type {
  ChecklistStep,
  ChecklistCounts,
  SubagentCalls,
  Checklists,
  OfficeAgent,
  OfficeEvent,
  OfficeWorkspace,
  Post,
} from "../shared/contracts.js";
import { ASKED_KEY, FACTS_KEY } from "../shared/agent-facts.js";
import { ROSTER_MEMBER_KEY, type Roster } from "../shared/roster.js";
import type { ActivityLines, ActivitySteps } from "./activity.js";
import { createFakeClock, settle, type FakeClock } from "./fake-clock.js";
import { newestAgents } from "./paseo-directory.js";
import {
  DIRECTORY_FLUSH_MS,
  DIRECTORY_RESTART_MS,
  createHub,
  type AgentMetadataPatch,
  type DirectoryView,
  type Hub,
  type HubPorts,
} from "./hub.js";

function agent(id: string, status: OfficeAgent["status"]): OfficeAgent {
  return {
    id,
    title: id,
    provider: "claude",
    model: null,
    status,
    workspaceId: null,
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-11-11T08:00:00.000Z",
  };
}

interface Deferred {
  promise: Promise<void>;
  release(): void;
}

function deferred(): Deferred {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function note(id: string): Post {
  return {
    id,
    seq: 1,
    board: "lobby",
    kind: "note",
    text: "hello",
    author: "user",
    createdAt: "2026-11-11T08:00:00.000Z",
    updatedAt: "2026-11-11T08:00:00.000Z",
  };
}

interface FakeDirectory {
  opens: number;
  stops: number;
  failure: Error | null;
  /** When set, an open waits for it before it reports the first view. */
  openGate: Promise<void> | null;
  /** When set, a stop waits for it after it counted. */
  stopGate: Promise<void> | null;
  /** When set, a stop rejects with it after its gate. */
  stopFailure: Error | null;
  emit(view: DirectoryView): void;
  /** The open directory ends on its own, as when the client drops its subscription. */
  end(): void;
}

interface FakeActivity {
  /** Whether the hub says an office is open; null before the reads start. */
  watched: () => boolean | null;
  starts: number;
  stops: number;
  running(): readonly string[];
  emit(
    activity: ActivityLines,
    doing?: ActivitySteps,
    checklists?: Checklists,
    progress?: ChecklistCounts,
    subagents?: SubagentCalls,
  ): void;
}

interface Harness {
  hub: Hub;
  clock: FakeClock;
  directory: FakeDirectory;
  activity: FakeActivity;
}

function startHarness(initial: DirectoryView, extra: Partial<HubPorts> = {}): Harness {
  const clock = createFakeClock();
  let directoryListener: ((view: DirectoryView) => void) | null = null;
  let endListener: (() => void) | null = null;
  let activityListener:
    | ((
        activity: ActivityLines,
        doing: ActivitySteps,
        checklists: Checklists,
        progress?: ChecklistCounts,
        subagents?: SubagentCalls,
      ) => void)
    | null = null;
  let runningList: () => readonly string[] = () => [];
  let watchedNow: (() => boolean) | undefined;
  const directory: FakeDirectory = {
    opens: 0,
    stops: 0,
    failure: null,
    openGate: null,
    stopGate: null,
    stopFailure: null,
    emit: (view) => directoryListener?.(view),
    end: () => endListener?.(),
  };
  const activity: FakeActivity = {
    starts: 0,
    stops: 0,
    running: () => runningList(),
    watched: () => watchedNow?.() ?? null,
    emit: (next, doing = {}, checklists = {}, progress, subagents) =>
      activityListener?.(next, doing, checklists, progress, subagents),
  };
  const ports: HubPorts = {
    async openDirectory(listener, onEnd) {
      directory.opens += 1;
      if (directory.openGate) await directory.openGate;
      if (directory.failure) throw directory.failure;
      directoryListener = listener;
      endListener = onEnd ?? null;
      listener(initial);
      return async () => {
        directory.stops += 1;
        directoryListener = null;
        endListener = null;
        if (directory.stopGate) await directory.stopGate;
        if (directory.stopFailure) throw directory.stopFailure;
      };
    },
    startActivity(running, listener, watched) {
      activity.starts += 1;
      runningList = running;
      watchedNow = watched;
      activityListener = listener;
      return () => {
        activity.stops += 1;
        activityListener = null;
      };
    },
    timers: clock,
    log: () => undefined,
    // A teammate is picked by chance: fixed here on the first free one, so no test turns on luck.
    random: () => 0,
    ...extra,
  };
  return { hub: createHub(ports), clock, directory, activity };
}

interface Subscriber {
  events: OfficeEvent[];
  controller: AbortController;
  done: Promise<void>;
}

function subscribe(hub: Hub): Subscriber {
  const events: OfficeEvent[] = [];
  const controller = new AbortController();
  const done = hub.attach({
    signal: controller.signal,
    push: async (event) => {
      events.push(event);
    },
  });
  return { events, controller, done };
}

const EMPTY_WAKE = { paused: false, queued: {} };

test("the first subscriber opens the directory and gets a snapshot; a second shares it", async () => {
  const harness = startHarness({ agents: [agent("a", "idle")], workspaces: [] });
  const first = subscribe(harness.hub);
  await settle();
  const snapshot: OfficeEvent = {
    type: "snapshot",
    state: {
      agents: [agent("a", "idle")],
      workspaces: [],
      activity: {},
      doing: {},
      checklists: {},
      boards: {},
      wake: EMPTY_WAKE,
    },
  };
  expect(first.events).toEqual([snapshot]);

  const second = subscribe(harness.hub);
  await settle();
  expect(second.events).toEqual([snapshot]);
  expect(harness.directory.opens).toBe(1);
  expect(harness.activity.starts).toBe(1);

  first.controller.abort();
  await first.done;
  expect(harness.directory.stops).toBe(0);
  second.controller.abort();
  await second.done;
  await settle();
  expect(harness.directory.stops).toBe(1);
  expect(harness.activity.stops).toBe(1);

  const third = subscribe(harness.hub);
  await settle();
  expect(harness.directory.opens).toBe(2);
  third.controller.abort();
  await third.done;
});

test("directory changes reach subscribers once per flush window, and only when they differ", async () => {
  const harness = startHarness({ agents: [agent("a", "idle")], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  harness.directory.emit({ agents: [agent("a", "running")], workspaces: [] });
  harness.directory.emit({
    agents: [agent("a", "running"), agent("b", "idle")],
    workspaces: [{ id: "w1", name: "main", projectName: "paseo" }],
  });
  expect(subscriber.events).toHaveLength(1);

  harness.clock.advance(DIRECTORY_FLUSH_MS);
  expect(subscriber.events.slice(1)).toEqual([
    { type: "agents", agents: [agent("a", "running"), agent("b", "idle")] },
    { type: "workspaces", workspaces: [{ id: "w1", name: "main", projectName: "paseo" }] },
  ]);

  harness.directory.emit({
    agents: [agent("a", "running"), agent("b", "idle")],
    workspaces: [{ id: "w1", name: "main", projectName: "paseo" }],
  });
  harness.clock.advance(DIRECTORY_FLUSH_MS);
  expect(subscriber.events).toHaveLength(3);
  subscriber.controller.abort();
  await subscriber.done;
});

test("activity covers the running agents and is pushed as it changes", async () => {
  const harness = startHarness({
    agents: [agent("a", "running"), agent("b", "idle")],
    workspaces: [],
  });
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(harness.activity.running()).toEqual(["a"]);
  harness.activity.emit({ a: "Thinking" });
  expect(subscriber.events.at(-1)).toEqual({
    type: "activity",
    activity: { a: "Thinking" },
    doing: {},
    checklists: {},
  });
  // A step travels with the lines, and the next snapshot has both.
  harness.activity.emit({ a: "Running Bash" }, { a: { kind: "deploy", key: "c7" } });
  expect(subscriber.events.at(-1)).toEqual({
    type: "activity",
    activity: { a: "Running Bash" },
    doing: { a: { kind: "deploy", key: "c7" } },
    checklists: {},
  });
  const late = subscribe(harness.hub);
  await settle();
  expect(late.events[0]).toMatchObject({
    type: "snapshot",
    state: { activity: { a: "Running Bash" }, doing: { a: { kind: "deploy", key: "c7" } } },
  });
  late.controller.abort();
  await late.done;
  subscriber.controller.abort();
  await subscriber.done;
});

test("an agent's sub-agents travel with the activity, reach a late subscriber, and go when they end", async () => {
  const harness = startHarness({ agents: [agent("a", "running")], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  const working = { a: [{ id: "c1", type: "Explore" }] };
  harness.activity.emit({ a: "Running Agent" }, {}, {}, undefined, working);
  expect(subscriber.events.at(-1)).toEqual({
    type: "activity",
    activity: { a: "Running Agent" },
    doing: {},
    subagents: working,
    checklists: {},
  });
  const late = subscribe(harness.hub);
  await settle();
  expect(late.events[0]).toMatchObject({ type: "snapshot", state: { subagents: working } });
  // The call ended: the next report has none, and neither has the event.
  harness.activity.emit({ a: "Thinking" });
  expect(subscriber.events.at(-1)).toEqual({
    type: "activity",
    activity: { a: "Thinking" },
    doing: {},
    checklists: {},
  });
  late.controller.abort();
  await late.done;
  subscriber.controller.abort();
  await subscriber.done;
});

const STEP: ChecklistStep = { text: "Run typecheck", status: "in_progress" };

test("a checklist stays after its agent stops and goes when the agent leaves", async () => {
  const harness = startHarness({ agents: [agent("a1", "running")], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  harness.activity.emit({ a1: "Thinking" }, {}, { a1: [STEP] });
  expect(subscriber.events.slice(1)).toEqual([
    { type: "activity", activity: { a1: "Thinking" }, doing: {}, checklists: { a1: [STEP] } },
  ]);
  const late = subscribe(harness.hub);
  await settle();
  expect(late.events).toEqual([
    {
      type: "snapshot",
      state: {
        agents: [agent("a1", "running")],
        workspaces: [],
        activity: { a1: "Thinking" },
        doing: {},
        checklists: { a1: [STEP] },
        boards: {},
        wake: EMPTY_WAKE,
      },
    },
  ]);

  // a1 stopped: the poller reads it no more, and its checklist stays.
  harness.directory.emit({ agents: [agent("a1", "idle")], workspaces: [] });
  harness.activity.emit({}, {}, {});
  expect(subscriber.events.slice(2)).toEqual([
    { type: "activity", activity: {}, doing: {}, checklists: { a1: [STEP] } },
  ]);

  // a1 archived: it leaves the agent list, and its checklist goes before any poll round.
  harness.directory.emit({ agents: [], workspaces: [] });
  expect(subscriber.events.slice(3)).toEqual([
    { type: "activity", activity: {}, doing: {}, checklists: {} },
  ]);
  late.controller.abort();
  subscriber.controller.abort();
  await Promise.all([late.done, subscriber.done]);
});

test("an empty report removes the agent's checklist", async () => {
  const harness = startHarness({
    agents: [agent("a1", "running"), agent("a2", "running")],
    workspaces: [],
  });
  const subscriber = subscribe(harness.hub);
  await settle();
  harness.activity.emit({}, {}, { a1: [STEP], a2: [STEP] });
  // a1 finished every step; a2 was not read this round and keeps its own.
  harness.activity.emit({}, {}, { a1: [] });
  expect(subscriber.events.at(-1)).toEqual({
    type: "activity",
    activity: {},
    doing: {},
    checklists: { a2: [STEP] },
  });
  harness.activity.emit({}, {}, { a2: [] });
  expect(subscriber.events.at(-1)).toEqual({
    type: "activity",
    activity: {},
    doing: {},
    checklists: {},
  });
  subscriber.controller.abort();
  await subscriber.done;
});

test("a report that names an agent no longer listed does not bring its checklist back", async () => {
  const harness = startHarness({
    agents: [agent("a1", "running"), agent("a2", "running")],
    workspaces: [],
  });
  const subscriber = subscribe(harness.hub);
  await settle();
  harness.activity.emit({}, {}, { a1: [STEP] });
  // a1 is archived while a round is reading it; that round's report still names it.
  harness.directory.emit({ agents: [agent("a2", "running")], workspaces: [] });
  harness.activity.emit({}, {}, { a1: [STEP], a2: [STEP] });
  expect(subscriber.events.at(-1)).toEqual({
    type: "activity",
    activity: {},
    doing: {},
    checklists: { a2: [STEP] },
  });
  subscriber.controller.abort();
  await subscriber.done;
});

test("stopping the directory empties the checklists", async () => {
  const harness = startHarness({ agents: [agent("a1", "running")], workspaces: [] });
  const first = subscribe(harness.hub);
  await settle();
  harness.activity.emit({ a1: "Thinking" }, {}, { a1: [STEP] });
  first.controller.abort();
  await first.done;
  await settle();
  expect(harness.directory.stops).toBe(1);
  expect((await harness.hub.read()).checklists).toEqual({});

  const next = subscribe(harness.hub);
  await settle();
  expect(next.events).toEqual([officeOf([agent("a1", "running")])]);
  next.controller.abort();
  await next.done;
});

test("boards and wake state reach subscribers and the next snapshot", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  const first = subscribe(harness.hub);
  await settle();
  harness.hub.setBoard("lobby", [note("p1")]);
  harness.hub.setWake({ paused: true, queued: { a: 2 } });
  harness.hub.removeBoard("w-gone");
  expect(first.events.slice(1)).toEqual([
    { type: "board", board: "lobby", posts: [note("p1")] },
    { type: "wake", wake: { paused: true, queued: { a: 2 } } },
  ]);
  harness.hub.setBoard("w1", [note("p2")]);
  harness.hub.removeBoard("w1");
  expect(first.events.at(-1)).toEqual({ type: "board-removed", board: "w1" });

  const second = subscribe(harness.hub);
  await settle();
  expect(second.events).toEqual([
    {
      type: "snapshot",
      state: {
        agents: [],
        workspaces: [],
        activity: {},
        doing: {},
        checklists: {},
        boards: { lobby: [note("p1")] },
        wake: { paused: true, queued: { a: 2 } },
      },
    },
  ]);
  first.controller.abort();
  second.controller.abort();
  await Promise.all([first.done, second.done]);
});

const NOTES = {
  folderSet: true,
  writing: true,
  writtenAt: null,
  failedAgentId: null,
  problem: null,
  scheduleError: null,
};

test("the notes reach subscribers in a snapshot, and the same notes again send nothing", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  harness.hub.setNotes(NOTES);
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(subscriber.events).toEqual([
    {
      type: "snapshot",
      state: {
        agents: [],
        workspaces: [],
        activity: {},
        doing: {},
        checklists: {},
        boards: {},
        wake: EMPTY_WAKE,
        notes: NOTES,
      },
    },
  ]);
  harness.hub.setNotes({ ...NOTES });
  expect(subscriber.events).toHaveLength(1);
  harness.hub.setNotes({ ...NOTES, writing: false, writtenAt: 1 });
  expect(subscriber.events.at(-1)).toMatchObject({
    type: "snapshot",
    state: { notes: { writing: false, writtenAt: 1 } },
  });
  subscriber.controller.abort();
  await subscriber.done;
});

const INCIDENTS = {
  open: [
    {
      id: "jira:OPS-7",
      source: "jira" as const,
      key: "OPS-7",
      title: "Checkout fails on a split bill",
      url: "https://jira.example.test/browse/OPS-7",
      createdAt: 1,
      foundAt: 2,
    },
  ],
  problems: {},
  jiraReady: true,
  sentryReady: false,
  scheduleError: null,
};

test("setIncidents broadcasts a snapshot carrying incidents; the same state sends nothing", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(subscriber.events).toHaveLength(1);
  harness.hub.setIncidents(INCIDENTS);
  expect(subscriber.events.at(-1)).toEqual({
    type: "snapshot",
    state: {
      agents: [],
      workspaces: [],
      activity: {},
      doing: {},
      boards: {},
      wake: EMPTY_WAKE,
      checklists: {},
      incidents: INCIDENTS,
    },
  });
  harness.hub.setIncidents({ ...INCIDENTS, open: [...INCIDENTS.open] });
  expect(subscriber.events).toHaveLength(2);
  harness.hub.setIncidents({ ...INCIDENTS, problems: { jira: "Jira answered 503" } });
  expect(subscriber.events).toHaveLength(3);
  expect(subscriber.events.at(-1)).toMatchObject({
    type: "snapshot",
    state: { incidents: { problems: { jira: "Jira answered 503" } } },
  });
  subscriber.controller.abort();
  await subscriber.done;
});

test("the offer to bring kept settings back is in the snapshot while it is open; the same offer sends nothing", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(subscriber.events).toHaveLength(1);
  const offer = { keptAt: 1_795_741_200_000, lost: 3, unreadable: false };
  harness.hub.setSettingsKept(offer);
  expect(subscriber.events.at(-1)).toMatchObject({
    type: "snapshot",
    state: { settingsKept: offer },
  });
  harness.hub.setSettingsKept({ ...offer });
  expect(subscriber.events).toHaveLength(2);
  // Answered: the next snapshot has none, on every device.
  harness.hub.setSettingsKept(null);
  expect(subscriber.events).toHaveLength(3);
  expect((subscriber.events.at(-1) as { state: object }).state).not.toHaveProperty("settingsKept");
  // A page that opens later is told too.
  harness.hub.setSettingsKept(offer);
  const late = subscribe(harness.hub);
  await settle();
  expect(late.events[0]).toMatchObject({ type: "snapshot", state: { settingsKept: offer } });
  subscriber.controller.abort();
  late.controller.abort();
  await Promise.all([subscriber.done, late.done]);
});

test("a chat source is in the next snapshot and subscribers get one when it is set", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  const first = subscribe(harness.hub);
  await settle();
  harness.hub.setChat(() => ({ messages: [], typing: ["A"] }));
  expect(first.events).toHaveLength(2);
  expect(first.events.at(-1)).toMatchObject({
    type: "snapshot",
    state: { chat: { messages: [], typing: ["A"] } },
  });

  const second = subscribe(harness.hub);
  await settle();
  expect(second.events).toEqual([
    {
      type: "snapshot",
      state: {
        agents: [],
        workspaces: [],
        activity: {},
        doing: {},
        checklists: {},
        boards: {},
        wake: EMPTY_WAKE,
        chat: { messages: [], typing: ["A"] },
      },
    },
  ]);

  harness.hub.setChat(null);
  const last = first.events.at(-1);
  expect(last?.type).toBe("snapshot");
  expect(last?.type === "snapshot" && "chat" in last.state).toBe(false);
  first.controller.abort();
  second.controller.abort();
  await Promise.all([first.done, second.done]);
});

test("a chat change goes to subscribers that have their snapshot, as a chat event", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  const gate = deferred();
  harness.directory.openGate = gate.promise;
  const subscriber = subscribe(harness.hub);
  await settle();
  harness.hub.chatChange({ op: "typing", names: ["A"] });
  expect(subscriber.events).toEqual([]);

  gate.release();
  await settle();
  harness.hub.chatChange({ op: "typing", names: ["B"] });
  expect(subscriber.events.map((event) => event.type)).toEqual(["snapshot", "chat"]);
  expect(subscriber.events.at(-1)).toEqual({
    type: "chat",
    change: { op: "typing", names: ["B"] },
  });
  subscriber.controller.abort();
  await subscriber.done;
});

test("a watcher gets each view the directory reports, and null when it stops", async () => {
  const first: DirectoryView = { agents: [agent("a", "idle")], workspaces: [] };
  const harness = startHarness(first);
  const seen: (DirectoryView | null)[] = [];
  harness.hub.watch((view) => seen.push(view));
  expect(seen).toEqual([]);

  const subscriber = subscribe(harness.hub);
  await settle();
  expect(seen).toEqual([first]);

  const next: DirectoryView = { agents: [agent("a", "running")], workspaces: [] };
  harness.directory.emit(next);
  expect(seen).toEqual([first, next]);

  subscriber.controller.abort();
  await subscriber.done;
  await settle();
  expect(seen).toEqual([first, next, null]);
});

test("a watcher added while a directory is open gets the current view at once, and can be removed", async () => {
  const first: DirectoryView = { agents: [agent("a", "idle")], workspaces: [] };
  const harness = startHarness(first);
  const subscriber = subscribe(harness.hub);
  await settle();
  const seen: (DirectoryView | null)[] = [];
  const stop = harness.hub.watch((view) => seen.push(view));
  expect(seen).toEqual([first]);

  stop();
  harness.directory.emit({ agents: [agent("a", "running")], workspaces: [] });
  subscriber.controller.abort();
  await subscriber.done;
  await settle();
  expect(seen).toEqual([first]);
});

test("a watcher hears null after a start whose subscriber left before the directory opened", async () => {
  const full = { ...agent("a", "idle"), context: { usedTokens: 1_000, maxTokens: 200_000 } };
  const first: DirectoryView = { agents: [full], workspaces: [] };
  const harness = startHarness(first);
  const gate = deferred();
  harness.directory.openGate = gate.promise;
  const seen: (DirectoryView | null)[] = [];
  harness.hub.watch((view) => seen.push(view));
  const subscriber = subscribe(harness.hub);
  await settle();
  subscriber.controller.abort();
  gate.release();
  await subscriber.done;
  await settle();
  // The leave says null; the stale directory's first report follows it, and its close says null again.
  expect(seen).toEqual([null, first, null]);
  expect(harness.directory.stops).toBe(1);
  // The closed directory's view is gone: a reset has nothing to replay.
  harness.hub.contextReset("a");
  await settle();
  expect(seen).toEqual([null, first, null]);
});

test("a watcher that throws is logged and does not stop the others", async () => {
  const logs: string[] = [];
  const first: DirectoryView = { agents: [agent("a", "idle")], workspaces: [] };
  const harness = startHarness(first, { log: (message) => logs.push(message) });
  const seen: (DirectoryView | null)[] = [];
  harness.hub.watch(() => {
    throw new Error("chat is down");
  });
  harness.hub.watch((view) => seen.push(view));
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(seen).toEqual([first]);
  expect(logs).toEqual(["[office] chat watcher failed: chat is down"]);
  subscriber.controller.abort();
  await subscriber.done;
});

test("with no office open, a read opens the directory for itself and closes it", async () => {
  const harness = startHarness({ agents: [agent("a", "idle")], workspaces: [] });
  harness.hub.setBoard("lobby", [note("p1")]);
  expect(await harness.hub.read()).toEqual({
    agents: [agent("a", "idle")],
    workspaces: [],
    activity: {},
    doing: {},
    checklists: {},
    boards: { lobby: [note("p1")] },
    wake: EMPTY_WAKE,
  });
  expect(harness.directory.opens).toBe(1);
  expect(harness.directory.stops).toBe(1);
  // The hub stays idle: the next subscriber opens its own directory.
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(harness.directory.opens).toBe(2);
  subscriber.controller.abort();
  await subscriber.done;
});

test("with no office open, a read names a numbered sub-agent after its parent", async () => {
  const parent = { ...agent("p", "idle"), title: "Mjd" };
  const numbered = { ...agent("c1", "running"), parentAgentId: "p", number: 1 };
  const harness = startHarness({ agents: [parent, numbered], workspaces: [] });
  const { agents } = await harness.hub.read();
  expect(agents.find((one) => one.id === "c1")?.name).toBe("Mjd-1");
});

test("with an office open, a read is what its subscribers see, and opens nothing more", async () => {
  const harness = startHarness({ agents: [agent("a", "running")], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  harness.activity.emit({ a: "Thinking" });
  expect(await harness.hub.read()).toMatchObject({
    agents: [agent("a", "running")],
    activity: { a: "Thinking" },
  });
  expect(harness.directory.opens).toBe(1);
  subscriber.controller.abort();
  await subscriber.done;
});

test("a directory that cannot open refuses the subscriber, and the next one tries again", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  harness.directory.failure = new Error("directory down");
  const refused = subscribe(harness.hub);
  await expect(refused.done).rejects.toThrow("directory down");
  expect(refused.events).toEqual([]);

  harness.directory.failure = null;
  const next = subscribe(harness.hub);
  await settle();
  expect(harness.directory.opens).toBe(2);
  expect(next.events).toHaveLength(1);
  next.controller.abort();
  await next.done;
});

function officeOf(agents: OfficeAgent[]): OfficeEvent {
  return {
    type: "snapshot",
    state: {
      agents,
      workspaces: [],
      activity: {},
      doing: {},
      checklists: {},
      boards: {},
      wake: EMPTY_WAKE,
    },
  };
}

test("a subscriber that arrives while a cancelled start closes the directory gets a live office", async () => {
  const harness = startHarness({ agents: [agent("a", "idle")], workspaces: [] });
  const open = deferred();
  const close = deferred();
  harness.directory.openGate = open.promise;
  const left = subscribe(harness.hub);
  await settle();
  left.controller.abort();
  harness.directory.openGate = null;
  harness.directory.stopGate = close.promise;
  open.release();
  await settle();
  expect(harness.directory.stops).toBe(1);

  const arrived = subscribe(harness.hub);
  await settle();
  close.release();
  await settle();
  await left.done;
  expect(harness.directory.opens).toBe(2);
  expect(left.events).toEqual([]);
  expect(arrived.events).toEqual([officeOf([agent("a", "idle")])]);

  harness.directory.emit({ agents: [agent("a", "running")], workspaces: [] });
  harness.clock.advance(DIRECTORY_FLUSH_MS);
  expect(arrived.events.slice(1)).toEqual([{ type: "agents", agents: [agent("a", "running")] }]);
  arrived.controller.abort();
  await arrived.done;
});

test("a directory that ends on its own restarts while subscribers remain, at most once per window", async () => {
  const harness = startHarness({ agents: [agent("a", "idle")], workspaces: [] });
  const first = subscribe(harness.hub);
  const second = subscribe(harness.hub);
  await settle();
  const office = officeOf([agent("a", "idle")]);

  harness.directory.end();
  await settle();
  expect(harness.directory.stops).toBe(1);
  expect(harness.directory.opens).toBe(2);
  expect(harness.activity.starts).toBe(2);
  expect(first.events).toEqual([office, office]);
  expect(second.events).toEqual([office, office]);

  harness.directory.end();
  await settle();
  harness.clock.advance(DIRECTORY_RESTART_MS - 1);
  await settle();
  expect(harness.directory.opens).toBe(2);
  harness.clock.advance(1);
  await settle();
  expect(harness.directory.opens).toBe(3);
  expect(first.events).toEqual([office, office, office]);
  expect(second.events).toEqual([office, office, office]);

  harness.directory.end();
  first.controller.abort();
  second.controller.abort();
  await Promise.all([first.done, second.done]);
  await settle();
  expect(harness.directory.stops).toBe(3);
  harness.clock.advance(DIRECTORY_RESTART_MS);
  await settle();
  expect(harness.directory.opens).toBe(3);
  expect(harness.clock.pending()).toBe(0);
});

test("a subscriber gets its snapshot before any change made while the directory was starting", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  const open = deferred();
  harness.directory.openGate = open.promise;
  const subscriber = subscribe(harness.hub);
  await settle();
  harness.hub.setBoard("lobby", [note("p1")]);
  open.release();
  await settle();
  expect(subscriber.events).toEqual([
    {
      type: "snapshot",
      state: {
        agents: [],
        workspaces: [],
        activity: {},
        doing: {},
        checklists: {},
        boards: { lobby: [note("p1")] },
        wake: EMPTY_WAKE,
      },
    },
  ]);
  subscriber.controller.abort();
  await subscriber.done;
});

function createdAgent(index: number): OfficeAgent {
  return {
    ...agent(`a${index}`, "idle"),
    createdAt: new Date(Date.UTC(2026, 10, 11, 8, 0, index)).toISOString(),
  };
}

test("the directory keeps the 200 newest agents, oldest first", () => {
  const agents: OfficeAgent[] = [];
  for (let index = 0; index < 202; index += 1) agents.push(createdAgent(index));
  expect(newestAgents(agents.toReversed())).toEqual(agents.slice(2));
});

test("a restart whose open fails after the window closed is retried one window later", async () => {
  const harness = startHarness({ agents: [agent("a", "idle")], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  const office = officeOf([agent("a", "idle")]);
  const open = deferred();
  harness.directory.openGate = open.promise;
  harness.directory.end();
  await settle();
  expect(harness.directory.stops).toBe(1);
  expect(harness.directory.opens).toBe(2);

  // An open that times out fails long after the restart window closed.
  harness.clock.advance(60_000);
  await settle();
  harness.directory.openGate = null;
  harness.directory.failure = new Error("request timed out");
  open.release();
  await settle();
  harness.directory.failure = null;
  harness.clock.advance(DIRECTORY_RESTART_MS - 1);
  await settle();
  expect(harness.directory.opens).toBe(2);
  harness.clock.advance(1);
  await settle();
  expect(harness.directory.opens).toBe(3);
  expect(subscriber.events).toEqual([office, office]);
  subscriber.controller.abort();
  await subscriber.done;
});

test("a new subscriber whose start fails while a restart waits does not cancel the retry", async () => {
  const harness = startHarness({ agents: [agent("a", "idle")], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  const office = officeOf([agent("a", "idle")]);
  harness.directory.failure = new Error("directory down");
  harness.directory.end();
  await settle();
  expect(harness.directory.opens).toBe(2);

  const refused = subscribe(harness.hub);
  await expect(refused.done).rejects.toThrow("directory down");
  expect(harness.directory.opens).toBe(3);
  harness.directory.failure = null;
  harness.clock.advance(DIRECTORY_RESTART_MS);
  await settle();
  expect(harness.directory.opens).toBe(4);
  expect(subscriber.events).toEqual([office, office]);
  expect(refused.events).toEqual([]);
  subscriber.controller.abort();
  await subscriber.done;
});

test("subscribers attached before a start that recovers the directory get a fresh snapshot", async () => {
  const harness = startHarness({ agents: [agent("a", "idle")], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  const office = officeOf([agent("a", "idle")]);
  harness.directory.failure = new Error("directory down");
  harness.directory.end();
  await settle();
  harness.directory.failure = null;

  const arrived = subscribe(harness.hub);
  await settle();
  expect(harness.directory.opens).toBe(3);
  expect(subscriber.events).toEqual([office, office]);
  expect(arrived.events).toEqual([office]);
  // The queued retry belonged to the failed start; the recovered directory is not restarted.
  harness.clock.advance(DIRECTORY_RESTART_MS);
  await settle();
  expect(harness.directory.opens).toBe(3);
  subscriber.controller.abort();
  arrived.controller.abort();
  await Promise.all([subscriber.done, arrived.done]);
});

test("a cancelled start whose close fails does not refuse the subscriber that joined it", async () => {
  const harness = startHarness({ agents: [agent("a", "idle")], workspaces: [] });
  const open = deferred();
  const close = deferred();
  harness.directory.openGate = open.promise;
  const left = subscribe(harness.hub);
  await settle();
  left.controller.abort();
  harness.directory.openGate = null;
  harness.directory.stopGate = close.promise;
  harness.directory.stopFailure = new Error("release failed");
  open.release();
  await settle();

  const arrived = subscribe(harness.hub);
  await settle();
  close.release();
  await settle();
  harness.directory.stopFailure = null;
  await left.done;
  expect(harness.directory.opens).toBe(2);
  expect(arrived.events).toEqual([officeOf([agent("a", "idle")])]);
  arrived.controller.abort();
  await arrived.done;
});

test("stopping the hub cancels a pending restart", async () => {
  const harness = startHarness({ agents: [agent("a", "idle")], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  harness.directory.failure = new Error("directory down");
  harness.directory.end();
  await settle();
  expect(harness.clock.pending()).toBe(1);

  await harness.hub.stop();
  expect(harness.clock.pending()).toBe(0);
  harness.directory.failure = null;
  harness.clock.advance(DIRECTORY_RESTART_MS);
  await settle();
  expect(harness.directory.opens).toBe(2);
  subscriber.controller.abort();
  await subscriber.done;
});

test("a reset agent's context reads empty at once, and the provider's next number replaces it", async () => {
  const full = { ...agent("a", "idle"), context: { usedTokens: 164_000, maxTokens: 200_000 } };
  const harness = startHarness({ agents: [full, agent("b", "idle")], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  subscriber.events.length = 0;

  harness.hub.contextReset("a");
  // An agent whose context nobody reports has nothing to empty.
  harness.hub.contextReset("b");
  harness.hub.contextReset("ghost");
  harness.clock.advance(DIRECTORY_FLUSH_MS);
  const emptied = { ...full, context: { usedTokens: 0, maxTokens: 200_000 } };
  expect(subscriber.events).toEqual([{ type: "agents", agents: [emptied, agent("b", "idle")] }]);

  // The directory repeats the number from before the reset: still empty, and nothing is sent.
  harness.directory.emit({
    agents: [{ ...full, status: "idle" }, agent("b", "idle")],
    workspaces: [],
  });
  harness.clock.advance(DIRECTORY_FLUSH_MS);
  expect(subscriber.events).toHaveLength(1);

  const next = { ...full, context: { usedTokens: 2100, maxTokens: 200_000 } };
  harness.directory.emit({ agents: [next, agent("b", "idle")], workspaces: [] });
  harness.clock.advance(DIRECTORY_FLUSH_MS);
  expect(subscriber.events[1]).toEqual({ type: "agents", agents: [next, agent("b", "idle")] });

  // The reset is over: the same number as before it is a full context again.
  harness.directory.emit({ agents: [full, agent("b", "idle")], workspaces: [] });
  harness.clock.advance(DIRECTORY_FLUSH_MS);
  expect(subscriber.events[2]).toEqual({ type: "agents", agents: [full, agent("b", "idle")] });

  subscriber.controller.abort();
  await subscriber.done;
});

test("a subscriber that joins after a reset gets the emptied context in its snapshot", async () => {
  const full = { ...agent("a", "idle"), context: { usedTokens: 164_000, maxTokens: 200_000 } };
  const harness = startHarness({ agents: [full], workspaces: [] });
  const first = subscribe(harness.hub);
  await settle();
  harness.hub.contextReset("a");

  const second = subscribe(harness.hub);
  await settle();
  expect(second.events[0]).toMatchObject({
    type: "snapshot",
    state: { agents: [{ id: "a", context: { usedTokens: 0, maxTokens: 200_000 } }] },
  });
  first.controller.abort();
  second.controller.abort();
  await Promise.all([first.done, second.done]);
});

test("the hub knows a workspace's script while a directory is open", async () => {
  const dev = {
    name: "dev",
    kind: "service" as const,
    running: true,
    health: null,
    exitCode: null,
    port: 5173,
    terminalId: "t1",
  };
  const harness = startHarness({
    agents: [],
    workspaces: [{ id: "w1", name: "main", projectName: "shop", scripts: [dev] }],
  });
  expect(harness.hub.script("w1", "dev")).toBeNull();
  expect(harness.hub.workspaceIds()).toEqual([]);
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(harness.hub.script("w1", "dev")).toEqual(dev);
  expect(harness.hub.workspaceIds()).toEqual(["w1"]);
  expect(harness.hub.script("w1", "test")).toBeNull();
  expect(harness.hub.script("w2", "dev")).toBeNull();

  // A script that restarted in another terminal is known at once, before the flush.
  harness.directory.emit({
    agents: [],
    workspaces: [
      { id: "w1", name: "main", projectName: "shop", scripts: [{ ...dev, terminalId: "t2" }] },
    ],
  });
  expect(harness.hub.script("w1", "dev")?.terminalId).toBe("t2");

  subscriber.controller.abort();
  await subscriber.done;
  expect(harness.hub.script("w1", "dev")).toBeNull();
  expect(harness.hub.workspaceIds()).toEqual([]);
});

test("sub-agents are named after their parent, and a new number is written once", async () => {
  const writes: { agentId: string; patch: AgentMetadataPatch }[] = [];
  const parent = { ...agent("p", "idle"), title: "Mjd" };
  const numbered = { ...agent("c1", "running"), parentAgentId: "p", number: 1 };
  const fresh = {
    ...agent("c2", "running"),
    parentAgentId: "p",
    createdAt: "2026-11-11T08:01:00.000Z",
  };
  const harness = startHarness(
    { agents: [parent, numbered, fresh], workspaces: [] },
    {
      setAgentMetadata: async (agentId, patch) => {
        writes.push({ agentId, patch });
      },
    },
  );
  const subscriber = subscribe(harness.hub);
  await settle();
  const first = subscriber.events[0];
  const agents = first?.type === "snapshot" ? first.state.agents : [];
  expect(agents.find((one) => one.id === "c1")?.name).toBe("Mjd-1");
  expect(agents.find((one) => one.id === "c2")?.name).toBeUndefined();
  // The parent's next is stored first, so a failure leaves a gap, never a reused number.
  expect(writes).toEqual([
    { agentId: "p", patch: { "office.subagent.next": 3 } },
    { agentId: "c2", patch: { "office.subagent.number": 2 } },
  ]);

  harness.directory.emit({ agents: [parent, numbered, fresh], workspaces: [] });
  await settle();
  expect(writes).toHaveLength(2);

  harness.directory.emit({
    agents: [{ ...parent, next: 3 }, numbered, { ...fresh, number: 2 }],
    workspaces: [],
  });
  harness.clock.advance(DIRECTORY_FLUSH_MS);
  await settle();
  const update = subscriber.events.findLast((event) => event.type === "agents");
  expect(
    update?.type === "agents" ? update.agents.find((one) => one.id === "c2")?.name : null,
  ).toBe("Mjd-2");
  expect(writes).toHaveLength(2);
  subscriber.controller.abort();
  await subscriber.done;
});

test("numbers that come back out of order are not handed out again", async () => {
  const writes: { agentId: string; patch: AgentMetadataPatch }[] = [];
  const parent = { ...agent("p", "idle"), title: "Mjd" };
  const c1 = { ...agent("c1", "running"), parentAgentId: "p" };
  const c2 = {
    ...agent("c2", "running"),
    parentAgentId: "p",
    createdAt: "2026-11-11T08:01:00.000Z",
  };
  const harness = startHarness(
    { agents: [parent, c1, c2], workspaces: [] },
    {
      setAgentMetadata: async (agentId, patch) => {
        writes.push({ agentId, patch });
      },
    },
  );
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(writes).toHaveLength(3);
  // c2's number and the parent's next come back; c1's has not yet.
  harness.directory.emit({
    agents: [{ ...parent, next: 3 }, c1, { ...c2, number: 2 }],
    workspaces: [],
  });
  await settle();
  expect(writes).toHaveLength(3);
  harness.directory.emit({
    agents: [
      { ...parent, next: 3 },
      { ...c1, number: 1 },
      { ...c2, number: 2 },
    ],
    workspaces: [],
  });
  await settle();
  expect(writes).toEqual([
    { agentId: "p", patch: { "office.subagent.next": 3 } },
    { agentId: "c1", patch: { "office.subagent.number": 1 } },
    { agentId: "c2", patch: { "office.subagent.number": 2 } },
  ]);
  subscriber.controller.abort();
  await subscriber.done;
});

test("a parent whose next cannot be stored gets no new sub-agent number, and both are tried again", async () => {
  let fail = true;
  const writes: string[] = [];
  const parent = { ...agent("p", "idle"), title: "Mjd" };
  const fresh = { ...agent("c", "running"), parentAgentId: "p" };
  const harness = startHarness(
    { agents: [parent, fresh], workspaces: [] },
    {
      setAgentMetadata: async (agentId) => {
        writes.push(agentId);
        if (fail) throw new Error("daemon away");
      },
    },
  );
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(writes).toEqual(["p"]);
  fail = false;
  harness.directory.emit({ agents: [parent, fresh], workspaces: [] });
  await settle();
  expect(writes).toEqual(["p", "p", "c"]);
  subscriber.controller.abort();
  await subscriber.done;
});

test("weather broadcasts changes and later subscribers receive the current reading", async () => {
  const { hub } = startHarness({ agents: [], workspaces: [] });
  const one = subscribe(hub);
  await settle();
  expect(one.events[0]).not.toHaveProperty("state.weather");
  const state = { scene: { kind: "season" as const }, problem: null, readAt: null };
  hub.setWeather(state);
  hub.setWeather({ ...state });
  expect(one.events).toHaveLength(2);
  hub.setWeather({ ...state, problem: "failed" });
  const two = subscribe(hub);
  await settle();
  expect(two.events[0]).toMatchObject({ state: { weather: { ...state, problem: "failed" } } });
  one.controller.abort();
  two.controller.abort();
  await Promise.all([one.done, two.done]);
});

test("a watcher gets the workspaces' folders, and no subscriber ever does", async () => {
  const view: DirectoryView = {
    agents: [agent("a", "idle")],
    workspaces: [{ id: "w1", name: "api", projectName: "shop" }],
    folders: { w1: "/work/api" },
  };
  const harness = startHarness(view);
  const seen: (DirectoryView | null)[] = [];
  harness.hub.watch((next) => seen.push(next));
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(seen).toEqual([view]);
  harness.directory.emit({ ...view, agents: [agent("a", "running")] });
  harness.clock.advance(DIRECTORY_FLUSH_MS);
  await settle();
  expect(subscriber.events.map((event) => event.type)).toEqual(["snapshot", "agents"]);
  expect(JSON.stringify(subscriber.events)).not.toContain("/work/api");
  expect(JSON.stringify(subscriber.events)).not.toContain("folders");
  subscriber.controller.abort();
  await subscriber.done;
});

test("a watcher joining an open directory waits for its first measured roster", async () => {
  let answer: ((view: DirectoryView) => void) | undefined;
  const harness = startHarness(
    { agents: [], workspaces: [] },
    {
      openDirectory: async (listener) => {
        answer = listener;
        return async () => {};
      },
    },
  );
  const subscriber = subscribe(harness.hub);
  await settle();
  const seen: (DirectoryView | null)[] = [];
  harness.hub.watch((view) => seen.push(view));
  expect(seen).toEqual([]);
  answer?.({ agents: [], workspaces: [{ id: "w1", name: "empty", projectName: "shop" }] });
  expect(seen[0]?.workspaces[0]?.name).toBe("empty");
  subscriber.controller.abort();
  await subscriber.done;
});

test("completed checklist totals survive rest and snapshots and leave with their agent", async () => {
  const harness = startHarness({ agents: [agent("a", "running")], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  harness.activity.emit({}, {}, { a: [] }, { a: { completed: 89, total: 89 } });
  harness.directory.emit({ agents: [agent("a", "idle")], workspaces: [] });
  expect((await harness.hub.read()).checklistProgress).toEqual({ a: { completed: 89, total: 89 } });
  harness.directory.emit({ agents: [], workspaces: [] });
  expect((await harness.hub.read()).checklistProgress).toBeUndefined();
  subscriber.controller.abort();
  await subscriber.done;
});

const ROSTER: Roster = {
  on: true,
  edition: 1,
  teams: [
    {
      id: "dev",
      name: "GO-DEV",
      members: [
        { id: "rb", name: "Rui Bin Lim" },
        { id: "rosa", name: "Valentina Rosa Albertsen" },
      ],
    },
  ],
};

function room(id: string, extra: Partial<OfficeWorkspace> = {}): OfficeWorkspace {
  return { id, name: id, projectName: "shop", createdAt: "2026-11-23T08:00:00.000Z", ...extra };
}

function member(id: string, minute: number, extra: Partial<OfficeAgent> = {}): OfficeAgent {
  return {
    ...agent(id, "idle"),
    workspaceId: "w1",
    createdAt: `2026-11-23T08:0${minute}:00.000Z`,
    ...extra,
  };
}

type RosterWrites = [string, AgentMetadataPatch][];

/** A write of what the office says of an agent to another host's office (tested at the end). */
const ofFacts = (patch: AgentMetadataPatch) => FACTS_KEY in patch || ASKED_KEY in patch;

function rosterPorts(writes: RosterWrites, random: () => number = () => 0): Partial<HubPorts> {
  return {
    // The first free teammate unless a test says another: a pick by chance, with the chance fixed.
    random,
    // (what the office says of an agent to another host's office has its own tests, below)
    setAgentMetadata: async (id, patch) => {
      if (!ofFacts(patch)) writes.push([id, patch]);
    },
  };
}

/** The agents and workspaces a subscriber holds after its events: a snapshot, then each list as it changed. */
function lastView(events: OfficeEvent[]): { agents: OfficeAgent[]; workspaces: OfficeWorkspace[] } {
  let agents: OfficeAgent[] = [];
  let workspaces: OfficeWorkspace[] = [];
  for (const event of events) {
    if (event.type === "snapshot") ({ agents, workspaces } = event.state);
    if (event.type === "agents") agents = event.agents;
    if (event.type === "workspaces") workspaces = event.workspaces;
  }
  return { agents, workspaces };
}

test("the roster's teammates are stored once, across workspaces", async () => {
  const writes: RosterWrites = [];
  const view = {
    agents: [member("a1", 1), member("a2", 2, { workspaceId: "w2" })],
    workspaces: [room("w1"), room("w2")],
  };
  const { hub, directory } = startHarness(view, rosterPorts(writes));
  hub.setRoster(ROSTER);
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([
    ["a1", { [ROSTER_MEMBER_KEY]: "rb" }],
    ["a2", { [ROSTER_MEMBER_KEY]: "rosa" }],
  ]);
  // The same view again, the echoes not yet back: nothing is sent twice.
  directory.emit(view);
  await settle();
  expect(writes).toHaveLength(2);
  watcher.controller.abort();
  await watcher.done;
});

test("a name and its team show once the mark is stored, and never before; the workspace keeps its name", async () => {
  const { hub, directory, clock } = startHarness(
    { agents: [member("a1", 1)], workspaces: [room("w1")] },
    rosterPorts([]),
  );
  hub.setRoster(ROSTER);
  const watcher = subscribe(hub);
  await settle();
  const before = lastView(watcher.events);
  expect(before.agents[0].name).toBeUndefined();
  expect(before.agents[0].team).toBeUndefined();
  directory.emit({ agents: [member("a1", 1, { roster: "rb" })], workspaces: [room("w1")] });
  clock.advance(DIRECTORY_FLUSH_MS);
  await settle();
  const after = lastView(watcher.events);
  expect(after.agents[0]).toMatchObject({ name: "Rui Bin Lim", team: "GO-DEV" });
  // A team is its teammates': the workspace is not renamed.
  expect(after.workspaces[0].name).toBe("w1");
  expect(after.workspaces[0].workspaceName).toBeUndefined();
  watcher.controller.abort();
  await watcher.done;
});

/** The office's own record of marks held back from agents a write would disturb. */
function heldRecord(kept: Record<string, string | number> | null = null) {
  const saves: Record<string, string | number>[] = [];
  return {
    saves,
    port: {
      load: async () => (kept === null ? null : { version: 1 as const, marks: kept }),
      save: async (file: { version: 1; marks: Record<string, string | number> }) => {
        saves.push({ ...file.marks });
      },
    },
  };
}

test("a roster switched on writes nothing to an agent at rest: it is named from the office's record, and marked once it works", async () => {
  const writes: RosterWrites = [];
  const held = heldRecord();
  const resting = member("a1", 1, { status: "idle" });
  const working = member("a2", 2, { status: "running" });
  const { hub, directory, clock } = startHarness(
    { agents: [resting, working], workspaces: [room("w1")] },
    { ...rosterPorts(writes), heldRoster: held.port },
  );
  hub.setRoster(ROSTER);
  const watcher = subscribe(hub);
  await settle();
  // A write would move its last change: "Resting 2h" would read "now".
  expect(writes).toEqual([["a2", { [ROSTER_MEMBER_KEY]: "rosa" }]]);
  expect(held.saves.at(-1)).toEqual({ a1: "rb" });
  // Its name shows at once, from the office's record.
  expect(lastView(watcher.events).agents.find((one) => one.id === "a1")).toMatchObject({
    name: "Rui Bin Lim",
    team: "GO-DEV",
  });
  // At work, the mark is written and the record lets it go.
  directory.emit({
    agents: [
      { ...resting, status: "running" },
      { ...working, roster: "rosa" },
    ],
    workspaces: [room("w1")],
  });
  clock.advance(DIRECTORY_FLUSH_MS);
  await settle();
  expect(writes).toEqual([
    ["a2", { [ROSTER_MEMBER_KEY]: "rosa" }],
    ["a1", { [ROSTER_MEMBER_KEY]: "rb" }],
  ]);
  expect(held.saves.at(-1)).toEqual({});
  watcher.controller.abort();
  await watcher.done;
});

test("an agent waiting on a request the office did not hear asked is not written to either", async () => {
  const writes: RosterWrites = [];
  const held = heldRecord();
  const waiting = member("a1", 1, {
    status: "running",
    permissions: [{ id: "r1", kind: "tool", title: "Bash" }],
  });
  const { hub } = startHarness(
    { agents: [waiting], workspaces: [room("w1")] },
    { ...rosterPorts(writes), heldRoster: held.port },
  );
  hub.setRoster(ROSTER);
  const watcher = subscribe(hub);
  await settle();
  // Its wait counts from its last change: a write would start it again.
  expect(writes).toEqual([]);
  expect(held.saves.at(-1)).toEqual({ a1: "rb" });
  watcher.controller.abort();
  await watcher.done;
});

test("the record is read before anything is planned, so a name held back stays its agent's after a restart", async () => {
  const writes: RosterWrites = [];
  const held = heldRecord({ a1: "rosa" });
  const { hub } = startHarness(
    {
      agents: [member("a1", 1, { status: "idle" }), member("a2", 2, { status: "idle" })],
      workspaces: [room("w1")],
    },
    { ...rosterPorts(writes), heldRoster: held.port },
  );
  hub.setRoster(ROSTER);
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([]);
  expect(held.saves.at(-1)).toEqual({ a1: "rosa", a2: "rb" });
  const names = lastView(watcher.events).agents.map((one) => [one.id, one.name]);
  expect(names).toEqual([
    ["a1", "Valentina Rosa Albertsen"],
    ["a2", "Rui Bin Lim"],
  ]);
  watcher.controller.abort();
  await watcher.done;
});

test("a working agent is not handed a teammate the record holds for one at rest", async () => {
  const writes: RosterWrites = [];
  const held = heldRecord({ a1: "rosa" });
  const { hub } = startHarness(
    {
      agents: [member("a1", 1, { status: "idle" }), member("a2", 2, { status: "running" })],
      workspaces: [room("w1")],
    },
    { ...rosterPorts(writes), heldRoster: held.port },
  );
  hub.setRoster(ROSTER);
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([["a2", { [ROSTER_MEMBER_KEY]: "rb" }]]);
  watcher.controller.abort();
  await watcher.done;
});

test("a roster switched off writes no held mark, and an archived agent leaves the record", async () => {
  const writes: RosterWrites = [];
  const held = heldRecord({ a1: "rb", gone: "rosa" });
  const { hub, directory, clock } = startHarness(
    { agents: [member("a1", 1, { status: "idle" })], workspaces: [room("w1")] },
    { ...rosterPorts(writes), heldRoster: held.port },
  );
  hub.setRoster({ ...ROSTER, on: false });
  const watcher = subscribe(hub);
  await settle();
  directory.emit({ agents: [member("a1", 1, { status: "running" })], workspaces: [room("w1")] });
  clock.advance(DIRECTORY_FLUSH_MS);
  await settle();
  expect(writes).toEqual([]);
  expect(held.saves.at(-1)).toEqual({ a1: "rb" });
  watcher.controller.abort();
  await watcher.done;
});

test("a hand-typed team name keeps its agents in that team, and the roster off shows today's names", async () => {
  const stored = {
    agents: [
      member("a1", 1, { roster: "rb" }),
      member("a2", 2, { roster: "rosa", workspaceId: "w2" }),
    ],
    workspaces: [room("w1", { name: "Payments", workspaceName: "w1" }), room("w2")],
  };
  const { hub, clock } = startHarness(stored, rosterPorts([]));
  hub.setRoster(ROSTER);
  const watcher = subscribe(hub);
  await settle();
  const [typed, plain] = lastView(watcher.events).agents;
  // The teammate's name shows either way; the team does only where none was typed.
  expect(typed.name).toBe("Rui Bin Lim");
  expect(typed.team).toBeUndefined();
  expect(plain).toMatchObject({ name: "Valentina Rosa Albertsen", team: "GO-DEV" });
  hub.setRoster({ ...ROSTER, on: false });
  // The change goes out with the next flush, as a directory change does.
  clock.advance(DIRECTORY_FLUSH_MS);
  await settle();
  for (const shown of lastView(watcher.events).agents) {
    expect(shown.name).toBeUndefined();
    expect(shown.team).toBeUndefined();
  }
  watcher.controller.abort();
  await watcher.done;
});

test("a roster set while the office is open is planned at once", async () => {
  const writes: RosterWrites = [];
  const { hub } = startHarness(
    { agents: [member("a1", 1)], workspaces: [room("w1")] },
    rosterPorts(writes),
  );
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([]);
  hub.setRoster(ROSTER);
  await settle();
  expect(writes).toEqual([["a1", { [ROSTER_MEMBER_KEY]: "rb" }]]);
  watcher.controller.abort();
  await watcher.done;
});

/** A host that refuses agent writes while `refusing` holds; every try is counted. */
function refusingPorts(writes: RosterWrites, logs: string[]) {
  const host = { refusing: true, tries: 0 };
  const ports: Partial<HubPorts> = {
    random: () => 0,
    setAgentMetadata: async (id, patch) => {
      if (ofFacts(patch)) return;
      host.tries += 1;
      if (host.refusing) throw new Error("offline");
      writes.push([id, patch]);
    },
    log: (line) => logs.push(line),
  };
  return { host, ports };
}

test("a roster write that fails is not sent again until the office is opened again", async () => {
  const writes: RosterWrites = [];
  const logs: string[] = [];
  const { host, ports } = refusingPorts(writes, logs);
  const view = { agents: [member("a1", 1)], workspaces: [room("w1")] };
  const { hub, directory } = startHarness(view, ports);
  hub.setRoster(ROSTER);
  const watcher = subscribe(hub);
  await settle();
  expect(host.tries).toBe(1);
  // Changes while the agents stream: nothing is sent again, nothing more is logged.
  directory.emit(view);
  directory.emit(view);
  await settle();
  expect(host.tries).toBe(1);
  expect(logs.filter((line) => line.includes("roster mark failed"))).toHaveLength(1);
  // The teammate the failed write carried is not handed to another agent meanwhile.
  host.refusing = false;
  directory.emit({ agents: [member("a1", 1), member("a2", 2)], workspaces: [room("w1")] });
  await settle();
  expect(writes).toEqual([["a2", { [ROSTER_MEMBER_KEY]: "rosa" }]]);
  watcher.controller.abort();
  await watcher.done;
  await settle();
  const again = subscribe(hub);
  await settle();
  expect(writes).toEqual([
    ["a2", { [ROSTER_MEMBER_KEY]: "rosa" }],
    ["a1", { [ROSTER_MEMBER_KEY]: "rb" }],
  ]);
  again.controller.abort();
  await again.done;
});

test("a roster write that fails is sent again once the roster is set again", async () => {
  const writes: RosterWrites = [];
  const { host, ports } = refusingPorts(writes, []);
  const view = { agents: [member("a1", 1)], workspaces: [room("w1")] };
  const { hub, directory } = startHarness(view, ports);
  hub.setRoster(ROSTER);
  const watcher = subscribe(hub);
  await settle();
  host.refusing = false;
  directory.emit(view);
  await settle();
  expect(host.tries).toBe(1);
  // The same roster again changes nothing; a new edition does.
  hub.setRoster({ ...ROSTER });
  await settle();
  expect(host.tries).toBe(1);
  hub.setRoster({ ...ROSTER, edition: 2 });
  await settle();
  expect(writes).toEqual([["a1", { [ROSTER_MEMBER_KEY]: "rb" }]]);
  watcher.controller.abort();
  await watcher.done;
});

test("a failed write does not drop a later mark planned for the same agent", async () => {
  const writes: RosterWrites = [];
  const fails: ((error: Error) => void)[] = [];
  const { hub } = startHarness(
    { agents: [member("a1", 1)], workspaces: [room("w1")] },
    {
      random: () => 0,
      setAgentMetadata: (id, patch) => {
        // The first write hangs, to fail later; the ones after it are stored.
        if (fails.length === 0) return new Promise<void>((_, reject) => fails.push(reject));
        writes.push([id, patch]);
        return Promise.resolve();
      },
      log: () => undefined,
    },
  );
  hub.setRoster({ on: true, edition: 1, teams: [] });
  const watcher = subscribe(hub);
  await settle();
  // Passed over at edition 1 is out and hangs. A team arrives: rb is planned over it.
  hub.setRoster({ ...ROSTER, edition: 2 });
  await settle();
  expect(writes).toEqual([["a1", { [ROSTER_MEMBER_KEY]: "rb" }]]);
  fails[0](new Error("offline"));
  await settle();
  // The old write's failure does not mark the newer one as refused: nothing is planned again.
  hub.setRoster({ ...ROSTER, edition: 3 });
  await settle();
  expect(writes).toHaveLength(1);
  watcher.controller.abort();
  await watcher.done;
});

test("a mark reported back is no longer held, and a longer roster can reach its holder", async () => {
  const writes: RosterWrites = [];
  const { hub, directory } = startHarness(
    { agents: [member("a1", 1)], workspaces: [room("w1")] },
    rosterPorts(writes),
  );
  hub.setRoster({ on: true, edition: 1, teams: [] });
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([["a1", { [ROSTER_MEMBER_KEY]: 1 }]]);
  directory.emit({ agents: [member("a1", 1, { roster: 1 })], workspaces: [room("w1")] });
  await settle();
  expect(writes).toHaveLength(1);
  hub.setRoster({ ...ROSTER, edition: 2 });
  await settle();
  expect(writes.at(-1)).toEqual(["a1", { [ROSTER_MEMBER_KEY]: "rb" }]);
  watcher.controller.abort();
  await watcher.done;
});

test("an agent takes one of the first team's free teammates by chance, and keeps it", async () => {
  const writes: RosterWrites = [];
  const view = { agents: [member("a1", 1), member("a2", 2)], workspaces: [room("w1")] };
  // The chance falls on the last free teammate each time it is asked.
  const { hub, directory } = startHarness(
    view,
    rosterPorts(writes, () => 0.999),
  );
  hub.setRoster(ROSTER);
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([
    ["a1", { [ROSTER_MEMBER_KEY]: "rosa" }],
    ["a2", { [ROSTER_MEMBER_KEY]: "rb" }],
  ]);
  // The echoes not yet back: the chance is not asked again for what is already in flight.
  directory.emit(view);
  await settle();
  expect(writes).toHaveLength(2);
  watcher.controller.abort();
  await watcher.done;
});

test("a host that keeps watching reads with no office open, and stops when told", async () => {
  const harness = startHarness({ agents: [agent("a", "running")], workspaces: [] });
  const views: (number | null)[] = [];
  harness.hub.watch((view) => views.push(view === null ? null : view.agents.length));
  harness.hub.keepOpen(true);
  await settle();
  expect(harness.directory.opens).toBe(1);
  expect(harness.activity.starts).toBe(1);
  expect(harness.activity.running()).toEqual(["a"]);
  expect(harness.activity.watched()).toBe(false);
  expect(views.at(-1)).toBe(1);

  // An office opens on the directory already running, and its closing leaves it running.
  const office = subscribe(harness.hub);
  await settle();
  expect(office.events.map((event) => event.type)).toEqual(["snapshot"]);
  expect(harness.activity.watched()).toBe(true);
  office.controller.abort();
  await office.done;
  await settle();
  expect(harness.directory.opens).toBe(1);
  expect(harness.directory.stops).toBe(0);
  expect(harness.activity.watched()).toBe(false);

  harness.hub.keepOpen(false);
  await settle();
  expect(harness.directory.stops).toBe(1);
  expect(harness.activity.stops).toBe(1);
  expect(views.at(-1)).toBeNull();
});

test("turning watching off leaves an open office its directory", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  harness.hub.keepOpen(true);
  const office = subscribe(harness.hub);
  await settle();
  harness.hub.keepOpen(false);
  await settle();
  expect(harness.directory.stops).toBe(0);
  office.controller.abort();
  await office.done;
  await settle();
  expect(harness.directory.stops).toBe(1);
});

test("a watching host's directory that ends is opened again", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  harness.hub.keepOpen(true);
  await settle();
  harness.directory.end();
  await settle();
  harness.clock.advance(DIRECTORY_RESTART_MS);
  await settle();
  expect(harness.directory.opens).toBe(2);
});

const AUTO_START = { on: true, reason: "at-once" as const, startedToday: 2, perDay: 10 };

test("the gate's state reaches subscribers in the snapshot and as an event, and the same again sends nothing", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  harness.hub.setAutoStart(AUTO_START);
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(subscriber.events).toEqual([
    {
      type: "snapshot",
      state: {
        agents: [],
        workspaces: [],
        activity: {},
        doing: {},
        checklists: {},
        boards: {},
        wake: EMPTY_WAKE,
        autoStart: AUTO_START,
      },
    },
  ]);
  harness.hub.setAutoStart({ ...AUTO_START });
  expect(subscriber.events).toHaveLength(1);
  const limit = {
    on: true,
    reason: "limit" as const,
    detail: { provider: "Claude", window: "5 hours", usedPct: 82 },
    startedToday: 2,
    perDay: 10,
  };
  harness.hub.setAutoStart(limit);
  expect(subscriber.events.at(-1)).toEqual({ type: "auto-start", autoStart: limit });
  subscriber.controller.abort();
  await subscriber.done;
});

const TELEGRAM = { on: true, source: "saved" as const, problem: null, dropped: 0 };

test("the Telegram bridge's state reaches subscribers in the snapshot and as an event, and the same again sends nothing", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  harness.hub.setTelegram(TELEGRAM);
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(subscriber.events).toEqual([
    {
      type: "snapshot",
      state: {
        agents: [],
        workspaces: [],
        activity: {},
        doing: {},
        checklists: {},
        boards: {},
        wake: EMPTY_WAKE,
        telegram: TELEGRAM,
      },
    },
  ]);
  harness.hub.setTelegram({ ...TELEGRAM });
  expect(subscriber.events).toHaveLength(1);
  const dropped = { ...TELEGRAM, dropped: 1 };
  harness.hub.setTelegram(dropped);
  expect(subscriber.events.at(-1)).toEqual({ type: "telegram", telegram: dropped });
  subscriber.controller.abort();
  await subscriber.done;
});

test("whether the webhook's messages are signed reaches subscribers in the snapshot, and the same again sends nothing", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  const subscriber = subscribe(harness.hub);
  await settle();
  // Not said before the secret's file is read: the settings then show no line of it.
  expect(subscriber.events).toHaveLength(1);
  expect(subscriber.events[0]).not.toHaveProperty("state.notify");
  harness.hub.setNotify({ signed: false });
  expect(subscriber.events).toHaveLength(2);
  expect(subscriber.events.at(-1)).toMatchObject({
    type: "snapshot",
    state: { notify: { signed: false } },
  });
  harness.hub.setNotify({ signed: false });
  expect(subscriber.events).toHaveLength(2);
  harness.hub.setNotify({ signed: true });
  expect(subscriber.events).toHaveLength(3);
  expect(subscriber.events.at(-1)).toMatchObject({ state: { notify: { signed: true } } });
  // One who opens the office later reads it in the first snapshot.
  const late = subscribe(harness.hub);
  await settle();
  expect(late.events).toMatchObject([{ type: "snapshot", state: { notify: { signed: true } } }]);
  for (const one of [subscriber, late]) {
    one.controller.abort();
    await one.done;
  }
});

const INTAKE = {
  jira: { configured: true, problem: null, lastRun: "2026-11-11T09:00:00.000Z", imported: 2 },
  github: { configured: false, problem: null, lastRun: null, imported: 0 },
  waiting: false,
};

test("the intake's state reaches subscribers in the snapshot and as an event, and the same again sends nothing", async () => {
  const harness = startHarness({ agents: [], workspaces: [] });
  harness.hub.setIntake(INTAKE);
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(subscriber.events).toEqual([
    {
      type: "snapshot",
      state: {
        agents: [],
        workspaces: [],
        activity: {},
        doing: {},
        checklists: {},
        boards: {},
        wake: EMPTY_WAKE,
        intake: INTAKE,
      },
    },
  ]);
  harness.hub.setIntake(structuredClone(INTAKE));
  expect(subscriber.events).toHaveLength(1);
  const waiting = { ...INTAKE, waiting: true };
  harness.hub.setIntake(waiting);
  expect(subscriber.events.at(-1)).toEqual({ type: "intake", intake: waiting });
  subscriber.controller.abort();
  await subscriber.done;
});

/** An agent that waits on the request `r1`, as the directory times it: from its last change. */
function asking(id: string, changed: string): OfficeAgent {
  return {
    ...agent(id, "running"),
    permissions: [{ id: "r1", kind: "tool", title: "Bash" }],
    permissionSince: changed,
  };
}

test("a request the office heard being asked times its agent from then, for subscribers and watchers", async () => {
  const waiting = asking("a", "2026-12-06T02:00:01.000Z");
  const harness = startHarness({ agents: [waiting], workspaces: [] });
  const views: (DirectoryView | null)[] = [];
  harness.hub.watch((view) => views.push(view));
  const subscriber = subscribe(harness.hub);
  await settle();
  subscriber.events.length = 0;

  // The directory told of the request first: the time follows as soon as it is heard.
  harness.hub.permissionAsked("a", "r1", Date.UTC(2026, 11, 6, 2, 0));
  harness.clock.advance(DIRECTORY_FLUSH_MS);
  const exact = { ...waiting, permissionSince: "2026-12-06T02:00:00.000Z" };
  expect(subscriber.events).toEqual([{ type: "agents", agents: [exact] }]);
  expect(views.at(-1)?.agents).toEqual([exact]);

  // A new title 40 minutes into the wait moves the agent's last change, and not the time.
  harness.directory.emit({ agents: [asking("a", "2026-12-06T02:40:00.000Z")], workspaces: [] });
  harness.clock.advance(DIRECTORY_FLUSH_MS);
  expect(subscriber.events).toHaveLength(1);
  expect(views.at(-1)?.agents).toEqual([exact]);
  subscriber.controller.abort();
  await subscriber.done;
});

test("a request heard with no office open is timed from then in a read, and when an office opens", async () => {
  const harness = startHarness({
    agents: [asking("a", "2026-12-06T02:40:00.000Z")],
    workspaces: [],
  });
  harness.hub.permissionAsked("a", "r1", Date.UTC(2026, 11, 6, 2, 0));
  expect(harness.directory.opens).toBe(0);
  const exact = "2026-12-06T02:00:00.000Z";
  expect((await harness.hub.read()).agents[0].permissionSince).toBe(exact);
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(subscriber.events[0]).toMatchObject({
    type: "snapshot",
    state: { agents: [{ id: "a", permissionSince: exact }] },
  });
  subscriber.controller.abort();
  await subscriber.done;
});

// What the office stores on its agents for an office on another host (shared/agent-facts.ts).
const CREW: Roster = {
  on: true,
  edition: 1,
  teams: [
    {
      id: "eng",
      name: "Platform",
      members: [
        { id: "ada", name: "Ada" },
        { id: "grace", name: "Grace" },
      ],
    },
  ],
};

/** A roster agent in a turn: what the office says of it is stored while it is not at rest. */
function atWork(id: string, minute: number, extra: Partial<OfficeAgent> = {}): OfficeAgent {
  return member(id, minute, { status: "running", ...extra });
}

/** A host that stores what it is given; the facts sent are kept, in order. */
function factsPorts(writes: RosterWrites): Partial<HubPorts> {
  return {
    random: () => 0,
    setAgentMetadata: async (id, patch) => {
      if (ofFacts(patch)) writes.push([id, patch]);
    },
  };
}

test("the roster's name and team for an agent are stored on the agent, once", async () => {
  const writes: RosterWrites = [];
  const view = {
    // a2 holds no teammate yet: its mark is on its way, and its name shows once that is stored.
    agents: [atWork("a1", 1, { roster: "ada" }), atWork("a2", 2)],
    workspaces: [room("w1")],
  };
  const { hub, directory, clock } = startHarness(view, factsPorts(writes));
  hub.setRoster(CREW);
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([["a1", { [FACTS_KEY]: { name: "Ada", team: "Platform" } }]]);
  // The same view again, the write not yet reported back: nothing is sent twice.
  directory.emit(view);
  await settle();
  expect(writes).toHaveLength(1);
  // Reported back as stored: nothing more is sent, and the floor's agents carry no facts.
  const stored = atWork("a1", 1, { roster: "ada", facts: { name: "Ada", team: "Platform" } });
  directory.emit({ agents: [stored, atWork("a2", 2)], workspaces: [room("w1")] });
  clock.advance(DIRECTORY_FLUSH_MS);
  await settle();
  expect(writes).toHaveLength(1);
  const shown = lastView(watcher.events).agents;
  expect(shown[0]).toMatchObject({ name: "Ada", team: "Platform" });
  expect(shown.some((one) => "facts" in one)).toBe(false);
  watcher.controller.abort();
  await watcher.done;
});

test("a teammate renamed is stored again, and a roster switched off takes the facts off", async () => {
  const writes: RosterWrites = [];
  const stored = atWork("a1", 1, { roster: "ada", facts: { name: "Ada", team: "Platform" } });
  const { hub } = startHarness({ agents: [stored], workspaces: [room("w1")] }, factsPorts(writes));
  hub.setRoster(CREW);
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([]);
  const renamed = { ...CREW.teams[0], members: [{ id: "ada", name: "Ada Lovelace" }] };
  hub.setRoster({ ...CREW, teams: [renamed] });
  await settle();
  expect(writes).toEqual([["a1", { [FACTS_KEY]: { name: "Ada Lovelace", team: "Platform" } }]]);
  hub.setRoster({ ...CREW, on: false });
  await settle();
  expect(writes.at(-1)).toEqual(["a1", { [FACTS_KEY]: null }]);
  watcher.controller.abort();
  await watcher.done;
});

test("a team name typed on the workspace is not the roster's: only the name is stored", async () => {
  const writes: RosterWrites = [];
  const view = {
    agents: [atWork("a1", 1, { roster: "ada" })],
    workspaces: [room("w1", { name: "Payments", workspaceName: "w1" })],
  };
  const { hub } = startHarness(view, factsPorts(writes));
  hub.setRoster(CREW);
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([["a1", { [FACTS_KEY]: { name: "Ada" } }]]);
  watcher.controller.abort();
  await watcher.done;
});

test("an agent at rest is not written to: a write would move the time it rests from", async () => {
  const writes: RosterWrites = [];
  const at = Date.UTC(2026, 11, 6, 2, 0);
  // At rest, named by the roster, with the time of a request it was answered long ago.
  const resting = member("a1", 1, { roster: "ada", facts: { asked: { r1: at } } });
  const { hub, directory } = startHarness(
    { agents: [resting], workspaces: [room("w1")] },
    factsPorts(writes),
  );
  hub.setRoster(CREW);
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([]);
  // Its next turn: now both are brought up to date.
  directory.emit({ agents: [{ ...resting, status: "running" }], workspaces: [room("w1")] });
  await settle();
  expect(writes).toEqual([
    ["a1", { [FACTS_KEY]: { name: "Ada", team: "Platform" } }],
    ["a1", { [ASKED_KEY]: null }],
  ]);
  watcher.controller.abort();
  await watcher.done;
});

test("an agent that waits is not named until it is answered: a write would restart a wait nobody heard", async () => {
  const writes: RosterWrites = [];
  // It asked before the office started: its wait counts from its last change on the host.
  const waiting = {
    ...asking("a1", "2026-12-06T02:00:01.000Z"),
    workspaceId: "w1",
    roster: "ada",
  };
  const { hub, directory } = startHarness(
    { agents: [waiting], workspaces: [room("w1")] },
    factsPorts(writes),
  );
  hub.setRoster(CREW);
  const watcher = subscribe(hub);
  await settle();
  expect(writes).toEqual([]);
  directory.emit({ agents: [{ ...waiting, permissions: [] }], workspaces: [room("w1")] });
  await settle();
  expect(writes).toEqual([["a1", { [FACTS_KEY]: { name: "Ada", team: "Platform" } }]]);
  watcher.controller.abort();
  await watcher.done;
});

test("when a request was asked is stored on its agent, and taken off once it is answered", async () => {
  const writes: RosterWrites = [];
  const waiting = asking("a", "2026-12-06T02:00:01.000Z");
  const harness = startHarness({ agents: [waiting], workspaces: [] }, factsPorts(writes));
  const subscriber = subscribe(harness.hub);
  await settle();
  // Nobody heard the request asked: there is no time to store.
  expect(writes).toEqual([]);
  const at = Date.UTC(2026, 11, 6, 2, 0);
  harness.hub.permissionAsked("a", "r1", at);
  await settle();
  expect(writes).toEqual([["a", { [ASKED_KEY]: { r1: at } }]]);
  // Answered: the request left the agent, and its time goes with it.
  const answered = { ...agent("a", "running"), facts: { asked: { r1: at } } };
  harness.directory.emit({ agents: [answered], workspaces: [] });
  await settle();
  expect(writes.at(-1)).toEqual(["a", { [ASKED_KEY]: null }]);
  expect(writes).toHaveLength(2);
  subscriber.controller.abort();
  await subscriber.done;
});

test("a request heard before the directory lists it is stored once it does", async () => {
  const writes: RosterWrites = [];
  const harness = startHarness(
    { agents: [agent("a", "running")], workspaces: [] },
    factsPorts(writes),
  );
  const subscriber = subscribe(harness.hub);
  await settle();
  const at = Date.UTC(2026, 11, 6, 2, 0);
  // The hook comes first: the host does not hold the request yet, so nothing says it waits.
  harness.hub.permissionAsked("a", "r1", at);
  await settle();
  expect(writes).toEqual([]);
  harness.directory.emit({ agents: [asking("a", "2026-12-06T02:00:01.000Z")], workspaces: [] });
  await settle();
  expect(writes).toEqual([["a", { [ASKED_KEY]: { r1: at } }]]);
  subscriber.controller.abort();
  await subscriber.done;
});

test("with no office open a request's time is stored the moment it is heard", async () => {
  const writes: RosterWrites = [];
  const at = Date.UTC(2026, 11, 6, 2, 0);
  // What the directory will say once an office opens: r2 still waits, and both times are stored.
  const later = {
    ...agent("a", "running"),
    permissions: [{ id: "r2", kind: "tool" as const, title: "Bash" }],
    facts: { asked: { r1: at, r2: at + 60_000 } },
  };
  const harness = startHarness({ agents: [later], workspaces: [] }, factsPorts(writes));
  harness.hub.permissionAsked("a", "r1", at);
  await settle();
  // No directory was opened for it: another host's floor may be the only one looking.
  expect(harness.directory.opens).toBe(0);
  expect(writes).toEqual([["a", { [ASKED_KEY]: { r1: at } }]]);
  // Nobody says which requests still wait, so a later one is stored with those kept before it.
  harness.hub.permissionAsked("a", "r2", at + 60_000);
  await settle();
  expect(writes.at(-1)).toEqual(["a", { [ASKED_KEY]: { r1: at, r2: at + 60_000 } }]);

  // An office opens: only r2 still waits, and what is stored is brought down to it.
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(writes.at(-1)).toEqual(["a", { [ASKED_KEY]: { r2: at + 60_000 } }]);
  expect(writes).toHaveLength(3);
  subscriber.controller.abort();
  await subscriber.done;
});

test("a time stored before the office restarted stays on the agent and still times its wait", async () => {
  const writes: RosterWrites = [];
  const at = Date.UTC(2026, 11, 6, 2, 0);
  // The directory timed the wait from the stored time already (projectAgent).
  const stored = { ...asking("a", "2026-12-06T02:00:00.000Z"), facts: { asked: { r1: at } } };
  const harness = startHarness({ agents: [stored], workspaces: [] }, factsPorts(writes));
  const subscriber = subscribe(harness.hub);
  await settle();
  expect(writes).toEqual([]);
  expect(lastView(subscriber.events).agents[0]?.permissionSince).toBe("2026-12-06T02:00:00.000Z");
  subscriber.controller.abort();
  await subscriber.done;
});

test("facts the host refuses are not sent again until there is something else to say", async () => {
  const tries: AgentMetadataPatch[] = [];
  const logs: string[] = [];
  const waiting = asking("a", "2026-12-06T02:00:01.000Z");
  const harness = startHarness(
    { agents: [waiting], workspaces: [] },
    {
      log: (line) => logs.push(line),
      setAgentMetadata: async (_id, patch) => {
        if (!ofFacts(patch)) return;
        tries.push(patch);
        throw new Error("no entity metadata");
      },
    },
  );
  const subscriber = subscribe(harness.hub);
  await settle();
  const at = Date.UTC(2026, 11, 6, 2, 0);
  harness.hub.permissionAsked("a", "r1", at);
  await settle();
  expect(tries).toEqual([{ [ASKED_KEY]: { r1: at } }]);
  harness.directory.emit({ agents: [waiting], workspaces: [] });
  harness.directory.emit({ agents: [waiting], workspaces: [] });
  await settle();
  expect(tries).toHaveLength(1);
  expect(logs.filter((line) => line.includes("agent facts failed"))).toHaveLength(1);
  // A second request: what there is to say has changed, so it is tried once more.
  const two = {
    ...waiting,
    permissions: [...waiting.permissions, { id: "r2", kind: "tool" as const, title: "Bash" }],
  };
  harness.directory.emit({ agents: [two], workspaces: [] });
  harness.hub.permissionAsked("a", "r2", at + 1000);
  await settle();
  expect(tries.at(-1)).toEqual({ [ASKED_KEY]: { r1: at, r2: at + 1000 } });
  expect(tries).toHaveLength(2);
  subscriber.controller.abort();
  await subscriber.done;
});
