import type { OfficeAgent } from "../shared/contracts.js";

// When each request was asked. A request carries no time, and Paseo flags no attention for one,
// so the directory times a wait from the agent's last change (see stateTimes in
// shared/directory.ts): right until anything else changes the agent while it waits. The
// permission hook hears every request as it is asked, and that moment is kept here.
// The office stores these times on the agent (shared/agent-facts.ts), for an office on another
// host and for itself: after a restart of the plugin, a stored time stands for a request it has
// not heard.

/** The requests whose time is kept for one agent, the newest: far more than wait at once. */
export const ASKED_KEPT = 20;

export interface AskedTimes {
  /** A request was asked of its user at `at`, in ms. */
  heard(agentId: string, requestId: string, at: number): void;
  /**
   * The agents the directory lists, each waiting one timed from the oldest of its pending
   * requests that has a time. The times of an agent that is not listed are dropped.
   */
  settle(agents: readonly OfficeAgent[]): OfficeAgent[];
  /**
   * When each of an agent's pending requests was asked, by request id: as the office heard it,
   * else as stored on the agent. A request with neither is absent.
   */
  pending(agent: OfficeAgent): Record<string, number>;
  /** Every time kept for an agent's requests, answered ones too: what was heard, by request id. */
  kept(agentId: string): Record<string, number>;
}

export function createAskedTimes(): AskedTimes {
  const asked = new Map<string, Map<string, number>>();
  function pending(agent: OfficeAgent): Record<string, number> {
    const mine = asked.get(agent.id);
    const stored = agent.facts?.asked ?? {};
    const times: Record<string, number> = {};
    for (const { id } of agent.permissions) {
      const at = mine?.get(id) ?? (Object.hasOwn(stored, id) ? stored[id] : undefined);
      if (at !== undefined) times[id] = at;
    }
    return times;
  }
  return {
    pending,
    kept: (agentId) => Object.fromEntries(asked.get(agentId) ?? []),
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
        const times = Object.values(pending(agent));
        if (times.length === 0) return agent;
        return { ...agent, permissionSince: new Date(Math.min(...times)).toISOString() };
      });
    },
  };
}
