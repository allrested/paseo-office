import { describe, expect, test } from "vitest";
import type { Duty, Post } from "../shared/contracts.js";
import { EMPTY_BOARDS, type BoardStore, type BoardsFile } from "./board-store.js";
import {
  createBoardService,
  trimBoard,
  type BoardService,
  type BoardServicePorts,
} from "./board-service.js";
import { createFakeClock, settle, type FakeClock } from "./fake-clock.js";

const T0 = Date.parse("2026-11-11T09:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const NAMES = new Map([
  ["a", "Alice"],
  ["b", "Bob"],
]);

interface MemoryStore extends BoardStore {
  saved: BoardsFile[];
  failNext: boolean;
  /** A load waits for this. */
  ready: Promise<void>;
}

function memoryStore(initial: BoardsFile = EMPTY_BOARDS): MemoryStore {
  let current = initial;
  const store: MemoryStore = {
    saved: [],
    failNext: false,
    ready: Promise.resolve(),
    load: async () => {
      await store.ready;
      return current;
    },
    save: async (data) => {
      if (store.failNext) {
        store.failNext = false;
        throw new Error("disk full");
      }
      current = data;
      store.saved.push(data);
    },
  };
  return store;
}

interface Harness {
  service: BoardService;
  store: MemoryStore;
  clock: FakeClock;
  events: string[];
}

interface Listeners {
  onBoard?: (board: string, posts: readonly Post[]) => void;
  onBoardRemoved?: (board: string) => void;
  refuse?: BoardServicePorts["refuse"];
  teams?: TeamPorts;
  costOf?: BoardServicePorts["costOf"];
  working?: BoardServicePorts["working"];
  providerOf?: BoardServicePorts["providerOf"];
}

type TeamPorts = Pick<BoardServicePorts, "teamOf" | "findTeam" | "teamName">;

/** The roster's teams by id, and the team each agent's teammate is of: Alice in GO-DEV, Bob in QA-GO. */
const SEATS = new Map([
  ["a", "t1"],
  ["b", "t2"],
]);

function teamPorts(teams: Map<string, string>): TeamPorts {
  return {
    teamOf: async (agentId) => {
      const team = SEATS.get(agentId);
      return team !== undefined && teams.has(team) ? team : null;
    },
    findTeam: async (nameOrId) =>
      teams.has(nameOrId)
        ? nameOrId
        : ([...teams].find(
            ([, name]) => name.toLowerCase() === nameOrId.trim().toLowerCase(),
          )?.[0] ?? null),
    teamName: (id) => teams.get(id) ?? null,
  };
}

function rosterTeams(): Map<string, string> {
  return new Map([
    ["t1", "GO-DEV"],
    ["t2", "QA-GO"],
  ]);
}

type WorkspaceOf = (agentId: string) => Promise<string | null>;

/** A service that has not loaded its boards yet. Agents have no workspace unless one is given. */
function build(
  initial?: BoardsFile,
  listeners: Listeners = {},
  workspaceOf: WorkspaceOf = async () => null,
): Harness {
  const store = memoryStore(initial);
  const clock = createFakeClock(T0);
  const events: string[] = [];
  const service = createBoardService({
    store,
    clock,
    log: (message) => events.push(`log ${message}`),
    label: (author) => NAMES.get(author) ?? author,
    onBoard:
      listeners.onBoard ??
      ((board, posts) => events.push(`board ${board} ${posts.map((item) => item.id).join(",")}`)),
    onBoardRemoved: listeners.onBoardRemoved ?? ((board) => events.push(`removed ${board}`)),
    ...(listeners.refuse ? { refuse: listeners.refuse } : {}),
    ...listeners.teams,
    ...(listeners.costOf ? { costOf: listeners.costOf } : {}),
    ...(listeners.working ? { working: listeners.working } : {}),
    ...(listeners.providerOf ? { providerOf: listeners.providerOf } : {}),
    workspaceOf,
  });
  return { service, store, clock, events };
}

async function harness(
  initial?: BoardsFile,
  listeners?: Listeners,
  workspaceOf?: WorkspaceOf,
): Promise<Harness> {
  const built = build(initial, listeners, workspaceOf);
  await built.service.start();
  return built;
}

function post(seq: number, fields: Partial<Post> = {}): Post {
  return {
    id: `p${seq}`,
    seq,
    board: "w1",
    kind: "note",
    text: `post ${seq}`,
    author: "user",
    createdAt: new Date(T0 + seq * 1000).toISOString(),
    updatedAt: new Date(T0 + seq * 1000).toISOString(),
    ...fields,
  };
}

function file(posts: Post[]): BoardsFile {
  return { version: 1, nextSeq: posts.length + 1, wakesPaused: false, posts };
}

test("a post gets the next seq, an id, trimmed text and an open state", async () => {
  const { service, events } = await harness();
  const result = await service.post({
    board: "w1",
    kind: "task",
    text: "  Write tests  ",
    author: "a",
    to: "b",
  });
  expect(result).toEqual({
    ok: true,
    post: {
      id: "p1",
      seq: 1,
      board: "w1",
      kind: "task",
      text: "Write tests",
      author: "a",
      to: "b",
      state: "open",
      createdAt: "2026-11-11T09:00:00.000Z",
      updatedAt: "2026-11-11T09:00:00.000Z",
    },
  });
  expect(events).toEqual(["board w1 p1"]);
  expect(service.boards()).toEqual({ w1: [result.ok ? result.post : null] });
});

test("posts made at the same time run one after the other", async () => {
  const { service } = await harness();
  const results = await Promise.all(
    ["one", "two", "three"].map((text) =>
      service.post({ board: "w1", kind: "note", text, author: "user" }),
    ),
  );
  expect(results.map((result) => result.ok && result.post.id)).toEqual(["p1", "p2", "p3"]);
  expect(service.boards().w1?.map((item) => item.text)).toEqual(["one", "two", "three"]);
});

test("a post made while the boards load waits for them", async () => {
  const { service, store } = build(file([post(1), post(2)]));
  let finishLoad: () => void = () => undefined;
  store.ready = new Promise((resolve) => {
    finishLoad = resolve;
  });
  const started = service.start();
  const posting = service.post({ board: "w1", kind: "note", text: "late", author: "user" });
  // Time for the post to go ahead of the load, if it does not wait.
  await settle();
  expect(store.saved).toEqual([]);
  finishLoad();
  await started;
  const late = await posting;
  expect(late.ok && late.post.id).toBe("p3");
  expect(service.boards().w1?.map((item) => item.id)).toEqual(["p1", "p2", "p3"]);
});

test("blank and overlong text is refused", async () => {
  const { service, store } = await harness();
  expect(await service.post({ board: "lobby", kind: "note", text: "   ", author: "user" })).toEqual(
    {
      ok: false,
      error: "Unable to post: the text is empty",
    },
  );
  expect(
    await service.post({ board: "lobby", kind: "note", text: "x".repeat(2001), author: "user" }),
  ).toEqual({
    ok: false,
    error: "Unable to post: the text is longer than 2,000 characters",
  });
  expect(store.saved).toEqual([]);
});

test("claim rules: one claimer, a repeat claim is a no-op, done cannot be claimed, reopen clears", async () => {
  const { service } = await harness();
  await service.post({ board: "w1", kind: "task", text: "Ship it", author: "user" });
  const claimed = await service.update({ id: "p1", action: "claim", actor: "a" });
  expect(claimed).toEqual({
    ok: true,
    post: expect.objectContaining({ state: "claimed", claimedBy: "a", seq: 2 }),
  });
  expect(await service.update({ id: "p1", action: "claim", actor: "b" })).toEqual({
    ok: false,
    error: "Unable to claim p1: claimed by Alice",
  });
  expect(await service.update({ id: "p1", action: "claim", actor: "a" })).toEqual(claimed);
  expect(await service.update({ id: "p1", action: "done", actor: "a" })).toEqual({
    ok: true,
    post: expect.objectContaining({ state: "done", claimedBy: "a", seq: 3 }),
  });
  expect(await service.update({ id: "p1", action: "claim", actor: "b" })).toEqual({
    ok: false,
    error: "Unable to claim p1: it is done",
  });
  const reopened = await service.update({ id: "p1", action: "reopen", actor: "b" });
  expect(reopened.ok && reopened.post).toEqual({
    id: "p1",
    seq: 4,
    board: "w1",
    kind: "task",
    text: "Ship it",
    author: "user",
    state: "open",
    createdAt: "2026-11-11T09:00:00.000Z",
    updatedAt: "2026-11-11T09:00:00.000Z",
  });
});

test("reopening an open task and finishing a done one change nothing", async () => {
  const { service, store } = await harness();
  const created = await service.post({
    board: "w1",
    kind: "task",
    text: "Ship it",
    author: "user",
  });
  expect(await service.update({ id: "p1", action: "reopen", actor: "a" })).toEqual(created);
  const done = await service.update({ id: "p1", action: "done", actor: "a" });
  expect(await service.update({ id: "p1", action: "done", actor: "b" })).toEqual(done);
  expect(store.saved).toHaveLength(2);
});

function lobbyTask(seq: number, fields: Partial<Post> = {}): Post {
  return post(seq, { board: "lobby", kind: "task", state: "open", ...fields });
}

test("lobby pickup serializes competing agents and tasks, even across a restart", async () => {
  const { service, store } = await harness(file([lobbyTask(1), lobbyTask(2)]));
  const [claim, otherAgent, secondTask] = await Promise.all([
    service.claimLobbyTask("p1", "a", 1),
    service.claimLobbyTask("p1", "b", 1),
    service.claimLobbyTask("p2", "a", 2),
  ]);
  expect(claim).toMatchObject({ id: "p1", seq: 3, claimedBy: "a", state: "claimed" });
  expect([otherAgent, secondTask]).toEqual([null, null]);
  expect(store.saved).toHaveLength(1);

  const restarted = (await harness(await store.load())).service;
  expect(await restarted.claimLobbyTask("p2", "a", 2)).toBeNull();
  expect(await restarted.claimLobbyTask("p2", "b", 2)).toMatchObject({ id: "p2", claimedBy: "b" });
});

test("a pickup's claim keeps the assignment's number through a block and its answer, and a reopen drops it", async () => {
  const { service } = await harness(file([lobbyTask(1)]), undefined, roomOf);
  const claim = await service.claimLobbyTask("p1", "a", 1);
  expect(claim).toMatchObject({ seq: 2, assignment: 2 });
  // The copy stands for the task on the agent's board; the assignment is the lobby task's.
  expect(find(service, "p3")).not.toHaveProperty("assignment");
  await service.update({ id: "p1", action: "block", actor: "a", note: "Which database?" });
  await service.post({
    board: "lobby",
    kind: "note",
    text: "The replica",
    author: "user",
    replyTo: "p1",
  });
  expect(find(service, "p1")?.seq).toBeGreaterThan(2);
  expect(find(service, "p1")).toMatchObject({ assignment: 2 });
  expect(find(service, "p3")).not.toHaveProperty("assignment");
  await service.update({ id: "p1", action: "reopen", actor: "user" });
  expect(find(service, "p1")).toMatchObject({ state: "open" });
  expect(find(service, "p1")).not.toHaveProperty("assignment");
});

test("a claim by hand or by tool is no assignment and keeps no number", async () => {
  const { service } = await harness(file([lobbyTask(1), lobbyTask(2)]));
  await service.update({ id: "p1", action: "claim", actor: "a" });
  await service.update({ id: "p2", action: "claim", actor: "user" });
  expect(find(service, "p1")).not.toHaveProperty("assignment");
  expect(find(service, "p2")).not.toHaveProperty("assignment");
});

test("a late rollback cannot reopen an acknowledged delivery", async () => {
  const { service } = await harness(file([lobbyTask(1)]));
  const claim = await service.claimLobbyTask("p1", "a", 1);
  expect(claim?.pickupMessageId).toBeTruthy();
  if (!claim) throw new Error("expected a claim");
  await service.confirmLobbyDelivery(claim);
  await service.releaseLobbyTask(claim);
  expect(service.postsOf("lobby")[0]).toMatchObject({ state: "claimed", claimedBy: "a" });
  expect(service.postsOf("lobby")[0]).not.toHaveProperty("pickupMessageId");
});

test("pickup skips directed posts, notes, room tasks, stale tasks, and the author's own tasks", async () => {
  const { service, store } = await harness(
    file([
      lobbyTask(1, { to: "a" }),
      post(2, { board: "lobby" }),
      lobbyTask(3, { board: "w1" }),
      lobbyTask(4, { state: "done" }),
      lobbyTask(5, { author: "a" }),
      lobbyTask(6),
    ]),
  );
  for (const seq of [1, 2, 3, 4, 5]) {
    expect(await service.claimLobbyTask(`p${seq}`, "a", seq)).toBeNull();
  }
  expect(await service.claimLobbyTask("p6", "a", 1)).toBeNull();
  expect(store.saved).toHaveLength(0);
  await service.setWakesPaused(true);
  expect(await service.claimLobbyTask("p6", "a", 6)).toBeNull();
});

test("releasing a failed delivery preserves manual changes, including a newer claim by the same agent", async () => {
  const { service, store } = await harness(file([lobbyTask(1)]));
  const first = await service.claimLobbyTask("p1", "a", 1);
  if (!first) throw new Error("expected an initial claim");
  await service.update({ id: first.id, actor: "user", action: "reopen" });
  const second = await service.update({ id: first.id, actor: "a", action: "claim" });
  if (!second.ok) throw new Error(second.error);
  await service.releaseLobbyTask(first);
  await service.releaseLobbyTask({ ...second.post, claimedBy: "b" });
  expect(service.boards().lobby).toEqual([second.post]);
  await service.update({ id: first.id, actor: "user", action: "done" });
  await service.releaseLobbyTask(second.post);
  expect((await store.load()).posts[0]?.state).toBe("done");
});

test("pickup and release propagate save errors and can be retried with their original revision", async () => {
  const { service, store } = await harness(file([lobbyTask(1)]));
  store.failNext = true;
  await expect(service.claimLobbyTask("p1", "a", 1)).rejects.toThrow("disk full");
  expect((await store.load()).posts[0]).toEqual(lobbyTask(1));
  const claim = await service.claimLobbyTask("p1", "a", 1);
  if (!claim) throw new Error("expected the retry to claim the task");
  store.failNext = true;
  await expect(service.releaseLobbyTask(claim)).rejects.toThrow("disk full");
  expect((await store.load()).posts[0]).toEqual(claim);
  await service.releaseLobbyTask(claim);
  await service.releaseLobbyTask(claim);
  expect((await store.load()).posts[0]).toMatchObject({ state: "open", seq: 3 });
  expect((await store.load()).posts[0]).not.toHaveProperty("claimedBy");
  expect(store.saved).toHaveLength(2);
});

test("notes have no state, and unknown ids are refused", async () => {
  const { service } = await harness();
  await service.post({ board: "w1", kind: "note", text: "fyi", author: "a" });
  expect(await service.update({ id: "p1", action: "claim", actor: "b" })).toEqual({
    ok: false,
    error: "Unable to claim p1: it is a note",
  });
  expect(await service.update({ id: "p9", action: "done", actor: "b" })).toEqual({
    ok: false,
    error: "Unable to update p9: no such post",
  });
});

test("a full board drops its oldest done tasks, then its oldest notes", () => {
  const posts = [
    post(1, { kind: "note" }),
    post(2, { kind: "task", state: "done" }),
    post(3, { kind: "task", state: "open" }),
    post(4, { kind: "note" }),
  ];
  expect(trimBoard(posts, 3).map((item) => item.id)).toEqual(["p1", "p3", "p4"]);
  expect(trimBoard(posts, 2).map((item) => item.id)).toEqual(["p3", "p4"]);
  expect(trimBoard(posts, 1).map((item) => item.id)).toEqual(["p3"]);
});

test("a board of 200 open tasks refuses a new post; one with a note makes room", async () => {
  const open = Array.from({ length: 200 }, (_, index) =>
    post(index + 1, { kind: "task", state: "open" }),
  );
  const full = await harness(file(open));
  expect(
    await full.service.post({ board: "w1", kind: "note", text: "hi", author: "user" }),
  ).toEqual({
    ok: false,
    error: "Unable to post: the board holds 200 open or claimed tasks",
  });
  const withNote = await harness(file([post(1, { kind: "note" }), ...open.slice(1)]));
  const result = await withNote.service.post({
    board: "w1",
    kind: "note",
    text: "hi",
    author: "user",
  });
  expect(result.ok).toBe(true);
  expect(
    withNote.service
      .boards()
      .w1?.map((item) => item.id)
      .includes("p1"),
  ).toBe(false);
  expect(withNote.service.boards().w1).toHaveLength(200);
});

test("done tasks are removed 7 days after they were finished", async () => {
  const { service, clock } = await harness();
  await service.post({ board: "w1", kind: "task", text: "Old", author: "user" });
  await service.update({ id: "p1", action: "done", actor: "user" });
  clock.advance(7 * DAY);
  await service.prune();
  expect(service.boards().w1).toHaveLength(1);
  clock.advance(1);
  await service.prune();
  expect(service.boards()).toEqual({});
});

test("read returns the newest 30, or the next 30 after a cursor, newest last", async () => {
  const { service } = await harness(
    file(Array.from({ length: 40 }, (_, index) => post(index + 1))),
  );
  const first = service.read("w1", null);
  expect([
    first.posts[0]?.id,
    first.posts.at(-1)?.id,
    first.posts.length,
    first.cursor,
    first.more,
  ]).toEqual(["p11", "p40", 30, 40, false]);
  const paged = service.read("w1", 5);
  expect([paged.posts[0]?.id, paged.posts.at(-1)?.id, paged.cursor, paged.more]).toEqual([
    "p6",
    "p35",
    35,
    true,
  ]);
  expect(service.read("w1", 40)).toEqual({ posts: [], cursor: 40, more: false });
  expect(service.read("lobby", null)).toEqual({ posts: [], cursor: 0, more: false });
});

test("a failed save changes nothing and says so", async () => {
  const { service, store, events } = await harness();
  store.failNext = true;
  expect(await service.post({ board: "w1", kind: "note", text: "hi", author: "user" })).toEqual({
    ok: false,
    error: "Unable to save the board: disk full",
  });
  expect(service.boards()).toEqual({});
  expect(events).toEqual(["log [office] unable to save the board: disk full"]);
  expect((await service.post({ board: "w1", kind: "note", text: "hi", author: "user" })).ok).toBe(
    true,
  );
});

test("deleting a post, removing a board, and the persisted wake pause", async () => {
  const { service, store, events } = await harness();
  await service.post({ board: "w1", kind: "note", text: "one", author: "user" });
  await service.post({ board: "w2", kind: "note", text: "two", author: "user" });
  expect(await service.remove("p1")).toEqual({ ok: true });
  expect(await service.remove("p1")).toEqual({
    ok: false,
    error: "Unable to delete p1: no such post",
  });
  await service.removeBoard("w2");
  await service.removeBoard("w3");
  expect(service.boards()).toEqual({});
  expect(events.slice(-3)).toEqual(["board w1 ", "removed w2", "removed w3"]);
  await service.setWakesPaused(true);
  expect(service.wakesPaused()).toBe(true);
  expect(store.saved.at(-1)?.wakesPaused).toBe(true);
  store.failNext = true;
  await expect(service.setWakesPaused(false)).rejects.toThrow(
    "Unable to save the board: disk full",
  );
  expect(service.wakesPaused()).toBe(true);
});

/** lobby: p1 task done, p2 task open, p3 note, p4 task done; w1: p5 task done. */
function clearable(): Post[] {
  return [
    post(1, { board: "lobby", kind: "task", state: "done" }),
    post(2, { board: "lobby", kind: "task", state: "open" }),
    post(3, { board: "lobby", kind: "note" }),
    post(4, { board: "lobby", kind: "task", state: "done" }),
    post(5, { board: "w1", kind: "task", state: "done" }),
  ];
}

test("clearing a board deletes its done tasks in one save and leaves the rest", async () => {
  const { service, store, events } = await harness(file(clearable()));
  const saves = store.saved.length;
  expect(await service.clearDone("lobby")).toEqual({ ok: true });
  expect(store.saved.length).toBe(saves + 1);
  expect(service.boards().lobby?.map((item) => item.id)).toEqual(["p2", "p3"]);
  expect(service.boards().w1?.map((item) => item.id)).toEqual(["p5"]);
  expect(events.at(-1)).toMatch(/^board lobby /);
});

test("clearing a board with no done task saves nothing", async () => {
  const lobbyOpen = clearable().filter((item) => item.board !== "lobby" || item.state !== "done");
  const { service, store } = await harness(file(lobbyOpen));
  const saves = store.saved.length;
  expect(await service.clearDone("lobby")).toEqual({ ok: true });
  expect(store.saved.length).toBe(saves);
});

test("a clear that cannot save keeps the posts", async () => {
  const { service, store } = await harness(file(clearable()));
  store.failNext = true;
  expect(await service.clearDone("lobby")).toEqual({
    ok: false,
    error: expect.stringMatching(/^Unable to save the board/),
  });
  expect(service.boards().lobby).toHaveLength(4);
});

test("a listener that throws is logged and the change still stands", async () => {
  const { service, events } = await harness(undefined, {
    onBoard: () => {
      throw new Error("hub down");
    },
    onBoardRemoved: () => {
      throw new Error("hub gone");
    },
  });
  expect((await service.post({ board: "w1", kind: "note", text: "hi", author: "user" })).ok).toBe(
    true,
  );
  await service.removeBoard("w1");
  expect(service.boards()).toEqual({});
  expect(events).toEqual([
    "log [office] board listener failed: hub down",
    "log [office] board listener failed: hub gone",
  ]);
});

function dutyPost(seq: number, id: string, day: string, fields: Partial<Post> = {}): Post {
  return post(seq, { board: "duty", kind: "task", state: "open", duty: { id, day }, ...fields });
}

const CUPS: Duty = { id: "cups", name: "Cups", instructions: "", days: [3], chore: "cups" };
const BUILD: Duty = { id: "build", name: "Build", instructions: "Run the build", days: [3] };
/** The board's day of an instant, in UTC for these tests. */
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

test("the day's sync posts each due duty once, keyed by duty and day", async () => {
  const { service, store, events } = await harness();
  const plan = { duties: [CUPS, BUILD], day: "2026-11-11", due: [CUPS, BUILD], dayOf };
  await service.syncDuties(plan);
  expect(service.postsOf("duty")).toMatchObject([
    {
      id: "p1",
      text: "Cups",
      state: "open",
      author: "user",
      duty: { id: "cups", day: "2026-11-11" },
    },
    { id: "p2", text: "Build\n\nRun the build", duty: { id: "build", day: "2026-11-11" } },
  ]);
  expect(events).toEqual(["board duty p1,p2"]);
  await service.syncDuties(plan);
  await service.update({ id: "p1", action: "done", actor: "user" });
  await service.syncDuties(plan);
  expect(service.postsOf("duty")).toHaveLength(2);
  expect(store.saved).toHaveLength(2);
});

test("an open or claimed duty of an earlier day is owed: no second post; done ones of earlier days go", async () => {
  const { service } = await harness(
    file([
      dutyPost(1, "cups", "2026-11-10", { text: "Cups" }),
      dutyPost(2, "build", "2026-11-10", { state: "claimed", claimedBy: "a" }),
      dutyPost(3, "cups", "2026-11-09", { state: "done", updatedAt: "2026-11-09T10:00:00.000Z" }),
      dutyPost(4, "build", "2026-11-11", { state: "done" }),
    ]),
  );
  await service.syncDuties({
    duties: [CUPS, BUILD],
    day: "2026-11-11",
    due: [CUPS, BUILD],
    dayOf,
  });
  expect(service.postsOf("duty").map((item) => item.id)).toEqual(["p1", "p2", "p4"]);
  await service.syncDuties({ duties: [CUPS, BUILD], day: "2026-11-12", due: [], dayOf });
  expect(service.postsOf("duty").map((item) => item.id)).toEqual(["p1", "p2"]);
});

test("a duty finished yesterday whose cost is settled today still left yesterday: it goes, and today's is posted", async () => {
  const yesterday = "2026-11-11T20:00:00.000Z";
  const finished = dutyPost(1, "build", "2026-11-11", {
    state: "done",
    claimedBy: "a",
    claimedAt: "2026-11-11T19:00:00.000Z",
    doneAt: yesterday,
    updatedAt: yesterday,
    costAtClaim: 1,
    spentPending: true,
  });
  const { service, clock } = await harness(file([finished]), { costOf: () => 1.5 });
  // The agent's turn ends the next day: the settle changes the post, and so its updatedAt.
  clock.advance(DAY);
  await service.settleSpent("a");
  expect(service.postsOf("duty")).toMatchObject([
    { id: "p1", spentUsd: 0.5, doneAt: yesterday, updatedAt: "2026-11-12T09:00:00.000Z" },
  ]);
  await service.syncDuties({ duties: [BUILD], day: "2026-11-12", due: [BUILD], dayOf });
  expect(service.postsOf("duty")).toMatchObject([
    { state: "open", duty: { id: "build", day: "2026-11-12" } },
  ]);
  expect(service.postsOf("duty")).toHaveLength(1);
});

test("a duty that leaves the list takes its open post; an edit changes its open post's text", async () => {
  const { service } = await harness(
    file([
      dutyPost(1, "cups", "2026-11-11"),
      dutyPost(2, "build", "2026-11-11", { text: "Build\n\nRun the build" }),
      dutyPost(3, "gone", "2026-11-11", { state: "claimed", claimedBy: "a" }),
      dutyPost(4, "gone2", "2026-11-11"),
    ]),
  );
  const edited = { ...BUILD, name: "Build it", instructions: "Run the full build" };
  await service.syncDuties({ duties: [edited], day: "2026-11-11", due: [], dayOf });
  const posts = service.postsOf("duty");
  expect(posts.map((item) => item.id)).toEqual(["p3", "p2"]);
  expect(posts[1]).toMatchObject({ text: "Build it\n\nRun the full build", seq: 5 });
});

test("a pretend duty acted out is done by that agent; the first report wins", async () => {
  const { service } = await harness(
    file([
      dutyPost(1, "cups", "2026-11-11"),
      lobbyTask(2),
      dutyPost(3, "build", "2026-11-11", { state: "claimed", claimedBy: "b" }),
    ]),
  );
  expect(await service.actDuty("p1", "a")).toMatchObject({
    ok: true,
    post: { state: "done", claimedBy: "a" },
  });
  expect(await service.actDuty("p1", "b")).toMatchObject({ ok: true, post: { claimedBy: "a" } });
  expect(await service.actDuty("p2", "a")).toEqual({
    ok: false,
    error: "Unable to record p2: it is not a duty",
  });
  expect(await service.actDuty("p3", "a")).toEqual({
    ok: false,
    error: "Unable to record p3: claimed by Bob",
  });
  expect(await service.actDuty("p9", "a")).toEqual({
    ok: false,
    error: "Unable to record p9: no such post",
  });
});

test("a refusal port stops an update before the state rules, and pickup claims duty posts too", async () => {
  const { service } = await harness(
    file([dutyPost(1, "cups", "2026-11-11"), dutyPost(2, "build", "2026-11-11"), lobbyTask(3)]),
    {
      refuse: (item, input) =>
        item.duty?.id === "cups" && input.action === "claim" ? "it is a pretend duty" : null,
    },
  );
  expect(await service.update({ id: "p1", action: "claim", actor: "a" })).toEqual({
    ok: false,
    error: "Unable to claim p1: it is a pretend duty",
  });
  expect(await service.claimLobbyTask("p1", "a", 1)).toBeNull();
  const claim = await service.claimLobbyTask("p2", "a", 2);
  expect(claim).toMatchObject({ id: "p2", state: "claimed", claimedBy: "a" });
  // One at a time: an agent holding a duty is handed no lobby task.
  expect(await service.claimLobbyTask("p3", "a", 3)).toBeNull();
  if (!claim) throw new Error("expected a claim");
  await service.releaseLobbyTask(claim);
  expect(service.postsOf("duty")[1]).toMatchObject({ state: "open", duty: { id: "build" } });
  const again = await service.claimLobbyTask("p2", "a", service.postsOf("duty")[1]?.seq ?? 0);
  if (!again) throw new Error("expected a second claim");
  await service.finishLobbyClaim(again);
  expect(service.postsOf("duty")[1]).toMatchObject({ state: "done", duty: { id: "build" } });
});

const ROOMS = new Map([
  ["a", "w1"],
  ["b", "w2"],
]);
const roomOf: WorkspaceOf = async (agentId) => ROOMS.get(agentId) ?? null;
const AT_T0 = new Date(T0).toISOString();

/** A lobby task claimed by "a" through the tool, and the copy on a's board. */
async function claimedByA(initial: Post[] = [lobbyTask(1)]): Promise<Harness> {
  const built = await harness(file(initial), undefined, roomOf);
  const claimed = await built.service.update({ id: "p1", action: "claim", actor: "a" });
  if (!claimed.ok) throw new Error(claimed.error);
  return built;
}

function find(service: BoardService, id: string): Post | undefined {
  return Object.values(service.boards())
    .flat()
    .find((item) => item.id === id);
}

test("claiming a lobby task puts a linked copy on the claimer's board in one save", async () => {
  const { service, store, events } = await harness(file([lobbyTask(1)]), undefined, roomOf);
  const claimed = await service.update({ id: "p1", action: "claim", actor: "a" });
  expect(claimed).toEqual({
    ok: true,
    post: {
      ...lobbyTask(1),
      state: "claimed",
      claimedBy: "a",
      claimedAt: AT_T0,
      seq: 2,
      updatedAt: AT_T0,
      link: "p3",
    },
  });
  expect(service.boards().w1).toEqual([
    {
      id: "p3",
      seq: 3,
      board: "w1",
      kind: "task",
      text: "post 1",
      author: "user",
      state: "claimed",
      claimedBy: "a",
      claimedAt: AT_T0,
      link: "p1",
      createdAt: AT_T0,
      updatedAt: AT_T0,
    },
  ]);
  expect(store.saved).toHaveLength(1);
  expect(store.saved[0]?.nextSeq).toBe(4);
  expect(events).toEqual(["board lobby p1", "board w1 p3"]);
  // A repeated claim changes nothing and makes no second copy.
  expect(await service.update({ id: "p1", action: "claim", actor: "a" })).toEqual(claimed);
  expect(store.saved).toHaveLength(1);
  expect(service.boards().w1).toHaveLength(1);
});

test("an agent without a workspace and the user get no copy", async () => {
  const { service } = await harness(file([lobbyTask(1), lobbyTask(2)]), undefined, roomOf);
  const loner = await service.update({ id: "p1", action: "claim", actor: "c" });
  const user = await service.update({ id: "p2", action: "claim", actor: "user" });
  expect(loner.ok && loner.post).not.toHaveProperty("link");
  expect(user.ok && user.post).not.toHaveProperty("link");
  expect(Object.keys(service.boards())).toEqual(["lobby"]);
});

test("a room task claimed the normal way gets no copy", async () => {
  const { service } = await harness(
    file([post(1, { kind: "task", state: "open" })]),
    undefined,
    roomOf,
  );
  const claimed = await service.update({ id: "p1", action: "claim", actor: "b" });
  expect(claimed.ok && claimed.post).not.toHaveProperty("link");
  expect(Object.keys(service.boards())).toEqual(["w1"]);
});

test("a duty is not a lobby to-do: its claim, its finish and a start put no copy on a board", async () => {
  const held = dutyPost(2, "build", "2026-11-11", { state: "claimed", claimedBy: "b" });
  const { service, store } = await harness(
    file([dutyPost(1, "cups", "2026-11-11"), held]),
    undefined,
    roomOf,
  );
  expect(store.saved).toHaveLength(0);
  const claim = await service.claimLobbyTask("p1", "a", 1);
  expect(claim).toMatchObject({ id: "p1", state: "claimed", claimedBy: "a" });
  expect(claim).not.toHaveProperty("link");
  if (!claim) throw new Error("expected a claim");
  await service.finishLobbyClaim(claim);
  expect(await service.update({ id: "p2", action: "done", actor: "b" })).toMatchObject({
    ok: true,
    post: { state: "done" },
  });
  expect(Object.keys(service.boards())).toEqual(["duty"]);
  expect(service.postsOf("duty").map((item) => [item.id, item.state, item.link])).toEqual([
    ["p1", "done", undefined],
    ["p2", "done", undefined],
  ]);
});

test("the automatic pickup's claim makes the copy and keeps its assignment fields", async () => {
  const { service, events } = await harness(file([lobbyTask(1)]), undefined, roomOf);
  const claim = await service.claimLobbyTask("p1", "b", 1);
  expect(claim).toMatchObject({ id: "p1", seq: 2, state: "claimed", claimedBy: "b", link: "p3" });
  expect(claim?.pickupMessageId).toBeTruthy();
  expect(service.boards().w2).toEqual([
    expect.objectContaining({ id: "p3", seq: 3, claimedBy: "b", state: "claimed", link: "p1" }),
  ]);
  expect(find(service, "p3")).not.toHaveProperty("pickupMessageId");
  expect(events).toEqual(["board lobby p1", "board w2 p3"]);
});

test("done on the lobby task marks its copy done, in one save", async () => {
  const { service, store, events } = await claimedByA();
  const done = await service.update({ id: "p1", action: "done", actor: "user" });
  expect(done.ok && done.post).toMatchObject({ state: "done", seq: 4, link: "p3" });
  expect(find(service, "p3")).toMatchObject({ state: "done", seq: 5, claimedBy: "a", link: "p1" });
  expect(store.saved).toHaveLength(2);
  expect(store.saved.at(-1)?.nextSeq).toBe(6);
  expect(events.slice(-2)).toEqual(["board lobby p1", "board w1 p3"]);
});

test("done on the copy marks the lobby task done", async () => {
  const { service, store, events } = await claimedByA();
  const done = await service.update({ id: "p3", action: "done", actor: "a" });
  expect(done.ok && done.post).toMatchObject({ id: "p3", state: "done", seq: 4 });
  expect(find(service, "p1")).toMatchObject({ state: "done", seq: 5, claimedBy: "a", link: "p3" });
  expect(store.saved).toHaveLength(2);
  expect(events.slice(-2).sort()).toEqual(["board lobby p1", "board w1 p3"]);
});

test("a completion line finishes both the lobby task and its copy", async () => {
  const { service } = await harness(file([lobbyTask(1)]), undefined, roomOf);
  const claim = await service.claimLobbyTask("p1", "a", 1);
  if (!claim) throw new Error("expected a claim");
  await service.finishLobbyClaim(claim);
  expect(find(service, "p1")?.state).toBe("done");
  expect(find(service, "p3")?.state).toBe("done");
});

test("reopening the lobby task frees it, deletes the copy and clears the link", async () => {
  const { service, store, events } = await claimedByA();
  const reopened = await service.update({ id: "p1", action: "reopen", actor: "user" });
  expect(reopened.ok && reopened.post).toEqual({ ...lobbyTask(1), seq: 4, updatedAt: AT_T0 });
  expect(service.boards().w1 ?? []).toEqual([]);
  expect(store.saved).toHaveLength(2);
  expect(events.slice(-2)).toEqual(["board lobby p1", "board w1 "]);
});

test("reopening a done lobby task also deletes its done copy", async () => {
  const { service } = await claimedByA();
  await service.update({ id: "p1", action: "done", actor: "a" });
  await service.update({ id: "p1", action: "reopen", actor: "user" });
  expect(find(service, "p1")).toMatchObject({ state: "open" });
  expect(find(service, "p1")).not.toHaveProperty("link");
  expect(find(service, "p3")).toBeUndefined();
});

test("reopening the copy reopens the lobby task and deletes the copy", async () => {
  const { service, store, events } = await claimedByA();
  const reopened = await service.update({ id: "p3", action: "reopen", actor: "a" });
  expect(reopened.ok && reopened.post).toEqual({ ...lobbyTask(1), seq: 4, updatedAt: AT_T0 });
  expect(find(service, "p3")).toBeUndefined();
  expect(store.saved).toHaveLength(2);
  expect(events.slice(-2).sort()).toEqual(["board lobby p1", "board w1 "]);
  // Once open, the lobby task can be claimed again, with a fresh copy.
  await service.update({ id: "p1", action: "claim", actor: "b" });
  expect(service.boards().w2).toEqual([expect.objectContaining({ id: "p6", link: "p1" })]);
});

test("releasing a failed pickup reopens the lobby task and deletes its copy", async () => {
  const { service } = await harness(file([lobbyTask(1)]), undefined, roomOf);
  const claim = await service.claimLobbyTask("p1", "a", 1);
  if (!claim) throw new Error("expected a claim");
  await service.releaseLobbyTask(claim);
  expect(find(service, "p1")).toMatchObject({ state: "open" });
  expect(find(service, "p1")).not.toHaveProperty("link");
  expect(find(service, "p1")).not.toHaveProperty("claimedBy");
  expect(find(service, "p3")).toBeUndefined();
});

test("deleting the lobby task deletes its copy; deleting the copy only clears the link", async () => {
  const first = await claimedByA();
  expect(await first.service.remove("p1")).toEqual({ ok: true });
  expect(first.service.boards()).toEqual({});
  expect(first.store.saved).toHaveLength(2);
  expect(first.events.slice(-2)).toEqual(["board lobby ", "board w1 "]);

  const second = await claimedByA();
  const before = find(second.service, "p1");
  expect(await second.service.remove("p3")).toEqual({ ok: true });
  const after = find(second.service, "p1");
  expect(after).toMatchObject({ state: "claimed", claimedBy: "a", seq: before?.seq });
  expect(after).not.toHaveProperty("link");
  expect(second.events.slice(-2).sort()).toEqual(["board lobby p1", "board w1 "]);
});

test("clearing, pruning or removing the copy's board leaves no live link to it", async () => {
  const cleared = await claimedByA();
  await cleared.service.update({ id: "p3", action: "done", actor: "a" });
  await cleared.service.clearDone("w1");
  expect(find(cleared.service, "p1")).not.toHaveProperty("link");

  const pruned = await claimedByA();
  await pruned.service.update({ id: "p1", action: "done", actor: "a" });
  pruned.clock.advance(7 * DAY + 1);
  await pruned.service.prune();
  expect(pruned.service.boards()).toEqual({});

  const removed = await claimedByA();
  await removed.service.removeBoard("w1");
  expect(find(removed.service, "p1")).toMatchObject({ state: "claimed", claimedBy: "a" });
  expect(find(removed.service, "p1")).not.toHaveProperty("link");
  expect(removed.events.slice(-2)).toEqual(["board lobby p1", "removed w1"]);
});

test("a link to a missing post is ignored", async () => {
  const dangling = lobbyTask(1, { state: "claimed", claimedBy: "c", link: "p9" });
  const { service } = await harness(file([dangling]), undefined, roomOf);
  await service.update({ id: "p1", action: "done", actor: "c" });
  await service.update({ id: "p1", action: "reopen", actor: "user" });
  expect(Object.keys(service.boards())).toEqual(["lobby"]);
  // A claim by an agent with a room makes a copy rather than trusting the dead link.
  await service.update({ id: "p1", action: "claim", actor: "a" });
  expect(find(service, "p1")?.link).toBe(service.boards().w1?.[0]?.id);
});

test("start gives an already claimed lobby task its copy", async () => {
  const claimed = lobbyTask(1, { state: "claimed", claimedBy: "a", seq: 5, pickupMessageId: "m" });
  const { service, store, events } = await harness(
    { version: 1, nextSeq: 6, wakesPaused: false, posts: [claimed, lobbyTask(2)] },
    undefined,
    roomOf,
  );
  // The lobby task keeps its seq, so its assignment's completion line still matches.
  expect(find(service, "p1")).toEqual({ ...claimed, link: "p6" });
  expect(service.boards().w1).toEqual([
    expect.objectContaining({ id: "p6", seq: 6, claimedBy: "a", state: "claimed", link: "p1" }),
  ]);
  expect(store.saved).toHaveLength(1);
  expect(events).toEqual(["board lobby p2,p1", "board w1 p6"]);
  // A second start finds the copy and makes no other.
  const again = await harness(await store.load(), undefined, roomOf);
  expect(again.store.saved).toHaveLength(0);
});

test("a workspace lookup that fails is logged; the claim and the start go on without a copy", async () => {
  const failing: WorkspaceOf = async () => {
    throw new Error("daemon away");
  };
  const claimed = lobbyTask(1, { state: "claimed", claimedBy: "a" });
  const { service, events } = await harness(file([claimed, lobbyTask(2)]), undefined, failing);
  expect(events).toEqual(["log [office] no workspace for a: daemon away"]);
  const result = await service.update({ id: "p2", action: "claim", actor: "b" });
  expect(result.ok && result.post).toMatchObject({ state: "claimed", claimedBy: "b" });
  expect(result.ok && result.post).not.toHaveProperty("link");
  expect(Object.keys(service.boards())).toEqual(["lobby"]);
  expect(events.at(-2)).toBe("log [office] no workspace for b: daemon away");
});

test("a room board full of open tasks takes no copy, and the claim stands", async () => {
  const full = Array.from({ length: 200 }, (_, index) =>
    post(index + 2, { kind: "task", state: "open" }),
  );
  const { service, events } = await harness(file([lobbyTask(1), ...full]), undefined, roomOf);
  const result = await service.update({ id: "p1", action: "claim", actor: "a" });
  expect(result.ok && result.post).toMatchObject({ state: "claimed", claimedBy: "a" });
  expect(result.ok && result.post).not.toHaveProperty("link");
  expect(service.boards().w1).toHaveLength(200);
  expect(events).toContain(
    "log [office] no copy of p1 on w1: the board holds 200 open or claimed tasks",
  );
});

test("a boards file from before links loads unchanged", async () => {
  const old = file([lobbyTask(1, { state: "claimed", claimedBy: "user" }), post(2)]);
  const { service, store } = await harness(old, undefined, roomOf);
  expect(store.saved).toHaveLength(0);
  expect(service.boards()).toEqual({ lobby: [old.posts[0]], w1: [old.posts[1]] });
});

function taskOn(seq: number, fields: Partial<Post> = {}): Post {
  return post(seq, { kind: "task", state: "open", ...fields });
}

test("done with a note keeps it as the result; without one nothing is set", async () => {
  const { service } = await harness(file([taskOn(1), taskOn(2), taskOn(3)]));
  const done = await service.update({
    id: "p1",
    action: "done",
    actor: "a",
    note: "  Merged it  ",
  });
  expect(done.ok && done.post).toMatchObject({ state: "done", result: "Merged it" });
  const blank = await service.update({ id: "p2", action: "done", actor: "a", note: "  " });
  expect(blank.ok && blank.post).not.toHaveProperty("result");
  const bare = await service.update({ id: "p3", action: "done", actor: "a" });
  expect(bare.ok && bare.post).not.toHaveProperty("result");
});

test("a linked partner gets the same result when it is marked done with it", async () => {
  const { service } = await claimedByA();
  await service.update({ id: "p1", action: "done", actor: "user", note: "All good" });
  expect(find(service, "p1")).toMatchObject({ state: "done", result: "All good" });
  expect(find(service, "p3")).toMatchObject({ state: "done", result: "All good" });
});

test("reopening a done task drops its result, from the task or from its copy", async () => {
  const { service } = await harness(file([taskOn(1, { state: "done", result: "Done it" })]));
  const reopened = await service.update({ id: "p1", action: "reopen", actor: "user" });
  expect(reopened.ok && reopened.post).toMatchObject({ state: "open" });
  expect(reopened.ok && reopened.post).not.toHaveProperty("result");
  const lobby = await claimedByA();
  await lobby.service.update({ id: "p1", action: "done", actor: "a", note: "Fine" });
  await lobby.service.update({ id: "p3", action: "reopen", actor: "a" });
  expect(find(lobby.service, "p1")).not.toHaveProperty("result");
});

test("a reply is a note on its task's board, whatever kind it says", async () => {
  const { service } = await harness(file([taskOn(1, { board: "w2" })]));
  const reply = await service.post({
    board: "w1",
    kind: "task",
    text: "Why?",
    author: "user",
    replyTo: "p1",
  });
  expect(reply).toMatchObject({
    ok: true,
    post: { id: "p2", board: "w2", kind: "note", replyTo: "p1", text: "Why?" },
  });
  expect(reply.ok && reply.post).not.toHaveProperty("state");
  expect(service.postsOf("w2").map((item) => item.id)).toEqual(["p1", "p2"]);
});

test("a reply to a reply, or to a copy, goes under the root task", async () => {
  const { service } = await claimedByA();
  const first = await service.post({
    board: "w1",
    kind: "note",
    text: "one",
    author: "user",
    replyTo: "p3",
  });
  expect(first).toMatchObject({ ok: true, post: { board: "lobby", replyTo: "p1" } });
  const second = await service.post({
    board: "w1",
    kind: "note",
    text: "two",
    author: "b",
    replyTo: first.ok ? first.post.id : "",
  });
  expect(second).toMatchObject({ ok: true, post: { board: "lobby", replyTo: "p1" } });
});

test("a reply needs an existing task", async () => {
  const { service, store } = await harness(file([post(1)]));
  for (const replyTo of ["p1", "p9"]) {
    expect(
      await service.post({ board: "w1", kind: "note", text: "x", author: "user", replyTo }),
    ).toEqual({ ok: false, error: `Unable to post: no task ${replyTo}` });
  }
  expect(store.saved).toEqual([]);
});

test("a reply is addressed to the agent holding the task, unless that agent wrote it", async () => {
  const { service } = await harness(
    file([
      taskOn(1, { state: "claimed", claimedBy: "a" }),
      taskOn(2),
      taskOn(3, { state: "claimed", claimedBy: "user" }),
    ]),
  );
  const reply = (text: string, author: string, replyTo: string, to?: string) =>
    service.post({ board: "w1", kind: "note", text, author, replyTo, ...(to ? { to } : {}) });
  const fromUser = await reply("hi", "user", "p1");
  expect(fromUser.ok && fromUser.post).toMatchObject({ to: "a" });
  expect(fromUser.ok && fromUser.post).not.toHaveProperty("namedPickup");
  const peer = await reply("peer", "b", "p1");
  expect(peer.ok && peer.post).toMatchObject({ to: "a" });
  const own = await reply("mine", "a", "p1", "b");
  expect(own.ok && own.post).not.toHaveProperty("to");
  const open = await reply("who", "user", "p2");
  expect(open.ok && open.post).not.toHaveProperty("to");
  const byUser = await reply("me", "b", "p3");
  expect(byUser.ok && byUser.post).not.toHaveProperty("to");
});

test("deleting, clearing or pruning a task takes its replies with it", async () => {
  const replies = (task: number, first: number, board: string) => [
    post(first, { board, replyTo: `p${task}` }),
    post(first + 1, { board, replyTo: `p${first}` }),
  ];
  const { service, events } = await harness(
    file([
      taskOn(1, { board: "w1" }),
      ...replies(1, 2, "w1"),
      taskOn(4, { board: "w2", state: "done" }),
      ...replies(4, 5, "w3"),
      taskOn(7, { board: "w4", state: "done", updatedAt: new Date(T0 - 8 * DAY).toISOString() }),
      post(8, { board: "w4", replyTo: "p7" }),
    ]),
  );
  await service.remove("p1");
  expect(service.postsOf("w1")).toEqual([]);
  expect(events.at(-1)).toBe("board w1 ");
  await service.clearDone("w2");
  expect(service.postsOf("w3")).toEqual([]);
  expect(events.at(-1)).toBe("board w3 ");
  await service.prune();
  expect(service.postsOf("w4")).toEqual([]);
});

test("making room for a reply never trims its task or the task's replies", async () => {
  const notes = Array.from({ length: 198 }, (_, index) => post(index + 3));
  const { service } = await harness(
    file([taskOn(1, { state: "done" }), post(2, { replyTo: "p1" }), ...notes]),
  );
  expect(service.postsOf("w1")).toHaveLength(200);
  const reply = await service.post({
    board: "w1",
    kind: "note",
    text: "One more",
    author: "user",
    replyTo: "p1",
  });
  expect(reply.ok).toBe(true);
  const ids = service.postsOf("w1").map((item) => item.id);
  expect(ids).toContain("p1");
  expect(ids).toContain("p2");
  expect(ids).toContain(reply.ok ? reply.post.id : "");
  expect(ids).not.toContain("p3");
  expect(ids).toHaveLength(200);
});

test("a reply is refused when only its task and replies could make room", async () => {
  const open = Array.from({ length: 199 }, (_, index) => taskOn(index + 2));
  const { service, store } = await harness(file([taskOn(1), ...open]));
  const reply = await service.post({
    board: "w1",
    kind: "note",
    text: "x",
    author: "user",
    replyTo: "p1",
  });
  expect(reply).toEqual({
    ok: false,
    error: "Unable to post: the board holds 200 open or claimed tasks",
  });
  expect(store.saved).toEqual([]);
});

const block = (service: BoardService, id: string, actor: string, note?: string) =>
  service.update({ id, action: "block", actor, ...(note === undefined ? {} : { note }) });

test("the holder blocks its task with a trimmed reason; the post carries it", async () => {
  const { service } = await harness(file([taskOn(1, { state: "claimed", claimedBy: "a" })]));
  const result = await block(service, "p1", "a", "  Which database?  ");
  expect(result).toMatchObject({
    ok: true,
    post: { state: "claimed", blocked: "Which database?" },
  });
  expect(result.ok && result.post.seq).toBeGreaterThan(1);
});

test("block is refused without a reason, an unheld task, someone else's or a done one", async () => {
  const { service } = await harness(
    file([
      taskOn(1, { state: "claimed", claimedBy: "a" }),
      taskOn(2),
      taskOn(3, { state: "claimed", claimedBy: "b" }),
      taskOn(4, { state: "done", claimedBy: "a" }),
      post(5),
    ]),
  );
  const error = (text: string) => ({ ok: false, error: `Unable to block ${text}` });
  expect(await block(service, "p1", "a")).toEqual(error("p1: say what you need in note"));
  expect(await block(service, "p1", "a", "   ")).toEqual(error("p1: say what you need in note"));
  expect(await block(service, "p2", "a", "why")).toEqual(error("p2: claim it first"));
  expect(await block(service, "p3", "a", "why")).toEqual(error("p3: claimed by Bob"));
  expect(await block(service, "p4", "a", "why")).toEqual(error("p4: it is done"));
  expect(await block(service, "p5", "a", "why")).toEqual(error("p5: it is a note"));
  expect(find(service, "p1")).not.toHaveProperty("blocked");
});

test("blocking again replaces the reason", async () => {
  const { service } = await harness(file([taskOn(1, { state: "claimed", claimedBy: "a" })]));
  await block(service, "p1", "a", "First");
  await block(service, "p1", "a", "Second");
  expect(find(service, "p1")?.blocked).toBe("Second");
});

test("a block that gives a lobby task its copy puts the mark on the copy too", async () => {
  // Claimed while its agent had no workspace, so it has no copy; the agent has one now.
  const held = lobbyTask(1, { state: "claimed", claimedBy: "a" });
  let room: string | null = null;
  const { service } = await harness(file([held]), undefined, async () => room);
  expect(service.boards().w1).toBeUndefined();
  room = "w1";
  await block(service, "p1", "a", "Which database?");
  expect(find(service, "p1")).toMatchObject({ blocked: "Which database?", link: "p3" });
  expect(service.boards().w1).toMatchObject([
    { id: "p3", state: "claimed", claimedBy: "a", link: "p1", blocked: "Which database?" },
  ]);
});

test("the holder's claim clears the mark; an unblocked repeated claim changes nothing", async () => {
  const { service, store } = await harness(
    file([taskOn(1, { state: "claimed", claimedBy: "a", blocked: "Need it" })]),
  );
  const claim = await service.update({ id: "p1", action: "claim", actor: "a" });
  expect(claim).toMatchObject({ ok: true, post: { state: "claimed", claimedBy: "a" } });
  expect(claim.ok && claim.post).not.toHaveProperty("blocked");
  const saves = store.saved.length;
  await service.update({ id: "p1", action: "claim", actor: "a" });
  expect(store.saved).toHaveLength(saves);
});

test("done and any reopen clear the mark", async () => {
  const held = (seq: number) =>
    taskOn(seq, { state: "claimed", claimedBy: "a", blocked: "Need it" });
  const { service } = await harness(file([held(1), held(2), held(3)]));
  await service.update({ id: "p1", action: "done", actor: "a", note: "Went ahead" });
  expect(find(service, "p1")).toMatchObject({ state: "done", result: "Went ahead" });
  expect(find(service, "p1")).not.toHaveProperty("blocked");
  await service.update({ id: "p2", action: "reopen", actor: "a" });
  expect(find(service, "p2")).not.toHaveProperty("blocked");
  await service.update({ id: "p3", action: "reopen", actor: "user" });
  expect(find(service, "p3")).toMatchObject({ state: "open" });
  expect(find(service, "p3")).not.toHaveProperty("blocked");
});

test("a reply from anyone but the holder clears the mark in the same save; the holder's does not", async () => {
  const { service, store } = await harness(
    file([taskOn(1, { state: "claimed", claimedBy: "a", blocked: "Need it" })]),
  );
  await service.post({ board: "w1", kind: "note", text: "mine", author: "a", replyTo: "p1" });
  expect(find(service, "p1")?.blocked).toBe("Need it");
  const saves = store.saved.length;
  const reply = await service.post({
    board: "w1",
    kind: "note",
    text: "Use postgres",
    author: "user",
    replyTo: "p1",
  });
  expect(store.saved).toHaveLength(saves + 1);
  expect(find(service, "p1")).toMatchObject({ state: "claimed", claimedBy: "a" });
  expect(find(service, "p1")).not.toHaveProperty("blocked");
  expect(find(service, "p1")?.seq).toBeGreaterThan(1);
  expect(reply.ok && reply.post.to).toBe("a");
});

test("a block, its claim and a reply's clearing reach the linked partner", async () => {
  const { service, events } = await claimedByA();
  await block(service, "p1", "a", "Which one?");
  expect(find(service, "p1")?.blocked).toBe("Which one?");
  expect(find(service, "p3")?.blocked).toBe("Which one?");
  await block(service, "p3", "a", "Which?");
  expect(find(service, "p1")?.blocked).toBe("Which?");
  await service.update({ id: "p3", action: "claim", actor: "a" });
  expect(find(service, "p1")).not.toHaveProperty("blocked");
  expect(find(service, "p3")).not.toHaveProperty("blocked");
  await block(service, "p1", "a", "Again");
  expect(events.at(-1)).toBe("board w1 p3");
  await service.post({ board: "lobby", kind: "note", text: "Go", author: "user", replyTo: "p1" });
  expect(find(service, "p1")).not.toHaveProperty("blocked");
  expect(find(service, "p3")).not.toHaveProperty("blocked");
  await block(service, "p3", "a", "More");
  await service.update({ id: "p1", action: "done", actor: "a" });
  expect(find(service, "p1")).not.toHaveProperty("blocked");
  expect(find(service, "p3")).not.toHaveProperty("blocked");
  expect(find(service, "p3")?.state).toBe("done");
});

describe("releaseClaims", () => {
  const claimed = (seq: number, fields: Partial<Post> = {}) =>
    taskOn(seq, { state: "claimed", claimedBy: "a", result: "half", blocked: "Which?", ...fields });

  test("a lobby task with its copy reopens, the copy goes, in one save", async () => {
    const { service, store, events } = await claimedByA();
    const saves = store.saved.length;
    events.length = 0;
    expect(await service.releaseClaims("a")).toEqual(["p1"]);
    expect(store.saved).toHaveLength(saves + 1);
    expect(find(service, "p3")).toBeUndefined();
    const task = find(service, "p1");
    expect(task).toMatchObject({ state: "open", updatedAt: AT_T0 });
    expect(task?.seq).toBeGreaterThan(3);
    for (const key of ["claimedBy", "link", "result", "blocked"])
      expect(task).not.toHaveProperty(key);
    expect(events).toContain("board lobby p1");
    expect(events).toContain("board w1 ");
  });

  test("a duty and a plain room task reopen in place, each with its own seq", async () => {
    const duty = dutyPost(1, "cups", "2026-11-11", { state: "claimed", claimedBy: "a" });
    const { service, store } = await harness(file([duty, claimed(2)]));
    expect(await service.releaseClaims("a")).toEqual(["p1", "p2"]);
    expect(store.saved).toHaveLength(1);
    const [first, second] = [find(service, "p1"), find(service, "p2")];
    expect(first).toMatchObject({ state: "open", duty: { id: "cups", day: "2026-11-11" } });
    expect(second).toMatchObject({ state: "open" });
    expect(first?.seq).not.toBe(second?.seq);
    for (const item of [first, second]) {
      for (const key of ["claimedBy", "result", "blocked"]) expect(item).not.toHaveProperty(key);
    }
  });

  test("a copy whose lobby task is gone reopens as a plain room task", async () => {
    const { service } = await harness(
      file([claimed(1, { link: "p9" }), claimed(2, { link: "p3" }), lobbyTask(3, { link: "p5" })]),
    );
    expect(await service.releaseClaims("a")).toEqual(["p1", "p2"]);
    expect(find(service, "p1")).toMatchObject({ state: "open" });
    expect(find(service, "p1")).not.toHaveProperty("link");
    expect(find(service, "p2")).toMatchObject({ state: "open" });
    expect(find(service, "p3")).toBeDefined();
  });

  test("another agent's claims and the agent's done tasks are left alone", async () => {
    const posts = [
      claimed(1, { claimedBy: "b" }),
      taskOn(2, { state: "done", claimedBy: "a" }),
      taskOn(3),
      claimed(4),
    ];
    const { service } = await harness(file(posts));
    expect(await service.releaseClaims("a")).toEqual(["p4"]);
    expect(find(service, "p1")).toEqual(posts[0]);
    expect(find(service, "p2")).toEqual(posts[1]);
    expect(find(service, "p3")).toEqual(posts[2]);
  });

  test("an agent holding nothing saves nothing and returns []", async () => {
    const { service, store, events } = await harness(file([taskOn(1)]));
    expect(await service.releaseClaims("a")).toEqual([]);
    expect(store.saved).toHaveLength(0);
    expect(events).toEqual([]);
  });

  test("a copy whose lobby task is done leaves the finished task alone and goes", async () => {
    const lobby = lobbyTask(1, { state: "done", claimedBy: "a", result: "Merged", link: "p2" });
    const copy = claimed(2, { link: "p1" });
    const { service } = await harness(file([lobby, copy]));
    expect(await service.releaseClaims("a")).toEqual([]);
    expect(find(service, "p2")).toBeUndefined();
    expect(find(service, "p1")).toMatchObject({ state: "done", claimedBy: "a", result: "Merged" });
  });

  test("a copy whose lobby task another agent holds leaves that claim alone", async () => {
    const lobby = lobbyTask(1, { state: "claimed", claimedBy: "b", link: "p2" });
    const { service } = await harness(file([lobby, claimed(2, { link: "p1" })]));
    expect(await service.releaseClaims("a")).toEqual([]);
    expect(find(service, "p2")).toBeUndefined();
    expect(find(service, "p1")).toMatchObject({ state: "claimed", claimedBy: "b" });
  });

  test("a pair both held by the agent is released once", async () => {
    const lobby = lobbyTask(1, { state: "claimed", claimedBy: "a", link: "p2" });
    const { service, store } = await harness(file([lobby, claimed(2, { link: "p1" })]));
    expect(await service.releaseClaims("a")).toEqual(["p1"]);
    expect(store.saved).toHaveLength(1);
    expect(find(service, "p2")).toBeUndefined();
    expect(find(service, "p1")).toMatchObject({ state: "open" });
    expect(find(service, "p1")).not.toHaveProperty("claimedBy");
  });

  test("a done copy of a lobby task the agent holds goes with the reopen", async () => {
    const lobby = lobbyTask(1, { state: "claimed", claimedBy: "a", link: "p2" });
    const copy = taskOn(2, { state: "done", claimedBy: "a", link: "p1" });
    const { service } = await harness(file([lobby, copy]));
    expect(await service.releaseClaims("a")).toEqual(["p1"]);
    expect(find(service, "p2")).toBeUndefined();
    expect(find(service, "p1")).toMatchObject({ state: "open" });
  });
});

test("a lobby task for a team keeps the team's id, found by its id or its name in any case", async () => {
  const { service } = await harness(undefined, { teams: teamPorts(rosterTeams()) });
  const byName = await service.post({
    board: "lobby",
    kind: "task",
    text: "Test the release",
    author: "user",
    team: " qa-go ",
  });
  expect(byName.ok && byName.post).toMatchObject({ id: "p1", state: "open", team: "t2" });
  expect(byName.ok && byName.post).not.toHaveProperty("to");
  expect(byName.ok && byName.post).not.toHaveProperty("namedPickup");
  const byId = await service.post({
    board: "lobby",
    kind: "task",
    text: "Build it",
    author: "a",
    team: "t1",
  });
  expect(byId.ok && byId.post).toMatchObject({ id: "p2", team: "t1" });
});

test("a team takes only a lobby task, never with to, and only one the roster has", async () => {
  const { service, store } = await harness(undefined, { teams: teamPorts(rosterTeams()) });
  await service.post({ board: "lobby", kind: "task", text: "Root", author: "user" });
  const saves = store.saved.length;
  const refused = async (input: Parameters<BoardService["post"]>[0]) => {
    const result = await service.post(input);
    return result.ok ? "" : result.error;
  };
  const base = { board: "lobby", kind: "task" as const, text: "x", author: "user", team: "QA-GO" };
  expect(await refused({ ...base, to: "b" })).toBe("Unable to post: give to or team, not both");
  expect(await refused({ ...base, kind: "note" })).toBe(
    "Unable to post: only a lobby task goes to a team",
  );
  expect(await refused({ ...base, board: "w1" })).toBe(
    "Unable to post: only a lobby task goes to a team",
  );
  expect(await refused({ ...base, replyTo: "p1" })).toBe(
    "Unable to post: only a lobby task goes to a team",
  );
  expect(await refused({ ...base, team: "Ops" })).toBe("Unable to post: no team Ops");
  expect(store.saved).toHaveLength(saves);
});

test("with the roster off, or no roster lookup at all, no team is found", async () => {
  const { service } = await harness(undefined, { teams: teamPorts(new Map()) });
  const input = { board: "lobby", kind: "task" as const, text: "x", author: "user", team: "t2" };
  expect(await service.post(input)).toEqual({ ok: false, error: "Unable to post: no team t2" });
  const bare = await harness();
  expect(await bare.service.post(input)).toEqual({
    ok: false,
    error: "Unable to post: no team t2",
  });
});

test("an agent claims a team's task only from that team; the user claims any", async () => {
  const { service } = await harness(undefined, { teams: teamPorts(rosterTeams()) });
  await service.post({ board: "lobby", kind: "task", text: "Test", author: "user", team: "t2" });
  await service.post({ board: "lobby", kind: "task", text: "More", author: "user", team: "t2" });
  expect(await service.update({ id: "p1", action: "claim", actor: "a" })).toEqual({
    ok: false,
    error: "Unable to claim p1: it is for team QA-GO",
  });
  expect(await service.update({ id: "p1", action: "claim", actor: "b" })).toMatchObject({
    ok: true,
    post: { state: "claimed", claimedBy: "b" },
  });
  expect(await service.update({ id: "p2", action: "claim", actor: "user" })).toMatchObject({
    ok: true,
    post: { state: "claimed", claimedBy: "user" },
  });
});

test("a task whose team left the roster is anyone's, by hand and by the pickup", async () => {
  const teams = rosterTeams();
  const { service } = await harness(undefined, { teams: teamPorts(teams) });
  await service.post({ board: "lobby", kind: "task", text: "Test", author: "user", team: "t2" });
  await service.post({ board: "lobby", kind: "task", text: "More", author: "user", team: "t2" });
  teams.delete("t2");
  expect(await service.update({ id: "p1", action: "claim", actor: "a" })).toMatchObject({
    ok: true,
    post: { claimedBy: "a", team: "t2" },
  });
  expect(await service.claimLobbyTask("p2", "c", 2)).toMatchObject({ claimedBy: "c" });
});

test("the pickup's claim of a team's task refuses an agent of another team", async () => {
  const { service } = await harness(undefined, { teams: teamPorts(rosterTeams()) });
  await service.post({ board: "lobby", kind: "task", text: "Test", author: "user", team: "t2" });
  expect(await service.claimLobbyTask("p1", "a", 1)).toBeNull();
  expect(await service.claimLobbyTask("p1", "c", 1)).toBeNull();
  expect(await service.claimLobbyTask("p1", "b", 1)).toMatchObject({
    state: "claimed",
    claimedBy: "b",
    team: "t2",
  });
});

test("a reopened team task is still the team's", async () => {
  const { service } = await harness(undefined, { teams: teamPorts(rosterTeams()) });
  await service.post({ board: "lobby", kind: "task", text: "Test", author: "user", team: "t2" });
  await service.update({ id: "p1", action: "claim", actor: "b" });
  const reopened = await service.update({ id: "p1", action: "reopen", actor: "user" });
  expect(reopened.ok && reopened.post).toMatchObject({ state: "open", team: "t2" });
  expect(reopened.ok && reopened.post).not.toHaveProperty("claimedBy");
  await service.update({ id: "p1", action: "claim", actor: "b" });
  expect(await service.releaseClaims("b")).toEqual(["p1"]);
  expect(service.postsOf("lobby")[0]).toMatchObject({ state: "open", team: "t2" });
});

describe("after", () => {
  const task = (text: string, fields: Partial<Parameters<BoardService["post"]>[0]> = {}) => ({
    board: "lobby",
    kind: "task" as const,
    text,
    author: "user",
    ...fields,
  });

  test("a task keeps the tasks it waits on, trimmed and once each, from any board", async () => {
    const { service } = await harness();
    await service.post(task("Build it", { board: "w1" }));
    await service.post(task("Design it"));
    const result = await service.post(task("Review it", { after: [" p1 ", "p2", "p1"] }));
    expect(result.ok && result.post).toMatchObject({ id: "p3", after: ["p1", "p2"] });
    const plain = await service.post(task("Other"));
    expect(plain.ok && plain.post).not.toHaveProperty("after");
  });

  test("only a task waits, on at most 5 tasks that exist", async () => {
    const { service, store } = await harness();
    await service.post(task("Build it"));
    await service.post({ board: "lobby", kind: "note", text: "A note", author: "user" });
    const saves = store.saved.length;
    const refused = async (input: Parameters<BoardService["post"]>[0]) => {
      const result = await service.post(input);
      return result.ok ? "" : result.error;
    };
    expect(await refused(task("x", { kind: "note", after: ["p1"] }))).toBe(
      "Unable to post: only a task waits on other tasks",
    );
    expect(await refused(task("x", { replyTo: "p1", after: ["p1"] }))).toBe(
      "Unable to post: only a task waits on other tasks",
    );
    expect(await refused(task("x", { after: ["p1", "p3", "p4", "p5", "p6", "p7"] }))).toBe(
      "Unable to post: after holds at most 5 tasks",
    );
    expect(await refused(task("x", { after: ["p1", "p99"] }))).toBe("Unable to post: no task p99");
    expect(await refused(task("x", { after: ["p2"] }))).toBe("Unable to post: no task p2");
    expect(store.saved).toHaveLength(saves);
    // Six names of five tasks are five.
    const five = await service.post(task("Five"));
    expect(five.ok).toBe(true);
    for (const text of ["c", "d", "e"]) await service.post(task(text));
    const ok = await service.post(task("x", { after: ["p1", "p3", "p4", "p5", "p6", "p1"] }));
    expect(ok.ok && ok.post.after).toEqual(["p1", "p3", "p4", "p5", "p6"]);
  });

  test("an agent neither claims nor finishes a waiting task; the user does both", async () => {
    const { service } = await harness();
    await service.post(task("Build it", { board: "w1" }));
    await service.post(task("Design it"));
    await service.post(task("Review it", { after: ["p1", "p2"] }));
    await service.post(task("Ship it", { after: ["p1"] }));
    expect(await service.update({ id: "p3", action: "claim", actor: "a" })).toEqual({
      ok: false,
      error: "Unable to claim p3: waiting on p1, p2",
    });
    expect(await service.update({ id: "p3", action: "done", actor: "a" })).toEqual({
      ok: false,
      error: "Unable to finish p3: waiting on p1, p2",
    });
    await service.update({ id: "p2", action: "done", actor: "user" });
    expect(await service.update({ id: "p3", action: "claim", actor: "a" })).toEqual({
      ok: false,
      error: "Unable to claim p3: waiting on p1",
    });
    expect(await service.update({ id: "p3", action: "claim", actor: "user" })).toMatchObject({
      ok: true,
      post: { state: "claimed", claimedBy: "user" },
    });
    expect(await service.update({ id: "p4", action: "done", actor: "user" })).toMatchObject({
      ok: true,
      post: { state: "done" },
    });
  });

  test("a task is free once its tasks are done or deleted", async () => {
    const { service } = await harness();
    await service.post(task("Build it", { board: "w1" }));
    await service.post(task("Design it"));
    await service.post(task("Review it", { after: ["p1", "p2"] }));
    await service.update({ id: "p1", action: "done", actor: "user", note: "Built." });
    await service.remove("p2");
    expect(await service.update({ id: "p3", action: "claim", actor: "a" })).toMatchObject({
      ok: true,
      post: { state: "claimed", claimedBy: "a", after: ["p1", "p2"] },
    });
  });

  test("the pickup's claim passes over a waiting task until its task is done", async () => {
    const { service } = await harness();
    await service.post(task("Build it", { board: "w1" }));
    await service.post(task("Review it", { after: ["p1"] }));
    expect(await service.claimLobbyTask("p2", "a", 2)).toBeNull();
    await service.update({ id: "p1", action: "done", actor: "user" });
    expect(await service.claimLobbyTask("p2", "a", 2)).toMatchObject({
      state: "claimed",
      claimedBy: "a",
    });
  });

  test("a task that names a lobby task's copy waits on the lobby task, counted once", async () => {
    const { service } = await harness(undefined, {}, async (id) => (id === "a" ? "w1" : null));
    await service.post(task("Build it"));
    await service.update({ id: "p1", action: "claim", actor: "a" });
    expect(find(service, "p3")).toMatchObject({ board: "w1", link: "p1" });
    const viaCopy = await service.post(task("Review it", { after: ["p3"] }));
    expect(viaCopy.ok && viaCopy.post.after).toEqual(["p1"]);
    const both = await service.post(task("Ship it", { after: ["p3", "p1"] }));
    expect(both.ok && both.post.after).toEqual(["p1"]);
  });

  test("a task that waits on a copy still waits once the copy's agent is closed", async () => {
    const { service } = await harness(undefined, {}, async (id) => (id === "a" ? "w1" : null));
    await service.post(task("Build it"));
    await service.update({ id: "p1", action: "claim", actor: "a" });
    await service.post(task("Review it", { after: ["p3"] }));
    expect(await service.releaseClaims("a")).toEqual(["p1"]);
    expect(find(service, "p1")).toMatchObject({ state: "open" });
    expect(find(service, "p3")).toBeUndefined();
    const waiting = find(service, "p4");
    expect(waiting?.after).toEqual(["p1"]);
    expect(await service.claimLobbyTask("p4", "b", waiting?.seq ?? 0)).toBeNull();
    expect(await service.update({ id: "p4", action: "claim", actor: "b" })).toEqual({
      ok: false,
      error: "Unable to claim p4: waiting on p1",
    });
  });

  test("a reopened task still waits on its tasks", async () => {
    const { service } = await harness();
    await service.post(task("Build it", { board: "w1" }));
    await service.post(task("Review it", { after: ["p1"] }));
    await service.update({ id: "p2", action: "claim", actor: "user" });
    const reopened = await service.update({ id: "p2", action: "reopen", actor: "user" });
    expect(reopened.ok && reopened.post).toMatchObject({ state: "open", after: ["p1"] });
    expect(await service.update({ id: "p2", action: "claim", actor: "a" })).toEqual({
      ok: false,
      error: "Unable to claim p2: waiting on p1",
    });
    await service.update({ id: "p2", action: "claim", actor: "user" });
    await service.update({ id: "p1", action: "done", actor: "user" });
    await service.update({ id: "p2", action: "reopen", actor: "user" });
    await service.update({ id: "p2", action: "claim", actor: "b" });
    expect(await service.releaseClaims("b")).toEqual(["p2"]);
    expect(find(service, "p2")).toMatchObject({ state: "open", after: ["p1"] });
  });
});

describe("the time and cost of a task", () => {
  const MIN = 60 * 1000;
  const costs = new Map<string, number>();
  const costOf = (id: string) => costs.get(id);
  const later = (minutes: number) => new Date(T0 + minutes * MIN).toISOString();
  const withCosts = (initial: Post[] = [lobbyTask(1)]) =>
    harness(file(initial), { costOf }, roomOf);
  const act = (
    service: BoardService,
    id: string,
    action: "claim" | "done" | "reopen",
    actor = "a",
  ) => service.update({ id, action, actor });

  test("an agent's claim keeps when it began and what the agent had cost, on the task and its copy", async () => {
    costs.clear();
    costs.set("a", 1.25);
    const { service } = await withCosts();
    await act(service, "p1", "claim");
    for (const id of ["p1", "p3"])
      expect(find(service, id)).toMatchObject({ claimedAt: AT_T0, costAtClaim: 1.25 });
  });

  test("the automatic claim keeps them too", async () => {
    costs.clear();
    costs.set("b", 0);
    const { service } = await withCosts();
    const claim = await service.claimLobbyTask("p1", "b", 1);
    expect(claim).toMatchObject({ claimedAt: AT_T0, costAtClaim: 0 });
    expect(find(service, "p3")).toMatchObject({ claimedAt: AT_T0, costAtClaim: 0 });
  });

  test("an agent whose cost is unknown has the time alone; the user's claim has no cost either", async () => {
    costs.clear();
    costs.set("user", 9);
    const { service } = await withCosts([lobbyTask(1), lobbyTask(2)]);
    await act(service, "p1", "claim", "a");
    expect(find(service, "p1")).toMatchObject({ claimedAt: AT_T0 });
    expect(find(service, "p1")).not.toHaveProperty("costAtClaim");
    await act(service, "p2", "claim", "user");
    expect(find(service, "p2")).toMatchObject({ claimedAt: AT_T0 });
    expect(find(service, "p2")).not.toHaveProperty("costAtClaim");
  });

  test("a repeated claim, also the one that unblocks, keeps the first claimedAt and costAtClaim", async () => {
    costs.clear();
    costs.set("a", 1);
    const { service, clock } = await withCosts();
    await act(service, "p1", "claim");
    await service.update({ id: "p1", action: "block", actor: "a", note: "Which?" });
    costs.set("a", 2);
    clock.advance(5 * MIN);
    await act(service, "p1", "claim");
    expect(find(service, "p1")).toMatchObject({ claimedAt: AT_T0, costAtClaim: 1 });
    expect(find(service, "p1")).not.toHaveProperty("blocked");
  });

  test("done keeps when it ended and what the holder spent since the claim, on both posts", async () => {
    costs.clear();
    costs.set("a", 1.25);
    const { service, clock } = await withCosts();
    await act(service, "p1", "claim");
    clock.advance(23 * MIN);
    costs.set("a", 1.6709);
    await act(service, "p3", "done");
    for (const id of ["p1", "p3"])
      expect(find(service, id)).toMatchObject({
        claimedAt: AT_T0,
        doneAt: later(23),
        costAtClaim: 1.25,
        spentUsd: 0.4209,
      });
  });

  test("the user marking an agent's task done measures that agent", async () => {
    costs.clear();
    costs.set("a", 1);
    const { service, clock } = await withCosts();
    await act(service, "p1", "claim");
    clock.advance(MIN);
    costs.set("a", 1.5);
    await act(service, "p1", "done", "user");
    expect(find(service, "p1")).toMatchObject({ spentUsd: 0.5 });
    expect(find(service, "p3")).toMatchObject({ spentUsd: 0.5, doneAt: later(1) });
  });

  test("no spentUsd when the cost is unknown at either end, or went down", async () => {
    costs.clear();
    const unknownAtClaim = await withCosts();
    await act(unknownAtClaim.service, "p1", "claim");
    costs.set("a", 3);
    await act(unknownAtClaim.service, "p1", "done");
    expect(find(unknownAtClaim.service, "p1")).toMatchObject({ doneAt: AT_T0 });
    expect(find(unknownAtClaim.service, "p1")).not.toHaveProperty("spentUsd");

    costs.set("a", 3);
    const unknownAtDone = await withCosts();
    await act(unknownAtDone.service, "p1", "claim");
    costs.clear();
    await act(unknownAtDone.service, "p1", "done");
    expect(find(unknownAtDone.service, "p1")).not.toHaveProperty("spentUsd");

    costs.set("a", 3);
    const reset = await withCosts();
    await act(reset.service, "p1", "claim");
    costs.set("a", 0.5);
    await act(reset.service, "p1", "done");
    expect(find(reset.service, "p1")).toMatchObject({ costAtClaim: 3, doneAt: AT_T0 });
    expect(find(reset.service, "p1")).not.toHaveProperty("spentUsd");
    expect(find(reset.service, "p3")).not.toHaveProperty("spentUsd");
  });

  test("a task done without a claim gets doneAt only", async () => {
    costs.clear();
    const { service } = await withCosts([taskOn(1)]);
    await act(service, "p1", "done", "user");
    const done = find(service, "p1");
    expect(done).toMatchObject({ state: "done", doneAt: AT_T0 });
    for (const key of ["claimedAt", "costAtClaim", "spentUsd"])
      expect(done).not.toHaveProperty(key);
  });

  test("a reopen drops all four, on the lobby task and from the copy", async () => {
    costs.clear();
    costs.set("a", 1);
    const keys = ["claimedAt", "doneAt", "costAtClaim", "spentUsd"];
    for (const [id, actor] of [
      ["p1", "a"],
      ["p3", "a"],
    ] as const) {
      const { service } = await withCosts();
      await act(service, "p1", "claim");
      costs.set("a", 2);
      await act(service, "p1", "done");
      await act(service, id, "reopen", actor);
      for (const key of keys) expect(find(service, "p1")).not.toHaveProperty(key);
      costs.set("a", 1);
    }
  });

  test("releaseClaims drops them, and the next claim starts afresh", async () => {
    costs.clear();
    costs.set("a", 1);
    const { service, clock } = await withCosts();
    await act(service, "p1", "claim");
    expect(await service.releaseClaims("a")).toEqual(["p1"]);
    expect(find(service, "p1")).not.toHaveProperty("claimedAt");
    expect(find(service, "p1")).not.toHaveProperty("costAtClaim");
    clock.advance(10 * MIN);
    costs.set("a", 4);
    await act(service, "p1", "claim");
    expect(find(service, "p1")).toMatchObject({ claimedAt: later(10), costAtClaim: 4 });
  });

  test("a pretend duty acted out gets doneAt only", async () => {
    costs.clear();
    costs.set("a", 1);
    const { service } = await withCosts([dutyPost(1, "cups", "2026-11-11")]);
    await service.actDuty("p1", "a");
    const done = find(service, "p1");
    expect(done).toMatchObject({ state: "done", doneAt: AT_T0 });
    for (const key of ["claimedAt", "costAtClaim", "spentUsd"])
      expect(done).not.toHaveProperty(key);
  });

  test("a claim already on file gets its copy with the same values", async () => {
    const { service } = await harness(
      file([
        lobbyTask(1, { state: "claimed", claimedBy: "a", claimedAt: later(-5), costAtClaim: 2 }),
      ]),
      undefined,
      roomOf,
    );
    expect(find(service, "p2")).toMatchObject({ claimedAt: later(-5), costAtClaim: 2 });
  });
});

describe("a cost settled when the agent's turn has ended", () => {
  const MIN = 60 * 1000;
  const costs = new Map<string, number>();
  const busy = new Set<string>();
  const start = (initial: Post[] = [lobbyTask(1)]) =>
    harness(
      file(initial),
      { costOf: (id) => costs.get(id), working: (id) => busy.has(id) },
      roomOf,
    );
  const act = (
    service: BoardService,
    id: string,
    action: "claim" | "done" | "reopen",
    actor = "a",
  ) => service.update({ id, action, actor });

  test("done in the middle of the holder's turn is pending: doneAt, a marker, no spentUsd, on both posts", async () => {
    costs.clear();
    busy.clear();
    costs.set("a", 1);
    const { service, clock } = await start();
    await act(service, "p1", "claim");
    busy.add("a");
    clock.advance(5 * MIN);
    costs.set("a", 1);
    await act(service, "p3", "done");
    for (const id of ["p1", "p3"]) {
      expect(find(service, id)).toMatchObject({
        state: "done",
        spentPending: true,
        costAtClaim: 1,
      });
      expect(find(service, id)).not.toHaveProperty("spentUsd");
    }
  });

  test("settling after the turn takes the new cost, drops the marker, on both posts, in one save", async () => {
    costs.clear();
    busy.clear();
    costs.set("a", 1);
    const { service, store, events } = await start();
    await act(service, "p1", "claim");
    busy.add("a");
    await act(service, "p3", "done");
    busy.delete("a");
    costs.set("a", 1.3333);
    const saves = store.saved.length;
    events.length = 0;
    await service.settleSpent("a");
    expect(store.saved).toHaveLength(saves + 1);
    for (const id of ["p1", "p3"]) {
      expect(find(service, id)).toMatchObject({ spentUsd: 0.3333 });
      expect(find(service, id)).not.toHaveProperty("spentPending");
    }
    expect(events.sort()).toEqual(["board lobby p1", "board w1 p3"]);
  });

  test("settling saves nothing when nothing is pending, or it is another agent's", async () => {
    costs.clear();
    busy.clear();
    costs.set("a", 1);
    const { service, store } = await start();
    await act(service, "p1", "claim");
    busy.add("a");
    await act(service, "p1", "done");
    const saves = store.saved.length;
    await service.settleSpent("b");
    await service.settleSpent("a");
    await service.settleSpent("a");
    expect(store.saved).toHaveLength(saves + 1);
  });

  test("done while the holder is not working settles at once, also when the user marks it", async () => {
    costs.clear();
    busy.clear();
    costs.set("a", 1);
    const { service } = await start();
    await act(service, "p1", "claim");
    costs.set("a", 1.5);
    await act(service, "p1", "done", "user");
    expect(find(service, "p1")).toMatchObject({ spentUsd: 0.5 });
    expect(find(service, "p1")).not.toHaveProperty("spentPending");
  });

  test("a task claimed without a known cost has no marker whatever the agent is at", async () => {
    costs.clear();
    busy.clear();
    const { service } = await start();
    await act(service, "p1", "claim");
    busy.add("a");
    await act(service, "p1", "done");
    expect(find(service, "p1")).not.toHaveProperty("spentPending");
  });

  test("settling with the cost unknown or gone down drops the marker and sets no spentUsd", async () => {
    for (const after of [undefined, 0.2]) {
      costs.clear();
      busy.clear();
      costs.set("a", 1);
      const { service } = await start();
      await act(service, "p1", "claim");
      busy.add("a");
      await act(service, "p1", "done");
      if (after === undefined) costs.delete("a");
      else costs.set("a", after);
      await service.settleSpent("a");
      expect(find(service, "p1")).toMatchObject({ doneAt: AT_T0 });
      expect(find(service, "p1")).not.toHaveProperty("spentUsd");
      expect(find(service, "p1")).not.toHaveProperty("spentPending");
      expect(find(service, "p3")).not.toHaveProperty("spentPending");
    }
  });

  test("dropping a gone agent's wait removes the marker with no spentUsd, whatever cost is known, on both posts", async () => {
    costs.clear();
    busy.clear();
    costs.set("a", 1);
    const { service } = await start();
    await act(service, "p1", "claim");
    busy.add("a");
    await act(service, "p1", "done");
    costs.set("a", 1.4);
    await service.settleSpent("a", false);
    for (const id of ["p1", "p3"]) {
      expect(find(service, id)).toMatchObject({ doneAt: AT_T0, costAtClaim: 1 });
      expect(find(service, id)).not.toHaveProperty("spentPending");
      expect(find(service, id)).not.toHaveProperty("spentUsd");
    }
    expect(service.spentPendingAgents()).toEqual([]);
  });

  test("a reopen drops the marker", async () => {
    costs.clear();
    busy.clear();
    costs.set("a", 1);
    const { service } = await start();
    await act(service, "p1", "claim");
    busy.add("a");
    await act(service, "p1", "done");
    await act(service, "p1", "reopen", "user");
    expect(find(service, "p1")).not.toHaveProperty("spentPending");
    expect(service.spentPendingAgents()).toEqual([]);
  });

  test("the agents with a pending task are known, and again after a restart", async () => {
    costs.clear();
    busy.clear();
    costs.set("a", 1);
    const { service, store } = await start();
    expect(service.spentPendingAgents()).toEqual([]);
    await act(service, "p1", "claim");
    busy.add("a");
    await act(service, "p1", "done");
    expect(service.spentPendingAgents()).toEqual(["a"]);
    const restarted = createBoardService({
      store,
      clock: createFakeClock(T0),
      log: () => undefined,
      label: (author) => author,
      onBoard: () => undefined,
      onBoardRemoved: () => undefined,
      workspaceOf: async () => null,
    });
    await restarted.start();
    expect(restarted.spentPendingAgents()).toEqual(["a"]);
    await service.settleSpent("a");
    expect(service.spentPendingAgents()).toEqual([]);
  });

  test("a claim at cost 0 keeps it, and the sum is rounded off float noise", async () => {
    costs.clear();
    busy.clear();
    costs.set("a", 0);
    const zero = await start();
    await act(zero.service, "p1", "claim");
    expect(find(zero.service, "p1")).toMatchObject({ costAtClaim: 0 });
    costs.set("a", 0.30000000000000004);
    await act(zero.service, "p1", "done");
    expect(find(zero.service, "p1")).toMatchObject({ spentUsd: 0.3 });

    costs.set("a", 0.1);
    const sum = await start();
    await act(sum.service, "p1", "claim");
    costs.set("a", 0.1 + 0.2);
    await act(sum.service, "p1", "done");
    expect(find(sum.service, "p1")?.spentUsd).toBe(0.2);
  });
});

describe("the backlog", () => {
  const held = (text: string, extra: Partial<Parameters<BoardService["post"]>[0]> = {}) => ({
    board: "lobby",
    kind: "task" as const,
    text,
    author: "user",
    backlog: true,
    ...extra,
  });

  test("a lobby task is held in the backlog, open, with to, team and after allowed", async () => {
    const { service } = await harness(undefined, { teams: teamPorts(rosterTeams()) });
    await service.post({ board: "w1", kind: "task", text: "Build", author: "user" });
    const plain = await service.post(held("Hold it"));
    expect(plain).toMatchObject({ ok: true, post: { state: "open", backlog: true } });
    const named = await service.post(held("For Bob", { to: "b" }));
    expect(named).toMatchObject({ ok: true, post: { backlog: true, to: "b", namedPickup: true } });
    const team = await service.post(held("For QA", { team: "QA-GO" }));
    expect(team).toMatchObject({ ok: true, post: { backlog: true, team: "t2" } });
    const waits = await service.post(held("After", { after: ["p1"] }));
    expect(waits).toMatchObject({ ok: true, post: { backlog: true, after: ["p1"] } });
    const off = await service.post(held("Not held", { backlog: false }));
    expect(off.ok && off.post).not.toHaveProperty("backlog");
  });

  test("only a lobby task goes to the backlog", async () => {
    const { service, store } = await harness();
    await service.post({ board: "lobby", kind: "task", text: "Root", author: "user" });
    const saves = store.saved.length;
    const refused = async (input: Parameters<BoardService["post"]>[0]) => {
      const result = await service.post(input);
      return result.ok ? "" : result.error;
    };
    const text = "Unable to post: only a lobby task goes to the backlog";
    expect(await refused(held("x", { board: "w1" }))).toBe(text);
    expect(await refused(held("x", { kind: "note" }))).toBe(text);
    expect(await refused(held("x", { replyTo: "p1" }))).toBe(text);
    expect(store.saved).toHaveLength(saves);
  });

  test("a held task is never claimed for the pickup", async () => {
    const { service } = await harness();
    await service.post(held("Hold it"));
    expect(await service.claimLobbyTask("p1", "b", find(service, "p1")?.seq ?? 0)).toBeNull();
    expect(find(service, "p1")).toMatchObject({ state: "open", backlog: true });
  });

  test("an agent neither claims nor finishes a held task, and it is held before it waits", async () => {
    const { service } = await harness();
    await service.post({ board: "w1", kind: "task", text: "Build", author: "user" });
    await service.post(held("Hold it", { after: ["p1"] }));
    expect(await service.update({ id: "p2", action: "claim", actor: "a" })).toEqual({
      ok: false,
      error: "Unable to claim p2: it is in the backlog",
    });
    expect(await service.update({ id: "p2", action: "done", actor: "a" })).toEqual({
      ok: false,
      error: "Unable to finish p2: it is in the backlog",
    });
  });

  test("the user's claim or done clears the mark in the same update", async () => {
    const { service } = await harness();
    await service.post(held("One"));
    await service.post(held("Two"));
    const claimed = await service.update({ id: "p1", action: "claim", actor: "user" });
    expect(claimed).toMatchObject({ ok: true, post: { state: "claimed", claimedBy: "user" } });
    expect(find(service, "p1")).not.toHaveProperty("backlog");
    const done = await service.update({ id: "p2", action: "done", actor: "user" });
    expect(done).toMatchObject({ ok: true, post: { state: "done" } });
    expect(find(service, "p2")).not.toHaveProperty("backlog");
  });

  test("a reopen of a held task changes nothing", async () => {
    const { service, store } = await harness();
    await service.post(held("Hold it"));
    const saves = store.saved.length;
    const before = find(service, "p1");
    expect(await service.update({ id: "p1", action: "reopen", actor: "a" })).toEqual({
      ok: true,
      post: before,
    });
    expect(store.saved).toHaveLength(saves);
    expect(find(service, "p1")).toMatchObject({ backlog: true });
  });

  test("starting clears the mark, raises seq and updatedAt, and announces the lobby", async () => {
    const { service, clock, events } = await harness();
    await service.post(held("For Bob", { to: "b" }));
    clock.advance(1000);
    events.length = 0;
    const before = find(service, "p1");
    const started = await service.startTask("p1");
    expect(started.ok).toBe(true);
    const after = started.ok ? started.post : undefined;
    const { backlog: _held, ...rest } = before as Post;
    expect(after).toEqual({
      ...rest,
      seq: (before?.seq ?? 0) + 1,
      updatedAt: new Date(T0 + 1000).toISOString(),
    });
    expect(after).not.toHaveProperty("backlog");
    expect(find(service, "p1")).toEqual(after);
    expect(events).toEqual(["board lobby p1"]);
  });

  test("starting a task that is not held returns it unchanged; a note or unknown id is refused", async () => {
    const { service, store } = await harness();
    await service.post({ board: "lobby", kind: "task", text: "Plain", author: "user" });
    await service.post({ board: "lobby", kind: "note", text: "Note", author: "user" });
    const saves = store.saved.length;
    expect(await service.startTask("p1")).toEqual({ ok: true, post: find(service, "p1") });
    expect(await service.startTask("p2")).toEqual({
      ok: false,
      error: "Unable to start p2: it is a note",
    });
    expect(await service.startTask("p9")).toEqual({
      ok: false,
      error: "Unable to start p9: no such post",
    });
    expect(store.saved).toHaveLength(saves);
  });

  test("the gate's start takes only the revision it saw off hold, and says whether it did", async () => {
    const { service, store } = await harness();
    await service.post(held("First"));
    await service.post(held("Second"));
    const first = find(service, "p1") as Post;
    const started = await service.startHeld("p1", first.seq);
    expect(started).toMatchObject({ ok: true, started: true });
    expect(find(service, "p1")).not.toHaveProperty("backlog");
    // Already started: nothing is removed, nothing saved.
    const saves = store.saved.length;
    expect(await service.startHeld("p1", first.seq)).toEqual({
      ok: true,
      post: find(service, "p1"),
      started: false,
    });
    // Changed since the gate looked: left as it is.
    const second = find(service, "p2") as Post;
    expect(await service.startHeld("p2", second.seq - 1)).toEqual({
      ok: true,
      post: second,
      started: false,
    });
    expect(find(service, "p2")).toMatchObject({ backlog: true });
    expect(store.saved).toHaveLength(saves);
    expect(await service.startHeld("p9", 1)).toEqual({
      ok: false,
      error: "Unable to start p9: no such post",
    });
  });
});

describe("a task from a ticket", () => {
  const SOURCE = { kind: "jira" as const, key: "OPS-7", url: "https://acme.example/browse/OPS-7" };
  const ticket = (extra: Partial<Parameters<BoardService["post"]>[0]> = {}) => ({
    board: "lobby",
    kind: "task" as const,
    text: "OPS-7 Checkout fails",
    author: "user",
    source: SOURCE,
    ...extra,
  });

  test("a lobby task keeps its source; nothing else takes one", async () => {
    const { service, store } = await harness();
    expect(await service.post(ticket({ backlog: true }))).toMatchObject({
      ok: true,
      post: { source: SOURCE, backlog: true, state: "open" },
    });
    const saves = store.saved.length;
    const text = "Unable to post: only a lobby task comes from a ticket";
    expect(await service.post(ticket({ board: "w1" }))).toEqual({ ok: false, error: text });
    expect(await service.post(ticket({ kind: "note" }))).toEqual({ ok: false, error: text });
    expect(await service.post(ticket({ replyTo: "p1" }))).toEqual({ ok: false, error: text });
    expect(store.saved).toHaveLength(saves);
  });

  test("a reopen keeps the source and drops the write back's mark, also from a copy", async () => {
    const { service } = await harness(undefined, {}, async () => "w1");
    await service.post(ticket());
    await service.update({ id: "p1", action: "done", actor: "user", note: "Fixed." });
    expect(await service.markWroteBack("p1")).toMatchObject({
      ok: true,
      post: { wroteBack: true },
    });
    await service.update({ id: "p1", action: "reopen", actor: "user" });
    expect(find(service, "p1")?.source).toEqual(SOURCE);
    expect(find(service, "p1")).not.toHaveProperty("wroteBack");
    // Claimed by an agent, its copy carries no source: only the lobby task is the ticket's.
    await service.update({ id: "p1", action: "claim", actor: "a" });
    const copyId = find(service, "p1")?.link ?? "";
    expect(find(service, copyId)).not.toHaveProperty("source");
    await service.update({ id: copyId, action: "done", actor: "a", note: "Again." });
    expect(find(service, "p1")).toMatchObject({ state: "done", result: "Again.", source: SOURCE });
    await service.markWroteBack("p1");
    await service.update({ id: "p1", action: "reopen", actor: "user" });
    expect(find(service, "p1")?.source).toEqual(SOURCE);
    expect(find(service, "p1")).not.toHaveProperty("wroteBack");
  });

  test("only a done task from a ticket is marked written back, once", async () => {
    const { service } = await harness();
    await service.post(ticket());
    await service.post({ board: "lobby", kind: "task", text: "Plain", author: "user" });
    expect(await service.markWroteBack("p1")).toEqual({
      ok: false,
      error: "Unable to mark p1: it is not done",
    });
    await service.update({ id: "p2", action: "done", actor: "user" });
    expect(await service.markWroteBack("p2")).toEqual({
      ok: false,
      error: "Unable to mark p2: it is not from a ticket",
    });
    expect(await service.markWroteBack("p9")).toEqual({
      ok: false,
      error: "Unable to mark p9: no such post",
    });
    await service.update({ id: "p1", action: "done", actor: "user", note: "Fixed." });
    const marked = await service.markWroteBack("p1");
    if (!marked.ok) throw new Error(marked.error);
    const again = await service.markWroteBack("p1");
    expect(again).toEqual({ ok: true, post: marked.post });
  });
});

describe("hand-over", () => {
  /** Alice is on Claude, Bob on Codex; anyone else's provider is unknown. */
  const PROVIDERS = new Map([
    ["a", "claude"],
    ["b", "codex"],
  ]);
  const providerOf = async (agentId: string) => PROVIDERS.get(agentId) ?? null;
  const by = (holder: string, fields: Partial<Parameters<BoardService["handOver"]>[0]> = {}) => ({
    holder,
    answer: "Halfway: the tests pass.",
    provider: PROVIDERS.get(holder) ?? null,
    ...fields,
  });

  test("each task that cannot be handed over is refused, and says why", async () => {
    const posts = [
      post(1),
      lobbyTask(2),
      lobbyTask(3, { state: "claimed", claimedBy: "user" }),
      taskOn(4, { state: "claimed", claimedBy: "a" }),
      lobbyTask(5, { state: "done", claimedBy: "a" }),
    ];
    const { service, store } = await harness(file(posts));
    const refused = (id: string, reason: string) => ({
      ok: false,
      error: `Unable to hand over ${id}: ${reason}`,
    });
    expect(service.handOverHolder("p1")).toEqual(refused("p1", "it is a note"));
    expect(service.handOverHolder("p2")).toEqual(refused("p2", "nobody holds it"));
    expect(service.handOverHolder("p3")).toEqual(refused("p3", "you hold it: reopen it instead"));
    expect(service.handOverHolder("p4")).toEqual(
      refused("p4", "only a lobby task or a duty is handed on"),
    );
    expect(service.handOverHolder("p5")).toEqual(refused("p5", "it is done"));
    expect(service.handOverHolder("p9")).toEqual(refused("p9", "no such post"));
    for (const id of ["p1", "p2", "p3", "p4", "p5", "p9"])
      expect(await service.handOver({ id, ...by("a") })).toEqual(service.handOverHolder(id));
    expect(store.saved).toHaveLength(0);
  });

  test("a lobby task with its copy: the holder's note, the reopen and the copy's delete in one save", async () => {
    const source = { kind: "jira" as const, key: "OPS-7", url: "https://acme.example/OPS-7" };
    const { service, store, events } = await claimedByA([
      lobbyTask(1, { team: "t1", after: ["p9"], source }),
    ]);
    expect(service.handOverHolder("p1")).toMatchObject({ ok: true, holder: "a" });
    const saves = store.saved.length;
    events.length = 0;
    const result = await service.handOver({ id: "p1", ...by("a") });
    expect(store.saved).toHaveLength(saves + 1);
    expect(find(service, "p3")).toBeUndefined();
    const task = find(service, "p1");
    expect(result).toEqual({ ok: true, post: task });
    expect(task).toMatchObject({
      state: "open",
      notProvider: "claude",
      team: "t1",
      after: ["p9"],
      source,
    });
    for (const key of ["claimedBy", "claimedAt", "link", "assignment", "pickupMessageId"])
      expect(task).not.toHaveProperty(key);
    const note = service.postsOf("lobby").find((item) => item.replyTo === "p1");
    expect(note).toMatchObject({
      board: "lobby",
      kind: "note",
      author: "a",
      text: "Where Alice left it: Halfway: the tests pass.",
    });
    expect(note).not.toHaveProperty("to");
    expect(events).toContain("board w1 ");
  });

  test("a duty is handed over on the duty board", async () => {
    const duty = dutyPost(1, "build", "2026-11-11", { state: "claimed", claimedBy: "b" });
    const { service } = await harness(file([duty]));
    const result = await service.handOver({ id: "p1", ...by("b", { answer: "Built half." }) });
    expect(result.ok && result.post).toMatchObject({
      board: "duty",
      state: "open",
      notProvider: "codex",
      duty: { id: "build", day: "2026-11-11" },
    });
    expect(service.postsOf("duty").find((item) => item.kind === "note")).toMatchObject({
      author: "b",
      replyTo: "p1",
      text: "Where Bob left it: Built half.",
    });
  });

  test("a blocked task's note ends with what it needed, and the block goes", async () => {
    const lobby = lobbyTask(1, { state: "claimed", claimedBy: "a", blocked: "Which branch?" });
    const { service } = await harness(file([lobby]));
    const result = await service.handOver({ id: "p1", ...by("a") });
    expect(result.ok && result.post).not.toHaveProperty("blocked");
    expect(service.postsOf("lobby").find((item) => item.kind === "note")?.text).toBe(
      "Where Alice left it. It needed: Which branch?\nHalfway: the tests pass.",
    );
  });

  test("called on the copy, it hands over the lobby task", async () => {
    const { service } = await claimedByA();
    expect(service.handOverHolder("p3")).toMatchObject({ ok: true, holder: "a" });
    const result = await service.handOver({ id: "p3", ...by("a") });
    expect(result.ok && result.post).toMatchObject({ id: "p1", board: "lobby", state: "open" });
    expect(find(service, "p3")).toBeUndefined();
    expect(service.postsOf("lobby").find((item) => item.kind === "note")?.replyTo).toBe("p1");
  });

  test("the answer is cleaned of control characters and cut to 1,200; none reads as such", async () => {
    const lobby = (seq: number) => lobbyTask(seq, { state: "claimed", claimedBy: "a" });
    const { service } = await harness(file([lobby(1), lobby(2)]));
    const answer = `\u0007Line one\r\n\tLine two\u001b[0m ${"x".repeat(2_000)}`;
    await service.handOver({ id: "p1", ...by("a", { answer }) });
    await service.handOver({ id: "p2", ...by("a", { answer: null }) });
    const notes = service.postsOf("lobby").filter((item) => item.kind === "note");
    const cut = notes[0]?.text.replace("Where Alice left it: ", "") ?? "";
    expect(cut).toHaveLength(1_200);
    expect(cut.startsWith("Line one\n\tLine two[0m xx")).toBe(true);
    expect(cut.endsWith("x…")).toBe(true);
    expect(notes[1]?.text).toBe("Where Alice left it: no answer to read.");
  });

  test("with the holder's provider unknown it is still handed over, with no mark", async () => {
    const lobby = lobbyTask(1, { state: "claimed", claimedBy: "c", notProvider: "codex" });
    const { service } = await harness(file([lobby]));
    const result = await service.handOver({ id: "p1", ...by("c") });
    expect(result.ok && result.post).toMatchObject({ state: "open" });
    expect(result.ok && result.post).not.toHaveProperty("notProvider");
    expect(service.postsOf("lobby").find((item) => item.kind === "note")?.text).toBe(
      "Where c left it: Halfway: the tests pass.",
    );
  });

  test("a hand-over made when a plan ran out says so; one whose holder changed is refused", async () => {
    const lobby = (seq: number) => lobbyTask(seq, { state: "claimed", claimedBy: "a" });
    const { service } = await harness(file([lobby(1), lobby(2)]));
    await service.handOver({ id: "p1", ...by("a", { outOf: "Claude" }) });
    expect(service.postsOf("lobby").find((item) => item.kind === "note")?.text).toBe(
      "Where Alice left it (handed over when Claude ran out): Halfway: the tests pass.",
    );
    expect(await service.handOver({ id: "p2", ...by("b") })).toEqual({
      ok: false,
      error: "Unable to hand over p2: it changed hands, try again",
    });
  });

  test("the mark stays through a reopen and a claim, and goes when the task is done", async () => {
    const lobby = lobbyTask(1, { state: "claimed", claimedBy: "a" });
    const { service } = await harness(file([lobby]), { providerOf });
    await service.handOver({ id: "p1", ...by("a") });
    await service.update({ id: "p1", action: "claim", actor: "b" });
    expect(find(service, "p1")).toMatchObject({ claimedBy: "b", notProvider: "claude" });
    await service.update({ id: "p1", action: "reopen", actor: "user" });
    expect(find(service, "p1")).toMatchObject({ state: "open", notProvider: "claude" });
    await service.update({ id: "p1", action: "claim", actor: "b" });
    await service.update({ id: "p1", action: "done", actor: "b", note: "Done." });
    expect(find(service, "p1")).toMatchObject({ state: "done" });
    expect(find(service, "p1")).not.toHaveProperty("notProvider");
  });

  test("an agent of the provider it left is refused it, by hand and by the pickup; others and the owner take it", async () => {
    const marked = (seq: number) => lobbyTask(seq, { notProvider: "claude" });
    const { service } = await harness(file([marked(1), marked(2), marked(3), marked(4)]), {
      providerOf,
    });
    expect(await service.update({ id: "p1", action: "claim", actor: "a" })).toEqual({
      ok: false,
      error: "Unable to claim p1: it was handed over from claude",
    });
    expect(await service.claimLobbyTask("p1", "a", 1)).toBeNull();
    expect(await service.update({ id: "p1", action: "claim", actor: "b" })).toMatchObject({
      ok: true,
      post: { claimedBy: "b" },
    });
    // An agent whose provider is not known is not passed over.
    expect(await service.claimLobbyTask("p2", "c", 2)).toMatchObject({ claimedBy: "c" });
    expect(await service.update({ id: "p3", action: "claim", actor: "user" })).toMatchObject({
      ok: true,
      post: { claimedBy: "user" },
    });
    expect(await service.update({ id: "p4", action: "claim", actor: "d" })).toMatchObject({
      ok: true,
    });
  });

  test("a blocked task's reason comes first, cut to 300, also when a plan ran out", async () => {
    const lobby = (seq: number, blocked: string) =>
      lobbyTask(seq, { state: "claimed", claimedBy: "a", blocked });
    const { service } = await harness(file([lobby(1, "r".repeat(400)), lobby(2, "Which?")]));
    await service.handOver({ id: "p1", ...by("a", { answer: null }) });
    await service.handOver({ id: "p2", ...by("a", { outOf: "Claude" }) });
    const notes = service.postsOf("lobby").filter((item) => item.kind === "note");
    expect(notes[0]?.text).toBe(
      `Where Alice left it. It needed: ${"r".repeat(299)}…\nno answer to read.`,
    );
    expect(notes[1]?.text).toBe(
      "Where Alice left it (handed over when Claude ran out). It needed: Which?\nHalfway: the tests pass.",
    );
  });

  test("the holder seen by the hand-over says when it claimed and whether its assignment was delivered", async () => {
    const posts = [
      lobbyTask(1, { state: "claimed", claimedBy: "a", claimedAt: AT_T0 }),
      lobbyTask(2, { state: "claimed", claimedBy: "a", claimedAt: AT_T0, pickupMessageId: "m" }),
    ];
    const { service } = await harness(file(posts));
    expect(service.handOverHolder("p1")).toEqual({
      ok: true,
      holder: "a",
      claimedAt: AT_T0,
      delivered: true,
    });
    expect(service.handOverHolder("p2")).toMatchObject({ delivered: false });
  });

  test("a task named for its holder is free for anyone once handed over; its team stays", async () => {
    const lobby = lobbyTask(1, {
      state: "claimed",
      claimedBy: "a",
      to: "a",
      namedPickup: true,
      team: "t1",
    });
    const { service } = await harness(file([lobby]), { providerOf });
    const result = await service.handOver({ id: "p1", ...by("a") });
    expect(result.ok && result.post).toMatchObject({ team: "t1", notProvider: "claude" });
    for (const key of ["to", "namedPickup"])
      expect(result.ok && result.post).not.toHaveProperty(key);
    expect(await service.claimLobbyTask("p1", "b", result.ok ? result.post.seq : 0)).toMatchObject({
      claimedBy: "b",
    });
  });

  test("the owner's reopen of an open task handed over gives it back: the mark goes; an agent's reopen never does", async () => {
    const posts = [lobbyTask(1, { notProvider: "claude" }), lobbyTask(2)];
    const { service, store } = await harness(file(posts), { providerOf });
    // An agent of another provider, or of none known: an open task nobody holds is not changed.
    for (const actor of ["b", "d"]) {
      expect(await service.update({ id: "p1", action: "reopen", actor })).toMatchObject({
        ok: true,
        post: { seq: 1, state: "open", notProvider: "claude" },
      });
    }
    expect(store.saved).toHaveLength(0);
    const given = await service.update({ id: "p1", action: "reopen", actor: "user" });
    expect(given.ok && given.post).toMatchObject({ id: "p1", state: "open" });
    expect(given.ok && given.post).not.toHaveProperty("notProvider");
    expect(store.saved).toHaveLength(1);
    // Alice, on the provider it had left, is handed it again.
    const seq = given.ok ? given.post.seq : 0;
    expect(seq).toBeGreaterThan(1);
    expect(await service.claimLobbyTask("p1", "a", seq)).toMatchObject({ claimedBy: "a" });
    // An open task with no mark is as it was after the owner's reopen: nothing is saved.
    expect(await service.update({ id: "p2", action: "reopen", actor: "user" })).toMatchObject({
      ok: true,
      post: { seq: 2 },
    });
    expect(store.saved).toHaveLength(2);
  });

  test("a task done through its room copy loses the mark and the hold, as one done on the lobby does", async () => {
    // Bob took it after the hand-over; a file from before a claim cleared the hold still has it.
    const pair = (seq: number) => [
      lobbyTask(seq, {
        state: "claimed",
        claimedBy: "b",
        notProvider: "claude",
        backlog: true,
        link: `p${seq + 1}`,
      }),
      taskOn(seq + 1, { board: "w2", state: "claimed", claimedBy: "b", link: `p${seq}` }),
    ];
    const { service } = await harness(file([...pair(1), ...pair(3)]), { providerOf }, roomOf);
    // Through the copy, by its holder.
    expect(
      await service.update({ id: "p2", action: "done", actor: "b", note: "Done." }),
    ).toMatchObject({ ok: true, post: { id: "p2", state: "done" } });
    expect(find(service, "p1")).toMatchObject({ state: "done", result: "Done." });
    expect(find(service, "p1")).not.toHaveProperty("notProvider");
    expect(find(service, "p1")).not.toHaveProperty("backlog");
    // On the lobby task itself, as before.
    await service.update({ id: "p3", action: "done", actor: "user" });
    for (const id of ["p3", "p4"]) {
      expect(find(service, id)).toMatchObject({ state: "done" });
      expect(find(service, id)).not.toHaveProperty("notProvider");
      expect(find(service, id)).not.toHaveProperty("backlog");
    }
  });

  test("an agent of the provider a task left cannot reopen it from under its new holder; the holder and the owner can", async () => {
    const posts = [
      lobbyTask(1, { notProvider: "claude", state: "claimed", claimedBy: "b", link: "p2" }),
      taskOn(2, { board: "w2", state: "claimed", claimedBy: "b", link: "p1" }),
      lobbyTask(3, { notProvider: "claude" }),
      lobbyTask(4, { notProvider: "claude", state: "claimed", claimedBy: "a" }),
      lobbyTask(5, { notProvider: "claude", state: "done", claimedBy: "b" }),
    ];
    const { service, store } = await harness(file(posts), { providerOf }, roomOf);
    // The start gave Alice's claim its copy: nothing is saved after it by a refusal.
    const saves = store.saved.length;
    const refused = (id: string) => ({
      ok: false,
      error: `Unable to reopen ${id}: it was handed over from claude`,
    });
    // Alice, on Claude: the lobby task, its copy, an open one and a done one.
    for (const id of ["p1", "p2", "p3", "p5"])
      expect(await service.update({ id, action: "reopen", actor: "a" })).toEqual(refused(id));
    expect(store.saved).toHaveLength(saves);
    expect(find(service, "p1")).toMatchObject({ state: "claimed", claimedBy: "b" });
    // The holder is never refused, whatever its provider; an agent of another provider, an agent
    // of none known, and the owner reopen as before.
    expect(await service.update({ id: "p4", action: "reopen", actor: "a" })).toMatchObject({
      ok: true,
      post: { state: "open", notProvider: "claude" },
    });
    expect(await service.update({ id: "p5", action: "reopen", actor: "d" })).toMatchObject({
      ok: true,
      post: { state: "open" },
    });
    expect(await service.update({ id: "p2", action: "reopen", actor: "b" })).toMatchObject({
      ok: true,
      post: { id: "p1", state: "open", notProvider: "claude" },
    });
  });

  test("an agent of the provider a task left cannot finish or block it either; its holder and the owner can", async () => {
    const posts = [
      lobbyTask(1, { notProvider: "claude" }),
      lobbyTask(2, { notProvider: "claude", state: "claimed", claimedBy: "b" }),
      lobbyTask(3, { notProvider: "claude", state: "claimed", claimedBy: "a" }),
      lobbyTask(4, { notProvider: "claude" }),
    ];
    const { service } = await harness(file(posts), { providerOf });
    expect(await service.update({ id: "p1", action: "done", actor: "a" })).toEqual({
      ok: false,
      error: "Unable to finish p1: it was handed over from claude",
    });
    expect(await service.update({ id: "p2", action: "done", actor: "a" })).toEqual({
      ok: false,
      error: "Unable to finish p2: it was handed over from claude",
    });
    expect(await service.update({ id: "p2", action: "block", actor: "a", note: "Which?" })).toEqual(
      { ok: false, error: "Unable to block p2: it was handed over from claude" },
    );
    // The holder is never refused, whatever its provider.
    expect(
      await service.update({ id: "p3", action: "block", actor: "a", note: "Which?" }),
    ).toMatchObject({ ok: true });
    expect(await service.update({ id: "p2", action: "done", actor: "b" })).toMatchObject({
      ok: true,
    });
    expect(await service.update({ id: "p4", action: "done", actor: "user" })).toMatchObject({
      ok: true,
    });
  });
});
