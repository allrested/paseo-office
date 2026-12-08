import type { CleanupResult } from "../../shared/contracts.js";
import { errorMessage } from "../errors.js";
import type { ProcReader } from "./proc.js";

/** How long a closed runtime's processes get to end before what is left is stopped. */
export const RUNTIME_EXIT_WAIT_MS = 500;
export const RUNTIME_EXIT_CHECKS = 6;

/** Fixed texts: what a result says never carries anything read from a process. */
export const NOT_PERMITTED = "The system did not permit stopping a process this agent left running";
export const AGENT_MOVED =
  "The agent is no longer closed, so nothing more was stopped; clean up again once it is closed";
export const PENDING_REQUEST =
  "This agent has a request waiting for you; answer it before cleaning up";
export const DAEMON_OWN =
  "This agent's id is the daemon's own: its processes cannot be told from the daemon's";
export const UNKNOWN_AGENT = "This host does not know the agent";
export const NOT_RESUMABLE = "This agent has no saved session to resume, so it stays open";
export const NOT_IDLE = "The agent is not idle; clean up once its turn has ended";
export const SIGNAL_FAILED = "A process this agent left running could not be stopped";
/** Said with an ok result: the runtime was closed, but this host cannot see its provider exit. */
export const UNVERIFIED_CLOSE =
  "The runtime was closed. This host cannot see the agent's provider process, so whether it ended is not verified.";

export interface CleanupAgent {
  status: string;
  /** Whether a closed runtime can be resumed by the next prompt. */
  resumable: boolean;
  /** Whether a request (a permission) waits on the owner: closing the runtime would lose it. */
  pending: boolean;
}

export interface CleanupPorts {
  /** Where the host's processes are read from: /proc on Linux, `ps` on a Mac. */
  proc: ProcReader;
  /** The office's own process: it and its ancestors are never signalled. */
  selfPid: number;
  /** Milliseconds since 1970 now; a process that started after the press is never signalled. */
  now(): number;
  /** Null when this daemon does not know the id. */
  agent(agentId: string): Promise<CleanupAgent | null>;
  closeRuntime(agentId: string): Promise<void>;
  /** Asks a process to end (SIGTERM). */
  stop(pid: number): void;
  sleep(ms: number): Promise<void>;
}

/** A pid worth signalling: a plain integer above 1, so never init, a group or a negative pid. */
function signallable(pid: number): boolean {
  return Number.isSafeInteger(pid) && pid > 1;
}

/**
 * The agent ids in the environments of the office's own process and its ancestors. A daemon
 * started from an agent's shell inherits that agent's id, and so does every child of the daemon
 * that does not set its own, other plugins' subprocesses among them.
 */
function daemonAgentIds(ports: CleanupPorts): Promise<Set<string>> {
  return ports.proc.chainAgentIds(ports.selfPid);
}

/**
 * The processes the agent left, but not the office's own or its ancestors, and not one that began
 * at or after one second before the press second: both clocks are truncated to the second, so a
 * start can read up to a second early, and a resumed agent's new process is not a leftover. A start
 * the reader could not give is no reason to refuse here (only a Linux without a boot time), and
 * then the agent must read closed, not idle, before each signal.
 */
async function leftovers(ports: CleanupPorts, agentId: string, pressedAt: number) {
  const protectedPids = await ports.proc.ancestors(ports.selfPid);
  const processes = await ports.proc.agentProcesses(agentId);
  const pressSecond = Math.floor(pressedAt / 1000) * 1000;
  return processes.filter(
    (process) =>
      process.agentId === agentId &&
      signallable(process.pid) &&
      process.pid !== ports.selfPid &&
      !protectedPids.has(process.pid) &&
      (process.startedAt === undefined || process.startedAt < pressSecond - 1000),
  );
}

/** Whether the agent is still where the clean-up found it: closed, or just closed by it and not at work. */
async function stillClean(ports: CleanupPorts, agentId: string, closedByUs: boolean) {
  const agent = await ports.agent(agentId);
  if (agent === null || agent.pending) return false;
  return agent.status === "closed" || (closedByUs && agent.status === "idle");
}

type Stopped = "done" | "moved" | "not permitted" | "failed";

/**
 * Asks each process the agent left to end. For each: the pid's identity is read and must be what
 * it was when listed (unreadable is no match), then the agent is read again and must still be
 * closed, and the signal follows with nothing awaited in between.
 */
async function stopLeftovers(
  ports: CleanupPorts,
  agentId: string,
  pressedAt: number,
  closedByUs: boolean,
): Promise<Stopped> {
  const found = await leftovers(ports, agentId, pressedAt);
  let denied = false;
  let failed = false;
  for (const process of found) {
    const now = await ports.proc.startOf(process.pid);
    if (now === null || now === "" || now !== process.startTime) continue;
    // Without a start time to prove the process is older than the press, idle is not enough.
    const idleOk = closedByUs && process.startedAt !== undefined;
    if (!(await stillClean(ports, agentId, idleOk))) return "moved";
    try {
      ports.stop(process.pid);
    } catch (error) {
      const text = `${(error as { code?: unknown } | null)?.code ?? ""} ${errorMessage(error)}`;
      // Only ESRCH means it is gone, which is what was asked.
      if (text.includes("ESRCH")) continue;
      if (text.includes("EPERM")) denied = true;
      else failed = true;
    }
  }
  if (denied) return "not permitted";
  return failed ? "failed" : "done";
}

async function waitForExit(ports: CleanupPorts, agentId: string, pressedAt: number) {
  for (let check = 0; check < RUNTIME_EXIT_CHECKS; check += 1) {
    if ((await leftovers(ports, agentId, pressedAt)).length === 0) return;
    await ports.sleep(RUNTIME_EXIT_WAIT_MS);
  }
}

/**
 * Frees what one agent holds. An idle agent's runtime is closed through Paseo, so its provider
 * and its tools end together and the next prompt resumes them; whatever outlives that, and
 * whatever an already closed agent left, is asked to end. An agent at work is left alone, and so
 * is one with a request waiting on the owner, and an id this daemon does not know: its processes
 * may be another daemon's. An id the daemon's own chain carries is refused: its processes include
 * the daemon's children. The agent is read again before each signal, since a prompt or a schedule
 * can resume it between the press and the signal.
 */
export async function cleanUpAgent(ports: CleanupPorts, agentId: string): Promise<CleanupResult> {
  const fail = (error: string): CleanupResult => ({ agentId, ok: false, error });
  const pressedAt = ports.now();
  try {
    if ((await daemonAgentIds(ports)).has(agentId)) {
      return fail(DAEMON_OWN);
    }
    const agent = await ports.agent(agentId);
    if (agent === null) return fail(UNKNOWN_AGENT);
    let closedByUs = false;
    let unverified = false;
    if (agent.status === "idle") {
      if (agent.pending) return fail(PENDING_REQUEST);
      if (!agent.resumable) {
        return fail(NOT_RESUMABLE);
      }
      await ports.closeRuntime(agentId);
      closedByUs = true;
      await waitForExit(ports, agentId, pressedAt);
      // Where the provider's process is not seen, its exit is not verified, orphan or none.
      unverified = !ports.proc.treeKnown;
    } else if (agent.status !== "closed") {
      return fail(NOT_IDLE);
    }
    const outcome = await stopLeftovers(ports, agentId, pressedAt, closedByUs);
    if (outcome === "moved") return fail(AGENT_MOVED);
    if (outcome === "not permitted") return fail(NOT_PERMITTED);
    if (outcome === "failed") return fail(SIGNAL_FAILED);
    return unverified
      ? { agentId, ok: true, error: null, note: UNVERIFIED_CLOSE }
      : { agentId, ok: true, error: null };
  } catch (error) {
    return fail(errorMessage(error));
  }
}
