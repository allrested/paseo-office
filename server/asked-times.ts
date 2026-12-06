import type { OfficeAgent } from "../shared/contracts.js";

// When each request was asked. A request carries no time, and Paseo flags no attention for one,
// so the directory times a wait from the agent's last change (see stateTimes in
// shared/directory.ts): right until anything else changes the agent while it waits. The
// permission hook hears every request as it is asked, and that moment is kept here.
// Nothing is kept across a restart of the plugin: a request from before one keeps the
// directory's time.

/** The requests whose time is kept for one agent, the newest: far more than wait at once. */
export const ASKED_KEPT = 20;

export interface AskedTimes {
  /** A request was asked of its user at `at`, in ms. */
  heard(agentId: string, requestId: string, at: number): void;
  /**
   * The agents the directory lists, each waiting one timed from the oldest of its pending
   * requests that was heard. The times of an agent that is not listed are dropped.
   */
  settle(agents: readonly OfficeAgent[]): OfficeAgent[];
}

export function createAskedTimes(): AskedTimes {
  const asked = new Map<string, Map<string, number>>();
  return {
    heard(agentId, requestId, at) {
      const mine = asked.get(agentId) ?? new Map<string, number>();
      asked.set(agentId, mine);
      // A provider may count its requests from one in each turn: the later asking is the one
      // that waits. Set again, the id is also the newest kept.
      mine.delete(requestId);
      mine.set(requestId, at);
      if (mine.size > ASKED_KEPT) mine.delete(mine.keys().next().value as string);
    },
    settle(agents) {
      const listed = new Set(agents.map((agent) => agent.id));
      for (const agentId of asked.keys()) if (!listed.has(agentId)) asked.delete(agentId);
      return agents.map((agent) => {
        const mine = asked.get(agent.id);
        if (mine === undefined) return agent;
        const heard = agent.permissions.flatMap((request) => mine.get(request.id) ?? []);
        if (heard.length === 0) return agent;
        return { ...agent, permissionSince: new Date(Math.min(...heard)).toISOString() };
      });
    },
  };
}
