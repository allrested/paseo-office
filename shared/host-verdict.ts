import type { Machine } from "./contracts.js";
import type { HostDetails } from "./host-details.js";
import {
  cleanupOffered,
  formatBytes,
  memoryPercent,
  memoryTone,
  type HostTone,
} from "./machine-text.js";

export interface HostVerdict {
  tone: HostTone;
  /** Why the host is slow, in one line. */
  text: string;
  /** What to do about it, in one line; null when there is nothing to say. */
  suggestion: string | null;
}

const GIB = 1024 ** 3;
const SWAP_MIN_BYTES = GIB;
const SWAP_MIN_SHARE = 0.25;
const DISK_MIN_SHARE = 0.1;
const DISK_MIN_BYTES = 5 * GIB;
const CPU_BUSY = 90;

const FREE_MEMORY = "Close apps you do not need";

/** The idle agents that hold memory and that the card itself offers to clean up. */
function idleHolding(machine: Machine) {
  return machine.agents.filter(
    (agent) => agent.status === "idle" && agent.rssBytes > 0 && cleanupOffered(machine, agent),
  );
}

/** What to suggest against a tight memory: the idle sessions' clean-up when there is one. */
function memorySuggestion(machine: Machine): string {
  const idle = idleHolding(machine);
  if (idle.length === 0) return FREE_MEMORY;
  const held = idle.reduce((sum, agent) => sum + agent.rssBytes, 0);
  const sessions = idle.length === 1 ? "1 idle session holds" : `${idle.length} idle sessions hold`;
  return `${sessions} ${formatBytes(held)}: clean up`;
}

function memoryVerdict(machine: Machine): HostVerdict | null {
  const { pressure } = machine;
  // A Mac is judged by its pressure alone: Activity Monitor's figure runs high on a healthy Mac, so
  // a Mac whose pressure was not read has no memory verdict. `perAgent` is set on a Mac's reading
  // and on no other.
  if (pressure === undefined && machine.perAgent !== undefined) return null;
  if (pressure !== undefined) {
    if (pressure === "normal") return null;
    return {
      tone: pressure === "critical" ? "danger" : "warning",
      text: pressure === "critical" ? "Memory pressure is critical" : "Memory pressure is high",
      suggestion: memorySuggestion(machine),
    };
  }
  const percent = memoryPercent(machine);
  const tone = memoryTone(percent);
  if (percent === null || tone === "muted") return null;
  return { tone, text: `Memory is ${percent}% full`, suggestion: memorySuggestion(machine) };
}

function swapVerdict(machine: Machine, details: HostDetails | null): HostVerdict | null {
  const swap = details?.swap;
  if (!swap || swap.total <= 0) return null;
  if (swap.used <= SWAP_MIN_BYTES || swap.used / swap.total <= SWAP_MIN_SHARE) return null;
  return {
    tone: "warning",
    text: `Swap in use: ${formatBytes(swap.used)}`,
    suggestion: memorySuggestion(machine),
  };
}

function diskVerdict(details: HostDetails | null): HostVerdict | null {
  const disk = details?.disk;
  if (!disk || disk.total <= 0) return null;
  if (disk.available >= DISK_MIN_BYTES && disk.available / disk.total >= DISK_MIN_SHARE) {
    return null;
  }
  return {
    tone: "warning",
    text: `Disk almost full: ${formatBytes(disk.available)} free`,
    suggestion: "Free up disk space",
  };
}

function cpuVerdict(machine: Machine): HostVerdict | null {
  if (machine.cpuPercent === null || machine.cpuPercent <= CPU_BUSY) return null;
  return {
    tone: "warning",
    text: `CPU is at ${machine.cpuPercent}%`,
    suggestion: "See the largest processes under System",
  };
}

/**
 * Why the host is slow, the first cause that applies: memory pressure, then swap, then disk, then
 * CPU. Null when it is healthy. There is no reading on Windows, so no verdict there. Swap and disk
 * come from the host's details, which may not have been read yet.
 */
export function hostVerdict(machine: Machine, details: HostDetails | null): HostVerdict | null {
  return (
    memoryVerdict(machine) ??
    swapVerdict(machine, details) ??
    diskVerdict(details) ??
    cpuVerdict(machine)
  );
}
