/**
 * @vitest-environment jsdom
 */
// The Host card, mounted: what it offers depends on whether the host can close an agent's
// runtime. Without that, an idle agent's runtime cannot be closed, so nothing offers to; a closed
// agent's leftover processes can still be stopped.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Machine, MachineAgent } from "../shared/contracts.js";
import type { SshDiscovery, SshHost, SshHosts, SshReading } from "../shared/ssh.js";
import { useSshServers } from "./ssh-hosts.js";
import { MachineCard } from "./machine-card.js";
import { PlanPickerContext, PlanUsageContext } from "./use-plan-usage.js";
import { translate } from "./ui-language.js";
import { useOfficeStyles } from "./styles.js";

const rpc = vi.hoisted(() => ({
  details: vi.fn(),
  discover: vi.fn<() => Promise<SshDiscovery>>(),
  hosts: vi.fn<(input: { id: string }) => Promise<SshHosts>>(),
  read: vi.fn<(input: { id: string; host: string }) => Promise<SshReading>>(),
  forgotten: vi.fn(),
}));
vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: ({ name }: { name: string }) => {
    if (name === "office.machine.details") return rpc.details;
    if (name === "office.forgotten.request") return rpc.forgotten;
    if (name === "office.ssh.servers") return rpc.discover;
    return name === "office.ssh.hosts" ? rpc.hosts : rpc.read;
  },
}));

vi.mock("@getpaseo/plugin/client/ui", () => {
  const Modal = (props: { title: string; open: boolean; children: ReactNode }) =>
    props.open ? createElement("section", { "aria-label": props.title }, props.children) : null;
  Modal.Content = (props: { children: ReactNode }) => createElement("div", null, props.children);
  return { Modal, Icon: () => null };
});

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

function agent(patch: Partial<MachineAgent>): MachineAgent {
  return {
    agentId: "a1",
    title: "Agent",
    status: "idle",
    rssBytes: 1024 * 1024,
    processCount: 1,
    ports: [],
    idleSince: "2026-11-18T08:00:00.000Z",
    forgotten: false,
    ...patch,
  };
}

function reading(agents: MachineAgent[], canCloseRuntime?: boolean): Machine {
  return {
    readAt: "2026-11-18T09:00:00.000Z",
    memory: { usedBytes: 1, totalBytes: 2 },
    cpuPercent: 1,
    agents,
    ...(canCloseRuntime === undefined ? {} : { canCloseRuntime }),
  };
}

const IDLE = agent({ agentId: "idle", title: "Idler" });
const FORGOTTEN_IDLE = agent({ agentId: "left", title: "Leaver", ports: [5173], forgotten: true });
const CLOSED = agent({
  agentId: "gone",
  title: "Gone",
  status: "closed",
  idleSince: null,
  forgotten: true,
});

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  cleanUp.mockClear();
  rpc.details.mockReset();
  rpc.discover.mockReset().mockResolvedValue({ servers: [], discoveryIncomplete: false });
  rpc.hosts.mockReset().mockResolvedValue({ status: "ok", hosts: [] });
  rpc.read.mockReset().mockResolvedValue({ status: "ok", host: REMOTE });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const cleanUp = vi.fn(async (_agentIds: readonly string[]): Promise<void> => undefined);
const onClose = () => undefined;

function Card({ machine, note }: { machine: Machine; note?: string | null }) {
  const styles = useOfficeStyles(THEME, false, false);
  return (
    <MachineCard
      machine={machine}
      open
      cleanUp={cleanUp}
      note={note}
      styles={styles}
      onClose={onClose}
    />
  );
}

const SECTIONS = new Set(["Overview", "Plan", "Agents", "System"]);
/** Shows one of the card's sections: its pill in the row under the title. */
async function section(name: string): Promise<void> {
  const pill = container.querySelector<HTMLElement>(`[aria-label="${name}"]`);
  if (!pill) throw new Error(`No ${name} section`);
  await act(async () => pill.click());
}
/** The actions the card offers: what was left running is on Overview, the agents on Agents. */
async function labels(machine: Machine): Promise<string[]> {
  await act(async () => root.render(<Card machine={machine} />));
  const found: string[] = [];
  for (const name of ["Overview", "Agents"]) {
    await section(name);
    for (const button of container.querySelectorAll<HTMLElement>("button[aria-label]")) {
      const label = button.getAttribute("aria-label")!;
      if (!SECTIONS.has(label) && label !== "Check for forgotten work") found.push(label);
    }
  }
  await section("Overview");
  return found;
}

test("a host that can close offers Close runtime on an idle agent and Clean up on a forgotten one", async () => {
  for (const can of [true, undefined]) {
    expect(await labels(reading([IDLE, FORGOTTEN_IDLE], can))).toEqual([
      "Clean up",
      "Close runtime",
    ]);
  }
});

test("a host that cannot close offers neither for an idle agent", async () => {
  expect(await labels(reading([IDLE, FORGOTTEN_IDLE], false))).toEqual([]);
});

test("a host that cannot tell an agent's processes says so, and offers no action or empty list", async () => {
  const machine = { ...reading([], false), perAgent: false };
  expect(await labels(machine)).toEqual([]);
  await section("Agents");
  expect(container.textContent).toContain("cannot tell which process an agent started");
  expect(container.textContent).not.toContain("Memory by agent");
  expect(container.textContent).not.toContain("No agent holds a process");
});

test("a host that cannot close still stops what a closed agent left", async () => {
  expect(await labels(reading([CLOSED, FORGOTTEN_IDLE], false))).toEqual(["Clean up"]);
});

test("Clean up all counts only what this host can clean", async () => {
  const second = { ...CLOSED, agentId: "gone2", title: "Gone too" };
  expect(await labels(reading([CLOSED, second, FORGOTTEN_IDLE], false))).toEqual([
    "Clean up",
    "Clean up",
    "Clean up all 2",
  ]);
  expect(await labels(reading([CLOSED, second, FORGOTTEN_IDLE], true))).toEqual([
    "Clean up",
    "Clean up",
    "Clean up",
    "Clean up all 3",
  ]);
});

test("a host that cannot close offers nothing for an agent in error or still starting", async () => {
  const failed = agent({ agentId: "err", title: "Broken", status: "error", forgotten: true });
  const starting = agent({ agentId: "init", title: "Starting", status: "initializing" });
  expect(await labels(reading([failed, starting], false))).toEqual([]);
});

test("missing resource readings and zero usage are distinct", async () => {
  const machine = reading([]);
  await labels({ ...machine, memory: null, cpuPercent: null });
  expect(container.querySelector('[aria-label="Memory: Not read on this host"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="CPU: Not read yet"]')).not.toBeNull();

  await labels({ ...machine, memory: { usedBytes: 0, totalBytes: 1024 }, cpuPercent: 0 });
  expect(container.querySelector('[aria-label="Memory: 0 B of 1.0 KB (0%)"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="CPU: 0%"]')).not.toBeNull();
});

test("a zero memory capacity does not produce a percentage", async () => {
  await labels({ ...reading([]), memory: { usedBytes: 0, totalBytes: 0 } });
  expect(container.querySelector('[aria-label="Memory: 0 B of 0 B"]')).not.toBeNull();
});

test("Close runtime targets only the selected idle agent", async () => {
  const running = agent({ agentId: "busy", status: "running", idleSince: null });
  expect(await labels(reading([running, IDLE], true))).toEqual(["Close runtime"]);
  await section("Agents");
  const close = container.querySelector<HTMLElement>('button[aria-label="Close runtime"]');
  if (!close) throw new Error("No Close runtime button");
  await act(async () => close.click());
  expect(cleanUp.mock.calls).toEqual([[["idle"]]]);
});

test("bulk cleanup sends only the closed agents on a host unable to close idle runtimes", async () => {
  const second = { ...CLOSED, agentId: "gone2" };
  await labels(reading([IDLE, CLOSED, FORGOTTEN_IDLE, second], false));
  const clean = container.querySelector<HTMLElement>('button[aria-label="Clean up all 2"]');
  if (!clean) throw new Error("No bulk cleanup button for the two closed agents");
  await act(async () => clean.click());
  expect(cleanUp.mock.calls).toEqual([[["gone", "gone2"]]]);
});

const OFFICE_SERVERS = [
  { id: "1".repeat(16), name: "Main" },
  { id: "2".repeat(16), name: "Lab" },
];
const REMOTE: SshHost = {
  name: "build",
  reachable: true,
  cores: 2,
  load1: 2.14,
  load5: 1,
  load15: 0,
  memoryTotalBytes: 1024,
  memoryUsedBytes: 0,
  diskMount: "/",
  diskTotalBytes: 100,
  diskUsedBytes: 62,
};

function DiscoveredCard({ machine, open }: { machine: Machine | null; open: boolean }) {
  const styles = useOfficeStyles(THEME, false, false);
  const ssh = useSshServers(true);
  return (
    <MachineCard
      ssh={ssh}
      machine={machine}
      open={open}
      cleanUp={cleanUp}
      styles={styles}
      onClose={onClose}
    />
  );
}
async function mountCard(machine: Machine | null, open = true) {
  await act(async () => root.render(<DiscoveredCard machine={machine} open={open} />));
}
async function press(label: string) {
  const button = container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!button) throw new Error(`Missing control: ${label}`);
  await act(async () => button.click());
}

test("the local card stays available without SSH configuration", async () => {
  await mountCard(reading([]));
  expect(container.querySelector('[role="tablist"]')).toBeNull();
  await section("Agents");
  expect(container.textContent).toContain("Memory by agent");
  expect(rpc.read).not.toHaveBeenCalled();
});

const listed = (...hosts: string[]): SshHosts => ({ status: "ok", hosts });
const answer = (host: Partial<SshHost> = {}): SshReading => ({
  status: "ok",
  host: { ...REMOTE, ...host },
});
/** One press of one server's SSH tab, with the hosts it lists. */
async function openSsh(...hosts: string[]) {
  rpc.discover.mockResolvedValue({
    servers: OFFICE_SERVERS.slice(0, 1),
    discoveryIncomplete: false,
  });
  rpc.hosts.mockResolvedValue(listed(...hosts));
  await mountCard(reading([]));
  await press("SSH");
}

test("opening the SSH tab lists the hosts and checks none of them, then or later", async () => {
  vi.useFakeTimers();
  await openSsh("build", "db");
  expect(rpc.hosts.mock.calls).toEqual([[{ id: OFFICE_SERVERS[0].id }]]);
  expect(container.textContent).toContain("2 hosts");
  expect(container.textContent?.match(/Not checked/g)).toHaveLength(2);
  await act(async () => vi.advanceTimersByTimeAsync(120_000));
  expect(rpc.read).not.toHaveBeenCalled();
});

test("Check asks one host and shows its readings", async () => {
  await openSsh("build", "db");
  await press("Check: build");
  expect(rpc.read.mock.calls).toEqual([[{ id: OFFICE_SERVERS[0].id, host: "build" }]]);
  expect(container.querySelector('[aria-label="Load: 107% · 2 cores"]')).not.toBeNull();
  expect(container.textContent).toContain("Warning");
  expect(container.textContent).toContain("Not checked");
  expect(container.textContent).toMatch(/Checked at \d\d:\d\d/);
  await press("Details for build");
  expect(container.textContent).toContain("2.14 / 1.00 / 0.00");
  expect(container.textContent).toContain("62 B of 100 B");
});

test("Check all says which hosts are being checked, fills each as it answers, four at a time", async () => {
  const waiting = new Map<string, (reading: SshReading) => void>();
  rpc.read.mockImplementation(
    ({ host }) => new Promise<SshReading>((resolve) => waiting.set(host, resolve)),
  );
  await openSsh("a", "b", "c", "d", "e");
  await press("Check all");
  expect([...waiting.keys()]).toEqual(["a", "b", "c", "d"]);
  expect(container.textContent).toContain("0 of 5 checked");
  expect(container.textContent).toContain("Checking a…");
  expect(container.textContent).toContain("Waiting to check e");
  await act(async () => waiting.get("b")!(answer({ name: "b" })));
  expect([...waiting.keys()]).toEqual(["a", "b", "c", "d", "e"]);
  expect(container.textContent).toContain("1 of 5 checked");
  expect(container.querySelector('[aria-label="Details for b"]')).not.toBeNull();
  for (const host of ["a", "c", "d", "e"]) {
    await act(async () => waiting.get(host)!(answer({ name: host })));
  }
  expect(container.textContent).not.toContain("checked");
});

test("a host that does not answer, one that refuses and one that fails each say so on their row", async () => {
  rpc.read.mockImplementation(async ({ host }) => {
    if (host === "slow") return { status: "timeout", host: null };
    if (host === "off") return answer({ name: "off", reachable: false });
    throw new Error("connection failed");
  });
  await openSsh("slow", "off", "broken");
  await press("Check all");
  expect(container.textContent).toContain("slow did not answer in time.");
  expect(container.textContent).toContain("Unreachable");
  expect(container.textContent).toContain("Unable to check this host.");
  expect(container.textContent).not.toContain("connection failed");
  expect(container.querySelector('[aria-label="Details for off"]')).toBeNull();
  expect(container.textContent).toContain("3 hosts · 3 need attention");
});

test("SSH-only hosts open on the list, and an empty server says it has none", async () => {
  rpc.discover.mockResolvedValue({ servers: OFFICE_SERVERS, discoveryIncomplete: true });
  rpc.hosts.mockResolvedValueOnce(listed("build"));
  await mountCard(null);
  expect(container.querySelector('[aria-label="SSH"]')?.getAttribute("aria-selected")).toBe("true");
  expect(container.textContent).toContain("Not checked");
  await press("Lab");
  expect(container.textContent).toContain("No SSH hosts configured");
  expect(container.textContent).toContain("Some SSH configurations could not be read");
  await press("This instance");
  expect(container.textContent).toContain("Local resource readings are unavailable");
});

test("a failed SSH listing shows an error, can be tried again and keeps This instance usable", async () => {
  rpc.discover.mockResolvedValue({
    servers: OFFICE_SERVERS.slice(0, 1),
    discoveryIncomplete: false,
  });
  rpc.hosts.mockRejectedValueOnce(new Error("connection failed"));
  await mountCard(reading([]));
  await press("SSH");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Unable to read");
  rpc.hosts.mockResolvedValueOnce(listed("build"));
  await press("Try again");
  expect(container.textContent).toContain("Not checked");
  await press("This instance");
  await section("Agents");
  expect(container.textContent).toContain("Memory by agent");
});

test("partial metrics stay unavailable and expanded hosts disclose their known readings", async () => {
  rpc.read.mockImplementation(async ({ host }) =>
    host === "quiet"
      ? answer({ name: "quiet", load1: 0 })
      : answer({ name: "partial", load1: null, diskUsedBytes: null }),
  );
  await openSsh("quiet", "partial");
  await press("Check all");
  expect(container.textContent).toContain("2 hosts · 1 needs attention");
  expect(container.querySelector('[aria-label="Load: Unavailable"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="Disk: Unavailable"]')).not.toBeNull();
  const expand = [...container.querySelectorAll<HTMLElement>('[role="button"]')].find(
    (button) => button.textContent === "Expand all",
  );
  if (!expand) throw new Error("No Expand all button");
  await act(async () => expand.click());
  expect(
    container.querySelector('[aria-label="Details for quiet"]')?.getAttribute("aria-expanded"),
  ).toBe("true");
  expect(
    container.querySelector('[aria-label="Details for partial"]')?.getAttribute("aria-expanded"),
  ).toBe("true");
  expect(container.textContent).toContain("CPU cores · 2");
});

test("the host's details are read when the card opens, shown under System only, and refreshed there", async () => {
  rpc.details.mockResolvedValue({
    hostname: "test-machine",
    readAt: Date.now(),
    cores: 2,
    load: [1, 2, 3],
    swap: { used: 0, total: 0 },
    disk: null,
    apps: [{ name: "node", count: 2, bytes: 1024 }],
    caches: [],
    history: [],
  });
  await labels(reading([IDLE]));
  expect(rpc.details).toHaveBeenCalledTimes(1);
  const click = async (name: string) => {
    const b = container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
    expect(b).not.toBeNull();
    await act(async () => b!.click());
  };
  await section("System");
  expect(container.textContent).toContain("test-machine");
  expect(container.textContent).toContain("node");
  await click("Refresh");
  expect(rpc.details).toHaveBeenCalledTimes(2);
  await section("Overview");
  expect(container.textContent).not.toContain("test-machine");
});

const PLANS = [
  {
    provider: "claude",
    name: "Claude",
    plan: "Max",
    windows: [{ id: "5h", label: "5 hours", usedPct: 46, resetsAt: null }],
  },
  {
    provider: "copilot",
    name: "GitHub Copilot",
    plan: null,
    windows: [{ id: "m", label: "Premium requests", usedPct: 100, resetsAt: null }],
  },
];
const setCounted = vi.fn(async (_provider: string, _counted: boolean) => undefined);
const PICKER = { all: PLANS, hidden: new Set(["copilot"]), setCounted };
const COUNTED = PLANS.slice(0, 1);

function PlanCard() {
  const styles = useOfficeStyles(THEME, false, false);
  return (
    <PlanUsageContext.Provider value={COUNTED}>
      <PlanPickerContext.Provider value={PICKER}>
        <MachineCard
          machine={PLAN_MACHINE}
          open
          cleanUp={cleanUp}
          styles={styles}
          onClose={onClose}
        />
      </PlanPickerContext.Provider>
    </PlanUsageContext.Provider>
  );
}
const PLAN_MACHINE = reading([]);

test("Overview has only the closest limit that counts, and Plan lists every provider with its switch", async () => {
  setCounted.mockClear();
  await act(async () => root.render(<PlanCard />));
  // The provider left out is at 100%, and is not the closest limit.
  expect(container.querySelector('[aria-label^="Claude 5 hours"]')).not.toBeNull();
  expect(container.textContent).not.toContain("GitHub Copilot");

  await section("Plan");
  expect(container.textContent).toContain("GitHub Copilot");
  // Left out: named with its switch, without its meters.
  expect(container.querySelector('[aria-label^="Premium requests"]')).toBeNull();
  expect(container.querySelector('[aria-label^="5 hours"]')).not.toBeNull();
  const off = container.querySelector<HTMLElement>('[role="switch"][aria-label^="GitHub Copilot"]');
  expect(off?.getAttribute("aria-checked")).toBe("false");
  await act(async () => off!.click());
  expect(setCounted).toHaveBeenCalledWith("copilot", true);
  const on = container.querySelector<HTMLElement>('[role="switch"][aria-label^="Claude"]');
  await act(async () => on!.click());
  expect(setCounted).toHaveBeenLastCalledWith("claude", false);
});

async function show(machine: Machine): Promise<void> {
  await act(async () => root.render(<Card machine={machine} />));
}

const DETAILS = {
  hostname: "test-machine",
  readAt: Date.now(),
  cores: 2,
  load: [1, 2, 3],
  swap: { used: 0, total: 0 },
  disk: null,
  apps: [],
  caches: [],
  history: [],
};

test("a slow host says why at the top of the card, above the sections, whichever one is shown", async () => {
  rpc.details.mockResolvedValue({
    ...DETAILS,
    swap: { used: 4 * 1024 ** 3, total: 8 * 1024 ** 3 },
  });
  const idle = agent({ agentId: "i1", rssBytes: 2 * 1024 ** 3 });
  await act(async () => root.render(<Card machine={reading([idle])} />));
  const text = container.textContent ?? "";
  expect(text).toContain("Swap in use: 4.0 GB");
  expect(text).toContain("1 idle session holds 2.0 GB: clean up");
  expect(text.indexOf("Swap in use")).toBeLessThan(text.indexOf("Overview"));
  await section("Agents");
  expect(container.textContent).toContain("Swap in use: 4.0 GB");
});

test("a Mac's memory pressure is the line, and no clean-up is suggested where none is offered", async () => {
  rpc.details.mockResolvedValue(DETAILS);
  const idle = agent({ agentId: "i1", rssBytes: 2 * 1024 ** 3 });
  await show({ ...reading([idle], false), pressure: "critical" });
  expect(container.textContent).toContain("Memory pressure is critical");
  expect(container.textContent).toContain("Close apps you do not need");
  expect(container.textContent).not.toContain("idle session");
});

test("a healthy host has no line", async () => {
  rpc.details.mockResolvedValue(DETAILS);
  await act(async () => root.render(<Card machine={reading([IDLE])} />));
  for (const phrase of ["Memory pressure", "full", "Swap in use", "Disk almost", "CPU is at"]) {
    expect(container.textContent).not.toContain(phrase);
  }
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const refreshButton = () =>
  container.querySelector<HTMLButtonElement>('button[aria-label="Refresh"]');

test("Refresh pressed twice reads twice, one after the other, and the last reading is the one shown", async () => {
  rpc.details.mockResolvedValueOnce({ ...DETAILS, hostname: "first" });
  await show(reading([IDLE]));
  await section("System");
  expect(container.textContent).toContain("first");
  rpc.details.mockResolvedValueOnce({ ...DETAILS, hostname: "second" });
  await act(async () => refreshButton()!.click());
  rpc.details.mockResolvedValueOnce({ ...DETAILS, hostname: "third" });
  await act(async () => refreshButton()!.click());
  expect(rpc.details).toHaveBeenCalledTimes(3);
  expect(container.textContent).toContain("third");
  expect(container.textContent).not.toContain("second");
});

test("a Refresh pressed while a read is under way starts nothing, and the slow answer is kept", async () => {
  const slow = deferred<typeof DETAILS>();
  rpc.details.mockReturnValueOnce(slow.promise);
  await show(reading([IDLE]));
  await section("System");
  expect(refreshButton()!.disabled).toBe(true);
  await act(async () => refreshButton()!.click());
  expect(rpc.details).toHaveBeenCalledTimes(1);
  await act(async () => slow.resolve({ ...DETAILS, hostname: "slow-one" }));
  expect(container.textContent).toContain("slow-one");
});

test("a read that ends after the card has closed sets nothing and breaks nothing", async () => {
  const slow = deferred<typeof DETAILS>();
  rpc.details.mockReturnValueOnce(slow.promise);
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  await show(reading([IDLE]));
  await act(async () => root.render(<div />));
  await act(async () => slow.resolve({ ...DETAILS, hostname: "late" }));
  expect(container.textContent).not.toContain("late");
  const failing = deferred<typeof DETAILS>();
  rpc.details.mockReturnValueOnce(failing.promise);
  await show(reading([IDLE]));
  await act(async () => root.render(<div />));
  await act(async () => failing.reject(new Error("gone")));
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

test("a failed details read keeps the memory verdict, shows its error under System, and none on Overview", async () => {
  rpc.details.mockRejectedValue(new Error("no details"));
  await show({ ...reading([IDLE]), memory: { usedBytes: 95, totalBytes: 100 } });
  expect(container.textContent).toContain("Memory is 95% full");
  expect(container.textContent).not.toContain("could not be read");
  await section("System");
  expect(container.textContent).toContain("Host details could not be read. Try refreshing.");
  expect(container.textContent).toContain("Memory is 95% full");
});

test("a Mac whose pressure was not read gives no memory verdict, but CPU still counts", async () => {
  rpc.details.mockResolvedValue(DETAILS);
  const full = { usedBytes: 95, totalBytes: 100 };
  await show({ ...reading([]), perAgent: false, memory: full });
  expect(container.textContent).not.toContain("Memory is");
  await show({ ...reading([]), perAgent: false, memory: full, cpuPercent: 97 });
  expect(container.textContent).toContain("CPU is at 97%");
});

test("no clean-up is suggested, or offered, for an idle agent that cannot be closed", async () => {
  rpc.details.mockResolvedValue(DETAILS);
  const stuck = agent({ agentId: "s", rssBytes: 2 * 1024 ** 3, closable: false });
  await show({ ...reading([stuck]), pressure: "warning" });
  expect(container.textContent).toContain("Close apps you do not need");
  expect(container.textContent).not.toContain("idle session");
  await section("Agents");
  expect(container.querySelector('button[aria-label^="Close runtime"]')).toBeNull();
});

test("a Mac whose clean-up is off offers no button and says it is off; on, it offers them as Linux does", async () => {
  const mac = (macCleanup: boolean): Machine => ({ ...reading([CLOSED, IDLE], true), macCleanup });
  expect(await labels(mac(false))).toEqual([]);
  expect(container.textContent).toContain("Clean-up on a Mac is off");
  expect(await labels(mac(true))).toEqual(await labels(reading([CLOSED, IDLE], true)));
});

test("a note from a clean-up that went through is shown above the card", async () => {
  const note = "The runtime was closed. This host cannot see the agent's provider process.";
  await act(async () => root.render(<Card machine={reading([IDLE], true)} note={note} />));
  expect(container.textContent).toContain(note);
  await act(async () => root.render(<Card machine={reading([IDLE], true)} note={null} />));
  expect(container.textContent).not.toContain("provider process");
});

const calls: string[] = [];
const close = () => calls.push("close");
const openIt = (id: string) => calls.push(`open ${id}`);

test("Open on a forgotten-work row closes the Host card before it opens the workspace", async () => {
  calls.length = 0;
  rpc.forgotten.mockResolvedValue({
    items: [
      {
        id: "r1",
        name: "shop-api",
        workspaceId: "w1",
        folder: "/work/api",
        branch: "main",
        kind: "main",
        locked: false,
        unread: false,
        workspaceKind: "other",
        changed: 1,
        unpushed: 0,
        stashes: 0,
      },
    ],
  });
  function Opening() {
    const styles = useOfficeStyles(THEME, false, false);
    return (
      <MachineCard
        machine={reading([])}
        open
        cleanUp={cleanUp}
        styles={styles}
        onClose={close}
        onOpenWorkspace={openIt}
      />
    );
  }
  await act(async () => root.render(<Opening />));
  await section("Agents");
  await act(async () =>
    container.querySelector<HTMLElement>('[aria-label="Check for forgotten work"]')?.click(),
  );
  await act(async () =>
    container.querySelector<HTMLElement>('[aria-label="Open: shop-api"]')?.click(),
  );
  expect(calls).toEqual(["close", "open w1"]);
});

test("the SSH tab's own words are in every language", () => {
  const words = [
    "Listing SSH hosts…",
    "Not checked",
    "Waiting to check",
    "Checking",
    "did not answer in time.",
    "Unable to check this host.",
    "This SSH server did not answer in time.",
    "Checking...",
    "Check",
    "Check all",
    "Check again",
    "Checked at 14:02",
    "2 of 4 checked",
    "3 hosts",
    "3 hosts · 1 needs attention",
    "Unreachable",
  ];
  for (const language of ["id", "vi", "th"] as const) {
    for (const word of words) expect(translate(language, word), word).not.toBe(word);
  }
});

test("a check in progress reads Checking and keeps the keyboard", async () => {
  let done: (reading: SshReading) => void = () => undefined;
  rpc.read.mockImplementation(() => new Promise<SshReading>((resolve) => (done = resolve)));
  await openSsh("build");
  const button = container.querySelector<HTMLButtonElement>('[aria-label="Check: build"]')!;
  button.focus();
  await act(async () => button.click());

  expect(button.textContent).toContain("Checking...");
  expect(button.textContent).not.toContain("Check again");
  expect(button.disabled).toBe(false);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(button);
  await act(async () => button.click());
  expect(rpc.read).toHaveBeenCalledTimes(1);

  await act(async () => done(answer({ name: "build" })));
  expect(button.getAttribute("aria-disabled")).toBeNull();
  expect(button.getAttribute("aria-label")).toBe("Check again: build");
  expect(document.activeElement).toBe(button);
});

test("a server that does not list its hosts in time says so, with a way to try again", async () => {
  rpc.discover.mockResolvedValue({
    servers: OFFICE_SERVERS.slice(0, 1),
    discoveryIncomplete: false,
  });
  rpc.hosts.mockResolvedValue({ status: "timeout", hosts: [] });
  await mountCard(reading([]));
  await press("SSH");
  expect(container.textContent).toContain("This SSH server did not answer in time.");
  expect(container.querySelector('[aria-label="Try again"]')).not.toBeNull();
});
