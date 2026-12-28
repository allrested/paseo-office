import { expect, test } from "vitest";
import type { OfficeAgent, OfficeWorkspace } from "../shared/contracts.js";
import { ALERT_TTL_MS, createWatchers, type WatchedEntry } from "./watchers.js";

function agent(id: string, patch: Partial<OfficeAgent> = {}): OfficeAgent {
  return {
    id,
    title: `Agent ${id}`,
    provider: "claude",
    model: null,
    status: "running",
    workspaceId: "w1",
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-11-23T00:00:00.000Z",
    ...patch,
  };
}
const workspace = (checks: string, runs: object[] = []) =>
  [
    {
      id: "w1",
      name: "shop-api",
      pullRequest: { checks, runs },
    },
  ] as unknown as OfficeWorkspace[];

let seq = 0;
function call(id: string, status: string, detail: object, error: unknown = null): WatchedEntry {
  seq += 1;
  return { seq, item: { type: "tool_call", callId: id, name: "Bash", status, detail, error } };
}
const shell = (id: string, status: string, error: unknown = null) =>
  call(id, status, { type: "shell", command: "npm test" }, error);
const edit = (id: string, filePath: string) => call(id, "completed", { type: "edit", filePath });

function setup(
  options: {
    named?: boolean;
    guard?: boolean;
    stops?: boolean;
    /** Who holds each port, as the Host readings say. */
    holders?: Record<number, { agentId: string; name: string }[]>;
  } = {},
) {
  let now = 0;
  const reminded: string[] = [];
  const raised: string[] = [];
  const hinted: string[] = [];
  const stopped: string[] = [];
  const watchers = createWatchers({
    now: () => now,
    guarding: () => options.guard ?? false,
    steer: (agentId, text) => hinted.push(`${agentId}: ${text}`),
    stop: (agentId) => {
      if (options.stops === false) return Promise.resolve(false);
      stopped.push(agentId);
      return Promise.resolve(true);
    },
    named: () => options.named ?? true,
    portHolders: (port) => options.holders?.[port] ?? [],
    remind: (agentId) => reminded.push(agentId),
    raised: (alert, name) => raised.push(`${alert.id} ${name}: ${alert.detail}`),
  });
  watchers.view({ agents: [agent("a"), agent("b")], workspaces: workspace("success") });
  // The first read of each agent is what was there before the office looked.
  watchers.tail("a", []);
  watchers.tail("b", []);
  return {
    watchers,
    reminded,
    raised,
    hinted,
    stopped,
    later(ms: number) {
      now += ms;
    },
    kinds: () => watchers.alerts().map((alert) => alert.kind),
  };
}

test("the same call failing three times running is a loop, until something else happens", () => {
  const { watchers, kinds } = setup();
  watchers.tail("a", [shell("c1", "failed", "exit 1"), shell("c2", "failed", "exit 1")]);
  expect(kinds()).toEqual([]);
  watchers.tail("a", [shell("c3", "running")]);
  expect(kinds()).toEqual([]);
  watchers.tail("a", [shell("c3", "failed", { message: "exit 1" })]);
  expect(watchers.alerts()).toMatchObject([
    {
      id: "loop:a",
      kind: "loop",
      agentId: "a",
      title: "Agent a is stuck in a loop",
      detail: "npm test failed 3 times running: exit 1",
    },
  ]);
  // Dismissed, the same loop is not raised again.
  watchers.dismiss("loop:a");
  watchers.tail("a", [shell("c4", "failed", "exit 1")]);
  expect(kinds()).toEqual([]);
  // Past it, and into it again: that is a new loop.
  watchers.tail("a", [shell("c5", "completed")]);
  watchers.tail("a", [
    shell("c6", "failed", "exit 1"),
    shell("c7", "failed", "exit 1"),
    shell("c8", "failed", "exit 1"),
  ]);
  expect(kinds()).toEqual(["loop"]);
  // The turn ended: the loop is over.
  watchers.view({ agents: [agent("a", { status: "idle" })], workspaces: workspace("success") });
  expect(kinds()).toEqual([]);
});

test("three different failing calls are no loop, and streamer mode names only the tool", () => {
  const { watchers, kinds } = setup({ named: false });
  watchers.tail("a", [
    call("c1", "failed", { type: "shell", command: "npm test" }, "x"),
    call("c2", "failed", { type: "shell", command: "npm run lint" }, "x"),
    call("c3", "failed", { type: "shell", command: "npm test" }, "x"),
  ]);
  expect(kinds()).toEqual([]);
  watchers.tail("a", [shell("c4", "failed", "x"), shell("c5", "failed", "x")]);
  expect(watchers.alerts()[0]?.detail).toBe("Bash failed 3 times running: x");
});

test("a call auto mode refused is told with its reason, for half an hour", () => {
  const { watchers, later, kinds } = setup();
  watchers.tail("a", [
    shell(
      "c1",
      "failed",
      "Permission for this action was denied by the Claude Code auto mode classifier. Reason: [Destructive or Unwanted Actions]. If you have other tasks, continue.",
    ),
  ]);
  expect(watchers.alerts()).toMatchObject([
    {
      kind: "refused",
      agentId: "a",
      title: "Auto mode refused a call of Agent a",
      detail: "npm test: [Destructive or Unwanted Actions]",
    },
  ]);
  later(ALERT_TTL_MS + 1);
  expect(kinds()).toEqual([]);
});

test("two agents changing one file within twenty minutes is a clash, once", () => {
  const { watchers, later, kinds } = setup();
  watchers.tail("a", [edit("c1", "/repo/src/app.ts")]);
  // The same agent again, and another file: no clash.
  watchers.tail("a", [edit("c2", "/repo/src/app.ts")]);
  watchers.tail("b", [edit("c3", "/repo/src/other.ts")]);
  expect(kinds()).toEqual([]);
  later(5 * 60_000);
  watchers.tail("b", [edit("c4", "/repo/src/app.ts")]);
  watchers.tail("a", [edit("c5", "/repo/src/app.ts")]);
  expect(watchers.alerts()).toMatchObject([
    {
      kind: "clash",
      agentId: "b",
      otherAgentId: "a",
      title: "Agent b and Agent a are in app.ts",
    },
  ]);
});

test("an edit long after another agent's is no clash", () => {
  const { watchers, later, kinds } = setup();
  watchers.tail("a", [edit("c1", "/repo/src/app.ts")]);
  later(21 * 60_000);
  watchers.tail("b", [edit("c2", "/repo/src/app.ts")]);
  expect(kinds()).toEqual([]);
});

test("a command that found its port taken is told with the port", () => {
  const { watchers } = setup();
  watchers.tail("a", [
    shell("c1", "failed", "Error: listen EADDRINUSE: address already in use :::5173"),
  ]);
  expect(watchers.alerts()).toMatchObject([
    { kind: "port", agentId: "a", port: 5173, title: "Agent a wants port 5173, which is taken" },
  ]);
});

test("failing checks are an alert naming who could fix them, gone when they pass", () => {
  const { watchers, kinds } = setup();
  const runs = [
    { name: "test", status: "failure" },
    { name: "lint", status: "success" },
  ];
  watchers.view({ agents: [agent("a")], workspaces: workspace("failure", runs) });
  expect(watchers.alerts()).toMatchObject([
    {
      id: "checks:w1",
      kind: "checks",
      workspaceId: "w1",
      title: "shop-api: the checks fail",
      detail: "test",
    },
  ]);
  expect(watchers.alerts()[0]?.agentId).toBeUndefined();
  // Its agent rests now: it could take the fix.
  watchers.view({
    agents: [agent("a", { status: "idle" })],
    workspaces: workspace("failure", runs),
  });
  expect(watchers.alerts()[0]?.agentId).toBe("a");
  watchers.view({ agents: [agent("a")], workspaces: workspace("success") });
  expect(kinds()).toEqual([]);
});

test("a compaction during a turn reminds with host and session notes, once", () => {
  const compaction = (): WatchedEntry => {
    seq += 1;
    return { seq, item: { type: "compaction", status: "completed" } };
  };
  const { watchers, reminded } = setup();
  const done = compaction();
  watchers.tail("a", [done]);
  // The same entry read again is not a second compaction.
  watchers.tail("a", [done]);
  expect(reminded).toEqual(["a"]);
  // Another compaction of the same agent is another reminder, and an entry that is none is not.
  watchers.tail("a", [compaction()]);
  watchers.tail("b", [{ seq: 99, item: { type: "compaction", status: "pending" } }]);
  expect(reminded).toEqual(["a", "a"]);
});

test("what the first read finds is not news, and an agent that left takes its alerts along", () => {
  const { watchers, kinds } = setup();
  watchers.view({ agents: [agent("a"), agent("c")], workspaces: workspace("success") });
  watchers.tail("c", [
    shell("c1", "failed", "denied by the Claude Code auto mode classifier. Reason: old"),
  ]);
  expect(kinds()).toEqual([]);
  watchers.tail("a", [shell("c2", "failed", "listen EADDRINUSE :3000")]);
  expect(kinds()).toEqual(["port"]);
  watchers.view({ agents: [agent("c")], workspaces: workspace("success") });
  expect(kinds()).toEqual([]);
});

test("an alert is told once as it is raised, with the name of its agent", () => {
  const { watchers, raised } = setup();
  const fail = (id: string) => shell(id, "failed", "exit 1");
  watchers.tail("a", [fail("n1"), fail("n2"), fail("n3")]);
  expect(raised).toEqual(["loop:a Agent a: npm test failed 3 times running: exit 1"]);
  // Still looping at the next read: the same alert, not a new one.
  watchers.tail("a", [fail("n4")]);
  expect(raised).toEqual(["loop:a Agent a: npm test failed 3 times running: exit 1"]);
});

test("a request for the call that just failed three times running is one to refuse, and no other", () => {
  const { watchers } = setup();
  const fail = (id: string) => shell(id, "failed", "exit 1");
  const again = { name: "Bash", detail: { type: "shell", command: "npm test" } };
  watchers.tail("a", [fail("g1"), fail("g2")]);
  expect(watchers.repeats("a", again)).toBeNull();
  watchers.tail("a", [fail("g3")]);
  expect(watchers.repeats("a", again)).toBe(
    "Office notice: this exact call failed 3 times running (exit 1). It was not run again. Try another way, or say what is in the way.",
  );
  // Another command, another agent, or a request that says nothing of what it runs.
  expect(
    watchers.repeats("a", { name: "Bash", detail: { type: "shell", command: "npm run lint" } }),
  ).toBeNull();
  expect(watchers.repeats("b", again)).toBeNull();
  expect(watchers.repeats("a", { name: "Bash" })).toBeNull();
  // Past the loop, the same call may be asked for again.
  watchers.tail("a", [shell("g4", "completed")]);
  expect(watchers.repeats("a", again)).toBeNull();
});

const LOOP_NOTE =
  "Office notice: the same call has failed 3 times running with the same error. Do not repeat it unchanged: find out why it fails and try another way, or say what is in the way.";
const failed = (id: string) => shell(id, "failed", "exit 1");
const again = { name: "Bash", detail: { type: "shell", command: "npm test" } };
const settle = async () => {
  for (let turn = 0; turn < 3; turn++) await Promise.resolve();
};

test("with the guard on, the read after the one that saw the loop sends one hint into the turn", async () => {
  const { watchers, hinted, stopped } = setup({ guard: true });
  watchers.tail("a", [failed("h1"), failed("h2")]);
  watchers.tail("a", [failed("h3")]);
  // The permission guard has this read to refuse the next request first.
  expect(hinted).toEqual([]);
  watchers.tail("a", []);
  expect(hinted).toEqual([`a: ${LOOP_NOTE}`]);
  watchers.tail("a", []);
  expect(hinted).toHaveLength(1);
  await settle();
  expect(stopped).toEqual([]);
});

test("with the guard off, a loop is only a card", async () => {
  const { watchers, hinted, stopped } = setup();
  watchers.tail("a", [failed("o1"), failed("o2"), failed("o3")]);
  watchers.tail("a", []);
  watchers.tail("a", [failed("o4"), failed("o5")]);
  await settle();
  expect(hinted).toEqual([]);
  expect(stopped).toEqual([]);
});

test("nothing is sent or stopped where the office refused the request that came after the loop", async () => {
  const { watchers, hinted, stopped } = setup({ guard: true });
  watchers.tail("a", [failed("r1"), failed("r2"), failed("r3")]);
  expect(watchers.repeats("a", again)).not.toBeNull();
  watchers.tail("a", []);
  watchers.tail("a", [failed("r4"), failed("r5")]);
  await settle();
  expect(hinted).toEqual([]);
  expect(stopped).toEqual([]);
});

test("the same call failing again after the hint stops the turn, once, and the card says so", async () => {
  const { watchers, hinted, stopped, raised } = setup({ guard: true });
  watchers.tail("a", [failed("s1"), failed("s2"), failed("s3")]);
  watchers.tail("a", []);
  expect(hinted).toHaveLength(1);
  await settle();
  expect(stopped).toEqual([]);
  watchers.tail("a", [failed("s4")]);
  await settle();
  expect(stopped).toEqual(["a"]);
  const stoppedCard =
    "npm test failed 4 times running: exit 1. The office stopped its turn: the same call failed again after the hint.";
  expect(watchers.alerts()).toMatchObject([{ id: "loop:a", detail: stoppedCard }]);
  // The webhook hears of the loop when it is raised, and of the stop when it is made.
  expect(raised).toEqual([
    "loop:a Agent a: npm test failed 3 times running: exit 1",
    `loop:a Agent a: ${stoppedCard}`,
  ]);
  watchers.tail("a", [failed("s5")]);
  await settle();
  expect(stopped).toEqual(["a"]);
  expect(hinted).toHaveLength(1);
});

test("a fourth failure before the hint is part of the loop: the stop waits for a fifth", async () => {
  const { watchers, hinted, stopped } = setup({ guard: true });
  watchers.tail("a", [failed("f1"), failed("f2"), failed("f3")]);
  watchers.tail("a", [failed("f4")]);
  expect(hinted).toHaveLength(1);
  await settle();
  expect(stopped).toEqual([]);
  watchers.tail("a", [failed("f5")]);
  await settle();
  expect(stopped).toEqual(["a"]);
});

test("a host that cannot stop a turn gets the hint, and its card stays as it was", async () => {
  const { watchers, hinted, raised } = setup({ guard: true, stops: false });
  watchers.tail("a", [failed("n1"), failed("n2"), failed("n3")]);
  watchers.tail("a", []);
  watchers.tail("a", [failed("n4"), failed("n5")]);
  await settle();
  expect(hinted).toHaveLength(1);
  expect(raised).toHaveLength(1);
  expect(watchers.alerts()[0]?.detail).toBe("npm test failed 3 times running: exit 1");
});

test("another call or a success ends the loop, and the next loop is hinted afresh", async () => {
  const { watchers, hinted, stopped } = setup({ guard: true });
  watchers.tail("a", [failed("d1"), failed("d2"), failed("d3")]);
  watchers.tail("a", []);
  watchers.tail("a", [call("d4", "failed", { type: "shell", command: "npm run lint" }, "x")]);
  watchers.tail("a", [failed("d5")]);
  await settle();
  expect(stopped).toEqual([]);
  watchers.tail("a", [shell("d6", "completed")]);
  watchers.tail("a", [failed("d7"), failed("d8"), failed("d9")]);
  watchers.tail("a", []);
  expect(hinted).toHaveLength(2);
  await settle();
  expect(stopped).toEqual([]);
});

test("a loop whose card was dismissed is left alone", async () => {
  const { watchers, hinted, stopped } = setup({ guard: true });
  watchers.tail("a", [failed("x1"), failed("x2"), failed("x3")]);
  watchers.dismiss("loop:a");
  watchers.tail("a", []);
  watchers.tail("a", [failed("x4")]);
  await settle();
  expect(hinted).toEqual([]);
  expect(stopped).toEqual([]);
});

test("a clash is noticed within 20 minutes: 19 is one and says so", () => {
  const { watchers, later } = setup();
  watchers.tail("a", [edit("c1", "/repo/src/app.ts")]);
  later(19 * 60_000);
  watchers.tail("b", [edit("c2", "/repo/src/app.ts")]);
  expect(watchers.alerts()).toMatchObject([
    { kind: "clash", detail: expect.stringContaining("within 20 minutes") },
  ]);
});

const ASK_EDIT = { name: "Edit", detail: { type: "edit", filePath: "/repo/src/app.ts" } };
const askRun = (command: string) => ({ name: "Bash", detail: { type: "shell", command } });

test("a request to edit a file another agent changed is warned, once", () => {
  const { watchers, later } = setup();
  watchers.tail("a", [edit("e1", "/repo/src/app.ts")]);
  later(60_000);
  const warning = watchers.warns("b", ASK_EDIT);
  expect(warning).toContain("Agent a");
  expect(warning).toMatch(/Asking again goes through\.$/);
  expect(warning).not.toContain("app.ts");
});

test("the same request asked again is left to the owner, and another agent's ask is warned afresh", () => {
  const { watchers } = setup();
  watchers.tail("a", [edit("e1", "/repo/src/app.ts")]);
  expect(watchers.warns("b", ASK_EDIT)).not.toBeNull();
  expect(watchers.warns("b", ASK_EDIT)).toBeNull();
  // A third agent asking for the same edit has not been warned.
  watchers.view({ agents: [agent("a"), agent("b"), agent("c")], workspaces: workspace("success") });
  expect(watchers.warns("c", ASK_EDIT)).not.toBeNull();
});

test("a warning is remembered for 20 minutes from the warning, and then asks afresh", () => {
  const { watchers, later } = setup();
  watchers.tail("a", [edit("e1", "/repo/src/app.ts")]);
  expect(watchers.warns("b", ASK_EDIT)).not.toBeNull();
  // 19 minutes on, a edits again: the file is fresh, and b's request is still remembered.
  later(19 * 60_000);
  watchers.tail("a", [edit("e2", "/repo/src/app.ts")]);
  expect(watchers.warns("b", ASK_EDIT)).toBeNull();
  // Past 20 minutes from the warning, with another fresh edit: the memory is gone.
  later(2 * 60_000);
  watchers.tail("a", [edit("e3", "/repo/src/app.ts")]);
  expect(watchers.warns("b", ASK_EDIT)).not.toBeNull();
});

test("a warning is forgotten when the agent rests", () => {
  const { watchers } = setup();
  watchers.tail("a", [edit("e1", "/repo/src/app.ts")]);
  expect(watchers.warns("b", ASK_EDIT)).not.toBeNull();
  watchers.view({
    agents: [agent("a"), agent("b", { status: "idle" })],
    workspaces: workspace("success"),
  });
  expect(watchers.warns("b", ASK_EDIT)).not.toBeNull();
});

test("a request to edit a file is not warned when no other agent changed it recently", () => {
  const { watchers, later } = setup();
  watchers.tail("a", [edit("e1", "/repo/src/app.ts")]);
  // Its own file.
  expect(watchers.warns("a", ASK_EDIT)).toBeNull();
  // Another file.
  expect(
    watchers.warns("b", { name: "Edit", detail: { type: "edit", filePath: "/repo/other.ts" } }),
  ).toBeNull();
  // A 21-minute-old edit.
  later(21 * 60_000);
  expect(watchers.warns("b", ASK_EDIT)).toBeNull();
});

const HOLDERS = { 3000: [{ agentId: "a", name: "Agent a" }] };

test("a command naming a port another session holds is warned, and never names the command", () => {
  const { watchers } = setup({ holders: HOLDERS });
  for (const command of [
    "npm run dev -- --port 3000",
    "npm run dev -- --port=3000",
    "vite -p 3000",
    "docker run -p 3000:80 nginx",
    "PORT=3000 node server.js",
    "curl http://localhost:3000/health",
    "curl 127.0.0.1:3000",
    "curl 0.0.0.0:3000",
    "curl [::1]:3000",
    "serve :3000",
    "cd app && mkdir -p out; vite --port 3000",
  ]) {
    const warning = watchers.warns("b", askRun(command));
    expect(warning, command).toContain("Agent a");
    expect(warning, command).toContain("3000");
    expect(warning, command).toMatch(/Asking again goes through\.$/);
    expect(warning, command).not.toContain("npm");
  }
});

test("a number that is not a port of this host is not one", () => {
  const { watchers } = setup({ holders: { ...HOLDERS, 30: [{ agentId: "a", name: "Agent a" }] } });
  for (const command of [
    "curl host.example.com:3000",
    "tsc file.ts:3000",
    "git show HEAD:3000",
    "mkdir -p 3000",
    "date -d 12:30",
    "curl localhost:99999",
    "curl localhost:123456",
  ]) {
    expect(watchers.warns("b", askRun(command)), command).toBeNull();
  }
});

test("a command is not warned for a port its own session holds, a free port, or none", () => {
  const { watchers } = setup({
    holders: {
      5173: [{ agentId: "b", name: "Agent b" }],
      // Both list it: the asker's own session counts, whoever else does.
      4000: [
        { agentId: "a", name: "Agent a" },
        { agentId: "b", name: "Agent b" },
      ],
    },
  });
  expect(watchers.warns("b", askRun("vite --port 5173"))).toBeNull();
  expect(watchers.warns("b", askRun("vite --port 4000"))).toBeNull();
  expect(watchers.warns("b", askRun("vite --port 4001"))).toBeNull();
  expect(watchers.warns("b", askRun("npm test"))).toBeNull();
});

test("a holder or an editor whose name is not known is just another session", () => {
  const { watchers } = setup({ holders: { 3000: [{ agentId: "z", name: " " }] } });
  const port = watchers.warns("b", askRun("vite --port 3000"));
  expect(port).toContain("another session's server. Do not stop it");
  // The editor has left the directory since: its edit is still in the window.
  watchers.tail("a", [edit("e1", "/repo/src/app.ts")]);
  watchers.view({ agents: [agent("b")], workspaces: workspace("success") });
  const file = watchers.warns("b", ASK_EDIT);
  expect(file).toContain("another session changed this file");
});

test("a request naming neither a file nor a port, or no detail, is left alone", () => {
  const { watchers } = setup({ holders: { 3000: [{ agentId: "a", name: "Agent a" }] } });
  expect(
    watchers.warns("b", { name: "Read", detail: { type: "read", filePath: "/x" } }),
  ).toBeNull();
  expect(watchers.warns("b", { name: "Mystery" })).toBeNull();
});

test("a request to edit is not warned when a shell touched the file, only an edit or a write counts", () => {
  const { watchers } = setup();
  watchers.tail("a", [shell("c1", "completed")]);
  expect(watchers.warns("b", ASK_EDIT)).toBeNull();
});

test("a prompt helper raises no loop, refusal, port or clash alert", () => {
  const { watchers, raised, kinds } = setup({
    guard: true,
    holders: { 3000: [{ agentId: "b", name: "Agent b" }] },
  });
  watchers.view({
    agents: [agent("a"), agent("b"), agent("h", { helper: true })],
    workspaces: workspace("success"),
  });
  watchers.tail("h", []);
  const failing = ["c1", "c2", "c3"].map((id) => shell(`h-${id}`, "failed", "exit 1"));
  watchers.tail("h", failing);
  watchers.tail("h", [
    ...failing,
    shell("h-r", "failed", "denied by the auto mode classifier. Reason: no"),
    shell("h-p", "failed", "EADDRINUSE: port 3000"),
  ]);
  // A clash, whichever of the two edited first.
  watchers.tail("a", [edit("a1", "/w/one.ts")]);
  watchers.tail("h", [edit("h1", "/w/one.ts"), edit("h2", "/w/two.ts")]);
  watchers.tail("b", [edit("b1", "/w/two.ts")]);
  expect(kinds()).toEqual([]);
  expect(raised).toEqual([]);
});
