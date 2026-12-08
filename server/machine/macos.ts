// What the office reads from a Mac: the host's memory, CPU, swap, disk, load, largest process
// groups and the processes of each agent, from the commands macOS ships. An agent's processes are
// found by the PASEO_AGENT_ID that `ps -E` prints after the arguments of the user's own processes.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { availableParallelism, hostname, loadavg } from "node:os";
import { promisify } from "node:util";
import type { Machine } from "../../shared/contracts.js";
import type { HostDetails, HostSample } from "../../shared/host-details.js";
import type { AgentProcess, MemoryReading, ProcReader } from "./proc.js";
import { buildMachine, type KnownAgent } from "./reading.js";

const exec = promisify(execFile);

const COMMAND_TIMEOUT_MS = 5000;
// Two samples one second apart: top's first sample is the average since boot.
const CPU_TIMEOUT_MS = 8000;
// Every process with its environment on one line: a busy Mac's output is several megabytes.
const ENVIRONMENT_MAX_BUFFER = 128 * 1024 * 1024;
const APP_GROUPS = 12;
const WINDOW = 30 * 60_000;

/** Runs a program with no shell and returns its output; null when it fails or runs out of time. */
export type Run = (
  file: string,
  args: readonly string[],
  timeoutMs?: number,
  maxBuffer?: number,
  /** Set in the program's environment on top of the process's own. */
  extraEnv?: Readonly<Record<string, string>>,
) => Promise<string | null>;

export const runCommand: Run = async (
  file,
  args,
  timeoutMs = COMMAND_TIMEOUT_MS,
  maxBuffer = 8 * 1024 * 1024,
  extraEnv = {},
) => {
  try {
    const { stdout } = await exec(file, [...args], {
      timeout: timeoutMs,
      maxBuffer,
      env: { ...process.env, LC_ALL: "C", ...extraEnv },
    });
    return stdout;
  } catch {
    return null;
  }
};

/** A number as a Mac may print it, with a comma for the decimal point in some languages. */
function decimal(text: string): number {
  return Number(text.replace(",", "."));
}

const KIBIBYTE = 1024;
const SWAP_UNITS: Record<string, number> = { K: KIBIBYTE, M: KIBIBYTE ** 2, G: KIBIBYTE ** 3 };

export interface Sysctl {
  memsize: number;
  cores: number;
  load: number[];
  swap: { total: number; used: number } | null;
}

/** The output of `sysctl -n hw.memsize hw.ncpu vm.loadavg vm.swapusage`: one line each, in order. */
export function parseSysctl(text: string): Sysctl | null {
  const [memsize, cores, loadLine, swapLine] = text.split("\n").map((line) => line.trim());
  const memory = Number(memsize);
  const cpus = Number(cores);
  if (!Number.isSafeInteger(memory) || memory <= 0 || !Number.isSafeInteger(cpus) || cpus <= 0) {
    return null;
  }
  const load = /^\{\s*([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*\}$/.exec(loadLine ?? "");
  const swap = /total = ([\d.,]+)([KMG])\s+used = ([\d.,]+)([KMG])/.exec(swapLine ?? "");
  return {
    memsize: memory,
    cores: cpus,
    load: load ? [load[1], load[2], load[3]].map((value) => decimal(value ?? "")) : [],
    swap: swap
      ? {
          total: Math.round(decimal(swap[1] ?? "") * (SWAP_UNITS[swap[2] ?? ""] ?? 0)),
          used: Math.round(decimal(swap[3] ?? "") * (SWAP_UNITS[swap[4] ?? ""] ?? 0)),
        }
      : null,
  };
}

export interface VmStat {
  pageSize: number;
  /** Page counts by the name vm_stat prints. */
  pages: ReadonlyMap<string, number>;
}

/** The output of `vm_stat`: the page size is in the first line, then "Pages free:   3715.". */
export function parseVmStat(text: string): VmStat | null {
  const pageSize = Number(/page size of (\d+) bytes/.exec(text)?.[1]);
  if (!Number.isSafeInteger(pageSize) || pageSize <= 0) return null;
  const pages = new Map<string, number>();
  for (const line of text.split("\n")) {
    const match = /^"?([^":]+)"?:\s+(\d+)\.?$/.exec(line.trim());
    if (match) pages.set(match[1] ?? "", Number(match[2]));
  }
  return { pageSize, pages };
}

/**
 * Memory in use as Activity Monitor's "Memory Used" counts it: App Memory (anonymous pages less
 * the purgeable ones) plus wired memory plus what the compressor occupies. File cache is not in
 * use. Null when vm_stat gave no anonymous-page count.
 */
export function activityMonitorUsedBytes(vm: VmStat): number | null {
  const anonymous = vm.pages.get("Anonymous pages");
  if (anonymous === undefined) return null;
  const purgeable = vm.pages.get("Pages purgeable") ?? 0;
  const wired = vm.pages.get("Pages wired down") ?? 0;
  const compressed = vm.pages.get("Pages occupied by compressor") ?? 0;
  const pages = Math.max(0, anonymous - purgeable) + wired + compressed;
  return pages * vm.pageSize;
}

/** Used and total memory from `sysctl` and `vm_stat`; null without both. */
export function macMemory(sysctl: Sysctl | null, vm: VmStat | null): MemoryReading | null {
  const used = vm === null ? null : activityMonitorUsedBytes(vm);
  if (sysctl === null || used === null) return null;
  return { usedBytes: Math.min(used, sysctl.memsize), totalBytes: sysctl.memsize };
}

const PRESSURE_LEVELS: Readonly<Record<string, NonNullable<Machine["pressure"]>>> = {
  "1": "normal",
  "2": "warning",
  "4": "critical",
};

/**
 * The output of `sysctl -n kern.memorystatus_vm_pressure_level`: one number, 1 normal, 2 warning,
 * 4 critical. Anything else is no reading, so the card says nothing of pressure rather than guess.
 */
export function parsePressure(text: string): Machine["pressure"] {
  return PRESSURE_LEVELS[text.trim()];
}

/** The busy share of the last sample in `top -l 2 -n 0 -s 1`, 0 to 100; null when it has none. */
export function parseTopCpu(text: string): number | null {
  const idles = [...text.matchAll(/^CPU usage:.*?([\d.,]+)% idle/gm)];
  const last = idles.at(-1)?.[1];
  if (last === undefined) return null;
  const idle = decimal(last);
  if (!Number.isFinite(idle)) return null;
  return Math.round(Math.min(100, Math.max(0, 100 - idle)));
}

export interface ProcessRow {
  pid: number;
  rssBytes: number;
  /** The program's file name, never its arguments. */
  name: string;
}

/**
 * The output of `ps -axo pid=,rss=,comm=`: pid, resident KiB and the program's path, which may
 * hold spaces and so comes last. A header, a blank line or a row with no memory (a zombie, shown
 * as "(name)", or a kernel task) is skipped.
 */
export function parsePs(text: string): ProcessRow[] {
  const rows: ProcessRow[] = [];
  for (const line of text.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/.exec(line);
    if (!match) continue;
    const kibibytes = Number(match[2]);
    const name = (match[3] ?? "").slice((match[3] ?? "").lastIndexOf("/") + 1);
    if (kibibytes === 0 || name === "" || name.startsWith("(")) continue;
    rows.push({ pid: Number(match[1]), rssBytes: kibibytes * KIBIBYTE, name });
  }
  return rows;
}

/** The largest groups of processes of one program, by resident memory. */
export function rankProcessGroups(rows: readonly ProcessRow[]): HostDetails["apps"] {
  const groups = new Map<string, HostDetails["apps"][number]>();
  for (const row of rows) {
    const group = groups.get(row.name) ?? { name: row.name, bytes: 0, count: 0 };
    group.bytes += row.rssBytes;
    group.count += 1;
    groups.set(row.name, group);
  }
  return [...groups.values()]
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name))
    .slice(0, APP_GROUPS);
}

/** The home filesystem from `df -k <path>`; the row's name and mount point may hold spaces. */
export function parseDf(text: string): { available: number; total: number } | null {
  const lines = text.trim().split("\n");
  const match = /^(.+?)\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+%/.exec(lines.at(-1) ?? "");
  if (lines.length < 2 || !match) return null;
  const total = Number(match[2]) * KIBIBYTE;
  return total > 0 ? { available: Number(match[4]) * KIBIBYTE, total } : null;
}

async function cacheSize(run: Run, name: string, folder: string) {
  const out = await run("du", ["-sk", "--", folder], 2000);
  const kilobytes = out === null ? undefined : /^(\d+)\s/.exec(out)?.[1];
  return kilobytes ? { name, bytes: Number(kilobytes) * KIBIBYTE } : null;
}

const sysctlArgs = ["-n", "hw.memsize", "hw.ncpu", "vm.loadavg", "vm.swapusage"];
const pressureArgs = ["-n", "kern.memorystatus_vm_pressure_level"];
const environmentArgs = ["-axEww", "-o", "pid=,ppid=,rss=,command="];
const listenerArgs = ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"];

/** One row of `ps -axEww -o pid=,ppid=,rss=,command=`: the command is the arguments, then the environment. */
export interface EnvironmentRow {
  pid: number;
  ppid: number;
  rssBytes: number;
  /** Never shown or kept: only searched for the agent's id. */
  command: string;
}

/** The rows of the `ps -E` output. A header, a blank line or a malformed row is skipped. */
export function parsePsEnvironment(text: string): EnvironmentRow[] {
  const rows: EnvironmentRow[] = [];
  for (const line of text.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)(?:\s+(.*))?$/.exec(line);
    if (!match) continue;
    rows.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      rssBytes: Number(match[3]) * KIBIBYTE,
      command: match[4] ?? "",
    });
  }
  return rows;
}

const AGENT_ID_TOKEN = /(?:^|\s)PASEO_AGENT_ID=(\S+)/g;
const AGENT_ID_FORMAT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
// Set in the environment of nearly every user process: a sign that `ps -E` showed environments.
const ENVIRONMENT_SIGN = /(?:^|\s)(?:PATH|HOME|USER)=\S/;

/**
 * The agent id in a command line with its environment. The environment follows the arguments, so
 * the last token is the process's own; an argument that merely says "PASEO_AGENT_ID=x" comes
 * before it and cannot override it. Null without a token or when the value is not an id's shape.
 */
export function lastAgentId(command: string): string | null {
  let value: string | null = null;
  for (const match of command.matchAll(AGENT_ID_TOKEN)) value = match[1] ?? null;
  return value !== null && AGENT_ID_FORMAT.test(value) ? value : null;
}

export interface MacAgentProcesses {
  /** Whether `ps -E` showed any process's environment: false when the flag did nothing. */
  environmentSeen: boolean;
  processes: AgentProcess[];
}

/**
 * The processes of the given agents. A row counts when its last PASEO_AGENT_ID token names a
 * known agent AND its parent chain is genuine: its parent is an accepted process of the same
 * agent (a child inherits the environment), or it is the top of a chain, started by the daemon
 * (`daemonPid`) or left behind with launchd (pid 1). A command line that only contains the text
 * has, as its parent, a shell or another program that carries no id, so it is dropped. The daemon
 * and the processes above it are never counted: they may have been started from an agent's shell.
 */
export function macAgentProcesses(
  rows: readonly EnvironmentRow[],
  knownIds: ReadonlySet<string>,
  daemonPid: number,
  /** The agent id of a row; the last token of its line by default. */
  idOf: (row: EnvironmentRow) => string | null = (row) => lastAgentId(row.command),
): MacAgentProcesses {
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  const claimed = new Map<number, string>();
  for (const row of rows) {
    const id = idOf(row);
    if (id !== null && knownIds.has(id)) claimed.set(row.pid, id);
  }
  const barred = new Set<number>([daemonPid]);
  for (let row = byPid.get(daemonPid); row !== undefined && !barred.has(row.ppid); ) {
    barred.add(row.ppid);
    row = byPid.get(row.ppid);
  }

  const verdict = new Map<number, boolean>();
  function genuine(pid: number): boolean {
    const known = verdict.get(pid);
    if (known !== undefined) return known;
    verdict.set(pid, false); // a loop in the parent chain is never genuine
    const row = byPid.get(pid);
    const id = claimed.get(pid);
    let ok = false;
    if (row !== undefined && id !== undefined && !barred.has(pid)) {
      ok =
        row.ppid === daemonPid ||
        row.ppid === 1 ||
        (claimed.get(row.ppid) === id && genuine(row.ppid));
    }
    verdict.set(pid, ok);
    return ok;
  }

  const processes: AgentProcess[] = [];
  for (const row of rows) {
    const agentId = claimed.get(row.pid);
    if (agentId === undefined || !genuine(row.pid)) continue;
    // No start time or name is listed here: macProcReader reads the identity of what it signals.
    processes.push({
      pid: row.pid,
      startTime: "",
      ppid: row.ppid,
      agentId,
      name: "",
      rssBytes: row.rssBytes,
    });
  }
  return { environmentSeen: rows.some((row) => ENVIRONMENT_SIGN.test(row.command)), processes };
}

/**
 * The TCP ports each process listens on, from `lsof -nP -iTCP -sTCP:LISTEN -Fpn`: a "p<pid>" line
 * names a process and each "n<address>:<port>" line after it one of its listening sockets.
 */
export function parseLsofListeners(text: string): Map<number, number[]> {
  const listeners = new Map<number, number[]>();
  let pid: number | null = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("p")) {
      const next = Number(line.slice(1));
      pid = Number.isSafeInteger(next) ? next : null;
    } else if (line.startsWith("n") && pid !== null) {
      const port = /:(\d{1,5})$/.exec(line)?.[1];
      if (port === undefined) continue;
      const ports = listeners.get(pid) ?? [];
      ports.push(Number(port));
      listeners.set(pid, ports);
    }
  }
  return listeners;
}

/** Why no clean-up runs on a Mac: the listing cannot be trusted, so nothing is stopped. */
export const MAC_LISTING_FAILED = "The process list could not be read, so nothing was stopped";
export const MAC_NO_ENVIRONMENT =
  "ps showed no process environments, so an agent's processes cannot be told apart and nothing was stopped";
export const MAC_CHAIN_UNPROVED =
  "The daemon's place in the process list could not be proved, so nothing was stopped";
/** Why a Mac refuses clean-up while the host setting is off. */
export const MAC_CLEANUP_OFF =
  "Clean-up on a Mac is off: it has not been run on a Mac, and is switched on in the office settings";

const UTC = { TZ: "UTC0" };
const identityArgs = (pid: number) => ["-Eww", "-o", "lstart=,command=", "-p", String(pid)];
const argumentsArgs = (pid: number) => ["-ww", "-o", "command=", "-p", String(pid)];
// `ps -o lstart=` prints "Fri Nov 27 09:00:00 2026" in the C locale, which runCommand sets; a
// single-digit day is padded with a space ("Mon Dec  7 10:15:02 2026").
const IDENTITY_LINE =
  /^\s*([A-Z][a-z]{2}) ([A-Z][a-z]{2}) ([ \d]\d) (\d\d):(\d\d):(\d\d) (\d{4})\s+(\S.*?)\s*$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ID_TOKEN = /(?:^|\s)PASEO_AGENT_ID=(\S*)/g;

/**
 * The agent id in the environment part of a `ps -E` line (what follows the arguments). A token
 * with no value, or two tokens that name different agents (a variable's value can hold the text
 * of another token), is no id: the process then belongs to nobody. Linux has the same rule with
 * the first entry of a list whose entries cannot hold each other.
 */
export function environmentAgentId(environment: string): string | null {
  const values = new Set<string>();
  for (const match of environment.matchAll(ID_TOKEN)) values.add(match[1] ?? "");
  if (values.size !== 1) return null;
  const [value] = values;
  return value !== undefined && AGENT_ID_FORMAT.test(value) ? value : null;
}

/** The environment of a `ps -E` line given the line's own arguments; null unless it starts with them. */
function environmentOf(line: string, args: string): string | null {
  const arguments_ = args.trim();
  const full = line.trim();
  return arguments_ !== "" && full.startsWith(`${arguments_} `)
    ? full.slice(arguments_.length + 1)
    : null;
}

/**
 * The start time `ps -o lstart=` printed, in milliseconds since 1970; null if it is no date. It is
 * read in UTC (the call sets TZ=UTC0), since the local zone Node keeps from its start can differ
 * from the one `ps` would use after a change of zone, or in the repeated hour of a DST change.
 */
function startedAt(parts: readonly (string | undefined)[]): number | null {
  const [, , month, day, hour, minute, second, year] = parts;
  const monthIndex = MONTHS.indexOf(month ?? "");
  if (monthIndex < 0) return null;
  const numbers = [year, day, hour, minute, second].map((part) => Number((part ?? "").trim()));
  const [y, d, h, m, sec] = numbers as [number, number, number, number, number];
  const date = new Date(Date.UTC(y, monthIndex, d, h, m, sec));
  const valid =
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === monthIndex &&
    date.getUTCDate() === d &&
    date.getUTCHours() === h &&
    date.getUTCMinutes() === m &&
    date.getUTCSeconds() === sec;
  return valid ? date.getTime() : null;
}

interface Identity {
  /** The start time and command line as one hash: nothing with an environment is kept. */
  hash: string;
  command: string;
  startedAt: number;
}

/**
 * A Mac's processes for a clean-up, read with fixed `ps` command lines. The listing is
 * `ps -axEww` as the Host card reads it, but a clean-up does not take the card's word for whose a
 * process is: `ps -E` prints the arguments and the environment on one line, so an id in the
 * arguments (`grep PASEO_AGENT_ID=<id> log`, `tmux new -d '...'`) cannot be told from one in the
 * environment. Each candidate is read again without `-E`, the line must start with exactly that
 * text, and the id is looked for in the remainder only. The Host card's own reading keeps the
 * looser rule and makes no call per process: it is read every minute and signals nothing.
 *
 * A process's identity is its start time (one second resolution) together with its command line,
 * read by pid in one `ps` call and kept as a hash, so a pid that went to another process or was
 * reused within the second does not match. The chain above the daemon is refused when it cannot be
 * proved.
 */
export function macProcReader(run: Run, daemonPid: number): ProcReader {
  async function listing(): Promise<Map<number, EnvironmentRow>> {
    const text = await run("ps", environmentArgs, CPU_TIMEOUT_MS, ENVIRONMENT_MAX_BUFFER);
    const rows = text === null ? [] : parsePsEnvironment(text);
    if (rows.length === 0) throw new Error(MAC_LISTING_FAILED);
    return new Map(rows.map((row) => [row.pid, row]));
  }

  /** The pid and its ancestors up to launchd; an error where a link is missing. */
  function chainOf(rows: ReadonlyMap<number, EnvironmentRow>, pid: number): EnvironmentRow[] {
    const chain: EnvironmentRow[] = [];
    const seen = new Set<number>();
    for (let next = pid; next > 0; ) {
      const row = rows.get(next);
      if (row === undefined || seen.has(next)) throw new Error(MAC_CHAIN_UNPROVED);
      seen.add(next);
      chain.push(row);
      next = row.ppid;
    }
    return chain;
  }

  async function identity(pid: number): Promise<Identity | null> {
    if (!Number.isSafeInteger(pid) || pid <= 1) return null;
    const text = await run("ps", identityArgs(pid), undefined, undefined, UTC);
    const lines = (text ?? "").split("\n").filter((line) => line.trim() !== "");
    const match = lines.length === 1 ? IDENTITY_LINE.exec(lines[0] ?? "") : null;
    if (match === null) return null;
    const started = startedAt(match);
    if (started === null) return null;
    const command = match[8] ?? "";
    const stamp = `${match[1]} ${match[2]} ${match[3]} ${match[4]}:${match[5]}:${match[6]} ${match[7]}`;
    const hash = createHash("sha256").update(`${stamp}\n${command}`).digest("hex");
    return { hash, command, startedAt: started };
  }

  /** The environment part of a pid's `-E` line, proved against its arguments read alone. */
  async function environmentFor(row: EnvironmentRow): Promise<string | null> {
    const text = await run("ps", argumentsArgs(row.pid));
    const lines = (text ?? "").split("\n").filter((line) => line.trim() !== "");
    return lines.length === 1 ? environmentOf(row.command, lines[0] ?? "") : null;
  }

  return {
    treeKnown: false,
    async agentProcesses(agentId) {
      const rows = await listing();
      // Proof that `ps -E` shows an environment at all: this process's own has PATH or HOME.
      const own = rows.get(daemonPid);
      const ownEnvironment = own === undefined ? null : await environmentFor(own);
      if (ownEnvironment === null || !ENVIRONMENT_SIGN.test(ownEnvironment)) {
        throw new Error(MAC_NO_ENVIRONMENT);
      }
      const needle = `PASEO_AGENT_ID=${agentId}`;
      const claimed = new Map<number, string>();
      for (const row of rows.values()) {
        if (!row.command.includes(needle)) continue;
        const environment = await environmentFor(row);
        const id = environment === null ? null : environmentAgentId(environment);
        if (id !== null) claimed.set(row.pid, id);
      }
      const found = macAgentProcesses(
        [...rows.values()],
        new Set([agentId]),
        daemonPid,
        (row) => claimed.get(row.pid) ?? null,
      );
      const processes: AgentProcess[] = [];
      for (const process of found.processes) {
        // The process must still be what the listing showed when its identity is first read.
        const now = await identity(process.pid);
        if (now === null || now.command !== rows.get(process.pid)?.command.trim()) continue;
        processes.push({ ...process, startTime: now.hash, startedAt: now.startedAt });
      }
      return processes;
    },
    async ancestors(pid) {
      const rows = await listing();
      if (!rows.has(daemonPid)) throw new Error(MAC_CHAIN_UNPROVED);
      return new Set(chainOf(rows, pid).map((row) => row.pid));
    },
    async chainAgentIds(pid) {
      const rows = await listing();
      if (!rows.has(daemonPid)) throw new Error(MAC_CHAIN_UNPROVED);
      // Looser than the rule above on purpose: more ids refused is only more caution.
      const ids = new Set<string>();
      for (const row of chainOf(rows, pid)) {
        const id = lastAgentId(row.command);
        if (id !== null) ids.add(id);
      }
      return ids;
    },
    async startOf(pid) {
      return (await identity(pid))?.hash ?? null;
    },
  };
}

export interface MacReaderPorts {
  now(): number;
  run: Run;
  /** The agents with a runtime: only these are counted. */
  liveAgents(): Promise<KnownAgent[]>;
  /** This daemon's pid. */
  daemonPid: number;
  /** An agent in whatever state; null when this daemon does not know the id. Without it only live agents are counted. */
  agent?(id: string): Promise<KnownAgent | null>;
  /** Whether this host can close an agent's runtime; false when not given. */
  canCloseRuntime?(): boolean;
  /** Whether the host setting that switches clean-up on is on; off when not given. */
  macCleanup?(): boolean;
}

/**
 * The host's readings on a Mac. Without an environment in the `ps -E` output the card keeps no
 * breakdown by agent (`perAgent: false`).
 */
export function createMacMachineReader(ports: MacReaderPorts): { read(): Promise<Machine> } {
  // An id no agent of this daemon has: asked once, since an agent id is never given out twice.
  const strangers = new Set<string>();

  /** The live agents and the closed ones this daemon knows that still have a process. */
  async function owners(rows: readonly EnvironmentRow[], live: KnownAgent[]) {
    if (ports.agent === undefined) return live;
    const known = new Set(live.map((agent) => agent.id));
    const others: KnownAgent[] = [];
    for (const row of rows) {
      const id = lastAgentId(row.command);
      if (id === null || known.has(id) || strangers.has(id)) continue;
      const agent = await ports.agent(id);
      if (agent === null) strangers.add(id);
      else if (agent.status === "closed") {
        others.push(agent);
        known.add(id);
      }
    }
    return [...live, ...others];
  }

  return {
    async read() {
      const [sysctlText, pressureText, vmText, topText, psText, lsofText, live] = await Promise.all(
        [
          ports.run("sysctl", sysctlArgs),
          ports.run("sysctl", pressureArgs),
          ports.run("vm_stat", []),
          ports.run("top", ["-l", "2", "-n", "0", "-s", "1"], CPU_TIMEOUT_MS),
          ports.run("ps", environmentArgs, CPU_TIMEOUT_MS, ENVIRONMENT_MAX_BUFFER),
          ports.run("lsof", listenerArgs, CPU_TIMEOUT_MS, ENVIRONMENT_MAX_BUFFER),
          ports.liveAgents(),
        ],
      );
      const memory = macMemory(
        sysctlText === null ? null : parseSysctl(sysctlText),
        vmText === null ? null : parseVmStat(vmText),
      );
      const cpuPercent = topText === null ? null : parseTopCpu(topText);
      // A failed or unreadable level leaves the key out: an older card reads a payload without it.
      const pressure = pressureText === null ? undefined : parsePressure(pressureText);
      const pressureKey = pressure === undefined ? {} : { pressure };
      const rows = psText === null ? [] : parsePsEnvironment(psText);
      const agents = await owners(rows, live);
      const found =
        psText === null
          ? null
          : macAgentProcesses(rows, new Set(agents.map((agent) => agent.id)), ports.daemonPid);
      if (found === null || !found.environmentSeen) {
        return {
          readAt: new Date(ports.now()).toISOString(),
          memory,
          cpuPercent,
          agents: [],
          canCloseRuntime: ports.canCloseRuntime?.() ?? false,
          macCleanup: ports.macCleanup?.() ?? false,
          perAgent: false,
          ...pressureKey,
        };
      }
      return {
        ...buildMachine({
          now: ports.now(),
          memory,
          cpuPercent,
          processes: found.processes,
          // Without lsof no port is known: an idle agent is then not marked as left running.
          listeners: lsofText === null ? new Map() : parseLsofListeners(lsofText),
          agents,
        }),
        canCloseRuntime: ports.canCloseRuntime?.() ?? false,
        macCleanup: ports.macCleanup?.() ?? false,
        perAgent: true,
        ...pressureKey,
      };
    },
  };
}

export async function readMacHostDetails(
  run: Run,
  home: string,
  history: HostSample[],
): Promise<HostDetails> {
  const [sysctlText, psText, dfText, npm, pip] = await Promise.all([
    run("sysctl", sysctlArgs),
    run("ps", ["-axo", "pid=,rss=,comm="]),
    run("df", ["-k", home]),
    cacheSize(run, "npm download cache", `${home}/.npm/_cacache`),
    cacheSize(run, "pip download cache", `${home}/Library/Caches/pip`),
  ]);
  const sysctl = sysctlText === null ? null : parseSysctl(sysctlText);
  const readAt = Date.now();
  return {
    readAt,
    hostname: hostname(),
    cores: sysctl?.cores ?? availableParallelism(),
    load: sysctl?.load.length ? sysctl.load : loadavg(),
    swap: sysctl?.swap ?? null,
    disk: dfText === null ? null : parseDf(dfText),
    apps: psText === null ? [] : rankProcessGroups(parsePs(psText)),
    caches: [npm, pip].filter((row) => row !== null),
    history: history.filter((row) => row.at >= readAt - WINDOW),
  };
}
