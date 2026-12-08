import type {
  AgentFacts,
  AutoStartState,
  ChatChange,
  ChatSnapshot,
  IncidentsState,
  IntakeState,
  KeptOffer,
  NotifyState,
  TelegramState,
  WeatherState,
  Checklists,
  ChecklistCounts,
  DutyBoard,
  NotesState,
  OfficeAgent,
  OfficeEvent,
  OfficeSnapshot,
  Post,
  SubagentCalls,
  WakeState,
  WorkspaceScript,
} from "../shared/contracts.js";
import type { ActivityLines, ActivitySteps } from "./activity.js";
import { createAskedTimes } from "./asked-times.js";
import { settleResets } from "./directory.js";
import type { DirectoryView } from "../shared/paseo-directory.js";
import { errorMessage } from "./errors.js";
import type { Timers } from "./timers.js";
import { ASKED_KEY, FACTS_KEY, askedText, rosterText } from "../shared/agent-facts.js";
import { NO_ROSTER, ROSTER_MEMBER_KEY, type Roster, type RosterMark } from "../shared/roster.js";
import { byChance, planRoster, rosterNames } from "./roster.js";
import { NEXT_KEY, NUMBER_KEY, officeNames, planNumbers } from "./subagent-names.js";

/** Directory updates come in bursts while agents stream; one event per window is enough. */
export const DIRECTORY_FLUSH_MS = 300;
/** A directory that ends on its own is reopened at most once per window. */
export const DIRECTORY_RESTART_MS = 5000;

export type { DirectoryView };

export interface HubSubscriber {
  push(event: OfficeEvent): Promise<void>;
  signal: AbortSignal;
}

/** What the office stores on an agent, by key; null takes a key off. */
export type AgentMetadataPatch = Record<
  string,
  string | number | Pick<AgentFacts, "name" | "team"> | Record<string, number> | null
>;

export interface HubPorts {
  /**
   * Starts the directory; calls onChange with the first view before it resolves. onEnd runs when
   * the directory stops on its own and will report no more changes.
   */
  openDirectory(
    onChange: (view: DirectoryView) => void,
    onEnd?: () => void,
  ): Promise<() => Promise<void>>;
  startActivity(
    running: () => readonly string[],
    onChange: (
      activity: ActivityLines,
      doing: ActivitySteps,
      checklists: Readonly<Checklists>,
      progress?: Readonly<ChecklistCounts>,
      subagents?: Readonly<SubagentCalls>,
    ) => void,
    /** Whether an office is open: with none, the reads may come further apart. */
    watched?: () => boolean,
  ): () => void;
  timers: Timers;
  log(message: string): void;
  /**
   * Stores data on an agent, a key removed by null: the office keeps its sub-agent numbers and
   * roster marks there, and what it says of the agent to an office on another host.
   */
  setAgentMetadata?(agentId: string, patch: AgentMetadataPatch): Promise<void>;
  /** The chance a teammate is picked by, a number in [0, 1); Math.random when absent. */
  random?(): number;
  /** Whether this host's office can stop a running turn; the snapshot then says so. */
  canStop?(): boolean;
  /**
   * The office's own record of roster marks held back from agents a write would disturb (see
   * writeRoster), kept across restarts. Without one, nothing is held back.
   */
  heldRoster?: {
    load(): Promise<HeldRosterFile | null>;
    save(file: HeldRosterFile): Promise<void>;
  };
}

/** The marks held back, by agent id, as the office's file keeps them. */
export interface HeldRosterFile {
  version: 1;
  marks: Record<string, RosterMark>;
}

export interface Hub {
  /**
   * Keeps the directory and the activity reads going with no office open, so the timeline, the
   * vault and what the office notices have no gaps. Off, they stop when the last office closes.
   */
  keepOpen(on: boolean): void;
  /** Streams the office to one subscriber. Resolves when its signal aborts; rejects when the directory cannot start. */
  attach(subscriber: HubSubscriber): Promise<void>;
  setBoards(boards: Readonly<Record<string, readonly Post[]>>): void;
  setBoard(board: string, posts: readonly Post[]): void;
  removeBoard(board: string): void;
  setWake(wake: WakeState): void;
  /** The stand-up notes writer's state; the same state again sends nothing. */
  setNotes(notes: NotesState): void;
  /** The duty list and the duty board's day; the same again sends nothing. */
  setDuties(duties: DutyBoard): void;
  /** The auto-start gate's state; the same state again sends nothing. */
  setAutoStart(autoStart: AutoStartState): void;
  /** The intake's state; the same state again sends nothing. */
  setIntake(intake: IntakeState): void;
  /** The Telegram bridge's state; the same state again sends nothing. */
  setTelegram(telegram: TelegramState): void;
  /** Whether the webhook's messages are signed; the same again sends nothing. */
  setNotify(notify: NotifyState): void;
  /** The open incidents and the trackers' state; the same state again sends nothing. */
  setIncidents(incidents: IncidentsState): void;
  /** The offer to bring kept host settings back, null for none; the same again sends nothing. */
  setSettingsKept(offer: KeptOffer | null): void;
  /** A changed sky or service status is sent to every subscriber. */
  setBrand(brand: OfficeSnapshot["brand"]): void;
  /** The roster names follow from now on; what is open is planned and named again at once. */
  setRoster(roster: Roster): void;
  setWeather(weather: WeatherState): void;
  /**
   * The conversation each snapshot carries from now on; null removes it. Every subscriber gets a
   * fresh snapshot.
   */
  setChat(source: (() => ChatSnapshot) | null): void;
  /**
   * One change of the conversation, sent as a `chat` event to subscribers that have their
   * snapshot.
   */
  chatChange(change: ChatChange): void;
  /**
   * Calls `listener` with each view the directory reports, and with null when it stops; at once
   * with the current view when a directory is open. Returns what ends it.
   */
  watch(listener: (view: DirectoryView | null) => void): () => void;
  /**
   * The office now, for the stand-up report. While an office is open it is what its subscribers
   * see; while none is, a directory is opened for this read alone and closed again, so the read
   * has the agents and rooms but no "doing now" lines.
   */
  read(): Promise<OfficeSnapshot>;
  /**
   * The office reset this agent's conversation: its context reads empty from now until its
   * provider says another number than the one it says now.
   */
  contextReset(agentId: string): void;
  /**
   * A request was asked of its user at `at`, in ms: its agent waits from then, and not from its
   * last change. Heard with an office open or with none.
   */
  permissionAsked(agentId: string, requestId: string, at: number): void;
  /**
   * A workspace's script as the directory last reported it; null when it has none by that name,
   * and while no office is open, when there is no directory.
   */
  script(workspaceId: string, name: string): WorkspaceScript | null;
  /** The ids of the workspaces the directory last reported; none while no office is open. */
  workspaceIds(): string[];
  stop(): Promise<void>;
}

const EMPTY_VIEW: DirectoryView = { agents: [], workspaces: [] };

function waitForAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    signal.addEventListener("abort", () => resolve(), { once: true });
  });
}

export function createHub(ports: HubPorts): Hub {
  const subscribers = new Set<HubSubscriber>();
  let watching = false;
  /** Whether the directory has anyone to run for: an open office, or the host keeps watching. */
  const wanted = () => subscribers.size > 0 || watching;
  // Subscribers whose snapshot went out; changes reach only them, so a snapshot comes first.
  const ready = new WeakSet<HubSubscriber>();
  let view = EMPTY_VIEW;
  // The directory's own view, and the context each reset agent had; see settleResets.
  let reported = EMPTY_VIEW;
  let resets: ReadonlyMap<string, number> = new Map();
  const requests = createAskedTimes();
  let sentAgents = "";
  let sentWorkspaces = "";
  let activity: ActivityLines = {};
  let doing: ActivitySteps = {};
  // Kept after an agent stops, as the poller reads only running agents; dropped when it leaves.
  let checklists: Checklists = {};
  let checklistProgress: ChecklistCounts = {};
  /** The provider's own sub-agents each running agent has at work, as the last round read them. */
  let subagents: Readonly<SubagentCalls> = {};
  let boards: Record<string, readonly Post[]> = {};
  let wake: WakeState = { paused: false, queued: {} };
  let notes: NotesState | null = null;
  let sentNotes = "";
  let duties: DutyBoard | null = null;
  let sentDuties = "";
  let autoStart: AutoStartState | null = null;
  let sentAutoStart = "";
  let intake: IntakeState | null = null;
  let sentIntake = "";
  let telegram: TelegramState | null = null;
  let sentTelegram = "";
  let notify: NotifyState | null = null;
  let incidents: IncidentsState | null = null;
  let settingsKept: KeptOffer | null = null;
  let brand: OfficeSnapshot["brand"];
  let weather: WeatherState | null = null;
  let sentWeather = "";
  let sentIncidents = "";
  let chatSource: (() => ChatSnapshot) | null = null;
  const watchers = new Set<(view: DirectoryView | null) => void>();
  let starting: Promise<void> | null = null;
  let stopDirectory: (() => Promise<void>) | null = null;
  let stopActivity: (() => void) | null = null;
  let cancelFlush: (() => void) | null = null;
  // Each start and each idle moves on, so an old directory's end or a stale start is ignored.
  let generation = 0;
  let cancelCooldown: (() => void) | null = null;
  let restartQueued: number | null = null;

  function snapshot(): OfficeSnapshot {
    const copy: Record<string, Post[]> = {};
    for (const [board, posts] of Object.entries(boards)) copy[board] = [...posts];
    return {
      agents: [...view.agents],
      workspaces: [...view.workspaces],
      activity: { ...activity },
      doing: { ...doing },
      ...(Object.keys(subagents).length ? { subagents: { ...subagents } } : {}),
      checklists: { ...checklists },
      ...(Object.keys(checklistProgress).length
        ? { checklistProgress: { ...checklistProgress } }
        : {}),
      boards: copy,
      ...(brand ? { brand } : {}),
      wake: { paused: wake.paused, queued: { ...wake.queued } },
      ...(notes === null ? {} : { notes: { ...notes } }),
      ...(weather === null ? {} : { weather }),
      ...(incidents === null ? {} : { incidents: { ...incidents } }),
      ...(chatSource === null ? {} : { chat: chatSource() }),
      ...(duties === null ? {} : { duties: { ...duties, duties: [...duties.duties] } }),
      ...(autoStart === null ? {} : { autoStart: { ...autoStart } }),
      ...(intake === null ? {} : { intake: structuredClone(intake) }),
      ...(telegram === null ? {} : { telegram: { ...telegram } }),
      ...(notify === null ? {} : { notify: { ...notify } }),
      ...(settingsKept === null ? {} : { settingsKept: { ...settingsKept } }),
      ...(ports.canStop?.() ? { canStop: true } : {}),
    };
  }

  function broadcast(event: OfficeEvent): void {
    for (const subscriber of subscribers) {
      if (subscriber.signal.aborted || !ready.has(subscriber)) continue;
      subscriber
        .push(event)
        .catch((error: unknown) => ports.log(`[office] push failed: ${errorMessage(error)}`));
    }
  }

  function tell(
    next: DirectoryView | null,
    listeners: Iterable<(view: DirectoryView | null) => void> = watchers,
  ): void {
    for (const listener of listeners) {
      try {
        listener(next);
      } catch (error) {
        ports.log(`[office] chat watcher failed: ${errorMessage(error)}`);
      }
    }
  }

  function flushDirectory(): void {
    cancelFlush = null;
    const agents = JSON.stringify(view.agents);
    if (agents !== sentAgents) {
      sentAgents = agents;
      broadcast({ type: "agents", agents: [...view.agents] });
    }
    const workspaces = JSON.stringify(view.workspaces);
    if (workspaces !== sentWorkspaces) {
      sentWorkspaces = workspaces;
      broadcast({ type: "workspaces", workspaces: [...view.workspaces] });
    }
  }

  // Numbers sent and not yet reported back, by agent. They are planned as if stored, so a
  // number in flight is never handed out again, whatever order the echoes come back in.
  const pendingNumbers = new Map<string, Record<string, number>>();

  function withPending(agents: readonly OfficeAgent[]): OfficeAgent[] {
    return agents.map((agent) => {
      const patch = pendingNumbers.get(agent.id);
      if (patch === undefined) return agent;
      const number = patch[NUMBER_KEY];
      const next = patch[NEXT_KEY];
      if (
        (number === undefined || agent.number === number) &&
        (next === undefined || agent.next === next)
      ) {
        pendingNumbers.delete(agent.id);
        return agent;
      }
      return {
        ...agent,
        ...(number === undefined ? {} : { number }),
        ...(next === undefined ? {} : { next }),
      };
    });
  }

  function writeNumbers(agents: readonly OfficeAgent[]): void {
    const write = ports.setAgentMetadata;
    if (write === undefined) return;
    const send = (agentId: string, patch: Record<string, number>): Promise<boolean> =>
      write(agentId, patch).then(
        () => true,
        (error: unknown) => {
          pendingNumbers.delete(agentId);
          ports.log(`[office] subagent number failed: ${errorMessage(error)}`);
          return false;
        },
      );
    // A parent's next is stored before its sub-agents' numbers go out (see planNumbers).
    let parentStored: Promise<boolean> = Promise.resolve(true);
    for (const { agentId, patch } of planNumbers(withPending(agents))) {
      pendingNumbers.set(agentId, { ...pendingNumbers.get(agentId), ...patch });
      if (NEXT_KEY in patch) {
        parentStored = send(agentId, patch);
        continue;
      }
      void parentStored.then((stored) => {
        if (stored) return send(agentId, patch);
        pendingNumbers.delete(agentId);
        return false;
      });
    }
  }

  let roster: Roster = NO_ROSTER;
  // Marks sent and not yet reported back, by agent id. They are planned
  // as if stored, so a teammate in flight is never handed out twice; names come from
  // what the directory reports, so none shows before its mark is stored.
  const pendingRoster = new Map<string, RosterMark>();
  // Marks the host refused, by agent id. They are planned as if still in flight and not sent again
  // until the roster is set again or the directory is opened again: a host that refuses every
  // write would otherwise be sent one, and log one, at each directory change.
  const failedRoster = new Map<string, RosterMark>();
  // Marks planned for agents a write would disturb, by agent id: kept in the office's own file,
  // named from there as if stored, and written once the agent works (see writeRoster).
  const heldRoster = new Map<string, RosterMark>();
  // Nothing is planned before the file is read, or a held name could go to another agent.
  let heldRead = ports.heldRoster === undefined;
  if (ports.heldRoster !== undefined) {
    const file = ports.heldRoster;
    void (async () => {
      try {
        const kept = await file.load();
        for (const [id, mark] of Object.entries(kept?.marks ?? {})) heldRoster.set(id, mark);
      } catch (error) {
        ports.log(`[office] held roster marks cannot be read: ${errorMessage(error)}`);
      }
      heldRead = true;
      // A directory open or still opening has been planned without the record: again, with it.
      if (stopDirectory !== null || starting !== null) onDirectory(reported);
    })();
  }

  function saveHeld(): void {
    const marks = Object.fromEntries(heldRoster);
    void ports.heldRoster?.save({ version: 1, marks }).catch((error: unknown) => {
      ports.log(`[office] held roster marks cannot be saved: ${errorMessage(error)}`);
    });
  }

  /**
   * Whether a write to this agent would change what the office shows of it. A write moves the
   * agent's last change on the host (seen on Paseo 0.19): an agent at rest rests from it, and a
   * wait the office did not hear asked counts from it.
   */
  function disturbs(agent: OfficeAgent): boolean {
    if (agent.status === "idle") return true;
    return agent.permissions.length > 0 && Object.keys(requests.pending(agent)).length === 0;
  }

  /** The agents with the marks the office holds back for them, as if stored. */
  function withHeld(agents: readonly OfficeAgent[]): OfficeAgent[] {
    return agents.map((agent) => {
      const mark = heldRoster.get(agent.id);
      if (mark === undefined) return agent;
      return { ...agent, roster: mark };
    });
  }

  function withPendingRoster(agents: readonly OfficeAgent[]): OfficeAgent[] {
    return agents.map((agent) => {
      const failed = failedRoster.get(agent.id);
      if (failed !== undefined) return { ...agent, roster: failed };
      // Held back for an agent at rest: planned as stored.
      const held = heldRoster.get(agent.id);
      if (held !== undefined) return { ...agent, roster: held };
      const mark = pendingRoster.get(agent.id);
      if (mark === undefined) return agent;
      if (agent.roster === mark) {
        pendingRoster.delete(agent.id);
        return agent;
      }
      return { ...agent, roster: mark };
    });
  }

  /**
   * Plans the roster over the agents and stores each mark on its agent. An agent a write would
   * disturb (see disturbs) is not written to: its mark is held in the office's own file and
   * written once it works. A held mark of an agent no longer listed is let go.
   */
  function writeRoster(next: DirectoryView): void {
    const toAgent = ports.setAgentMetadata;
    if (toAgent === undefined || !heldRead) return;
    const send = (id: string, mark: RosterMark) => {
      pendingRoster.set(id, mark);
      void toAgent(id, { [ROSTER_MEMBER_KEY]: mark }).catch((error: unknown) => {
        // A later mark for the same agent may be out already: that one stands.
        if (pendingRoster.get(id) === mark) {
          pendingRoster.delete(id);
          failedRoster.set(id, mark);
        }
        ports.log(`[office] roster mark failed: ${errorMessage(error)}`);
      });
    };
    const listed = new Map(next.agents.map((agent) => [agent.id, agent]));
    let changed = false;
    for (const [id, mark] of heldRoster) {
      const agent = listed.get(id);
      if (agent !== undefined && (!roster.on || disturbs(agent))) continue;
      heldRoster.delete(id);
      changed = true;
      if (agent !== undefined && agent.roster !== mark) send(id, mark);
    }
    const planned = planRoster(
      roster,
      withPendingRoster(next.agents),
      byChance(ports.random ?? Math.random),
    );
    for (const { id, mark } of planned) {
      if (failedRoster.has(id)) continue;
      const agent = listed.get(id);
      if (ports.heldRoster !== undefined && agent !== undefined && disturbs(agent)) {
        heldRoster.set(id, mark);
        changed = true;
        continue;
      }
      send(id, mark);
    }
    if (changed) saveHeld();
  }

  /**
   * The agents under their office names, each with the roster team its teammate is of. A team
   * name typed on the workspace stays the team of everyone in it. The facts stored on an agent
   * are left behind: they are for an office elsewhere (see writeFacts).
   */
  function named(source: DirectoryView, agents: readonly OfficeAgent[]): OfficeAgent[] {
    const given = rosterNames(roster, withHeld(source.agents));
    const names = officeNames(agents, given.members);
    const typed = new Set(
      source.workspaces
        .filter((workspace) => workspace.workspaceName !== undefined)
        .map((workspace) => workspace.id),
    );
    return agents.map(({ facts: _stored, ...agent }) => {
      const name = names.get(agent.id);
      const team = typed.has(agent.workspaceId ?? "") ? undefined : given.teams.get(agent.id);
      return {
        ...agent,
        ...(name === undefined ? {} : { name }),
        ...(team === undefined ? {} : { team }),
      };
    });
  }

  // What was sent to be stored on an agent and is not yet reported back, and what the host
  // refused, as text by agent and key. Neither is sent again: the first until the directory
  // reports it stored, the second until there is something else to say or the directory is
  // opened again.
  const sentFacts = new Map<string, string>();
  const refusedFacts = new Map<string, string>();

  /**
   * Stores `value` on an agent under `key`, unless `stored` (what the directory reports there,
   * null when nobody knows) says it is there already. `said` is the value as text; "" takes the
   * key off.
   */
  function store(
    agentId: string,
    key: string,
    value: AgentMetadataPatch[string],
    said: string,
    stored: string | null,
  ): void {
    const write = ports.setAgentMetadata;
    if (write === undefined) return;
    const slot = `${agentId} ${key}`;
    if (said === stored) {
      sentFacts.delete(slot);
      return;
    }
    if (sentFacts.get(slot) === said || refusedFacts.get(slot) === said) return;
    sentFacts.set(slot, said);
    refusedFacts.delete(slot);
    void write(agentId, { [key]: said === "" ? null : value }).catch((error: unknown) => {
      // Something later for the same key may be out already: that stands.
      if (sentFacts.get(slot) === said) {
        sentFacts.delete(slot);
        refusedFacts.set(slot, said);
      }
      ports.log(`[office] agent facts failed: ${errorMessage(error)}`);
    });
  }

  /**
   * Stores on each agent what this office says of it, for an office on another host, which
   * cannot ask this one (shared/agent-facts.ts): the roster's name and team for it, and when
   * each of its pending requests was asked. Written only where it differs from what the
   * directory reports stored, so an answered request's time is taken off here too.
   *
   * A write moves the agent's last change on the host (seen on Paseo 0.19). That is the time an
   * agent at rest rests from, and the time a wait counts from when nobody heard its request
   * asked, so neither agent is written to: its facts follow when it works again.
   */
  function writeFacts(source: DirectoryView, shown: readonly OfficeAgent[]): void {
    if (ports.setAgentMetadata === undefined) return;
    const { members } = rosterNames(roster, source.agents);
    const teams = new Map(shown.map((agent) => [agent.id, agent.team]));
    for (const agent of source.agents) {
      const asked = requests.pending(agent);
      const untimed = agent.permissions.length > 0 && Object.keys(asked).length === 0;
      if (agent.status === "idle" || untimed) continue;
      const name = members.get(agent.id);
      const team = teams.get(agent.id);
      const given = {
        ...(name === undefined ? {} : { name }),
        ...(team === undefined ? {} : { team }),
      };
      store(agent.id, FACTS_KEY, given, rosterText(given), rosterText(agent.facts));
      store(agent.id, ASKED_KEY, asked, askedText(asked), askedText(agent.facts?.asked));
    }
    const listed = new Set(source.agents.map((agent) => agent.id));
    for (const slots of [sentFacts, refusedFacts]) {
      for (const slot of slots.keys()) if (!listed.has(slot.split(" ", 1)[0]!)) slots.delete(slot);
    }
  }

  function activityEvent(): OfficeEvent {
    return {
      type: "activity",
      activity: { ...activity },
      doing: { ...doing },
      ...(Object.keys(subagents).length ? { subagents: { ...subagents } } : {}),
      checklists: { ...checklists },
      ...(Object.keys(checklistProgress).length
        ? { checklistProgress: { ...checklistProgress } }
        : {}),
    };
  }

  function onDirectory(next: DirectoryView): void {
    reported = next;
    const listed = new Set(next.agents.map((agent) => agent.id));
    const kept = Object.entries(checklists).filter(([agentId]) => listed.has(agentId));
    const keptProgress = Object.entries(checklistProgress).filter(([id]) => listed.has(id));
    if (
      kept.length < Object.keys(checklists).length ||
      keptProgress.length < Object.keys(checklistProgress).length
    ) {
      checklistProgress = Object.fromEntries(keptProgress);
      checklists = Object.fromEntries(kept);
      // An agent that left the list takes its checklist with it now, not at the next poll round.
      if (stopDirectory !== null) broadcast(activityEvent());
    }
    writeNumbers(next.agents);
    writeRoster(next);
    const settled = settleResets(next.agents, resets);
    resets = settled.resets;
    view = {
      agents: named(next, requests.settle(resets.size === 0 ? next.agents : settled.agents)),
      workspaces: next.workspaces,
      folders: next.folders,
      workspaceKinds: next.workspaceKinds,
    };
    writeFacts(next, view.agents);
    tell(view);
    // Until the start finished, the first snapshot carries the view.
    if (stopDirectory === null || cancelFlush !== null) return;
    cancelFlush = ports.timers.setTimeout(() => {
      try {
        flushDirectory();
      } catch (error) {
        ports.log(`[office] directory flush failed: ${errorMessage(error)}`);
      }
    }, DIRECTORY_FLUSH_MS);
  }

  /**
   * Each report replaces the checklists of the agents it names; one reported empty goes. An agent
   * that left the list while the round read it stays gone.
   */
  function onActivity(
    next: ActivityLines,
    steps: ActivitySteps,
    report: Readonly<Checklists>,
    progress: Readonly<ChecklistCounts> = {},
    working: Readonly<SubagentCalls> = {},
  ): void {
    activity = next;
    doing = steps;
    subagents = working;
    const listed = new Set(view.agents.map((agent) => agent.id));
    const fresh = Object.entries(report).filter(([agentId]) => listed.has(agentId));
    const merged = Object.entries({ ...checklists, ...Object.fromEntries(fresh) });
    checklists = Object.fromEntries(merged.filter(([, list]) => list.length > 0));
    for (const [id, count] of Object.entries(progress)) {
      if (!listed.has(id)) continue;
      if (count.total > 0) checklistProgress[id] = count;
      else delete checklistProgress[id];
    }
    broadcast(activityEvent());
  }

  function running(): readonly string[] {
    return view.agents.filter((agent) => agent.status === "running").map((agent) => agent.id);
  }

  async function start(): Promise<void> {
    generation += 1;
    const mine = generation;
    failedRoster.clear();
    refusedFacts.clear();
    const stop = await ports.openDirectory(onDirectory, () => onDirectoryEnd(mine));
    if (!wanted() || mine !== generation) {
      view = EMPTY_VIEW;
      reported = EMPTY_VIEW;
      tell(null);
      try {
        await stop();
      } catch (error) {
        // Whoever joined this start opens a fresh directory; a failed close is not theirs to see.
        ports.log(`[office] directory stop failed: ${errorMessage(error)}`);
      }
      return;
    }
    stopDirectory = stop;
    sentAgents = JSON.stringify(view.agents);
    sentWorkspaces = JSON.stringify(view.workspaces);
    stopActivity = ports.startActivity(running, onActivity, () => subscribers.size > 0);
    // Subscribers that already had a snapshot saw an older directory; attaches still waiting push their own.
    broadcast({ type: "snapshot", state: snapshot() });
  }

  async function ensureStarted(): Promise<void> {
    // A start that found nobody waiting closes its directory; whoever arrived meanwhile starts again.
    while (stopDirectory === null && wanted()) {
      starting ??= start().finally(() => {
        starting = null;
      });
      await starting;
    }
  }

  async function restart(): Promise<void> {
    await idle();
    if (!wanted()) return;
    try {
      await ensureStarted();
    } catch (error) {
      queueRestart();
      throw error;
    }
  }

  /**
   * Keeps one rule: while anyone is attached and no directory runs, a start is in flight or a
   * restart timer is pending. Restarts stay at least one window apart.
   */
  function queueRestart(): void {
    if (!wanted() || stopDirectory !== null || starting !== null) return;
    restartQueued = generation;
    cancelCooldown ??= ports.timers.setTimeout(onCooldownEnd, DIRECTORY_RESTART_MS);
  }

  function runRestart(): void {
    restartQueued = null;
    cancelCooldown = ports.timers.setTimeout(onCooldownEnd, DIRECTORY_RESTART_MS);
    restart().catch((error: unknown) =>
      ports.log(`[office] directory restart failed: ${errorMessage(error)}`),
    );
  }

  function onCooldownEnd(): void {
    cancelCooldown = null;
    try {
      if (restartQueued === generation && wanted()) runRestart();
      else restartQueued = null;
    } catch (error) {
      ports.log(`[office] directory restart failed: ${errorMessage(error)}`);
    }
  }

  function onDirectoryEnd(of: number): void {
    if (of !== generation) return;
    ports.log("[office] directory ended; restarting it");
    if (cancelCooldown === null) runRestart();
    else restartQueued = of;
  }

  async function idle(): Promise<void> {
    generation += 1;
    cancelFlush?.();
    cancelFlush = null;
    stopActivity?.();
    stopActivity = null;
    activity = {};
    doing = {};
    checklists = {};
    checklistProgress = {};
    subagents = {};
    const stop = stopDirectory;
    stopDirectory = null;
    view = EMPTY_VIEW;
    reported = EMPTY_VIEW;
    pendingNumbers.clear();
    tell(null);
    if (stop === null) return;
    try {
      await stop();
    } catch (error) {
      ports.log(`[office] directory stop failed: ${errorMessage(error)}`);
    }
  }

  return {
    keepOpen(on) {
      if (watching === on) return;
      watching = on;
      if (on) {
        ensureStarted().catch((error: unknown) => {
          ports.log(`[office] unable to start: ${errorMessage(error)}`);
          queueRestart();
        });
      } else if (!wanted()) {
        idle().catch((error: unknown) => ports.log(`[office] idle failed: ${errorMessage(error)}`));
      }
    },
    async attach(subscriber) {
      if (subscriber.signal.aborted) return;
      subscribers.add(subscriber);
      subscriber.signal.addEventListener(
        "abort",
        () => {
          subscribers.delete(subscriber);
          if (!wanted()) {
            idle().catch((error: unknown) =>
              ports.log(`[office] idle failed: ${errorMessage(error)}`),
            );
          }
        },
        { once: true },
      );
      try {
        await ensureStarted();
      } catch (error) {
        subscribers.delete(subscriber);
        ports.log(`[office] unable to start: ${errorMessage(error)}`);
        queueRestart();
        throw error;
      }
      if (subscriber.signal.aborted) return;
      ready.add(subscriber);
      await subscriber.push({ type: "snapshot", state: snapshot() });
      await waitForAbort(subscriber.signal);
    },
    setBoards(next) {
      boards = { ...next };
      broadcast({ type: "snapshot", state: snapshot() });
    },
    setBoard(board, posts) {
      boards = { ...boards, [board]: [...posts] };
      broadcast({ type: "board", board, posts: [...posts] });
    },
    removeBoard(board) {
      if (!Object.hasOwn(boards, board)) return;
      boards = Object.fromEntries(Object.entries(boards).filter(([key]) => key !== board));
      broadcast({ type: "board-removed", board });
    },
    setWake(next) {
      wake = { paused: next.paused, queued: { ...next.queued } };
      broadcast({ type: "wake", wake: { paused: wake.paused, queued: { ...wake.queued } } });
    },
    setNotes(next) {
      const text = JSON.stringify(next);
      if (text === sentNotes) return;
      sentNotes = text;
      notes = { ...next };
      broadcast({ type: "snapshot", state: snapshot() });
    },
    setDuties(next) {
      const text = JSON.stringify(next);
      if (text === sentDuties) return;
      sentDuties = text;
      duties = { ...next, duties: [...next.duties] };
      broadcast({ type: "snapshot", state: snapshot() });
    },
    setAutoStart(next) {
      const text = JSON.stringify(next);
      if (text === sentAutoStart) return;
      sentAutoStart = text;
      autoStart = { ...next };
      broadcast({ type: "auto-start", autoStart: { ...next } });
    },
    setIntake(next) {
      const text = JSON.stringify(next);
      if (text === sentIntake) return;
      sentIntake = text;
      intake = structuredClone(next);
      broadcast({ type: "intake", intake: structuredClone(next) });
    },
    setTelegram(next) {
      const text = JSON.stringify(next);
      if (text === sentTelegram) return;
      sentTelegram = text;
      telegram = { ...next };
      broadcast({ type: "telegram", telegram: { ...next } });
    },
    setNotify(next) {
      if (notify?.signed === next.signed) return;
      notify = { ...next };
      broadcast({ type: "snapshot", state: snapshot() });
    },
    setSettingsKept(next) {
      if (JSON.stringify(settingsKept) === JSON.stringify(next)) return;
      settingsKept = next;
      broadcast({ type: "snapshot", state: snapshot() });
    },
    setBrand(next) {
      if (JSON.stringify(brand) === JSON.stringify(next)) return;
      brand = next;
      broadcast({ type: "snapshot", state: snapshot() });
    },
    setRoster(next) {
      if (JSON.stringify(roster) === JSON.stringify(next)) return;
      roster = next;
      failedRoster.clear();
      // What is open is planned and named again. A closed office is planned when it next opens:
      // its directory's first view goes through onDirectory.
      if (stopDirectory !== null) onDirectory(reported);
    },
    setWeather(next) {
      const text = JSON.stringify(next);
      if (text === sentWeather) return;
      sentWeather = text;
      weather = { ...next };
      broadcast({ type: "snapshot", state: snapshot() });
    },
    setIncidents(next) {
      const text = JSON.stringify(next);
      if (text === sentIncidents) return;
      sentIncidents = text;
      incidents = { ...next };
      broadcast({ type: "snapshot", state: snapshot() });
    },
    setChat(source) {
      chatSource = source;
      broadcast({ type: "snapshot", state: snapshot() });
    },
    chatChange(change) {
      broadcast({ type: "chat", change });
    },
    watch(listener) {
      watchers.add(listener);
      if (stopDirectory !== null && view !== EMPTY_VIEW) tell(view, [listener]);
      return () => {
        watchers.delete(listener);
      };
    },
    async read() {
      if (stopDirectory !== null) return snapshot();
      let latest = EMPTY_VIEW;
      const stop = await ports.openDirectory((next) => {
        latest = next;
      });
      try {
        await stop();
      } catch (error) {
        ports.log(`[office] directory stop failed: ${errorMessage(error)}`);
      }
      return {
        ...snapshot(),
        agents: named(latest, requests.settle(latest.agents)),
        workspaces: [...latest.workspaces],
      };
    },
    script(workspaceId, name) {
      const workspace = reported.workspaces.find((candidate) => candidate.id === workspaceId);
      return workspace?.scripts?.find((candidate) => candidate.name === name) ?? null;
    },
    workspaceIds() {
      return reported.workspaces.map((workspace) => workspace.id);
    },
    contextReset(agentId) {
      const before = reported.agents.find((agent) => agent.id === agentId)?.context?.usedTokens;
      if (before === undefined || before === 0) return;
      resets = new Map(resets).set(agentId, before);
      onDirectory(reported);
    },
    permissionAsked(agentId, requestId, at) {
      requests.heard(agentId, requestId, at);
      // The directory may have told of the request already, and tells nothing more while it waits.
      if (stopDirectory !== null) {
        onDirectory(reported);
        return;
      }
      // With no directory open nobody says which requests still wait, and another host's floor
      // counts this wait all the same: every time kept for the agent is stored at once.
      const kept = requests.kept(agentId);
      store(agentId, ASKED_KEY, kept, askedText(kept), null);
    },
    async stop() {
      resets = new Map();
      subscribers.clear();
      cancelCooldown?.();
      cancelCooldown = null;
      restartQueued = null;
      await idle();
    },
  };
}
