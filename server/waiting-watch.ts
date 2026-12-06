import type { OfficeAgent } from "../shared/contracts.js";
import { agentTitle } from "../shared/model.js";
import type { Waiting } from "../shared/notify.js";
import { errorMessage } from "./errors.js";
import type { Clock } from "./timers.js";

/** How long a request stays open before its agent is told of: an answer at the desk comes sooner. */
export const WAITING_TELL_MS = 60_000;

export interface WaitingWatchPorts {
  clock: Clock;
  /** Whether anyone is to be told: with nobody, no agent is read. */
  on(): boolean;
  /** Whether a notice may carry a command or a file: the host's streamer mode is off. */
  named(): boolean;
  /** The agent as the office shows it, while it waits on a request; null when it waits on none. */
  waiting(agentId: string): Promise<OfficeAgent | null>;
  waits(waiting: Waiting): void;
  log(message: string): void;
}

/**
 * Tells once of each agent that has waited a while for an answer (a permission, a question, a
 * plan), so its owner hears of it away from the office. It follows the permission hook and reads
 * the agent when the time is up, so it needs no office open. A wait is told once: while one of
 * the requests open at the last look is still open the agent has waited the whole time, and a
 * request that joins them is the same wait.
 */
export interface WaitingWatch {
  /** A request was asked of its user. */
  asked(agentId: string, requestId: string): void;
  stop(): void;
}

export function createWaitingWatch(ports: WaitingWatchPorts): WaitingWatch {
  const { clock } = ports;
  // The look each request still gets, by agent and request, as what cancels it.
  const timers = new Map<string, () => void>();
  // By agent: the requests open when its wait was told of, or was last seen to go on.
  const told = new Map<string, ReadonlySet<string>>();

  async function look(agentId: string, requestId: string): Promise<void> {
    if (!ports.on()) return;
    const agent = await ports.waiting(agentId);
    const open = agent?.permissions ?? [];
    const request = open.find((one) => one.id === requestId);
    if (agent === null || request === undefined) {
      // Answered. With nothing open the wait is over, and the agent's next request starts one.
      if (open.length === 0) told.delete(agentId);
      return;
    }
    const before = told.get(agentId);
    told.set(agentId, new Set(open.map((one) => one.id)));
    if (before !== undefined && open.some((one) => before.has(one.id))) return;
    const asks =
      ports.named() && request.detail ? `${request.title}: ${request.detail}` : request.title;
    ports.waits({ agent: agentTitle(agent), asks });
  }

  return {
    asked(agentId, requestId) {
      const key = `${agentId} ${requestId}`;
      // An id asked again is a new request: a provider may count from one in each turn.
      timers.get(key)?.();
      timers.set(
        key,
        clock.setTimeout(() => {
          timers.delete(key);
          look(agentId, requestId).catch((error: unknown) =>
            ports.log(`[office] waiting watch for ${agentId}: ${errorMessage(error)}`),
          );
        }, WAITING_TELL_MS),
      );
    },
    stop() {
      for (const cancel of timers.values()) cancel();
      timers.clear();
    },
  };
}
