import { expect, test } from "vitest";
import {
  activityMonitorUsedBytes,
  createMacMachineReader,
  lastAgentId,
  macAgentProcesses,
  macMemory,
  macProcReader,
  parseDf,
  parsePressure,
  parseLsofListeners,
  parsePs,
  parsePsEnvironment,
  parseSysctl,
  parseTopCpu,
  parseVmStat,
  rankProcessGroups,
  readMacHostDetails,
  type Run,
} from "./macos.js";
import {
  AGENT_MOVED,
  NOT_PERMITTED,
  UNVERIFIED_CLOSE,
  cleanUpAgent,
  type CleanupAgent,
  type CleanupPorts,
} from "./cleanup.js";
import { FAKE_LSTART, fakeMacPs, type FakeMac, type FakeMacProcess } from "./fake-proc.js";
import { createMachineReader, readDetails } from "./machine.js";
import type { KnownAgent } from "./reading.js";

const GIB = 1024 ** 3;

const SYSCTL = `17179869184
8
{ 2.35 2.11 1.98 }
total = 2048.00M  used = 1024.50M  free = 1023.50M  (encrypted)
`;

function vmStat(pageSize: number, anonymous: number) {
  return `Mach Virtual Memory Statistics: (page size of ${pageSize} bytes)
Pages free:                               3715.
Pages active:                           200000.
Pages inactive:                         197000.
Pages speculative:                        2500.
Pages throttled:                             0.
Pages wired down:                        96000.
Pages purgeable:                          4000.
"Translation faults":                123456789.
Pages copy-on-write:                   1234567.
Pages zero filled:                    50000000.
Pages reactivated:                      123456.
Pages purged:                           123456.
File-backed pages:                      120000.
Anonymous pages:                  ${String(anonymous).padStart(12)}.
Pages stored in compressor:             300000.
Pages occupied by compressor:           100000.
Decompressions:                         654321.
Compressions:                           987654.
Pageins:                               4567890.
Pageouts:                                 1234.
Swapins:                                     0.
Swapouts:                                    0.
`;
}

const PS = `  PID   RSS COMM
    1  12000 /sbin/launchd
  101   4096 /usr/sbin/cfprefsd
  202 812344 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
  203 301212 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/120/Helpers/Google Chrome Helper (Renderer).app/Contents/MacOS/Google Chrome Helper (Renderer)
  204 200000 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/120/Helpers/Google Chrome Helper (Renderer).app/Contents/MacOS/Google Chrome Helper (Renderer)
  305      0 (sh)
  306      0 /usr/libexec/kernelmanagerd
  400  50000 /opt/homebrew/bin/node
  401  70000 /opt/homebrew/bin/node

`;

const DF = `Filesystem    1024-blocks      Used Available Capacity iused      ifree %iused  Mounted on
/dev/disk3s5    494384795 400000000  80000000    84% 4000000 800000000    1%   /System/Volumes/Data
`;

const TOP = `Processes: 400 total, 3 running
Load Avg: 2.35, 2.11, 1.98
CPU usage: 30.10% user, 20.20% sys, 49.70% idle
SharedLibs: 100M resident

Processes: 400 total, 2 running
Load Avg: 2.35, 2.11, 1.98
CPU usage: 4.76% user, 6.35% sys, 88.88% idle
`;

test("sysctl gives memory, cores, load and swap, and tolerates a decimal comma", () => {
  expect(parseSysctl(SYSCTL)).toEqual({
    memsize: 17179869184,
    cores: 8,
    load: [2.35, 2.11, 1.98],
    swap: { total: 2048 * 1024 ** 2, used: Math.round(1024.5 * 1024 ** 2) },
  });
  const comma = parseSysctl(
    "8589934592\n4\n{ 1,87 1,95 2,01 }\ntotal = 1,50G  used = 0,25G  free = 1,25G  (encrypted)\n",
  );
  expect(comma?.load).toEqual([1.87, 1.95, 2.01]);
  expect(comma?.swap).toEqual({ total: 1.5 * GIB, used: 0.25 * GIB });
});

test("a sysctl without memory or cores is not a reading; an odd load or swap line is only missing", () => {
  expect(parseSysctl("")).toBeNull();
  expect(parseSysctl("sysctl: unknown oid\n")).toBeNull();
  expect(parseSysctl("1024\n2\n")).toEqual({ memsize: 1024, cores: 2, load: [], swap: null });
});

test("vm_stat's page size is read from the first line, on Intel and on Apple Silicon", () => {
  expect(parseVmStat(vmStat(4096, 1000))?.pageSize).toBe(4096);
  expect(parseVmStat(vmStat(16384, 1000))?.pageSize).toBe(16384);
  expect(parseVmStat(vmStat(16384, 1000))?.pages.get("Translation faults")).toBe(123456789);
  expect(parseVmStat("vm_stat: command not found\n")).toBeNull();
});

test("memory used is app memory plus wired plus compressed, as Activity Monitor counts it", () => {
  const intel = parseVmStat(vmStat(4096, 280000));
  const silicon = parseVmStat(vmStat(16384, 280000));
  // (280000 - 4000 purgeable + 96000 wired + 100000 compressed) pages
  expect(activityMonitorUsedBytes(intel!)).toBe(472000 * 4096);
  expect(activityMonitorUsedBytes(silicon!)).toBe(472000 * 16384);
});

test("memory used never goes below zero, never passes the total, and is unread without anonymous pages", () => {
  const vm = parseVmStat(vmStat(16384, 1000));
  expect(activityMonitorUsedBytes(vm!)).toBe((96000 + 100000) * 16384);
  const sysctl = parseSysctl(SYSCTL)!;
  expect(macMemory(sysctl, vm)).toEqual({ usedBytes: 196000 * 16384, totalBytes: 17179869184 });
  expect(macMemory({ ...sysctl, memsize: 1000 }, vm)?.usedBytes).toBe(1000);
  const noAnonymous = parseVmStat(
    "Mach Virtual Memory Statistics: (page size of 4096 bytes)\nPages free: 1.\n",
  );
  expect(activityMonitorUsedBytes(noAnonymous!)).toBeNull();
  expect(macMemory(sysctl, noAnonymous)).toBeNull();
  expect(macMemory(null, vm)).toBeNull();
});

test("top's last CPU sample is the one used, with a decimal comma as well", () => {
  expect(parseTopCpu(TOP)).toBe(11);
  expect(parseTopCpu("CPU usage: 4,76% user, 6,35% sys, 88,88% idle\n")).toBe(11);
  expect(parseTopCpu("CPU usage: 0.00% user, 0.00% sys, 100.00% idle\n")).toBe(0);
  expect(parseTopCpu("nothing\n")).toBeNull();
});

test("ps rows keep a program's path whole, spaces and parentheses included, and skip the rest", () => {
  const rows = parsePs(PS);
  expect(rows.map((row) => row.pid)).toEqual([1, 101, 202, 203, 204, 400, 401]);
  expect(rows[0]).toEqual({ pid: 1, rssBytes: 12000 * 1024, name: "launchd" });
  expect(rows[2]?.name).toBe("Google Chrome");
  expect(rows[3]?.name).toBe("Google Chrome Helper (Renderer)");
  expect(parsePs("")).toEqual([]);
});

test("process groups are ranked by memory, then name, and cut to twelve", () => {
  expect(rankProcessGroups(parsePs(PS)).slice(0, 3)).toEqual([
    { name: "Google Chrome", bytes: 812344 * 1024, count: 1 },
    { name: "Google Chrome Helper (Renderer)", bytes: 501212 * 1024, count: 2 },
    { name: "node", bytes: 120000 * 1024, count: 2 },
  ]);
  const many = Array.from({ length: 20 }, (_, i) => ({ pid: i, rssBytes: 1, name: `p${i}` }));
  expect(rankProcessGroups(many)).toHaveLength(12);
});

test("df gives the home filesystem from its last row, whatever the name holds", () => {
  expect(parseDf(DF)).toEqual({ available: 80000000 * 1024, total: 494384795 * 1024 });
  const spaced = `${DF.split("\n")[0]}\n//user@nas/Home Share  1000  400  600  40%  10  20  33%  /Volumes/Home Share\n`;
  expect(parseDf(spaced)).toEqual({ available: 600 * 1024, total: 1000 * 1024 });
  expect(parseDf("df: /nowhere: No such file or directory\n")).toBeNull();
  expect(parseDf(`${DF.split("\n")[0]}\n`)).toBeNull();
});

const NOW = Date.parse("2026-11-27T10:00:00.000Z");

function fakeRun(outputs: Record<string, string | null>, asked: string[][] = []): Run {
  return async (file, args) => {
    asked.push([file, ...args]);
    return outputs[file] ?? null;
  };
}

const NO_AGENTS = async (): Promise<KnownAgent[]> => [];

test("a Mac whose ps shows no environment has memory and CPU and no agent, says so, and offers no clean-up", async () => {
  const asked: string[][] = [];
  const reader = createMacMachineReader({
    now: () => NOW,
    liveAgents: NO_AGENTS,
    daemonPid: 100,
    run: fakeRun({ sysctl: SYSCTL, vm_stat: vmStat(16384, 280000), top: TOP, ps: PS }, asked),
  });
  expect(await reader.read()).toEqual({
    readAt: "2026-11-27T10:00:00.000Z",
    memory: { usedBytes: 472000 * 16384, totalBytes: 17179869184 },
    cpuPercent: 11,
    agents: [],
    canCloseRuntime: false,
    macCleanup: false,
    perAgent: false,
  });
  expect(asked.map((command) => command[0]).toSorted()).toEqual([
    "lsof",
    "ps",
    "sysctl",
    "sysctl",
    "top",
    "vm_stat",
  ]);
});

test("a command that fails leaves its figure unread, not zero", async () => {
  const reader = createMacMachineReader({
    now: () => NOW,
    liveAgents: NO_AGENTS,
    daemonPid: 100,
    run: fakeRun({}),
  });
  const machine = await reader.read();
  expect(machine.memory).toBeNull();
  expect(machine.cpuPercent).toBeNull();
});

test("the machine reader picks the Mac's source on darwin, and neither on another platform", async () => {
  const ports = {
    procRoot: "/nonexistent",
    cgroupRoot: "/nonexistent",
    now: () => NOW,
    liveAgents: NO_AGENTS,
    agent: async () => null,
    run: fakeRun({ sysctl: SYSCTL, vm_stat: vmStat(4096, 280000), top: TOP }),
  };
  const mac = await createMachineReader({ ...ports, platform: "darwin" }).read();
  expect(mac?.perAgent).toBe(false);
  expect(mac?.memory?.usedBytes).toBe(472000 * 4096);
  expect(await createMachineReader({ ...ports, platform: "win32" }).read()).toBeNull();
});

test("a Mac's details have load, swap, disk, the largest groups and the history", async () => {
  const history = [{ at: Date.now() - 60_000, ram: 40, cpu: 10 }];
  const details = await readMacHostDetails(
    fakeRun({ sysctl: SYSCTL, ps: PS, df: DF, du: "2048\t/x\n" }),
    "/Users/me",
    history,
  );
  expect(details.cores).toBe(8);
  expect(details.load).toEqual([2.35, 2.11, 1.98]);
  expect(details.swap?.total).toBe(2048 * 1024 ** 2);
  expect(details.disk).toEqual({ available: 80000000 * 1024, total: 494384795 * 1024 });
  expect(details.apps[0]?.name).toBe("Google Chrome");
  expect(details.caches).toEqual([
    { name: "npm download cache", bytes: 2048 * 1024 },
    { name: "pip download cache", bytes: 2048 * 1024 },
  ]);
  expect(details.history).toEqual(history);
});

test("a command that fails leaves its details unread; load and cores come from node instead", async () => {
  const details = await readMacHostDetails(fakeRun({}), "/Users/me", []);
  expect(details.swap).toBeNull();
  expect(details.disk).toBeNull();
  expect(details.apps).toEqual([]);
  expect(details.caches).toEqual([]);
  expect(details.cores).toBeGreaterThan(0);
  expect(details.load).toHaveLength(3);
});

test("the details come from the Mac's commands on darwin only", async () => {
  const run = fakeRun({ sysctl: SYSCTL, ps: PS, df: DF });
  const darwin = await readDetails(
    { platform: "darwin", procRoot: "/nonexistent", run },
    "/Users/me",
    [],
  );
  expect(darwin.apps[0]?.name).toBe("Google Chrome");
});

// `ps -axEww -o pid=,ppid=,rss=,command=`: arguments, then the environment, on one line.
const ENV = "HOME=/Users/me USER=me PATH=/usr/bin:/bin SHELL=/bin/zsh";
const OLD_ID = "0b1c-agent_old";
const ID_A = "a1b2c3d4-0000-4000-8000-000000000001";
const ID_B = "b1b2c3d4-0000-4000-8000-000000000002";
const ID_GONE = "c1b2c3d4-0000-4000-8000-000000000003";

const PS_E = `  PID  PPID   RSS COMMAND
    1     0  9000 /sbin/launchd
  100     1 80000 /usr/local/bin/node /opt/paseo/daemon.js ${ENV}
  200   100 50000 /usr/local/bin/claude --model x PASEO_AGENT_ID=${ID_A} ${ENV} PASEO_AGENT_ID=${ID_A}
  201   200 30000 /bin/zsh -c node my app.js --flag=a=b PASEO_AGENT_ID=${ID_A} ${ENV}
  202   201 20000 node /Users/me/my project/server.js --title=x PASEO_AGENT_ID=${ID_A} ${ENV}
  300   100 40000 /usr/local/bin/claude PASEO_AGENT_ID=${ID_B} ${ENV}
  301     1 10000 node /tmp/orphan.js ${ENV} PASEO_AGENT_ID=${ID_B}
  400   500  1000 grep PASEO_AGENT_ID=${ID_A} ${ENV}
  500     1  5000 /bin/zsh ${ENV}
  600   200  2000 sh -c echo PASEO_AGENT_ID=fake ${ENV} PASEO_AGENT_ID=${ID_A}
  610   200  3000 node tool.js PASEO_AGENT_ID=${ID_B} ${ENV}
  620   200     0 (defunct-child)
  700     1 60000 /Applications/Other User App.app/Contents/MacOS/App
  710   700  7000 node x PASEO_AGENT_ID=${ID_GONE} ${ENV}
`;

test("the rows of ps -E keep pid, parent and resident memory, and skip the header", () => {
  const rows = parsePsEnvironment(PS_E);
  expect(rows).toHaveLength(14);
  expect(rows[1]).toMatchObject({ pid: 100, ppid: 1, rssBytes: 80000 * 1024 });
  expect(rows.find((row) => row.pid === 620)).toMatchObject({ rssBytes: 0 });
  expect(parsePsEnvironment("garbage\n\n  12  1  5\n")).toEqual([
    { pid: 12, ppid: 1, rssBytes: 5 * 1024, command: "" },
  ]);
});

test("the agent id is the last PASEO_AGENT_ID token, and only one of an id's shape", () => {
  expect(lastAgentId(`node a=b PASEO_AGENT_ID=${ID_A} ${ENV}`)).toBe(ID_A);
  expect(lastAgentId(`node PASEO_AGENT_ID=fake ${ENV} PASEO_AGENT_ID=${ID_B}`)).toBe(ID_B);
  expect(lastAgentId(`node ${ENV} PASEO_AGENT_ID=fake`)).toBe("fake");
  expect(lastAgentId(`node ${ENV}`)).toBeNull();
  expect(lastAgentId(`node XPASEO_AGENT_ID=${ID_A}`)).toBeNull();
  expect(lastAgentId(`node --x=PASEO_AGENT_ID=${ID_A}`)).toBeNull();
  expect(lastAgentId("node PASEO_AGENT_ID=")).toBeNull();
  expect(lastAgentId("node PASEO_AGENT_ID=../../etc")).toBeNull();
  expect(lastAgentId(`node PASEO_AGENT_ID=${"a".repeat(81)}`)).toBeNull();
});

test("a process counts for an agent it descends from, and an argument that names an id counts for nothing", () => {
  const { processes, environmentSeen } = macAgentProcesses(
    parsePsEnvironment(PS_E),
    new Set([ID_A, ID_B]),
    100,
  );
  expect(environmentSeen).toBe(true);
  const byAgent = (id: string) => processes.filter((p) => p.agentId === id).map((p) => p.pid);
  // 200 is started by the daemon; 201 and 202 descend through it; 600's env token is the last.
  expect(byAgent(ID_A)).toEqual([200, 201, 202, 600]);
  // 300 is started by the daemon, 301 was left with launchd; 610 carries B under A's process.
  expect(byAgent(ID_B)).toEqual([300, 301]);
  // The grep names A under a shell, an agent the daemon does not know is ignored, a zombie has none.
  expect(processes.map((p) => p.pid)).not.toContain(400);
  expect(processes.map((p) => p.pid)).not.toContain(710);
  expect(processes.map((p) => p.pid)).not.toContain(620);
  expect(processes.find((p) => p.pid === 202)?.rssBytes).toBe(20000 * 1024);
});

test("the daemon and the processes above it are never an agent's, whatever their environment says", () => {
  const rows = parsePsEnvironment(
    `    1     0  9000 /sbin/launchd
   50     1  9000 /bin/zsh ${ENV} PASEO_AGENT_ID=${ID_A}
  100    50 80000 node daemon.js ${ENV} PASEO_AGENT_ID=${ID_A}
  200   100 50000 claude ${ENV} PASEO_AGENT_ID=${ID_A}
  210    50  1000 node sibling.js ${ENV} PASEO_AGENT_ID=${ID_A}
`,
  );
  expect(
    macAgentProcesses(rows, new Set([ID_A]), 100).processes.map((process) => process.pid),
  ).toEqual([200]);
});

test("a loop in the parent chain and an old-style id are handled without hanging", () => {
  const rows = parsePsEnvironment(
    `  10  11 1000 node ${ENV} PASEO_AGENT_ID=${OLD_ID}
  11  10 1000 node ${ENV} PASEO_AGENT_ID=${OLD_ID}
  12   1 1000 node ${ENV} PASEO_AGENT_ID=${OLD_ID}
`,
  );
  expect(macAgentProcesses(rows, new Set([OLD_ID]), 999).processes.map((p) => p.pid)).toEqual([12]);
});

test("a very long line is read whole, and the environment is not kept in the result", () => {
  const long = `node ${"--flag=a=b ".repeat(20000)} PASEO_AGENT_ID=fake ${ENV} PASEO_AGENT_ID=${ID_A}`;
  const rows = parsePsEnvironment(`  200  100  4000 ${long}\n`);
  const { processes } = macAgentProcesses(rows, new Set([ID_A]), 100);
  expect(processes).toHaveLength(1);
  expect(JSON.stringify(processes)).not.toContain("--flag");
  expect(JSON.stringify(processes)).not.toContain("/Users/me");
});

test("ps that shows no environment is not taken for a breakdown", () => {
  const rows = parsePsEnvironment(PS);
  expect(macAgentProcesses(rows, new Set([ID_A]), 100)).toEqual({
    environmentSeen: false,
    processes: [],
  });
});

const LSOF = `p200
f12
n*:3000
f13
n127.0.0.1:8080
p202
n[::1]:5173
n*:3000
p999
nlocalhost:http
`;

test("lsof gives each process's listening ports", () => {
  expect(parseLsofListeners(LSOF)).toEqual(
    new Map([
      [200, [3000, 8080]],
      [202, [5173, 3000]],
    ]),
  );
  expect(parseLsofListeners("")).toEqual(new Map());
});

const AGENT_A: KnownAgent = { id: ID_A, title: "Build", status: "idle", updatedAt: null };
const AGENT_B: KnownAgent = { id: ID_B, title: null, status: "running", updatedAt: null };

test("a Mac reads memory, process counts and ports by agent, and, with no Paseo given to close a runtime, offers none", async () => {
  const reader = createMacMachineReader({
    now: () => NOW,
    liveAgents: async () => [AGENT_A, AGENT_B],
    daemonPid: 100,
    run: fakeRun({
      sysctl: SYSCTL,
      vm_stat: vmStat(16384, 280000),
      top: TOP,
      ps: PS_E,
      lsof: LSOF,
    }),
  });
  const machine = await reader.read();
  expect(machine.perAgent).toBe(true);
  expect(machine.canCloseRuntime).toBe(false);
  expect(machine.agents.map((agent) => agent.agentId)).toEqual([ID_A, ID_B]);
  expect(machine.agents[0]).toMatchObject({
    rssBytes: (50000 + 30000 + 20000 + 2000) * 1024,
    processCount: 4,
    ports: [3000, 5173, 8080],
  });
  expect(machine.agents[1]).toMatchObject({ processCount: 2, ports: [] });
});

test("a Mac whose lsof fails still reads memory by agent, with no ports", async () => {
  const reader = createMacMachineReader({
    now: () => NOW,
    liveAgents: async () => [AGENT_A],
    daemonPid: 100,
    run: fakeRun({ sysctl: SYSCTL, vm_stat: vmStat(16384, 1), top: TOP, ps: PS_E }),
  });
  const machine = await reader.read();
  expect(machine.perAgent).toBe(true);
  expect(machine.agents[0]?.ports).toEqual([]);
});

test("a Mac whose ps fails keeps the card without a breakdown", async () => {
  const reader = createMacMachineReader({
    now: () => NOW,
    liveAgents: async () => [AGENT_A],
    daemonPid: 100,
    run: fakeRun({ sysctl: SYSCTL, vm_stat: vmStat(16384, 1), top: TOP }),
  });
  expect(await reader.read()).toMatchObject({ perAgent: false, agents: [] });
});

test("parsePressure reads the level sysctl prints: 1 normal, 2 warning, 4 critical", () => {
  // Recorded from `sysctl -n kern.memorystatus_vm_pressure_level`: a number and a newline.
  expect(parsePressure("1\n")).toBe("normal");
  expect(parsePressure("2\n")).toBe("warning");
  expect(parsePressure("4\n")).toBe("critical");
  expect(parsePressure(" 4 ")).toBe("critical");
});

test("parsePressure leaves a level it does not know, or no number, absent", () => {
  for (const text of [
    "",
    "\n",
    "3\n",
    "0\n",
    "critical\n",
    "sysctl: unknown oid\n",
    "1 2\n",
    "2x",
  ]) {
    expect(parsePressure(text), JSON.stringify(text)).toBeUndefined();
  }
});

function pressureRun(level: string | null, asked: string[][] = []): Run {
  const rest = fakeRun({ sysctl: SYSCTL, vm_stat: vmStat(16384, 280000), top: TOP, ps: PS });
  return async (file, args, ...more) => {
    if (file === "sysctl" && args.includes("kern.memorystatus_vm_pressure_level")) {
      asked.push([file, ...args]);
      return level;
    }
    return rest(file, args, ...more);
  };
}

test("a Mac's reading carries the memory pressure sysctl names, read with a fixed command", async () => {
  const asked: string[][] = [];
  const reader = createMacMachineReader({
    now: () => NOW,
    liveAgents: NO_AGENTS,
    daemonPid: 100,
    run: pressureRun("2\n", asked),
  });
  expect((await reader.read()).pressure).toBe("warning");
  expect(asked).toEqual([["sysctl", "-n", "kern.memorystatus_vm_pressure_level"]]);
});

test("a pressure read that fails or is garbage leaves it absent and the rest of the reading intact", async () => {
  for (const level of [
    null,
    "sysctl: unknown oid 'kern.memorystatus_vm_pressure_level'\n",
    "9\n",
  ]) {
    const reader = createMacMachineReader({
      now: () => NOW,
      liveAgents: NO_AGENTS,
      daemonPid: 100,
      run: pressureRun(level),
    });
    const machine = await reader.read();
    expect("pressure" in machine).toBe(false);
    expect(machine.memory).toEqual({ usedBytes: 472000 * 16384, totalBytes: 17179869184 });
    expect(machine.cpuPercent).toBe(11);
  }
});

// A Mac as the office runs on it: launchd (1), the daemon's supervisor (20) and worker (30), and the
// plugin (100), its own process and a child of the worker. The providers are children of the worker,
// not of the plugin: agent A's runtime (200) and agent B's, at work (300). What a closed agent left
// is an orphan under launchd with its id in its environment (400, with a child 401).
const SECRET = "SECRET_TOKEN=hunter2";
const MAC_ENV = `${ENV} ${SECRET}`;
const D_ID = "d1b2c3d4-0000-4000-8000-000000000004";
const PLUGIN = 100;
// The press: after every fixture process started.
const PRESS_AT = Date.UTC(2026, 10, 27, 12, 0, 0);

function macWorld(): FakeMacProcess[] {
  return [
    { pid: 1, ppid: 0, args: "/sbin/launchd" },
    { pid: 20, ppid: 1, args: "node /opt/paseo/supervisor.js", env: MAC_ENV },
    { pid: 30, ppid: 20, args: "node /opt/paseo/worker.js", env: MAC_ENV },
    { pid: PLUGIN, ppid: 30, args: "node /plugins/office/server.js", env: MAC_ENV },
    { pid: 200, ppid: 30, args: "claude --model x", env: `${MAC_ENV} PASEO_AGENT_ID=${ID_A}` },
    { pid: 300, ppid: 30, args: "claude", env: `${MAC_ENV} PASEO_AGENT_ID=${ID_B}` },
    { pid: 400, ppid: 1, args: "node /tmp/a.js", env: `${MAC_ENV} PASEO_AGENT_ID=${ID_GONE}` },
    {
      pid: 401,
      ppid: 400,
      args: `node "my app.js" --x='a b' --y=PASEO_AGENT_ID=z`,
      env: `${MAC_ENV} PASEO_AGENT_ID=${ID_GONE}`,
    },
  ];
}

interface MacHarness {
  mac: FakeMac;
  ports: CleanupPorts;
  stopped: number[];
  closed: string[];
}

function macHarness(
  agents: Record<string, CleanupAgent>,
  patch: Partial<CleanupPorts> = {},
  processes: FakeMacProcess[] = macWorld(),
): MacHarness {
  const mac: FakeMac = { processes, asked: [] };
  const stopped: number[] = [];
  const closed: string[] = [];
  const ports: CleanupPorts = {
    proc: macProcReader(fakeMacPs(mac), PLUGIN),
    selfPid: PLUGIN,
    now: () => PRESS_AT,
    agent: async (id) => agents[id] ?? null,
    closeRuntime: async (id) => void closed.push(id),
    stop: (pid) => void stopped.push(pid),
    sleep: async () => {},
    ...patch,
  };
  return { mac, ports, stopped, closed };
}

const CLOSED: CleanupAgent = { status: "closed", resumable: true, pending: false };
const IDLE: CleanupAgent = { status: "idle", resumable: true, pending: false };

function clone(agent: CleanupAgent): CleanupAgent {
  return { ...agent };
}

test("a Mac clean-up never signals the daemon's chain, an agent at work, an unknown id, or a pid whose start time changed", async () => {
  // The supervisor above the plugin carries agent D's id: D's processes cannot be told from the
  // daemon's children.
  const own = macWorld();
  own[1] = {
    pid: 20,
    ppid: 1,
    args: "node supervisor.js",
    env: `${MAC_ENV} PASEO_AGENT_ID=${D_ID}`,
  };
  own.push({ pid: 500, ppid: 30, args: "node x.js", env: `${MAC_ENV} PASEO_AGENT_ID=${D_ID}` });
  const chain = macHarness({ [D_ID]: clone(CLOSED) }, {}, own);
  expect((await cleanUpAgent(chain.ports, D_ID)).ok).toBe(false);
  expect(chain.stopped).toEqual([]);

  const busy = macHarness({ [ID_B]: { status: "running", resumable: true, pending: false } });
  expect((await cleanUpAgent(busy.ports, ID_B)).ok).toBe(false);
  expect((await cleanUpAgent(busy.ports, "no-such-agent")).error).toBe(
    "This host does not know the agent",
  );
  expect(busy.stopped).toEqual([]);
  expect(busy.closed).toEqual([]);

  // 400 ends while 401's pid goes to a process that started later: only 400 is asked.
  const reused = macHarness({ [ID_GONE]: clone(CLOSED) });
  reused.ports.stop = (pid) => {
    reused.stopped.push(pid);
    const row = reused.mac.processes.find((candidate) => candidate.pid === 401);
    if (row !== undefined) row.lstart = "Fri Nov 27 09:59:59 2026";
  };
  expect((await cleanUpAgent(reused.ports, ID_GONE)).ok).toBe(true);
  expect(reused.stopped).toEqual([400]);
});

test("a closed agent's leftovers are asked to end on a Mac: orphans under launchd, never the daemon's or another agent's", async () => {
  const { ports, stopped, closed, mac } = macHarness({ [ID_GONE]: clone(CLOSED) });
  expect(await cleanUpAgent(ports, ID_GONE)).toEqual({ agentId: ID_GONE, ok: true, error: null });
  expect(stopped).toEqual([400, 401]);
  expect(closed).toEqual([]);
  expect(mac.asked.every((command) => command[0] === "ps")).toBe(true);
});

test("a Mac's identity is read first, then the agent, then the signal follows at once", async () => {
  const { ports, mac } = macHarness({ [ID_GONE]: clone(CLOSED) });
  const events: string[] = [];
  const run = fakeMacPs(mac);
  ports.proc = macProcReader(async (file, args, ...more) => {
    if (args[0] === "-Eww") events.push(`read ${args[4]}`);
    return run(file, args, ...more);
  }, PLUGIN);
  const agent = ports.agent;
  ports.agent = async (id) => {
    events.push("agent");
    return agent(id);
  };
  ports.stop = (pid) => void events.push(`stop ${pid}`);
  await cleanUpAgent(ports, ID_GONE);
  expect(events).toEqual([
    "agent",
    "read 400",
    "read 401",
    "read 400",
    "agent",
    "stop 400",
    "read 401",
    "agent",
    "stop 401",
  ]);
});

test("the ps calls that read a start time run in UTC, and no other call changes the environment", async () => {
  const seen: { args: string[]; env: unknown }[] = [];
  const mac: FakeMac = { processes: macWorld(), asked: [] };
  const run = fakeMacPs(mac);
  const spy: Run = async (file, args, timeout, buffer, env) => {
    seen.push({ args: [...args], env });
    return run(file, args, timeout, buffer);
  };
  await macProcReader(spy, PLUGIN).agentProcesses(ID_GONE);
  const reads = seen.filter((call) => call.args[0] === "-Eww");
  expect(reads.length).toBeGreaterThan(0);
  for (const call of reads) expect(call.env).toEqual({ TZ: "UTC0" });
  for (const call of seen.filter((other) => other.args[0] !== "-Eww")) {
    expect(call.env).toBeUndefined();
  }
});

test("an idle agent on a Mac whose Paseo cannot close a runtime is refused and nothing is signalled", async () => {
  const { ports, stopped } = macHarness(
    { [ID_A]: clone(IDLE) },
    {
      closeRuntime: async () => {
        throw new Error("This host cannot close an agent's runtime");
      },
    },
  );
  expect(await cleanUpAgent(ports, ID_A)).toEqual({
    agentId: ID_A,
    ok: false,
    error: "This host cannot close an agent's runtime",
  });
  expect(stopped).toEqual([]);
});

test("an idle agent's provider is a child of the worker, so the close is all that happens, and the result is ok with a note that the exit was not seen", async () => {
  const { ports, stopped, closed } = macHarness({ [ID_A]: clone(IDLE) });
  expect(await cleanUpAgent(ports, ID_A)).toEqual({
    agentId: ID_A,
    ok: true,
    error: null,
    note: UNVERIFIED_CLOSE,
  });
  expect(closed).toEqual([ID_A]);
  // Nothing of the provider (200) is signalled: it is not counted as the plugin's to see.
  expect(stopped).toEqual([]);
});

test("an idle agent's runtime close that leaves an orphan has the orphan asked to end", async () => {
  const world = macWorld();
  world.push({ pid: 210, ppid: 1, args: "node dev.js", env: `${MAC_ENV} PASEO_AGENT_ID=${ID_A}` });
  const { ports, stopped, closed } = macHarness({ [ID_A]: clone(IDLE) }, {}, world);
  // The same honest outcome with an orphan in sight: the provider's exit is no better seen.
  expect(await cleanUpAgent(ports, ID_A)).toEqual({
    agentId: ID_A,
    ok: true,
    error: null,
    note: UNVERIFIED_CLOSE,
  });
  expect(closed).toEqual([ID_A]);
  expect(stopped).toEqual([210]);
});

test("a pid whose start time is the same but whose command changed is not signalled", async () => {
  const { ports, stopped, mac } = macHarness({ [ID_GONE]: clone(CLOSED) });
  ports.stop = (pid) => {
    stopped.push(pid);
    const row = mac.processes.find((candidate) => candidate.pid === 401);
    if (row !== undefined) {
      row.args = "postgres -D /data";
    }
  };
  expect((await cleanUpAgent(ports, ID_GONE)).ok).toBe(true);
  expect(stopped).toEqual([400]);
});

test("a ps that fails after the listing means no signal for the pids it could not read", async () => {
  const { ports, stopped, mac } = macHarness({ [ID_GONE]: clone(CLOSED) });
  mac.failWhen = (args) => args[0] === "-Eww";
  expect((await cleanUpAgent(ports, ID_GONE)).ok).toBe(true);
  expect(stopped).toEqual([]);
  // Only 401's read fails: 400 is still asked to end.
  const half = macHarness({ [ID_GONE]: clone(CLOSED) });
  half.mac.failWhen = (args) => args[4] === "401";
  expect((await cleanUpAgent(half.ports, ID_GONE)).ok).toBe(true);
  expect(half.stopped).toEqual([400]);
});

test("a listing that fails, is empty, or lacks the plugin refuses the whole clean-up, without the environment in the error", async () => {
  const failing = macHarness({ [ID_GONE]: clone(CLOSED) });
  failing.mac.failWhen = (args) => args[0] === "-axEww";
  const empty = macHarness({ [ID_GONE]: clone(CLOSED) }, {}, []);
  const noPlugin = macHarness(
    { [ID_GONE]: clone(CLOSED) },
    {},
    macWorld().filter((p) => p.pid !== PLUGIN),
  );
  const orphaned = macHarness(
    { [ID_GONE]: clone(CLOSED) },
    {},
    macWorld().filter((p) => p.pid !== 20),
  );
  for (const harness of [failing, empty, noPlugin, orphaned]) {
    const result = await cleanUpAgent(harness.ports, ID_GONE);
    expect(result.ok).toBe(false);
    expect(result.error).not.toBeNull();
    expect(result.error).not.toContain("hunter2");
    expect(harness.stopped).toEqual([]);
  }
});

test("a ps that shows no environment, even for the plugin itself, refuses clean-up with its own reason", async () => {
  const bare = macWorld();
  for (const row of bare) delete row.env;
  const { ports, stopped } = macHarness({ [ID_GONE]: clone(CLOSED) }, {}, bare);
  const result = await cleanUpAgent(ports, ID_GONE);
  expect(result.ok).toBe(false);
  expect(result.error).toContain("environment");
  expect(stopped).toEqual([]);
});

test("a process that ends before the signal does not fail a Mac clean-up; one that may not be signalled does", async () => {
  const gone = macHarness({ [ID_GONE]: clone(CLOSED) });
  gone.ports.stop = (pid) => {
    gone.stopped.push(pid);
    throw Object.assign(new Error("kill ESRCH"), { code: "ESRCH" });
  };
  expect((await cleanUpAgent(gone.ports, ID_GONE)).ok).toBe(true);
  expect(gone.stopped).toEqual([400, 401]);
  const denied = macHarness({ [ID_GONE]: clone(CLOSED) });
  denied.ports.stop = (pid) => {
    denied.stopped.push(pid);
    throw Object.assign(new Error("kill EPERM"), { code: "EPERM" });
  };
  expect(await cleanUpAgent(denied.ports, ID_GONE)).toEqual({
    agentId: ID_GONE,
    ok: false,
    error: NOT_PERMITTED,
  });
  expect(denied.stopped).toEqual([400, 401]);
});

const HEX = /^[0-9a-f]{64}$/;

test("an identity is a hash of the start time and the command, never the text, and unreadable ones are none", async () => {
  const reader = macProcReader(fakeMacPs({ processes: macWorld(), asked: [] }), PLUGIN);
  const identity = await reader.startOf(400);
  expect(identity).toMatch(HEX);
  expect(identity).toBe(await reader.startOf(400));
  expect(await reader.startOf(401)).not.toBe(identity);
  expect(await reader.startOf(4242)).toBeNull();
  for (const pid of [0, 1.5, -1, Number.NaN, 2 ** 60]) expect(await reader.startOf(pid)).toBeNull();
  for (const output of ["", "garbage\n", `${FAKE_LSTART}\n`, "not a time node x\n"]) {
    const odd = macProcReader(async () => output, PLUGIN);
    expect(await odd.startOf(400), JSON.stringify(output)).toBeNull();
  }
});

test("the listed processes hold a hash, and no environment text, for their identity", async () => {
  const { ports } = macHarness({});
  const found = await ports.proc.agentProcesses(ID_GONE);
  expect(found.map((process) => process.pid)).toEqual([400, 401]);
  expect(found[0]?.startTime).toMatch(HEX);
  expect(JSON.stringify(found)).not.toContain("hunter2");
  expect(JSON.stringify(found)).not.toContain("/Users/me");
  expect(await ports.proc.ancestors(PLUGIN)).toEqual(new Set([PLUGIN, 30, 20, 1]));
  expect(await ports.proc.chainAgentIds(PLUGIN)).toEqual(new Set());
});

async function leftoversOf(world: FakeMacProcess[], id: string): Promise<number[]> {
  const proc = macProcReader(fakeMacPs({ processes: world, asked: [] }), PLUGIN);
  return (await proc.agentProcesses(id)).map((process) => process.pid);
}

test("an orphan that names the id only in its arguments is never the agent's, whatever it is", async () => {
  // `( grep PASEO_AGENT_ID=<id> app.log & )`, nohup, screen -dm and a tmux server are reparented to
  // launchd, and their environment carries no id: only their arguments do.
  const world = macWorld();
  world.push(
    { pid: 450, ppid: 1, args: `grep PASEO_AGENT_ID=${ID_GONE} app.log`, env: MAC_ENV },
    { pid: 451, ppid: 1, args: `nohup sh -c 'echo PASEO_AGENT_ID=${ID_GONE}'`, env: MAC_ENV },
    { pid: 452, ppid: 1, args: `tmux new -d 'x PASEO_AGENT_ID=${ID_GONE}'`, env: MAC_ENV },
    { pid: 453, ppid: 1, args: `screen -dm PASEO_AGENT_ID=${ID_GONE}` },
  );
  expect(await leftoversOf(world, ID_GONE)).toEqual([400, 401]);
  const { ports, stopped } = macHarness({ [ID_GONE]: clone(CLOSED) }, {}, world);
  expect((await cleanUpAgent(ports, ID_GONE)).ok).toBe(true);
  expect(stopped).toEqual([400, 401]);
});

test("an environment that names two different agents belongs to neither, and an empty id is no id", async () => {
  const world = macWorld();
  world.push(
    // A value that holds another id's token, ahead of the process's own.
    {
      pid: 460,
      ppid: 1,
      args: "node a.js",
      env: `${ENV} NOTE=x PASEO_AGENT_ID=${ID_B} OTHER=1 PASEO_AGENT_ID=${ID_GONE}`,
    },
    { pid: 461, ppid: 1, args: "node b.js", env: `${ENV} PASEO_AGENT_ID= HOME=/x` },
    { pid: 462, ppid: 1, args: "node c.js", env: `${ENV} PASEO_AGENT_ID=` },
  );
  expect(await leftoversOf(world, ID_GONE)).toEqual([400, 401]);
  expect(await leftoversOf(world, ID_B)).toEqual([]);
});

test("a repeated token for the same agent is still that agent's", async () => {
  const world = macWorld();
  world.push({
    pid: 470,
    ppid: 1,
    args: `node d.js PASEO_AGENT_ID=${ID_GONE}`,
    env: `${ENV} PASEO_AGENT_ID=${ID_GONE} X=1 PASEO_AGENT_ID=${ID_GONE}`,
  });
  expect(await leftoversOf(world, ID_GONE)).toEqual([400, 401, 470]);
});

test("a newline in an environment forges a row that names no real process, and the real one is dropped", async () => {
  const world = macWorld();
  world.push({
    pid: 480,
    ppid: 1,
    args: "node e.js",
    env: `${ENV} NOTE=x\n999 1 5000 node f.js PASEO_AGENT_ID=${ID_GONE}\n481 1 5000 node g.js ${ENV} PASEO_AGENT_ID=${ID_GONE}`,
  });
  world.push({ pid: 481, ppid: 1, args: "node g.js", env: `${ENV} X=1` });
  expect(await leftoversOf(world, ID_GONE)).toEqual([400, 401]);
});

test("a process whose arguments read differs from its listing line belongs to nobody", async () => {
  const mac: FakeMac = { processes: macWorld(), asked: [] };
  const run = fakeMacPs(mac);
  const lying: Run = async (file, args, ...more) =>
    args[0] === "-ww" && args[4] === "401" ? "something else entirely\n" : run(file, args, ...more);
  expect((await macProcReader(lying, PLUGIN).agentProcesses(ID_GONE)).map((p) => p.pid)).toEqual([
    400,
  ]);
  const failing: Run = async (file, args, ...more) =>
    args[0] === "-ww" ? null : run(file, args, ...more);
  // With no arguments read at all not even the plugin's own environment is proved.
  await expect(macProcReader(failing, PLUGIN).agentProcesses(ID_GONE)).rejects.toThrow(
    /environments/,
  );
});

test("a Mac agent resumed between the press and the signal has nothing signalled", async () => {
  const state = clone(CLOSED);
  const { ports, stopped } = macHarness({ [ID_GONE]: state });
  const stop = ports.stop;
  ports.stop = (pid) => {
    stop(pid);
    state.status = "running";
  };
  expect(await cleanUpAgent(ports, ID_GONE)).toEqual({
    agentId: ID_GONE,
    ok: false,
    error: AGENT_MOVED,
  });
  expect(stopped).toEqual([400]);
});

test("a Mac process that started in or after the press second is not signalled; the single-digit day is read", async () => {
  const world = macWorld();
  // "Mon Dec  7 10:15:02 2026": the day is padded with a space.
  const press = Date.UTC(2026, 11, 7, 10, 15, 0);
  world[6] = { ...world[6]!, lstart: "Mon Dec  7 10:15:02 2026" };
  world[7] = { ...world[7]!, lstart: "Mon Dec  7 09:59:59 2026" };
  world.push({
    pid: 490,
    ppid: 1,
    args: "node late.js",
    env: `${MAC_ENV} PASEO_AGENT_ID=${ID_GONE}`,
    lstart: "Mon Dec  7 10:15:00 2026",
  });
  // Both clocks are truncated: a second before the press second is refused, two before is safe.
  world.push({
    pid: 491,
    ppid: 1,
    args: "node near.js",
    env: `${MAC_ENV} PASEO_AGENT_ID=${ID_GONE}`,
    lstart: "Mon Dec  7 10:14:59 2026",
  });
  world.push({
    pid: 492,
    ppid: 1,
    args: "node old.js",
    env: `${MAC_ENV} PASEO_AGENT_ID=${ID_GONE}`,
    lstart: "Mon Dec  7 10:14:58 2026",
  });
  const { ports, stopped } = macHarness({ [ID_GONE]: clone(CLOSED) }, { now: () => press }, world);
  expect((await cleanUpAgent(ports, ID_GONE)).ok).toBe(true);
  expect(stopped).toEqual([401, 492]);
});

test("a start time that does not parse, or is not a date, is never signalled", async () => {
  for (const lstart of [
    "Fri Nov 27 09:00 2026",
    "Fri Feb 30 09:00:00 2026",
    "garbage text here ok",
    "Fri Foo 27 09:00:00 2026",
  ]) {
    const world = macWorld();
    for (const row of world) row.lstart = lstart;
    const { ports, stopped } = macHarness({ [ID_GONE]: clone(CLOSED) }, {}, world);
    await cleanUpAgent(ports, ID_GONE);
    expect(stopped, lstart).toEqual([]);
  }
});

test("the Mac reader reports the Paseo it runs under as able to close a runtime", async () => {
  const base = {
    now: () => NOW,
    liveAgents: async () => [AGENT_A],
    daemonPid: 100,
    run: fakeRun({ sysctl: SYSCTL, vm_stat: vmStat(16384, 1), top: TOP, ps: PS_E }),
  };
  expect((await createMacMachineReader(base).read()).canCloseRuntime).toBe(false);
  const able = createMacMachineReader({ ...base, canCloseRuntime: () => true });
  expect((await able.read()).canCloseRuntime).toBe(true);
});

test("a Mac lists a closed agent's leftovers as the Linux reading does, and asks an unknown id once", async () => {
  const asked: string[] = [];
  const reader = createMacMachineReader({
    now: () => NOW,
    liveAgents: async () => [AGENT_A],
    daemonPid: 100,
    agent: async (id) => {
      asked.push(id);
      return id === ID_GONE ? { id, title: null, status: "closed", updatedAt: null } : null;
    },
    run: fakeRun({
      sysctl: SYSCTL,
      vm_stat: vmStat(16384, 1),
      top: TOP,
      ps: `${PS_E}  720     1  4000 node left.js ${ENV} PASEO_AGENT_ID=${ID_GONE}\n`,
      lsof: LSOF,
    }),
  });
  const first = await reader.read();
  expect(first.agents.map((agent) => agent.agentId)).toContain(ID_GONE);
  await reader.read();
  // B is not live here and unknown, GONE is closed: each asked once per reading at most, strangers once.
  expect(asked.filter((id) => id === ID_B)).toHaveLength(1);
});
