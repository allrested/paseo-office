import { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  getPaseoClient,
  useHosts,
  usePaseo,
  type PluginSubscriptionState,
} from "@getpaseo/plugin/client";
import { errorMessage } from "../shared/errors.js";
import { openPaseoDirectory } from "../shared/paseo-directory.js";
import { floorSnapshot, floorsOf, shownFloor, type Floor } from "./floors.js";
import { EMPTY_OFFICE } from "./office-state.js";
import type { OfficeState } from "./use-office.js";

/** The floor shown, as the views under the office read it. */
export interface FloorShown {
  /** The host whose floor is shown, when it is not the office's own; null on the office's own. */
  host: string | null;
  /** 1 for the office's own floor. */
  number: number;
  label: string;
  /** How many floors there are. */
  count: number;
}

const OWN_FLOOR: FloorShown = { host: null, number: 1, label: "", count: 1 };
const FloorContext = createContext<FloorShown>(OWN_FLOOR);
export const FloorShownProvider = FloorContext.Provider;

/** The floor shown: the office's own where no provider says otherwise. */
export function useFloorShown(): FloorShown {
  return useContext(FloorContext);
}

/** The other host whose floor is shown; null on the office's own floor. */
export function useFloorHost(): string | null {
  return useContext(FloorContext).host;
}

/** A choice of floors as the context has it. */
export function floorShownOf(choice: FloorChoice): FloorShown {
  const { floor, floors } = choice;
  return {
    host: floor.home ? null : floor.id,
    number: floor.number,
    label: floor.label,
    count: floors.length,
  };
}

/**
 * The Paseo API of the host whose floor is shown: an agent on another host's floor is opened,
 * answered and written to on the host that owns it.
 */
export function useFloorPaseo(): ReturnType<typeof usePaseo> {
  const own = usePaseo();
  const other = useFloorHost();
  return useMemo(
    () => (other === null ? own : (getPaseoClient(other) as ReturnType<typeof usePaseo>)),
    [own, other],
  );
}

export interface FloorChoice {
  floors: readonly Floor[];
  floor: Floor;
  choose(id: string): void;
}

/** The floors of the app's hosts and the one this device looks at; the office's own at first. */
export function useFloors(home: { id: string; label: string }): FloorChoice {
  const hosts = useHosts();
  const [chosen, choose] = useState<string | null>(null);
  const { id, label } = home;
  const floors = useMemo(() => floorsOf({ id, label }, hosts), [id, label, hosts]);
  const floor = shownFloor(floors, chosen);
  return useMemo(() => ({ floors, floor, choose }), [floors, floor]);
}

const CONNECTING: PluginSubscriptionState = { status: "connecting" };
const LIVE: PluginSubscriptionState = { status: "live" };
// Loaded and empty while the host is asked: the floor stays drawn, so the 3D scene is not built
// again; the people of the floor left walk out and the other floor's walk in.
const WAITING: OfficeState = {
  state: EMPTY_OFFICE,
  loaded: true,
  subscription: CONNECTING,
  chat: null,
};

/**
 * Another host's floor, read from that host by the app: its agents and workspaces as they change.
 * Null for the office's own floor, which its server sends. A list the host ends is an error: the
 * floor is opened again by choosing it again.
 */
export function useFloorOffice(serverId: string | null): OfficeState | null {
  const [office, setOffice] = useState<OfficeState>(WAITING);
  useEffect(() => {
    setOffice(WAITING);
    if (serverId === null) return undefined;
    let current = true;
    let stop: (() => Promise<void>) | null = null;
    const fail = (error: unknown) => {
      if (!current) return;
      setOffice((before) => ({
        ...before,
        subscription: { status: "error", error: new Error(errorMessage(error)) },
      }));
    };
    const open = async () => {
      try {
        const opened = await openPaseoDirectory(
          getPaseoClient(serverId),
          (view) => {
            if (!current) return;
            setOffice({ state: floorSnapshot(view), loaded: true, subscription: LIVE, chat: null });
          },
          () => undefined,
          () => fail("the host stopped sending its agents"),
        );
        if (current) stop = opened;
        else await opened().catch(() => undefined);
      } catch (error) {
        fail(error);
      }
    };
    void open();
    return () => {
      current = false;
      void stop?.().catch(() => undefined);
    };
  }, [serverId]);
  return serverId === null ? null : office;
}
