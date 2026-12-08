import { expect, test } from "vitest";
import type { Machine, MachineAgent } from "./contracts.js";
import type { HostDetails } from "./host-details.js";
import { hostVerdict } from "./host-verdict.js";

const GIB = 1024 ** 3;

function agent(patch: Partial<MachineAgent>): MachineAgent {
  return {
    agentId: "a",
    title: null,
    status: "idle",
    rssBytes: GIB,
    processCount: 1,
    ports: [],
    idleSince: "2026-11-18T08:00:00.000Z",
    forgotten: false,
    ...patch,
  };
}

function machine(patch: Partial<Machine> = {}): Machine {
  return {
    readAt: "2026-11-18T09:00:00.000Z",
    memory: { usedBytes: 40 * GIB, totalBytes: 100 * GIB },
    cpuPercent: 20,
    agents: [],
    ...patch,
  };
}

function details(patch: Partial<HostDetails> = {}): HostDetails {
  return {
    readAt: 0,
    hostname: "h",
    cores: 4,
    load: [],
    swap: { used: 0, total: 8 * GIB },
    disk: { available: 200 * GIB, total: 500 * GIB },
    apps: [],
    caches: [],
    history: [],
    ...patch,
  };
}

test("a healthy host has no verdict", () => {
  expect(hostVerdict(machine(), details())).toBeNull();
  expect(hostVerdict(machine(), null)).toBeNull();
});

test("a host with no reading has no verdict", () => {
  expect(hostVerdict(machine({ memory: null, cpuPercent: null }), null)).toBeNull();
});

test("memory pressure on a Mac: warning and critical, in their tones", () => {
  expect(hostVerdict(machine({ pressure: "warning" }), null)).toEqual({
    tone: "warning",
    text: "Memory pressure is high",
    suggestion: "Close apps you do not need",
  });
  expect(hostVerdict(machine({ pressure: "critical" }), null)).toMatchObject({
    tone: "danger",
    text: "Memory pressure is critical",
  });
});

test("a Mac under normal pressure is not told its memory is full", () => {
  const full = { usedBytes: 95 * GIB, totalBytes: 100 * GIB };
  expect(hostVerdict(machine({ pressure: "normal", memory: full }), null)).toBeNull();
});

test("elsewhere, and on a Mac whose pressure was not read, memory at the warning tone is the cause", () => {
  const at = (percent: number) => ({ usedBytes: percent, totalBytes: 100 });
  expect(hostVerdict(machine({ memory: at(79) }), null)).toBeNull();
  expect(hostVerdict(machine({ memory: at(80) }), null)).toEqual({
    tone: "warning",
    text: "Memory is 80% full",
    suggestion: "Close apps you do not need",
  });
  expect(hostVerdict(machine({ memory: at(93) }), null)).toMatchObject({
    tone: "danger",
    text: "Memory is 93% full",
  });
});

test("swap: over 1 GiB and over a quarter of its size", () => {
  const swap = (used: number, total: number) => details({ swap: { used, total } });
  expect(hostVerdict(machine(), swap(1 * GIB, 2 * GIB))).toBeNull();
  expect(hostVerdict(machine(), swap(2 * GIB, 16 * GIB))).toBeNull();
  expect(hostVerdict(machine(), swap(3 * GIB, 8 * GIB))).toEqual({
    tone: "warning",
    text: "Swap in use: 3.0 GB",
    suggestion: "Close apps you do not need",
  });
  expect(hostVerdict(machine(), details({ swap: null }))).toBeNull();
});

test("disk: under 10% or under 5 GiB free", () => {
  const disk = (available: number, total: number) => details({ disk: { available, total } });
  expect(hostVerdict(machine(), disk(50 * GIB, 500 * GIB))).toBeNull();
  expect(hostVerdict(machine(), disk(40 * GIB, 500 * GIB))).toEqual({
    tone: "warning",
    text: "Disk almost full: 40 GB free",
    suggestion: "Free up disk space",
  });
  expect(hostVerdict(machine(), disk(4 * GIB, 100 * GIB))).toMatchObject({
    text: "Disk almost full: 4.0 GB free",
  });
  expect(hostVerdict(machine(), disk(0, 0))).toBeNull();
});

test("CPU: over 90", () => {
  expect(hostVerdict(machine({ cpuPercent: 90 }), null)).toBeNull();
  expect(hostVerdict(machine({ cpuPercent: 96 }), null)).toEqual({
    tone: "warning",
    text: "CPU is at 96%",
    suggestion: "See the largest processes under System",
  });
});

test("the first cause wins: memory, then swap, then disk, then CPU", () => {
  const bad = details({
    swap: { used: 4 * GIB, total: 8 * GIB },
    disk: { available: 1 * GIB, total: 100 * GIB },
  });
  const busy = machine({ cpuPercent: 99 });
  expect(hostVerdict({ ...busy, pressure: "warning" }, bad)?.text).toBe("Memory pressure is high");
  expect(hostVerdict(busy, bad)?.text).toBe("Swap in use: 4.0 GB");
  expect(hostVerdict(busy, details({ disk: bad.disk }))?.text).toBe(
    "Disk almost full: 1.0 GB free",
  );
  expect(hostVerdict(busy, details())?.text).toBe("CPU is at 99%");
});

test("idle sessions holding memory are offered for clean-up, their memory summed", () => {
  const agents = [
    agent({ agentId: "1", rssBytes: 2 * GIB }),
    agent({ agentId: "2", rssBytes: 1.5 * GIB }),
    agent({ agentId: "3", rssBytes: 0.6 * GIB }),
    agent({ agentId: "4", status: "running", rssBytes: 9 * GIB }),
    agent({ agentId: "5", status: "closed", rssBytes: 9 * GIB, idleSince: null, forgotten: true }),
  ];
  expect(hostVerdict(machine({ pressure: "warning", agents }), null)?.suggestion).toBe(
    "3 idle sessions hold 4.1 GB: clean up",
  );
  expect(
    hostVerdict(machine({ pressure: "warning", agents: [agents[0]!] }), null)?.suggestion,
  ).toBe("1 idle session holds 2.0 GB: clean up");
});

test("idle sessions with no memory, or on a host that cannot close a runtime, are not offered", () => {
  const empty = [agent({ rssBytes: 0 })];
  expect(hostVerdict(machine({ pressure: "warning", agents: empty }), null)?.suggestion).toBe(
    "Close apps you do not need",
  );
  const held = [agent({ rssBytes: 2 * GIB })];
  expect(
    hostVerdict(machine({ pressure: "warning", agents: held, canCloseRuntime: false }), null)
      ?.suggestion,
  ).toBe("Close apps you do not need");
});

test("the idle-session suggestion belongs to memory and swap, not to a full disk or a busy CPU", () => {
  const held = [agent({ rssBytes: 2 * GIB })];
  const disk = details({ disk: { available: 1 * GIB, total: 100 * GIB } });
  expect(hostVerdict(machine({ agents: held }), disk)?.suggestion).toBe("Free up disk space");
  expect(hostVerdict(machine({ agents: held, cpuPercent: 99 }), null)?.suggestion).toBe(
    "See the largest processes under System",
  );
  const swapped = details({ swap: { used: 4 * GIB, total: 8 * GIB } });
  expect(hostVerdict(machine({ agents: held }), swapped)?.suggestion).toBe(
    "1 idle session holds 2.0 GB: clean up",
  );
});

test("an idle agent whose runtime cannot be closed (no saved session, a request pending) is not counted", () => {
  const agents = [
    agent({ agentId: "1", rssBytes: 2 * GIB }),
    agent({ agentId: "2", rssBytes: 3 * GIB, closable: false }),
    agent({ agentId: "3", rssBytes: 1 * GIB, closable: true }),
  ];
  expect(hostVerdict(machine({ pressure: "warning", agents }), null)?.suggestion).toBe(
    "2 idle sessions hold 3.0 GB: clean up",
  );
  const only = [agent({ rssBytes: 3 * GIB, closable: false })];
  expect(hostVerdict(machine({ pressure: "warning", agents: only }), null)?.suggestion).toBe(
    "Close apps you do not need",
  );
});

test("a Mac whose pressure was not read has no memory verdict, and its swap, disk and CPU still apply", () => {
  const full = { usedBytes: 95 * GIB, totalBytes: 100 * GIB };
  const mac = machine({ perAgent: false, memory: full });
  expect(hostVerdict(mac, null)).toBeNull();
  expect(hostVerdict({ ...mac, cpuPercent: 97 }, null)?.text).toBe("CPU is at 97%");
  expect(hostVerdict(mac, details({ swap: { used: 4 * GIB, total: 8 * GIB } }))?.text).toBe(
    "Swap in use: 4.0 GB",
  );
});
