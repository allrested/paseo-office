import { useEffect, useMemo, useRef } from "react";
import type { PluginTheme } from "@getpaseo/plugin";
import type { WeatherScene, IncidentsState, LifeEvent, Machine } from "../../shared/contracts.js";
import { MILESTONES } from "../../shared/trophies.js";
import type { OfficeModel } from "../../shared/model.js";
import { onChatAct } from "../chat-acts.js";
import type { FocusRequest } from "../focus-request.js";
import { NO_RESTS, restsAfter, type Rests } from "../pixel/actors.js";
import {
  PLAN_DESKS,
  floorNote,
  isDarkTheme,
  teamOfRoom,
  worldBoardRows,
  worldChanges,
  worldDuties,
  worldLimits,
  worldWeather,
  worldMachine,
  worldPeople,
  withRestTimes,
  type WorldMemory,
  type WorldPlan,
} from "./adapter.js";
import { useSettings } from "@getpaseo/plugin/client";
import { officeHostSettings, stickyNotesOf } from "../../shared/settings.js";
import { useDeviceSwitch } from "../use-device-switch.js";
import { useFloorShown, type FloorShown } from "../use-floor.js";
import { providersOut } from "../../shared/plan-usage.js";
import { usePlanUsageValue } from "../use-plan-usage.js";
import { useIncidentAlarm } from "./use-incident-alarm.js";
import type { WorldApi } from "./world-api.js";

export interface WorldFeedInput {
  life?: LifeEvent | null;
  model: OfficeModel;
  theme: PluginTheme;
  /** The workspace tab's room; the view starts on its team's desks. */
  focusRoomId: string | null;
  focusRequest: FocusRequest | null;
  /** Whose card is open; the scene marks that person and looks at them. */
  selectedAgentId: string | null;
  /** The host's readings; null when the host has none, and then the server room is furniture. */
  machine: Machine | null;
  /** The stand-up is open: the bell on the meeting table rings once. */
  meeting: boolean;
  weather?: WeatherScene | undefined;
  incidents: IncidentsState | undefined;
  /** The device's Sound switch; null while it is read: nothing is sent then. */
  streetNote?: boolean;
  night?: boolean | undefined;
  sound: boolean | null;
  /** The floor plan the scene was started on: its desks seat the people. */
  plan: WorldPlan;
  /** Agents with an open loop, clash or port alert: their tag is red. */
  warned?: ReadonlySet<string>;
}

/** The scene's change of floor; a scene without one has its people gone at once. */
function changeFloor(scene: WorldApi, before: FloorShown, shown: FloorShown): void {
  if (scene.changeFloor === undefined) {
    scene.clearSessions?.();
    return;
  }
  scene.changeFloor({
    from: before.number,
    to: shown.number,
    count: Math.max(shown.count, before.number, shown.number),
    title: `Floor ${shown.number}`,
    name: shown.label,
  });
}

/**
 * Feeds a started scene: the people, their events, the board, the machine, the incidents, the
 * theme, the Sound switch, the selection and the meeting. `api` is null until the scene has started, and again
 * after it is gone; nothing is sent then. The effects list `api` so the render that starts the
 * scene runs them in the order they are written: the people are seated before the view looks at
 * any. Returns the note about the floor while the scene is up, if any.
 */
export function useWorldFeed(
  api: WorldApi | null,
  {
    model,
    life,
    theme,
    focusRoomId,
    focusRequest,
    selectedAgentId,
    machine,
    meeting,
    weather,
    incidents,
    streetNote,
    night,
    sound,
    plan,
    warned,
  }: WorldFeedInput,
): { note: string | null } {
  // (a ref for useIncidentAlarm's RefObject; the [api] effect below must stay the first effect)
  const world = useRef<WorldApi | null>(null);
  const memory = useRef<WorldMemory | null>(null);
  // Since when each person rests: the scene sends home whoever rested 30 minutes after 21:00.
  const rests = useRef<Rests>(NO_RESTS);
  useEffect(() => {
    world.current = api;
    return () => {
      world.current = null;
      memory.current = null;
    };
  }, [api]);

  useEffect(() => {
    if (api === null) return;
    world.current?.setTheme({ dark: night ?? isDarkTheme(theme.colors), colors: theme.colors });
  }, [theme, night, api]);

  useEffect(() => {
    if (sound !== null) world.current?.setSound?.(sound);
  }, [sound, api]);

  // Whose plan is used up is named on their session, so the scene knows who takes the break.
  const usage = usePlanUsageValue();
  const out = useMemo(() => providersOut(usage, Date.now()), [usage]);
  // The host's settings: the cache clock here, streamer mode and the sticky notes below.
  const host = useSettings(officeHostSettings);
  const hostValues = host.status === "ready" ? host.values : null;
  const cacheClock = hostValues?.cacheClock ?? "off";
  const people = useMemo(
    () => worldPeople(model, PLAN_DESKS[plan], life?.born, out, cacheClock, life?.dirty, warned),
    [model, plan, life?.born, out, cacheClock, life?.dirty, warned],
  );
  // Another host's floor is another office in the same scene: the floor left slides away under
  // glass with its people, and the floor shown is seated when its people are known. Its own
  // floor's are known at once; another host's list is empty until that host has answered.
  const shown = useFloorShown();
  const floor = shown.host;
  const drawn = useRef(shown);
  const arriving = useRef(false);
  useEffect(() => {
    const scene = world.current;
    if (scene === null) return;
    const before = drawn.current;
    if (before.host !== floor) {
      drawn.current = shown;
      arriving.current = floor !== null;
      memory.current = null;
      rests.current = NO_RESTS;
      changeFloor(scene, before, shown);
    }
    if (arriving.current && people.sessions.length === 0) return;
    arriving.current = false;
    rests.current = restsAfter(rests.current, people.sessions, Date.now());
    scene.setSessions(withRestTimes(people.sessions, rests.current));
    scene.setBoardRows(worldBoardRows(model, people.sessions));
    scene.setDuties?.(model.dutyList === null ? null : worldDuties(model));
    const changes = worldChanges(memory.current, people);
    for (const event of changes.events) scene.event(event);
    memory.current = changes.memory;
  }, [people, model, api, floor, shown]);

  // After the people: the alarm's bubbles go over whoever is seated at work.
  useIncidentAlarm({ world, started: api !== null, incidents });

  const worldReadings = useMemo(() => worldMachine(machine), [machine]);
  useEffect(() => {
    world.current?.setMachine(worldReadings);
  }, [worldReadings, api]);

  // The host's: whether bubbles name what a person is at, and the owner's notes on the whiteboard.
  const streamer = hostValues?.streamerMode ?? null;
  const notesText = hostValues?.stickyNotes ?? null;
  useEffect(() => {
    if (streamer !== null) world.current?.setStreamer?.(streamer);
  }, [streamer, api]);
  useEffect(() => {
    if (notesText !== null) world.current?.setNotes?.(stickyNotesOf(notesText));
  }, [notesText, api]);
  const graphics = useDeviceSwitch("graphics", "auto").on;
  useEffect(() => {
    if (graphics !== null) world.current?.setGraphics?.(graphics);
  }, [graphics, api]);

  // After the people: the break is for the sessions already named with their plan.
  useEffect(() => {
    world.current?.setLimits?.(worldLimits(usage));
  }, [usage, api]);

  useEffect(() => {
    world.current?.setWeather?.(worldWeather(weather));
  }, [weather, api]);
  useEffect(() => {
    if (life?.tenure) api?.setTenure?.(life.tenure);
  }, [life?.tenure, api]);
  // The shelf goes to each started scene, and again when it changes. A party is held once: the
  // event that told of the milestones is not told again to a scene that starts later.
  const lastShelf = useRef<{ api: WorldApi; key: string } | null>(null);
  const partied = useRef<LifeEvent | null>(null);
  useEffect(() => {
    if (!api || !life) {
      lastShelf.current = null;
      return;
    }
    const key = JSON.stringify(life.trophies);
    if (lastShelf.current?.api === api && lastShelf.current.key === key) return;
    const fresh = partied.current === life ? [] : (life.fresh ?? []);
    partied.current = life;
    api.setTrophies?.({ ...life.trophies, defs: MILESTONES }, fresh);
    lastShelf.current = { api, key };
  }, [life, api]);
  const lastLift = useRef<{ api: WorldApi; key: string } | null>(null);
  useEffect(() => {
    if (!api || !life) {
      lastLift.current = null;
      return;
    }
    const key = JSON.stringify(life.lift);
    if (lastLift.current?.api === api && lastLift.current.key === key) return;
    api.setLiftService?.(life.lift);
    lastLift.current = { api, key };
  }, [life, api]);
  const focusTeam = useMemo(() => teamOfRoom(model, focusRoomId), [model, focusRoomId]);
  useEffect(() => {
    if (focusTeam !== null) world.current?.focusProject(focusTeam);
  }, [focusTeam, api]);

  useEffect(() => {
    world.current?.select(selectedAgentId);
  }, [selectedAgentId, api]);

  useEffect(() => {
    if (meeting) world.current?.meet?.();
  }, [meeting, api]);

  useEffect(
    () =>
      onChatAct((what) => {
        if (what === "meeting") world.current?.gather?.();
      }),
    [],
  );

  // A request that was already there when this view appeared was made for the list view.
  const handledNonce = useRef(focusRequest?.nonce ?? 0);
  useEffect(() => {
    if (focusRequest === null || focusRequest.nonce === handledNonce.current) return;
    handledNonce.current = focusRequest.nonce;
    world.current?.select(focusRequest.agentId);
  }, [focusRequest]);

  return {
    note:
      api === null
        ? null
        : [
            // Another host's floor with nobody on it is as likely not answered yet as empty: no note says "no agents".
            floor !== null && model.agents.size === 0
              ? null
              : floorNote(model.agents.size, people.overflow, model.replayed === true),
            streetNote ? "The street's cars could not be loaded." : null,
          ]
            .filter(Boolean)
            .join(" ") || null,
  };
}
