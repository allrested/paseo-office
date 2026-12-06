import { getPaseoClient } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ACTIVITY_TAIL_LIMIT } from "../shared/activity-line.js";
import type { OfficeAgent } from "../shared/contracts.js";
import { startFloorActivity, type FloorLines } from "./floor-activity.js";
import { listenForPageShown, pageHidden } from "./web-env.web.js";

const NO_LINES: FloorLines = {};

/**
 * What the running agents of another host's floor are at, by agent id. That host's office
 * cannot be asked (a plugin reaches only its own host), so the app reads each running agent's
 * newest timeline items from the host itself while that floor is shown and its list is live.
 * Nothing is read for the office's own floor (`serverId` null): its server sends those lines.
 */
export function useFloorActivity(
  serverId: string | null,
  agents: readonly OfficeAgent[],
  live: boolean,
): FloorLines {
  const [told, setTold] = useState<{ host: string; lines: FloorLines } | null>(null);
  const running = useRef<readonly string[]>([]);
  running.current = useMemo(
    () => agents.filter((agent) => agent.status === "running").map((agent) => agent.id),
    [agents],
  );
  useEffect(() => {
    if (serverId === null || !live) return undefined;
    const paseo = getPaseoClient(serverId);
    const activity = startFloorActivity({
      running: () => running.current,
      tail: async (agentId) => {
        const page = await paseo.agents
          .ref(agentId)
          .timeline.refetch({ direction: "tail", limit: ACTIVITY_TAIL_LIMIT });
        return page.entries.map((entry) => entry.item);
      },
      hidden: pageHidden,
      setTimeout: (run, ms) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
      onChange: (lines) => setTold({ host: serverId, lines }),
    });
    const unlisten = listenForPageShown(activity.wake);
    return () => {
      unlisten();
      activity.stop();
    };
  }, [serverId, live]);
  return told !== null && told.host === serverId ? told.lines : NO_LINES;
}
