// The office surface's hooks for the floor shown: which host's office it is, what goes with a
// change of floor, and the page of every host over it. The surface itself is office-surface.tsx.
import type { PluginTheme } from "@getpaseo/plugin";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import type { OfficeAgent } from "../shared/contracts.js";
import { AllHostsList } from "./all-hosts.js";
import { waitingOn } from "./floors.js";
import type { OfficeStyles } from "./styles.js";
import type { ColumnState } from "./use-column.js";
import { useFloorActivity } from "./use-floor-activity.js";
import { useFloorHost, useFloorOffice, type FloorChoice } from "./use-floor.js";
import { useOffice, type OfficeState } from "./use-office.js";

const NO_AGENTS: readonly OfficeAgent[] = [];

/**
 * The floor shown and whether it changes still. The office's own floor comes from its server;
 * another host's is read from that host, with what its running agents are at. In error or
 * closed the data is frozen. `live` is for what this host's server keeps (boards, cards,
 * readings): offered on its own floor only.
 */
export function useShownOffice() {
  const home = useOffice();
  const floorHost = useFloorHost();
  const away = useFloorOffice(floorHost);
  const lines = useFloorActivity(
    floorHost,
    away?.state.agents ?? NO_AGENTS,
    away?.subscription.status === "live",
  );
  const withLines = useMemo(
    () => (away === null ? null : { ...away, state: { ...away.state, activity: lines } }),
    [away, lines],
  );
  const office = withLines ?? home;
  const floorLive =
    office.subscription.status !== "error" && office.subscription.status !== "closed";
  const homeWaiting = useMemo(() => waitingOn(home.state), [home.state]);
  return {
    office,
    floorHost,
    floorLive,
    live: floorLive && withLines === null,
    homeWaiting,
    homeState: home.state,
  };
}

/**
 * The team chat's window. The chat is this host's: on another host's floor the window is shut
 * and `onTeam`, the toolbar's button, is absent.
 */
export function useTeamWindow(floorHost: string | null) {
  const [open, setOpen] = useState(false);
  const openTeam = useCallback(() => setOpen((value) => !value), []);
  const closeTeam = useCallback(() => setOpen(false), []);
  const home = floorHost === null;
  return { teamOpen: open && home, openTeam, closeTeam, onTeam: home ? openTeam : undefined };
}

/**
 * A row of the page of every host: its floor is chosen, and the agent is selected once that floor
 * is the one shown and knows the agent. The wish is dropped when nothing can be opened: the floor
 * has its list and the agent is not on it, or another floor is shown.
 */
export function useAllHostsJump(
  choice: FloorChoice,
  // Helpers included: a helper with a permission is listed there.
  openable: { has(agentId: string): boolean },
  office: Pick<OfficeState, "loaded" | "subscription">,
  select: (agentId: string) => void,
): (floorId: string, agentId: string) => void {
  const [wanted, setWanted] = useState<{ floorId: string; agentId: string } | null>(null);
  const { choose, floor, overview } = choice;
  // The floor's list has come, or will not: an agent not in it cannot be opened.
  const ready = office.loaded && office.subscription.status !== "connecting";
  useEffect(() => {
    if (wanted === null || overview) return;
    const there = floor.id === wanted.floorId;
    const known = there && openable.has(wanted.agentId);
    if (there && !known && !ready) return;
    setWanted(null);
    if (known) select(wanted.agentId);
  }, [wanted, overview, floor.id, openable, ready, select]);
  return useCallback(
    (floorId: string, agentId: string) => {
      setWanted({ floorId, agentId });
      choose(floorId);
    },
    [choose],
  );
}

/** The floor, and over it the page of every host's agents while that is chosen. */
export function FloorOrAllHosts({
  choice,
  children,
  ...page
}: {
  choice: FloorChoice;
  home: OfficeState["state"];
  touch: boolean;
  theme: PluginTheme;
  styles: OfficeStyles;
  onOpen(floorId: string, agentId: string): void;
  children: ReactNode;
}) {
  // The floor stays mounted under the page: a 3D scene taken down is built again from nothing.
  return (
    <>
      <View style={choice.overview ? page.styles.hidden : KEPT_FLOOR}>{children}</View>
      {choice.overview ? <AllHostsList floors={choice.floors} {...page} /> : null}
    </>
  );
}

/**
 * A session open on the floor left names an agent the floor shown has not: every one is closed.
 * One at a time, each from the state the last close left, because a close reads the tabs it was
 * made with.
 */
export function useFloorChangeClosesSessions(column: ColumnState, floorHost: string | null): void {
  const { sessions, closeSession } = column;
  const shown = useRef(floorHost);
  const closing = useRef(false);
  useEffect(() => {
    if (shown.current !== floorHost) {
      shown.current = floorHost;
      closing.current = true;
    }
    if (!closing.current) return;
    if (sessions.length === 0) closing.current = false;
    else closeSession(sessions[0]);
  }, [floorHost, sessions, closeSession]);
}

const KEPT_FLOOR = { flex: 1, minHeight: 0 } as const;
