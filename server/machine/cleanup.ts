import type { CleanupResult } from "../../shared/contracts.js";
import { errorMessage } from "../errors.js";
import type { ProcReader } from "./proc.js";

/** How long a closed runtime's processes get to end before what is left is stopped. */
export const RUNTIME_EXIT_WAIT_MS = 500;
export const RUNTIME_EXIT_CHECKS = 6;

export interface CleanupAgent {
  status: string;
  /** Whether a closed runtime can be resumed by the next prompt. */
  resumable: boolean;
}

export interface CleanupPorts {
  /** Where the host's processes are read from: /proc on Linux, `ps` on a Mac. */
  proc: ProcReader;
  /** The office's own process: it and its ancestors are never signalled. */
  selfPid: number;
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

async function leftovers(ports: CleanupPorts, agentId: string) {
  const protectedPids = await ports.proc.ancestors(ports.selfPid);
  const processes = await ports.proc.agentProcesses(agentId);
  return processes.filter(
    (process) =>
      process.agentId === agentId &&
      signallable(process.pid) &&
      process.pid !== ports.selfPid &&
      !protectedPids.has(process.pid),
  );
}

/**
 * Asks each process the agent left to end, unless its pid now names another process. The identity
 * is read again just before the signal; an identity that cannot be read is no match.
 */
async function stopLeftovers(ports: CleanupPorts, agentId: string): Promise<void> {
  for (const process of await leftovers(ports, agentId)) {
    const now = await ports.proc.startOf(process.pid);
    if (now === null || now === "" || now !== process.startTime) continue;
    try {
      ports.stop(process.pid);
    } catch {
      // It ended on its own, or it is not ours to signal: it is left as it is.
    }
  }
}

async function waitForExit(ports: CleanupPorts, agentId: string): Promise<void> {
  for (let check = 0; check < RUNTIME_EXIT_CHECKS; check += 1) {
    if ((await leftovers(ports, agentId)).length === 0) return;
    await ports.sleep(RUNTIME_EXIT_WAIT_MS);
  }
}

/**
 * Frees what one agent holds. An idle agent's runtime is closed through Paseo, so its provider
 * and its tools end together and the next prompt resumes them; whatever outlives that, and
 * whatever an already closed agent left, is asked to end. An agent at work is left alone, and so
 * is an id this daemon does not know: its processes may be another daemon's. An id the daemon's
 * own chain carries is refused: its processes include the daemon's children.
 */
export async function cleanUpAgent(ports: CleanupPorts, agentId: string): Promise<CleanupResult> {
  const fail = (error: string): CleanupResult => ({ agentId, ok: false, error });
  try {
    if ((await daemonAgentIds(ports)).has(agentId)) {
      return fail(
        "This agent's id is the daemon's own: its processes cannot be told from the daemon's",
      );
    }
    const agent = await ports.agent(agentId);
    if (agent === null) return fail("This host does not know the agent");
    if (agent.status === "idle") {
      if (!agent.resumable) {
        return fail("This agent has no saved session to resume, so it stays open");
      }
      await ports.closeRuntime(agentId);
      await waitForExit(ports, agentId);
    } else if (agent.status !== "closed") {
      return fail("The agent is not idle; clean up once its turn has ended");
    }
    await stopLeftovers(ports, agentId);
    return { agentId, ok: true, error: null };
  } catch (error) {
    return fail(errorMessage(error));
  }
}
