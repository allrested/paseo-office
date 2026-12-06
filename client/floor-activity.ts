import {
  ACTIVITY_INTERVAL_MS,
  describeActivity,
  type ActivityItem,
} from "../shared/activity-line.js";

/** The "doing now" line of each running agent of a floor that has one, by agent id. */
export type FloorLines = Readonly<Record<string, string>>;

export interface FloorActivityPorts {
  /** Ids of the floor's agents running now. */
  running(): readonly string[];
  /** The newest items of an agent's timeline, oldest first, read from the host that owns it. */
  tail(agentId: string): Promise<readonly ActivityItem[]>;
  /** True while nobody can see the page: the reads wait. */
  hidden(): boolean;
  /** Runs `run` once after `ms`; the returned function cancels it. */
  setTimeout(run: () => void, ms: number): () => void;
  onChange(lines: FloorLines): void;
}

export interface FloorActivity {
  /** Reads now, unless a read is at work: for when the page is seen again. */
  wake(): void;
  stop(): void;
}

function sameLines(left: FloorLines, right: FloorLines): boolean {
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => left[key] === right[key]);
}

/**
 * Reads what the running agents of another host's floor are at, as the office's server does for
 * its own host: now, then five seconds after each round ended, one agent after another. A read
 * that fails leaves the agent the line it had. Only a change is told.
 */
export function startFloorActivity(ports: FloorActivityPorts): FloorActivity {
  let stopped = false;
  let reading = false;
  let cancel: (() => void) | null = null;
  let told: FloorLines = {};

  async function round(): Promise<void> {
    const next: Record<string, string> = {};
    for (const agentId of ports.running()) {
      if (stopped) return;
      try {
        const line = describeActivity(await ports.tail(agentId));
        if (line !== null) next[agentId] = line;
      } catch {
        const kept = told[agentId];
        if (kept !== undefined) next[agentId] = kept;
      }
    }
    if (stopped || sameLines(told, next)) return;
    told = next;
    ports.onChange(next);
  }

  async function read(): Promise<void> {
    cancel?.();
    cancel = null;
    if (stopped || reading || ports.hidden()) return;
    reading = true;
    await round();
    reading = false;
    if (!stopped && !ports.hidden()) {
      cancel = ports.setTimeout(() => void read(), ACTIVITY_INTERVAL_MS);
    }
  }

  void read();
  return {
    wake: () => void read(),
    stop() {
      stopped = true;
      cancel?.();
      cancel = null;
    },
  };
}
