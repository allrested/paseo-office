import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  AGENT_MOVED,
  NOT_PERMITTED,
  PENDING_REQUEST,
  SIGNAL_FAILED,
  RUNTIME_EXIT_CHECKS,
  UNVERIFIED_CLOSE,
  cleanUpAgent,
  type CleanupAgent,
  type CleanupPorts,
} from "./cleanup.js";
import { fakeHost, type FakeProcess } from "./fake-proc.js";
import { linuxProcReader, type AgentProcess, type ProcReader } from "./proc.js";

const BOOT = 1_700_000_000;
/** The press: 100,000 seconds after boot. Fake processes start at pid x 10 ticks, so long before. */
const PRESS = (BOOT + 100_000) * 1000;

interface Harness {
  ports: CleanupPorts;
  procRoot: string;
  closed: string[];
  stopped: number[];
  sleeps: number[];
}

async function harness(
  processes: FakeProcess[],
  agents: Record<string, CleanupAgent>,
  patch: Partial<CleanupPorts> = {},
): Promise<Harness> {
  const { procRoot } = await fakeHost({ processes, bootTime: BOOT });
  const closed: string[] = [];
  const stopped: number[] = [];
  const sleeps: number[] = [];
  const ports: CleanupPorts = {
    proc: linuxProcReader(procRoot),
    selfPid: 40,
    now: () => PRESS,
    agent: async (agentId) => agents[agentId] ?? null,
    closeRuntime: async (agentId) => void closed.push(agentId),
    stop: (pid) => void stopped.push(pid),
    sleep: async (ms) => void sleeps.push(ms),
    ...patch,
  };
  return { ports, procRoot, closed, stopped, sleeps };
}

const DAEMON: FakeProcess[] = [
  { pid: 1, ppid: 0, name: "init" },
  { pid: 40, ppid: 1, name: "paseo" },
];

test("an idle agent's runtime is closed, then what outlived it is asked to end", async () => {
  const { ports, closed, stopped, sleeps } = await harness(
    [...DAEMON, { pid: 50, ppid: 40, agentId: "a" }, { pid: 51, ppid: 1, agentId: "a" }],
    { a: { status: "idle", resumable: true, pending: false } },
  );
  expect(await cleanUpAgent(ports, "a")).toEqual({ agentId: "a", ok: true, error: null });
  expect(closed).toEqual(["a"]);
  // The fake processes never end, so every check waited.
  expect(sleeps.length).toBe(RUNTIME_EXIT_CHECKS);
  expect(stopped).toEqual([50, 51]);
});

test("a runtime that takes its processes with it needs no wait and no signal", async () => {
  const { ports, closed, stopped, sleeps } = await harness(DAEMON, {
    a: { status: "idle", resumable: true, pending: false },
  });
  expect((await cleanUpAgent(ports, "a")).ok).toBe(true);
  expect(closed).toEqual(["a"]);
  expect(sleeps).toEqual([]);
  expect(stopped).toEqual([]);
});

test("a closed agent's leftovers are asked to end, and nobody else's processes", async () => {
  const { ports, closed, stopped } = await harness(
    [
      ...DAEMON,
      { pid: 60, ppid: 1, agentId: "gone" },
      { pid: 61, ppid: 1, agentId: "other" },
      { pid: 62, ppid: 1 },
    ],
    { gone: { status: "closed", resumable: true, pending: false } },
  );
  expect((await cleanUpAgent(ports, "gone")).ok).toBe(true);
  expect(closed).toEqual([]);
  expect(stopped).toEqual([60]);
});

test("an agent at work, one that cannot resume and an unknown id are left alone", async () => {
  const { ports, closed, stopped } = await harness(
    [
      ...DAEMON,
      { pid: 70, agentId: "busy" },
      { pid: 71, agentId: "stuck" },
      { pid: 72, agentId: "x" },
    ],
    {
      busy: { status: "running", resumable: true, pending: false },
      stuck: { status: "idle", resumable: false, pending: false },
    },
  );
  expect(await cleanUpAgent(ports, "busy")).toEqual({
    agentId: "busy",
    ok: false,
    error: "The agent is not idle; clean up once its turn has ended",
  });
  expect((await cleanUpAgent(ports, "stuck")).error).toBe(
    "This agent has no saved session to resume, so it stays open",
  );
  expect((await cleanUpAgent(ports, "x")).error).toBe("This host does not know the agent");
  expect(closed).toEqual([]);
  expect(stopped).toEqual([]);
});

const DAEMON_OWN_ID =
  "This agent's id is the daemon's own: its processes cannot be told from the daemon's";

test("an id the daemon's own chain carries is refused, and nothing is closed or signalled", async () => {
  // A daemon started from agent a's shell: it and its children inherit a's id.
  const { ports, closed, stopped } = await harness(
    [
      { pid: 1, ppid: 0, name: "init" },
      { pid: 30, ppid: 1, agentId: "a", name: "claude" },
      { pid: 40, ppid: 30, agentId: "a", name: "paseo" },
      { pid: 45, ppid: 40, agentId: "a", name: "other-plugin" },
    ],
    { a: { status: "idle", resumable: true, pending: false } },
  );
  expect(await cleanUpAgent(ports, "a")).toEqual({ agentId: "a", ok: false, error: DAEMON_OWN_ID });
  expect(closed).toEqual([]);
  expect(stopped).toEqual([]);
});

test("an id the daemon does not carry is cleaned as before, beside a daemon that carries another", async () => {
  const { ports, stopped } = await harness(
    [
      { pid: 1, ppid: 0, name: "init" },
      { pid: 30, ppid: 1, agentId: "a", name: "claude" },
      { pid: 40, ppid: 30, agentId: "a", name: "paseo" },
      { pid: 45, ppid: 40, agentId: "a", name: "other-plugin" },
      { pid: 50, ppid: 1, agentId: "b" },
    ],
    { b: { status: "closed", resumable: true, pending: false } },
  );
  expect(await cleanUpAgent(ports, "b")).toEqual({ agentId: "b", ok: true, error: null });
  expect(stopped).toEqual([50]);
});

test("a failed close is reported and nothing is signalled", async () => {
  const { ports, stopped } = await harness(
    [...DAEMON, { pid: 50, agentId: "a" }],
    { a: { status: "idle", resumable: true, pending: false } },
    {
      closeRuntime: async () => {
        throw new Error("the agent is in a foreground run");
      },
    },
  );
  expect(await cleanUpAgent(ports, "a")).toEqual({
    agentId: "a",
    ok: false,
    error: "the agent is in a foreground run",
  });
  expect(stopped).toEqual([]);
});

test("a process that already ended does not fail the cleanup", async () => {
  const { ports } = await harness(
    [...DAEMON, { pid: 60, agentId: "gone" }],
    { gone: { status: "closed", resumable: true, pending: false } },
    {
      stop: () => {
        throw new Error("kill ESRCH");
      },
    },
  );
  expect((await cleanUpAgent(ports, "gone")).ok).toBe(true);
});

test("a pid that names another process by the time it is its turn is not signalled", async () => {
  const stopped: number[] = [];
  const { ports, procRoot } = await harness(
    [...DAEMON, { pid: 60, agentId: "gone" }, { pid: 61, agentId: "gone", startTime: 7 }],
    { gone: { status: "closed", resumable: true, pending: false } },
  );
  ports.stop = (pid) => {
    stopped.push(pid);
    // While 60 ends, 61 ends too and its pid goes to a process that started later.
    const fields = Array.from({ length: 50 }, () => "0");
    fields[19] = "9999";
    writeFileSync(join(procRoot, "61", "stat"), `61 (postgres) S ${fields.slice(1).join(" ")}\n`);
  };
  expect((await cleanUpAgent(ports, "gone")).ok).toBe(true);
  expect(stopped).toEqual([60]);
});

test("a plugin that inherited the agent's id is not stopped: the walk starts from its own pid", async () => {
  // The office as an installed plugin: pid 60, a subprocess of the daemon (40). readAncestors puts
  // the pid it starts from in its result, so 60's id is read as the daemon's own and refused.
  const { ports, stopped } = await harness(
    [...DAEMON, { pid: 60, ppid: 40, agentId: "a" }, { pid: 61, ppid: 1, agentId: "a" }],
    { a: { status: "closed", resumable: false, pending: false } },
    { selfPid: 60 },
  );
  expect(await cleanUpAgent(ports, "a")).toEqual({ agentId: "a", ok: false, error: DAEMON_OWN_ID });
  expect(stopped).toEqual([]);
});

/** A reader that lists what it is given, for pids no /proc would show. */
function listing(processes: AgentProcess[], chain: number[] = [40]): ProcReader {
  return {
    agentProcesses: async () => processes,
    ancestors: async () => new Set(chain),
    chainAgentIds: async () => new Set(),
    startOf: async () => "1",
    treeKnown: true,
  };
}

function leftover(pid: number): AgentProcess {
  return { pid, ppid: 1, startTime: "1", agentId: "gone", name: "", rssBytes: 0 };
}

test("a pid that is not a plain process id above 1 is never signalled", async () => {
  const stopped: number[] = [];
  const bad = [0, 1, -5, 2.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2, 40].map(leftover);
  const { ports } = await harness(DAEMON, {
    gone: { status: "closed", resumable: true, pending: false },
  });
  const result = await cleanUpAgent(
    { ...ports, proc: listing([...bad, leftover(77)]), stop: (pid) => void stopped.push(pid) },
    "gone",
  );
  expect(result.ok).toBe(true);
  expect(stopped).toEqual([77]);
});

test("a process that has no start identity is not signalled", async () => {
  const stopped: number[] = [];
  const { ports } = await harness(DAEMON, {
    gone: { status: "closed", resumable: true, pending: false },
  });
  const proc: ProcReader = { ...listing([leftover(77), leftover(78)]), startOf: async () => null };
  await cleanUpAgent({ ...ports, proc, stop: (pid) => void stopped.push(pid) }, "gone");
  const empty: ProcReader = { ...proc, startOf: async () => "" };
  await cleanUpAgent({ ...ports, proc: empty, stop: (pid) => void stopped.push(pid) }, "gone");
  expect(stopped).toEqual([]);
});

test("a permission error is a failure, and the other processes are still asked", async () => {
  const stopped: number[] = [];
  const { ports } = await harness(DAEMON, {
    gone: { status: "closed", resumable: true, pending: false },
  });
  const proc = listing([leftover(77), leftover(78)]);
  const stop = (pid: number) => {
    stopped.push(pid);
    if (pid === 77) throw Object.assign(new Error("kill EPERM"), { code: "EPERM" });
  };
  expect(await cleanUpAgent({ ...ports, proc, stop }, "gone")).toEqual({
    agentId: "gone",
    ok: false,
    error: NOT_PERMITTED,
  });
  expect(stopped).toEqual([77, 78]);
});

test("a process that is already gone (ESRCH by code) is not a failure", async () => {
  const { ports } = await harness(DAEMON, {
    gone: { status: "closed", resumable: true, pending: false },
  });
  const stop = () => {
    throw Object.assign(new Error("kill ESRCH"), { code: "ESRCH" });
  };
  const proc = listing([leftover(77)]);
  expect((await cleanUpAgent({ ...ports, proc, stop }, "gone")).ok).toBe(true);
});

test("an idle agent with a request waiting on the owner is not closed", async () => {
  const { ports, closed, stopped } = await harness([...DAEMON, { pid: 50, agentId: "a" }], {
    a: { status: "idle", resumable: true, pending: true },
  });
  expect(await cleanUpAgent(ports, "a")).toEqual({
    agentId: "a",
    ok: false,
    error: PENDING_REQUEST,
  });
  expect(closed).toEqual([]);
  expect(stopped).toEqual([]);
});

test("an agent resumed between the press and the signal has nothing signalled", async () => {
  const state: CleanupAgent = { status: "closed", resumable: true, pending: false };
  const { ports, stopped } = await harness(
    [...DAEMON, { pid: 60, agentId: "gone" }, { pid: 61, agentId: "gone" }],
    { gone: state },
  );
  // The first signal goes; a prompt resumes the agent while it is sent.
  const stop = ports.stop;
  ports.stop = (pid) => {
    stop(pid);
    state.status = "running";
  };
  const result = await cleanUpAgent(ports, "gone");
  expect(result).toEqual({ agentId: "gone", ok: false, error: AGENT_MOVED });
  expect(stopped).toEqual([60]);
});

test("an agent that is no longer closed when its leftovers are listed has nothing signalled", async () => {
  const state: CleanupAgent = { status: "closed", resumable: true, pending: false };
  const reads: string[] = [];
  const { ports, stopped } = await harness([...DAEMON, { pid: 60, agentId: "gone" }], {
    gone: state,
  });
  const agent = ports.agent;
  ports.agent = async (id) => {
    reads.push(state.status);
    if (reads.length === 2) state.status = "initializing";
    return agent(id);
  };
  expect((await cleanUpAgent(ports, "gone")).error).toBe(AGENT_MOVED);
  expect(stopped).toEqual([]);
});

test("after its runtime was closed an idle agent that went to work is left alone", async () => {
  const state: CleanupAgent = { status: "idle", resumable: true, pending: false };
  const { ports, stopped } = await harness([...DAEMON, { pid: 50, ppid: 1, agentId: "a" }], {
    a: state,
  });
  ports.closeRuntime = async () => {
    state.status = "running";
  };
  expect((await cleanUpAgent(ports, "a")).error).toBe(AGENT_MOVED);
  expect(stopped).toEqual([]);
});

test("a process that started after the press is not signalled, one that started before is", async () => {
  const { ports, stopped } = await harness(
    [
      ...DAEMON,
      { pid: 60, agentId: "gone", startTime: 99_000 * 100 },
      // The press is 100,000 s after boot: this one began 5 s after it.
      { pid: 61, agentId: "gone", startTime: 100_005 * 100 },
      // Within the same second as the press counts as after it.
      { pid: 62, agentId: "gone", startTime: 100_000 * 100 + 50 },
      // Both clocks are truncated, so a start up to a second before the press second may really
      // be after the press: refused too. Two seconds before is safe.
      { pid: 63, agentId: "gone", startTime: 99_999 * 100 + 50 },
      { pid: 64, agentId: "gone", startTime: 99_998 * 100 },
    ],
    { gone: { status: "closed", resumable: true, pending: false } },
  );
  expect((await cleanUpAgent(ports, "gone")).ok).toBe(true);
  expect(stopped).toEqual([60, 64]);
});

function noBootTime(state: CleanupAgent, stopped: number[], procRoot: string): CleanupPorts {
  return {
    proc: linuxProcReader(procRoot),
    selfPid: 40,
    now: () => PRESS,
    agent: async () => state,
    closeRuntime: async () => {},
    stop: (pid) => void stopped.push(pid),
    sleep: async () => {},
  };
}

test("without a readable boot time Linux relies on the status re-check alone", async () => {
  const { procRoot } = await fakeHost({
    processes: [...DAEMON, { pid: 61, agentId: "gone", startTime: 100_005 * 100 }],
  });
  const stopped: number[] = [];
  const closed: CleanupAgent = { status: "closed", resumable: true, pending: false };
  expect((await cleanUpAgent(noBootTime(closed, stopped, procRoot), "gone")).ok).toBe(true);
  expect(stopped).toEqual([61]);
});

test("without a readable boot time an idle agent is not enough: the re-read must say closed", async () => {
  const { procRoot } = await fakeHost({
    processes: [...DAEMON, { pid: 61, agentId: "a", startTime: 100_005 * 100 }],
  });
  const stopped: number[] = [];
  const idle: CleanupAgent = { status: "idle", resumable: true, pending: false };
  const result = await cleanUpAgent(noBootTime(idle, stopped, procRoot), "a");
  expect(result).toEqual({ agentId: "a", ok: false, error: AGENT_MOVED });
  expect(stopped).toEqual([]);
});

test("a host whose processes cannot all be seen is ok once the close succeeded, with a note that the exit was not seen", async () => {
  const { ports, closed, stopped } = await harness(DAEMON, {
    a: { status: "idle", resumable: true, pending: false },
  });
  const result = await cleanUpAgent({ ...ports, proc: { ...listing([]), treeKnown: false } }, "a");
  expect(result).toEqual({ agentId: "a", ok: true, error: null, note: UNVERIFIED_CLOSE });
  expect(closed).toEqual(["a"]);
  expect(stopped).toEqual([]);
});

test("only ESRCH means gone: any other signal error is a failure with a fixed text", async () => {
  const stopped: number[] = [];
  const { ports } = await harness(DAEMON, {
    gone: { status: "closed", resumable: true, pending: false },
  });
  const proc = listing([leftover(77), leftover(78)]);
  const stop = (pid: number) => {
    stopped.push(pid);
    if (pid === 77) throw new Error("something unexpected: /secret/path");
  };
  expect(await cleanUpAgent({ ...ports, proc, stop }, "gone")).toEqual({
    agentId: "gone",
    ok: false,
    error: SIGNAL_FAILED,
  });
  expect(stopped).toEqual([77, 78]);
});

test("the identity is read first, then the agent, and the signal follows with nothing awaited between", async () => {
  const events: string[] = [];
  const { ports } = await harness(DAEMON, {
    gone: { status: "closed", resumable: true, pending: false },
  });
  const base = listing([leftover(77)]);
  const proc: ProcReader = {
    ...base,
    startOf: async (pid) => {
      events.push(`identity ${pid}`);
      return "1";
    },
  };
  const agent = ports.agent;
  const seen: string[] = [];
  const reader = async (id: string) => {
    events.push("agent");
    seen.push(id);
    return agent(id);
  };
  await cleanUpAgent(
    { ...ports, proc, agent: reader, stop: (pid) => void events.push(`stop ${pid}`) },
    "gone",
  );
  expect(events).toEqual(["agent", "identity 77", "agent", "stop 77"]);
});
