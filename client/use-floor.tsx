import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  getPaseoClient,
  useHosts,
  usePaseo,
  type PluginSubscriptionState,
} from "@getpaseo/plugin/client";
import { errorMessage } from "../shared/errors.js";
import { openPaseoDirectory } from "../shared/paseo-directory.js";
import { floorSnapshot, floorsOf, shownFloor, waitingOn, type Floor } from "./floors.js";
import { useDeviceSwitch } from "./use-device-switch.js";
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
  /** The page of every host's agents is shown in place of a floor; choosing a floor leaves it. */
  overview: boolean;
  showOverview(): void;
}

/**
 * The floors of the app's hosts and the one this device looks at: the one it looked at last
 * (kept on the device), the office's own before any was chosen or while that host is offline.
 */
export function useFloors(home: { id: string; label: string }): FloorChoice {
  const hosts = useHosts();
  const kept = useDeviceSwitch("floor", "");
  const [picked, pick] = useState<string | null>(null);
  const [overview, setOverview] = useState(false);
  const showOverview = useCallback(() => setOverview(true), []);
  const { id, label } = home;
  const floors = useMemo(() => floorsOf({ id, label }, hosts), [id, label, hosts]);
  const floor = shownFloor(floors, picked ?? (kept.on || null));
  const { set } = kept;
  const choose = useCallback(
    (next: string) => {
      pick(next);
      setOverview(false);
      set(next === id ? "" : next);
    },
    [id, set],
  );
  return useMemo(
    () => ({ floors, floor, choose, overview: overview && floors.length > 1, showOverview }),
    [floors, floor, choose, overview, showOverview],
  );
}

const CONNECTING: PluginSubscriptionState = { status: "connecting" };
const LIVE: PluginSubscriptionState = { status: "live" };
// Loaded and empty while the host is asked: the floor stays drawn, so the 3D scene is not built
// again.
const WAITING: OfficeState = {
  state: EMPTY_OFFICE,
  loaded: true,
  subscription: CONNECTING,
  chat: null,
};

/** The other hosts' floors, by host id, and a way to ask a host again whose list ended. */
export interface FloorOffices {
  offices: ReadonlyMap<string, OfficeState>;
  reopen(serverId: string): void;
}

const NO_OFFICES: FloorOffices = { offices: new Map(), reopen: () => undefined };
const FloorOfficesContext = createContext<FloorOffices>(NO_OFFICES);
export const FloorOfficesProvider = FloorOfficesContext.Provider;

/**
 * Every other online host's floor, read from that host by the app while the office is open: its
 * agents and workspaces as they change. Kept for all of them, not only the floor shown, so a
 * floor's button can say who waits there and a change of floor finds its people already known.
 * A list the host ends is an error: `reopen` asks that host again.
 */
export function useFloorOffices(floors: readonly Floor[]): FloorOffices {
  const [offices, setOffices] = useState<ReadonlyMap<string, OfficeState>>(NO_OFFICES.offices);
  const latest = useRef(offices);
  latest.current = offices;
  const closers = useRef(new Map<string, () => void>());
  const put = useCallback((serverId: string, change: (before: OfficeState) => OfficeState) => {
    setOffices((all) => new Map(all).set(serverId, change(all.get(serverId) ?? WAITING)));
  }, []);
  const start = useCallback(
    (serverId: string): (() => void) => {
      let current = true;
      let stop: (() => Promise<void>) | null = null;
      const fail = (error: unknown) => {
        if (!current) return;
        put(serverId, (before) => ({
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
              put(serverId, () => ({
                state: floorSnapshot(view),
                loaded: true,
                subscription: LIVE,
                chat: null,
              }));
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
      put(serverId, () => WAITING);
      void open();
      return () => {
        current = false;
        void stop?.().catch(() => undefined);
      };
    },
    [put],
  );
  const wanted = floors
    .filter((floor) => !floor.home && floor.online)
    .map((floor) => floor.id)
    .join("\n");
  useEffect(() => {
    const ids = new Set(wanted === "" ? [] : wanted.split("\n"));
    const open = closers.current;
    const gone = [...open.keys()].filter((serverId) => !ids.has(serverId));
    for (const serverId of gone) {
      open.get(serverId)?.();
      open.delete(serverId);
    }
    if (gone.length > 0) {
      setOffices((all) => new Map([...all].filter(([serverId]) => ids.has(serverId))));
    }
    for (const serverId of ids) if (!open.has(serverId)) open.set(serverId, start(serverId));
  }, [wanted, start]);
  useEffect(() => {
    const open = closers.current;
    return () => {
      for (const close of open.values()) close();
      open.clear();
    };
  }, []);
  const reopen = useCallback(
    (serverId: string) => {
      if (latest.current.get(serverId)?.subscription.status !== "error") return;
      closers.current.get(serverId)?.();
      closers.current.set(serverId, start(serverId));
    },
    [start],
  );
  return useMemo(() => ({ offices, reopen }), [offices, reopen]);
}

/** Another host's floor as the office's state; null for the office's own, which its server sends. */
export function useFloorOffice(serverId: string | null): OfficeState | null {
  const { offices } = useContext(FloorOfficesContext);
  return serverId === null ? null : (offices.get(serverId) ?? WAITING);
}

/** What is known of each other host, by host id: its state and whether its list has come. */
export function useFloorOfficesKnown(): ReadonlyMap<
  string,
  { state: OfficeState["state"]; status: string }
> {
  const { offices } = useContext(FloorOfficesContext);
  return useMemo(
    () =>
      new Map(
        [...offices].map(([serverId, office]) => [
          serverId,
          { state: office.state, status: office.subscription.status },
        ]),
      ),
    [offices],
  );
}

/** How many agents wait on the person on each other host's floor, by host id. */
export function useFloorsWaiting(): ReadonlyMap<string, number> {
  const { offices } = useContext(FloorOfficesContext);
  return useMemo(
    () => new Map([...offices].map(([serverId, office]) => [serverId, waitingOn(office.state)])),
    [offices],
  );
}
