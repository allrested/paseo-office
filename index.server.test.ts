import { PLAN_WATCH_MS } from "./server/plan-watch.js";
import { WAITING_TELL_MS } from "./server/waiting-watch.js";
import {
  defineAgentTool,
  type PluginHandlerContext,
  type PluginHookAgent,
  type PluginServerContext,
  type PluginSessionOpenRequest,
  type PluginSettingsState,
} from "@getpaseo/plugin/server";
import { createHmac } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { createOfficePlugin, type MachineHost } from "./index.server.js";
import { MAC_CLEANUP_OFF, MAC_LISTING_FAILED } from "./server/machine/macos.js";
import { EMPTY_BOARDS, type BoardStore } from "./server/board-store.js";
import { emptyChat, type ChatData, type ChatStore } from "./server/chat-store.js";
import { createFakeClock, settle } from "./server/fake-clock.js";
import { fakeHost } from "./server/machine/fake-proc.js";
import type { LocalSchedules, OfficeCadence } from "./server/local-schedules.js";
import {
  NO_SAVED_TRACKERS,
  type SavedTrackers,
  type TrackerCredentialsStore,
} from "./server/tracker-credentials.js";
import {
  EMPTY_INCIDENTS,
  type IncidentsData,
  type IncidentsStore,
} from "./server/incidents-store.js";
import type { NotesStore, StoredNotes } from "./server/notes-writer.js";
import type { SettingsKept } from "./server/settings-kept.js";
import type { LifeFile } from "./server/life-store.js";
import type { HeldNotesFile } from "./server/session-notes-held.js";
import type { DutiesFile } from "./server/duty-service.js";
import type { RunGh } from "./server/intake-github.js";
import type { HermesRun, RunHermes } from "./server/hermes.js";
import type { NotifySecretFile } from "./server/notify.js";
import {
  NO_SAVED_TOKEN,
  type SavedToken,
  type TelegramKept,
  type TelegramStore,
} from "./server/telegram-store.js";
import { chatT } from "./shared/chat-words.js";
import { chatRpc, type ChatChange, type ChatMessage } from "./shared/contracts.js";
import type { officeHostSettings } from "./shared/settings.js";

type SettingsState = PluginSettingsState<typeof officeHostSettings.schema>;
type Handler = (input: object, context: PluginHandlerContext) => unknown;
type SettingsListener = (state: SettingsState) => void | Promise<void>;

interface Recorded {
  hooks: Map<string, Handler>;
  handlers: Map<string, Handler>;
  reads: number;
  /** Who follows the settings: the daemon calls each after a save. */
  listeners: Set<SettingsListener>;
  /**
   * The office's calls on its schedules, as "upsert <name> <expression> <zone>",
   * "upsert <name> every <ms>" or "remove <name>".
   */
  schedules: string[];
  /** When set, a schedule's save rejects with it. */
  scheduleFailure: Error | null;
  /** The handlers that answer due schedules, by handler name. */
  scheduleRuns: Map<string, (dueAt: number) => Promise<void>>;
}

interface Sent {
  agentId: string;
  text: string;
  options: unknown;
}

const SUNDAY_TO_THURSDAY = [0, 1, 2, 3, 4];
const NO_NOTES = {
  notesFolder: "",
  notesTimeZone: "",
  notesMode: "",
  notesDays: SUNDAY_TO_THURSDAY,
};
const NO_TRACKERS = {
  jiraProjects: "",
  jiraTypes: "Bug",
  sentryOrg: "",
  sentryProjects: "",
  weatherMode: "off" as const,
  weatherManual: "season" as const,
  weatherUrl: "",
  sentryUrl: "https://sentry.io",
  awsProfile: "",
  awsRegion: "",
  awsLogGroups: "",
  awsLogPattern: "ERROR",
};
const ON: SettingsState = {
  status: "ready",
  revision: "1",
  values: {
    archiveOnDeparture: false,
    agentTools: true,
    ...NO_NOTES,
    ...NO_TRACKERS,
    floorPlan: "pro",
    streamerMode: true,
    historyVault: false,
    pinnedNotes: "",
    cacheClock: "1h",
    chatCulture: "international",
    planHidden: [],
    stickyNotes: "",
    rosterOn: false,
    rosterEdition: 0,
    uiCards: false,
    keepWatching: false,
    loopGuard: false,
    warnBeforeClash: false,
    agentModels: {},
    undoTurn: false,
    autoStart: false,
    autoStartUnderPct: 70,
    autoStartAtOnce: 3,
    autoStartPerDay: 10,
    jiraIntakeJql: "",
    intakeLands: "backlog",
    intakeWriteBack: false,
    intakeAutoStart: false,
    githubIntakeRepos: [],
    githubIntakeSearch: "label:agent is:open",
    telegramChat: "",
    telegramUsers: [],
    telegramNeeds: true,
    telegramStalled: false,
    telegramDone: true,
    telegramIncidents: true,
    telegramPlan: true,
    telegramCold: false,
    telegramLands: "backlog",
    handOverWhenOut: false,
    macCleanup: false,
    rewriteProvider: "",
    rewriteModel: "",
    notifyUrl: "",
    notifyLevel: "danger",
    hermesTarget: "",
    teams: [],
  },
};
const OFF: SettingsState = {
  status: "ready",
  revision: "2",
  values: {
    archiveOnDeparture: false,
    agentTools: false,
    ...NO_NOTES,
    ...NO_TRACKERS,
    floorPlan: "pro",
    streamerMode: true,
    historyVault: false,
    pinnedNotes: "",
    cacheClock: "1h",
    chatCulture: "international",
    planHidden: [],
    stickyNotes: "",
    rosterOn: false,
    rosterEdition: 0,
    uiCards: false,
    keepWatching: false,
    loopGuard: false,
    warnBeforeClash: false,
    agentModels: {},
    undoTurn: false,
    autoStart: false,
    autoStartUnderPct: 70,
    autoStartAtOnce: 3,
    autoStartPerDay: 10,
    jiraIntakeJql: "",
    intakeLands: "backlog",
    intakeWriteBack: false,
    intakeAutoStart: false,
    githubIntakeRepos: [],
    githubIntakeSearch: "label:agent is:open",
    telegramChat: "",
    telegramUsers: [],
    telegramNeeds: true,
    telegramStalled: false,
    telegramDone: true,
    telegramIncidents: true,
    telegramPlan: true,
    telegramCold: false,
    telegramLands: "backlog",
    handOverWhenOut: false,
    macCleanup: false,
    rewriteProvider: "",
    rewriteModel: "",
    notifyUrl: "",
    notifyLevel: "danger",
    hermesTarget: "",
    teams: [],
  },
};
const OWN_TOOL = defineAgentTool({
  name: "other_tool",
  description: "Another plugin's tool",
  input: z.object({}),
  execute: () => ({}),
});

function cadenceText(cadence: OfficeCadence): string {
  if (cadence.type === "every") return `every ${cadence.everyMs}`;
  if (cadence.type === "crons") return `${cadence.expressions.join(", ")} ${cadence.timezone}`;
  return `${cadence.expression} ${cadence.timezone}`;
}

/** The parts of the daemon's plugin API that the office calls. */
function fakeServer(recorded: Recorded, read: () => Promise<SettingsState>): PluginServerContext {
  // A partial fake: only the calls the office makes, so it is cast to the SDK's full interface.
  return {
    registerSettings: () => ({
      read: () => {
        recorded.reads += 1;
        return read();
      },
      subscribe: (listener: SettingsListener) => {
        recorded.listeners.add(listener);
        return () => {
          recorded.listeners.delete(listener);
        };
      },
    }),
    handle: (contract: { name: string }, handler: Handler) => {
      recorded.handlers.set(contract.name, handler);
    },
    addHook: (name: string, hook: Handler) => {
      recorded.hooks.set(name, hook);
      return () => {
        recorded.hooks.delete(name);
      };
    },
  } as unknown as PluginServerContext;
}

/** The office's own schedule engine, recording its calls and keeping the handlers it is given. */
function recordingSchedules(recorded: Recorded): LocalSchedules {
  return {
    upsert: async ({ name, cadence }) => {
      recorded.schedules.push(`upsert ${name} ${cadenceText(cadence)}`);
      if (recorded.scheduleFailure) throw recorded.scheduleFailure;
      return { id: "s1", nextRunAt: null };
    },
    remove: async (name) => {
      recorded.schedules.push(`remove ${name}`);
      return false;
    },
    list: async () => [],
    handle: (handler, run) => {
      recorded.scheduleRuns.set(handler, run);
      return () => {
        recorded.scheduleRuns.delete(handler);
      };
    },
    stop: () => undefined,
  };
}

/** A subscribed list as the client gives it: the snapshot at once, then nothing. */
function listOf(entries: object[]) {
  return {
    entries,
    pageInfo: { hasMore: false, nextCursor: null },
    subscription: {
      subscribe: (observer: { snapshot(snapshot: { entries: object[] }): void }) => {
        observer.snapshot({ entries });
        return () => undefined;
      },
      release: async () => undefined,
    },
  };
}

/** What the fake daemon lists and reads: the directory's agents, and each agent's timeline. */
interface FakeDirectory {
  agents: object[];
  timelines: Map<string, { turnId: string; item: object; seqEnd?: number }[]>;
  /** What plugins keep on the workspace w1; a null value is a removed key. */
  workspaceMetadata?: Record<string, unknown>;
  /** What the office stored on each agent, by its id. */
  agentMetadata?: Record<string, Record<string, unknown>>;
  /** Thrown by a metadata write, as a host without entity metadata does. */
  metadataFailure?: Error;
  /** Thrown by an agent's metadata write only. */
  agentMetadataFailure?: Error;
  /** The workspaces the daemon lists; none by default. */
  workspaces?: object[];
  /** Each answer given to a pending request, as the office sent it. */
  answers?: { agentId: string; answer: unknown }[];
}

/** An idle agent as the daemon's agent list gives it. */
function listedAgent(id: string, title: string): object {
  return {
    id,
    title,
    provider: "claude",
    model: null,
    status: "idle",
    workspaceId: "w1",
    createdAt: "2026-11-11T08:00:00.000Z",
    pendingPermissions: [],
  };
}

interface Writers {
  /** The agents created, as "<folder> <provider> <title>". */
  created: string[];
  prompts: string[];
  /** The mode each was created in. */
  modes: (string | undefined)[];
  archived: string[];
}

/** The daemon's API as hooks and handlers receive it: every agent exists, with the status given. */
function fakeContext(
  statuses: Map<string, string>,
  sent: Sent[],
  writers: Writers,
  directory: FakeDirectory,
): PluginHandlerContext & { signal: AbortSignal } {
  return {
    signal: new AbortController().signal,
    // A partial fake: only the calls the office makes, cast to the SDK's full API.
    paseo: {
      providers: {
        waitForReady: async () => ({
          entries: [
            {
              provider: "claude",
              status: "ready",
              enabled: true,
              label: "Claude",
              defaultModeId: "auto",
              modes: [
                { id: "plan", label: "Plan Mode" },
                { id: "acceptEdits", label: "Accept File Edits" },
                { id: "auto", label: "Auto mode" },
                { id: "bypassPermissions", label: "Bypass" },
              ],
              models: [{ id: "opus", isDefault: true }],
            },
          ],
        }),
      },
      workspaces: {
        ref: (id: string) => ({
          refresh: async () =>
            id === "w1" ? { name: "api", metadata: directory.workspaceMetadata } : null,
          setMetadata: async (patch: Record<string, unknown>) => {
            if (directory.metadataFailure) throw directory.metadataFailure;
            directory.workspaceMetadata = { ...directory.workspaceMetadata, ...patch };
          },
        }),
        list: async () => listOf(directory.workspaces ?? []),
        open: async (cwd: string) => ({
          id: "wks_notes",
          directory: cwd,
          agents: {
            create: async (options: {
              config: { provider: string; modeId?: string };
              title: string;
              prompt: string;
            }) => {
              writers.created.push(`${cwd} ${options.config.provider} ${options.title}`);
              writers.prompts.push(options.prompt);
              writers.modes.push(options.config.modeId);
              const id = `writer-${writers.created.length}`;
              statuses.set(id, "running");
              return { id };
            },
          },
        }),
      },
      agents: {
        list: async () => listOf(directory.agents.map((agent) => ({ agent }))),
        ref: (agentId: string) => ({
          timeline: {
            refetch: async () => ({ entries: directory.timelines.get(agentId) ?? [] }),
          },
          refresh: async () => ({
            agent: {
              id: agentId,
              status: statuses.get(agentId) ?? "idle",
              archivedAt: null,
              metadata: directory.agentMetadata?.[agentId],
              pendingPermissions:
                (
                  directory.agents.find((listed) => (listed as { id?: string }).id === agentId) as
                    | { pendingPermissions?: unknown[] }
                    | undefined
                )?.pendingPermissions ?? [],
            },
            project: null,
          }),
          send: async (text: string, options?: unknown) => {
            sent.push({ agentId, text, options });
          },
          respondToPermission: async (answer: unknown) => {
            directory.answers = [...(directory.answers ?? []), { agentId, answer }];
          },
          setMetadata: async (patch: Record<string, unknown>) => {
            if (directory.agentMetadataFailure) throw directory.agentMetadataFailure;
            directory.agentMetadata = {
              ...directory.agentMetadata,
              [agentId]: { ...directory.agentMetadata?.[agentId], ...patch },
            };
          },
          commands: async () => ({
            agentId,
            commands: [
              { name: "compact", description: "", argumentHint: "" },
              { name: "clear", description: "", argumentHint: "" },
            ],
            error: null,
            requestId: "r",
          }),
          archive: async () => {
            writers.archived.push(agentId);
            return { archivedAt: "2026-11-11T09:05:00.000Z" };
          },
        }),
      },
    } as unknown as PluginHandlerContext["paseo"],
  };
}

function memoryNotesStore(): NotesStore & { kept: StoredNotes | null } {
  const store = {
    kept: null as StoredNotes | null,
    load: async () => store.kept,
    save: async (state: StoredNotes) => {
      store.kept = state;
    },
  };
  return store;
}

function memoryIncidentsStore(): IncidentsStore & { kept: IncidentsData } {
  // Copied on each load and save, as the file is.
  const store = {
    kept: structuredClone(EMPTY_INCIDENTS),
    load: async () => structuredClone(store.kept),
    save: async (data: IncidentsData) => {
      store.kept = structuredClone(data);
    },
  };
  return store;
}

function memoryTrackerStore(
  kept: SavedTrackers = NO_SAVED_TRACKERS,
): TrackerCredentialsStore & { kept: SavedTrackers } {
  const store = {
    kept,
    load: async () => structuredClone(store.kept),
    save: async (saved: SavedTrackers) => {
      store.kept = structuredClone(saved);
    },
  };
  return store;
}

function memoryTelegramStore(
  token: SavedToken = NO_SAVED_TOKEN,
  state: TelegramKept | null = null,
): TelegramStore & { token: SavedToken; state: TelegramKept | null } {
  const store = {
    token,
    state,
    loadToken: async () => store.token,
    saveToken: async (next: string | null) => {
      store.token = next === null ? NO_SAVED_TOKEN : { token: next, unreadable: false };
    },
    loadState: async () => structuredClone(store.state),
    saveState: async (next: TelegramKept) => {
      store.state = structuredClone(next);
    },
  };
  return store;
}

function memoryChatStore(): ChatStore & { kept: ChatData } {
  // Copied on each load and save, as the file is.
  const store = {
    kept: emptyChat(),
    load: async () => structuredClone(store.kept),
    save: async (data: ChatData) => {
      store.kept = structuredClone(data);
    },
  };
  return store;
}

function memoryStore(): BoardStore {
  let current = EMPTY_BOARDS;
  return {
    load: async () => current,
    save: async (data) => {
      current = data;
    },
  };
}

function openRequest(overrides: Partial<PluginSessionOpenRequest>): PluginSessionOpenRequest {
  return {
    agentId: "agent-1",
    workspaceId: "w1",
    provider: "claude",
    cwd: "/workspace",
    reason: "create",
    purpose: "interactive",
    title: "Planner",
    background: false,
    labels: {},
    metadata: {},
    tools: [OWN_TOOL],
    env: {},
    mcpServers: {},
    ...overrides,
  };
}

function hookAgent(id: string): PluginHookAgent {
  return {
    id,
    workspaceId: "w1",
    parentAgentId: null,
    provider: "claude",
    cwd: "/workspace",
    title: null,
    background: false,
    metadata: {},
  };
}

/**
 * `env` is the daemon's environment the trackers' variables are read from; empty by default.
 * `chatStore` replaces the chat's memory store.
 */
function setup(
  read: () => Promise<SettingsState>,
  options: {
    env?: NodeJS.ProcessEnv;
    /** Where session notes held back from resting agents are kept; none by default. */
    heldNotesFile?: LifeFile<HeldNotesFile>;
    fetchFn?: typeof fetch;
    chatStore?: ChatStore;
    /** The tracker connections saved from the settings; none by default. */
    savedTrackers?: SavedTrackers;
    /** The kept duty list; an empty one by default, so no duty takes a post id. Null: none kept. */
    duties?: DutiesFile | null;
    /** Gives the fake server extras, as a host that kept plugin schedules has. */
    server?: (base: PluginServerContext) => PluginServerContext;
    /** The clock's start; Wednesday 11 November 2026, 12:00 in Riyadh by default. */
    start?: number;
    /** The host's `gh`, replaced. */
    runGh?: RunGh;
    /** The host's `hermes`, replaced; by default a host that has none. */
    runHermes?: RunHermes;
    /** The webhook's signing secret as its file keeps it, and how the file is read; none by default. */
    notifySecret?: LifeFile<NotifySecretFile>;
    /** The Telegram bot's saved token and the bridge's state; none by default. */
    telegramStore?: ReturnType<typeof memoryTelegramStore>;
    /** Where the copy of the host settings is kept; none by default, so no copy is taken. */
    settingsKept?: LifeFile<SettingsKept>;
    /** The host's /proc and cgroup, as `fakeHost` makes them; none by default. */
    machineRoots?: { procRoot: string; cgroupRoot: string };
    /** What of the host's process access a test replaces: a Mac's platform and its `ps`. */
    machine?: Partial<MachineHost>;
    /** The host's `paseo` command and what runs it; none by default, as on a host without one. */
    stopCli?: NonNullable<Parameters<typeof createOfficePlugin>[1]["stopCli"]>;
  } = {},
) {
  const recorded: Recorded = {
    hooks: new Map(),
    handlers: new Map(),
    reads: 0,
    listeners: new Set(),
    schedules: [],
    scheduleFailure: null,
    scheduleRuns: new Map(),
  };
  const logs: string[] = [];
  const sent: Sent[] = [];
  const statuses = new Map<string, string>();
  const stopped: number[] = [];
  const writers: Writers = { created: [], prompts: [], modes: [], archived: [] };
  const directory: FakeDirectory = { agents: [], timelines: new Map() };
  const notesStore = memoryNotesStore();
  const incidentsStore = memoryIncidentsStore();
  const trackerStore = memoryTrackerStore(options.savedTrackers);
  const telegramStore = options.telegramStore ?? memoryTelegramStore();
  const chatStore = options.chatStore ?? memoryChatStore();
  // The auto-start gate's day count, as auto-start.json keeps it.
  const autoStartKept: { value: unknown } = { value: null };
  // The intake's seen tickets, as intake.json keeps them.
  const intakeKept: { value: unknown } = { value: null };
  // The webhook's signing secret, as notify-secret.json keeps it.
  const secretKept: { value: NotifySecretFile | null } = { value: null };
  const clock = createFakeClock(options.start ?? Date.parse("2026-11-11T09:00:00.000Z"));
  const context = fakeContext(statuses, sent, writers, directory);
  const baseServer = fakeServer(recorded, read);
  const stop = createOfficePlugin(options.server?.(baseServer) ?? baseServer, {
    store: memoryStore(),
    notesStore,
    incidentsStore,
    trackerStore,
    telegramStore,
    chatStore,
    fetchFn: options.fetchFn ?? (() => Promise.reject(new Error("Unexpected weather request"))),
    tenureFile: { load: async () => null, save: async () => {} },
    ...(options.heldNotesFile === undefined ? {} : { heldNotesFile: options.heldNotesFile }),
    dutiesFile: {
      load: async () =>
        options.duties === undefined ? { version: 1, duties: [] } : options.duties,
      save: async () => {},
    },
    liftFile: { load: async () => null, save: async () => {} },
    autoStartFile: {
      load: async () => structuredClone(autoStartKept.value) as never,
      save: async (count) => {
        autoStartKept.value = structuredClone(count);
      },
    },
    ...(options.runGh === undefined ? {} : { runGh: options.runGh }),
    runHermes: options.runHermes ?? (async () => ({ code: "ENOENT", stderr: "" })),
    notifySecretFile: options.notifySecret ?? {
      load: async () => secretKept.value,
      save: async (kept) => {
        secretKept.value = kept;
      },
    },
    ...(options.settingsKept === undefined ? {} : { settingsKeptFile: options.settingsKept }),
    ...(options.stopCli === undefined ? {} : { stopCli: options.stopCli }),
    intakeFile: {
      load: async () => structuredClone(intakeKept.value) as never,
      save: async (seen) => {
        intakeKept.value = structuredClone(seen);
      },
    },
    env: options.env ?? {},
    clock,
    log: (message) => logs.push(message),
    world: { read: async () => "the scene", readStreet: async () => "{}" },
    words: { read: async (language) => "words of " + language },
    machine: {
      procRoot: options.machineRoots?.procRoot ?? "/nonexistent-proc",
      cgroupRoot: options.machineRoots?.cgroupRoot ?? "/nonexistent-cgroup",
      platform: "linux",
      selfPid: 1,
      stop: (pid) => void stopped.push(pid),
      sleep: async () => undefined,
      ...options.machine,
    },
    skillFolders: [{ label: ".claude", path: "/nonexistent-skills" }],
    hostTimeZone: "Asia/Riyadh",
    schedules: recordingSchedules(recorded),
  });
  async function open(
    overrides: Partial<PluginSessionOpenRequest> = {},
  ): Promise<PluginSessionOpenRequest | undefined> {
    return recorded.hooks.get("agent.open.before")?.(
      { request: openRequest(overrides) },
      context,
    ) as PluginSessionOpenRequest | undefined;
  }
  return {
    recorded,
    logs,
    sent,
    statuses,
    stopped,
    writers,
    directory,
    notesStore,
    incidentsStore,
    trackerStore,
    telegramStore,
    autoStartKept,
    intakeKept,
    secretKept,
    clock,
    context,
    stop,
    open,
  };
}

test("an interactive session keeps its own tools and gets the three office tools", async () => {
  const { open, stop } = setup(async () => ON);
  const result = await open();
  expect(result?.tools.map((tool) => tool.name)).toEqual([
    "other_tool",
    "office_read",
    "office_post",
    "office_update",
  ]);
  // Nothing else of the request changes.
  expect({ ...result, tools: [] }).toEqual(openRequest({ tools: [] }));
  await stop();
});

test("a session opened before the setting is known waits for it, and gets no tools when it is off", async () => {
  let answer: (state: SettingsState) => void = () => undefined;
  const pending = new Promise<SettingsState>((resolve) => {
    answer = resolve;
  });
  const { open, stop } = setup(() => pending);
  const opening = open();
  answer(OFF);
  expect(await opening).toBeUndefined();
  await stop();
});

test("the setting is read at each open, so a change holds from the next session on", async () => {
  // The office reads the settings at load too, for the notes schedule and the writer.
  const states = [ON, OFF, ON];
  let atLoad: number | null = null;
  const { open, stop, recorded } = setup(async () =>
    atLoad === null ? ON : (states[recorded.reads - atLoad - 1] ?? ON),
  );
  await settle();
  atLoad = recorded.reads;
  const results = [await open(), await open(), await open()];
  expect(results.map((result) => result?.tools.length)).toEqual([4, undefined, 4]);
  await stop();
});

test("a session opened to read history gets no tools, and the setting is not read for it", async () => {
  const { open, stop, recorded } = setup(async () => ON);
  await settle();
  const atLoad = recorded.reads;
  expect(await open({ purpose: "history" })).toBeUndefined();
  expect(recorded.reads).toBe(atLoad);
  await stop();
});

test("a setting that cannot be read leaves the session as it is and is logged", async () => {
  const { open, stop, logs } = setup(async () => {
    throw new Error("settings store is down");
  });
  expect(await open()).toBeUndefined();
  await settle();
  // The reads at load, for the notes schedule and the writer, fail too.
  expect([...logs].sort()).toEqual(
    [
      "[office] The office's settings cannot be read: settings store is down",
      "[office] agent.open.before failed: settings store is down",
      "[office] notes writer load failed: settings store is down",
    ].sort(),
  );
  await stop();
});

test("settings that are not ready are logged, and both schedules' cards show why", async () => {
  const invalid: SettingsState = {
    status: "invalid",
    revision: "bad",
    error: "notesFolder: Required",
  };
  const { recorded, context, logs, stop } = setup(async () => invalid);
  await settle();
  const message = "The office's settings cannot be read: notesFolder: Required";
  expect(logs).toContain(`[office] ${message}`);
  // The duty board's zone is then the host's: its 8:00 run still comes.
  expect(recorded.schedules).toContain("upsert duty-board 0 8 * * * Asia/Riyadh");
  const events: { type: string; state?: { notes?: unknown; incidents?: unknown } }[] = [];
  const leaving = new AbortController();
  const done = recorded.handlers.get("office.state")?.({}, {
    ...context,
    signal: leaving.signal,
    push: async (event: { type: string }) => void events.push(event),
  } as never);
  await settle();
  expect(events.at(-1)?.state?.notes).toMatchObject({ scheduleError: message });
  expect(events.at(-1)?.state?.incidents).toMatchObject({ scheduleError: message });
  leaving.abort();
  await done;
  await stop();
});

function notesSettings(
  notesFolder: string,
  notesTimeZone: string,
  notesDays = SUNDAY_TO_THURSDAY,
): SettingsState {
  return {
    status: "ready",
    revision: notesFolder + notesTimeZone + notesDays.join(""),
    values: {
      archiveOnDeparture: false,
      agentTools: true,
      notesFolder,
      notesTimeZone,
      notesMode: "",
      notesDays,
      ...NO_TRACKERS,
      floorPlan: "pro",
      streamerMode: true,
      historyVault: false,
      pinnedNotes: "",
      cacheClock: "1h",
      chatCulture: "international",
      planHidden: [],
      stickyNotes: "",
      rosterOn: false,
      rosterEdition: 0,
      uiCards: false,
      keepWatching: false,
      loopGuard: false,
      warnBeforeClash: false,
      agentModels: {},
      undoTurn: false,
      autoStart: false,
      autoStartUnderPct: 70,
      autoStartAtOnce: 3,
      autoStartPerDay: 10,
      jiraIntakeJql: "",
      intakeLands: "backlog",
      intakeWriteBack: false,
      intakeAutoStart: false,
      githubIntakeRepos: [],
      githubIntakeSearch: "label:agent is:open",
      telegramChat: "",
      telegramUsers: [],
      telegramNeeds: true,
      telegramStalled: false,
      telegramDone: true,
      telegramIncidents: true,
      telegramPlan: true,
      telegramCold: false,
      telegramLands: "backlog",
      handOverWhenOut: false,
      macCleanup: false,
      rewriteProvider: "",
      rewriteModel: "",
      notifyUrl: "",
      notifyLevel: "danger",
      hermesTarget: "",
      teams: [],
    },
  };
}

test("the office keeps the host settings and offers them back after a wipe", async () => {
  let kept: SettingsKept | null = null;
  const file: LifeFile<SettingsKept> = {
    load: async () => kept,
    save: async (data) => {
      kept = data;
    },
  };
  const { recorded, context, clock, stop } = setup(
    async () => notesSettings("/notes", "Asia/Riyadh"),
    { settingsKept: file },
  );
  const ask = (name: string) => recorded.handlers.get(name)?.({}, context);
  const office = openOffice(recorded, context);
  const offered = () => office.events.at(-1)?.state?.settingsKept;
  await settle();
  expect(kept).toMatchObject({ keptAt: clock.now(), version: 24 });
  expect(offered()).toBeUndefined();

  // The plugin was removed and installed again: the stored document is gone, and every
  // follower reads the defaults.
  const takenAt = clock.now();
  const wiped: SettingsState = {
    ...notesSettings("", "", [1, 2, 3, 4, 5]),
    revision: "missing",
  };
  await Promise.all([...recorded.listeners].map((listener) => listener(wiped)));
  await settle();
  // The folder, the zone and the days were the host's own. An open office is told at once.
  expect(offered()).toEqual({ keptAt: takenAt, lost: 3, unreadable: false });
  expect(await ask("office.settings.kept.restore.request")).toMatchObject({
    ok: true,
    values: { notesFolder: "/notes", notesTimeZone: "Asia/Riyadh", notesDays: [0, 1, 2, 3, 4] },
    dropped: [],
    // The reading a save of them goes over, and it can be read.
    revision: "missing",
    unreadable: false,
  });

  // "Keep these": the copy becomes the settings as they are, and nothing is offered.
  expect(await ask("office.settings.kept.dismiss.request")).toEqual({ ok: true });
  expect(offered()).toBeUndefined();
  expect(kept).toMatchObject({ values: { notesFolder: "" } });
  await office.leave();
  await stop();
});

test("with nowhere to keep a copy the office offers nothing back", async () => {
  const { recorded, context, stop } = setup(async () => notesSettings("/notes", "Asia/Riyadh"));
  await settle();
  const ask = (name: string) => recorded.handlers.get(name)?.({}, context);
  expect(await ask("office.settings.kept.restore.request")).toEqual({
    ok: false,
    problem: "Nothing is kept to bring back",
  });
  await stop();
});

test("the notes schedule follows the host settings from load and on each save, until the office stops", async () => {
  const { recorded, stop } = setup(async () => notesSettings("/notes", ""));
  const notesCalls = () => recorded.schedules.filter((call) => call.includes(" standup-notes"));
  await settle();
  expect(notesCalls()).toEqual(["upsert standup-notes 0 8 * * 0,1,2,3,4 Asia/Riyadh"]);

  const follow = (state: SettingsState) =>
    Promise.all([...recorded.listeners].map((listener) => listener(state)));
  await follow(notesSettings("/notes", "Europe/Berlin"));
  // A document that is not valid leaves the schedule as it is.
  await follow({ status: "invalid", revision: "x", error: "Expected string" });
  await follow(notesSettings("", "Europe/Berlin"));
  await settle();
  expect(notesCalls()).toEqual([
    "upsert standup-notes 0 8 * * 0,1,2,3,4 Asia/Riyadh",
    "upsert standup-notes 0 8 * * 0,1,2,3,4 Europe/Berlin",
    "remove standup-notes",
  ]);

  await stop();
  expect(recorded.listeners.size).toBe(0);
});

test("a save that changes only the notes days sets the schedule again; no day removes it", async () => {
  const { recorded, stop } = setup(async () => notesSettings("/notes", ""));
  const notesCalls = () => recorded.schedules.filter((call) => call.includes(" standup-notes"));
  await settle();
  const follow = (state: SettingsState) =>
    Promise.all([...recorded.listeners].map((listener) => listener(state)));
  await follow(notesSettings("/notes", "", [1, 2, 3, 4, 5]));
  await follow(notesSettings("/notes", "", []));
  await settle();
  expect(notesCalls()).toEqual([
    "upsert standup-notes 0 8 * * 0,1,2,3,4 Asia/Riyadh",
    "upsert standup-notes 0 8 * * 1,2,3,4,5 Asia/Riyadh",
    "remove standup-notes",
  ]);
  await stop();
});

test("a post made through the board call wakes the agent it names over the daemon's API", async () => {
  const { recorded, sent, context, stop } = setup(async () => ON);
  const post = recorded.handlers.get("office.post.request");
  const result = await post?.({ board: "w1", kind: "note", text: "Your turn", to: "b" }, context);
  await settle();
  expect(result).toEqual({
    ok: true,
    post: {
      id: "p1",
      seq: 1,
      board: "w1",
      kind: "note",
      text: "Your turn",
      to: "b",
      author: "user",
      createdAt: "2026-11-11T09:00:00.000Z",
      updatedAt: "2026-11-11T09:00:00.000Z",
    },
  });
  expect(sent).toEqual([
    {
      agentId: "b",
      text: "Office board: 1 post(s) for you.\n- p1 from the user: Your turn",
      options: { activeTurnBehavior: "steer" },
    },
  ]);
  await stop();
});

test("a post for a running agent goes out when its turn ends", async () => {
  const { recorded, sent, statuses, context, stop } = setup(async () => ON);
  statuses.set("b", "running");
  const post = recorded.handlers.get("office.post.request");
  await post?.({ board: "w1", kind: "note", text: "Your turn", to: "b" }, context);
  await settle();
  expect(sent).toEqual([]);
  statuses.set("b", "idle");
  await recorded.hooks.get("agent.turn.after")?.(
    { agent: hookAgent("b"), turnId: "t1", outcome: { kind: "completed" } },
    context,
  );
  await settle();
  expect(sent.map((item) => item.agentId)).toEqual(["b"]);
  await stop();
});

/** What the office's subscribers were last told a board holds, from their snapshot and its changes. */
function boardShown(events: readonly object[], board: string): Record<string, unknown>[] {
  let posts: Record<string, unknown>[] = [];
  for (const event of events as {
    type: string;
    board?: string;
    posts?: Record<string, unknown>[];
    state?: { boards?: Record<string, Record<string, unknown>[]> };
  }[]) {
    if (event.type === "snapshot") posts = event.state?.boards?.[board] ?? [];
    if (event.type === "board" && event.board === board) posts = event.posts ?? [];
  }
  return posts;
}

/** Runs one of the office's tools as the agent `agentId`, as the daemon does for a session. */
async function runTool(
  session: PluginSessionOpenRequest | undefined,
  name: string,
  input: object,
  agentId: string,
  context: PluginHandlerContext & { signal: AbortSignal },
): Promise<unknown> {
  const tool = session?.tools.find((candidate) => candidate.name === name);
  return tool?.execute(
    input as never,
    {
      agent: hookAgent(agentId),
      paseo: context.paseo,
      signal: context.signal,
    } as never,
  );
}

test("a session the daemon closes keeps the task it claimed, and its archive frees the task", async () => {
  const { recorded, context, open, logs, stop } = setup(async () => ON);
  const post = recorded.handlers.get("office.post.request");
  await post?.({ board: "w1", kind: "task", text: "Build it" }, context);
  const session = await open({ agentId: "b" });
  await runTool(session, "office_update", { id: "p1", action: "claim" }, "b", context);
  await runTool(
    session,
    "office_update",
    { id: "p1", action: "block", note: "Which region?" },
    "b",
    context,
  );
  const office = openOffice(recorded, context);
  await settle();
  const held = { id: "p1", state: "claimed", claimedBy: "b", blocked: "Which region?" };
  expect(boardShown(office.events, "w1")).toEqual([expect.objectContaining(held)]);
  // An idle session's runtime is closed after an hour: it is at home, not gone.
  await recorded.hooks.get("agent.close.after")?.({ agent: hookAgent("b") }, context);
  await settle();
  expect(boardShown(office.events, "w1")).toEqual([expect.objectContaining(held)]);
  await recorded.hooks.get("agent.archive.after")?.(
    { agent: hookAgent("b"), archivedAt: "2026-11-11T09:01:00.000Z" },
    context,
  );
  await settle();
  const [freed] = boardShown(office.events, "w1");
  expect(freed).toMatchObject({ id: "p1", state: "open" });
  expect(freed).not.toHaveProperty("claimedBy");
  expect(freed).not.toHaveProperty("blocked");
  expect(logs).toEqual(["[office] released p1 held by b"]);
  await office.leave();
  await stop();
});

test("once the last office closes the costs are unknown: a cost that waited is dropped, and a claim keeps none", async () => {
  const { recorded, context, directory, open, stop } = setup(async () => ON);
  directory.agents.push({
    ...listedAgent("b", "Builder"),
    status: "running",
    lastUsage: { totalCostUsd: 2 },
  });
  const post = recorded.handlers.get("office.post.request");
  await post?.({ board: "w1", kind: "task", text: "Build it" }, context);
  await post?.({ board: "w1", kind: "task", text: "Test it" }, context);
  const session = await open({ agentId: "b" });
  const first = openOffice(recorded, context);
  await settle();
  // An open office has what the agent spent so far, and sees it in a turn.
  await runTool(session, "office_update", { id: "p1", action: "claim" }, "b", context);
  await runTool(session, "office_update", { id: "p1", action: "done" }, "b", context);
  const shown = (events: readonly object[], id: string) =>
    boardShown(events, "w1").find((item) => item.id === id);
  expect(shown(first.events, "p1")).toMatchObject({ costAtClaim: 2, spentPending: true });
  // Keep watching is off, so the directory stops with the last office: nothing is read from now.
  await first.leave();
  await settle();
  await runTool(session, "office_update", { id: "p2", action: "claim" }, "b", context);
  const second = openOffice(recorded, context);
  await settle();
  const done = shown(second.events, "p1");
  const claimed = shown(second.events, "p2");
  expect(done).toMatchObject({ id: "p1", state: "done" });
  expect(done).not.toHaveProperty("spentPending");
  expect(done).not.toHaveProperty("spentUsd");
  expect(claimed).toMatchObject({ id: "p2", state: "claimed", claimedBy: "b" });
  expect(claimed).not.toHaveProperty("costAtClaim");
  await second.leave();
  await stop();
});

test("the machine is read for a subscriber and no longer once it left", async () => {
  const { recorded, clock, context, stop } = setup(async () => ON);
  const events: unknown[] = [];
  const leaving = new AbortController();
  const machine = recorded.handlers.get("office.machine");
  const done = machine?.({}, {
    ...context,
    signal: leaving.signal,
    push: async (event: unknown) => void events.push(event),
  } as never);
  // The reading asks the file system, which takes longer than a round of promises.
  for (let round = 0; round < 200 && events.length === 0; round += 1) await settle();

  // No /proc at the test's root: a reading with nothing in it, not a failure. The test's host has
  // no closeRuntime on an agent's handle, as stock Paseo's has none.
  expect(events).toEqual([
    {
      type: "reading",
      machine: {
        readAt: "2026-11-11T09:00:00.000Z",
        memory: null,
        cpuPercent: null,
        agents: [],
        canCloseRuntime: false,
      },
    },
  ]);
  // The hourly prune, the chat's clock and the next reading.
  expect(clock.pending()).toBe(3);
  leaving.abort();
  await done;
  expect(clock.pending()).toBe(2);
  await stop();
});

test("a cleanup answers for each agent once, and leaves one that could not resume", async () => {
  const { recorded, statuses, stopped, context, stop } = setup(async () => ON);
  statuses.set("busy", "running");
  const cleanup = recorded.handlers.get("office.machine.cleanup.request");

  expect(await cleanup?.({ agentIds: ["busy", "idle", "busy"] }, context)).toEqual({
    results: [
      {
        agentId: "busy",
        ok: false,
        error: "The agent is not idle; clean up once its turn has ended",
      },
      {
        agentId: "idle",
        ok: false,
        error: "This agent has no saved session to resume, so it stays open",
      },
    ],
  });
  expect(stopped).toEqual([]);
  await stop();
});

const MAC_ON: SettingsState = {
  ...ON,
  values: { ...ON.values, macCleanup: true },
} as SettingsState;

test("a clean-up on a Mac that is switched on reads ps, and with no readable listing stops nothing and says why", async () => {
  const asked: string[][] = [];
  const { recorded, statuses, stopped, context, stop } = setup(async () => MAC_ON, {
    machine: {
      platform: "darwin",
      run: async (file, args) => {
        asked.push([file, ...args]);
        return null;
      },
    },
  });
  statuses.set("gone", "closed");
  await settle();
  const cleanup = recorded.handlers.get("office.machine.cleanup.request");
  expect(await cleanup?.({ agentIds: ["gone"] }, context)).toEqual({
    results: [{ agentId: "gone", ok: false, error: MAC_LISTING_FAILED }],
  });
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every(([file]) => file === "ps")).toBe(true);
  expect(stopped).toEqual([]);
  await stop();
});

test("settings that cannot be read switch a Mac's clean-up off, as every other switch", async () => {
  let state: SettingsState = MAC_ON;
  const asked: string[][] = [];
  const { recorded, statuses, context, stop } = setup(async () => state, {
    machine: {
      platform: "darwin",
      run: async (file, args) => {
        asked.push([file, ...args]);
        return null;
      },
    },
  });
  statuses.set("gone", "closed");
  await settle();
  state = { status: "invalid", revision: "bad", error: "macCleanup: Required" };
  for (const listener of recorded.listeners) listener(state);
  await settle();
  const cleanup = recorded.handlers.get("office.machine.cleanup.request");
  expect(await cleanup?.({ agentIds: ["gone"] }, context)).toEqual({
    results: [{ agentId: "gone", ok: false, error: MAC_CLEANUP_OFF }],
  });
  expect(asked).toEqual([]);
  await stop();
});

test("a clean-up on a Mac is refused while its setting is off, and asks the host nothing", async () => {
  const asked: string[][] = [];
  const { recorded, statuses, stopped, context, stop } = setup(async () => ON, {
    machine: {
      platform: "darwin",
      run: async (file, args) => {
        asked.push([file, ...args]);
        return null;
      },
    },
  });
  statuses.set("gone", "closed");
  const cleanup = recorded.handlers.get("office.machine.cleanup.request");
  expect(await cleanup?.({ agentIds: ["gone", "other"] }, context)).toEqual({
    results: [
      { agentId: "gone", ok: false, error: MAC_CLEANUP_OFF },
      { agentId: "other", ok: false, error: MAC_CLEANUP_OFF },
    ],
  });
  expect(asked).toEqual([]);
  expect(stopped).toEqual([]);
  await stop();
});

test("the janitor sends the provider's command to an idle agent and refuses one at work", async () => {
  const { recorded, sent, statuses, context, stop } = setup(async () => ON);
  statuses.set("busy", "running");
  const janitor = recorded.handlers.get("office.janitor.request");

  expect(await janitor?.({ agentId: "idle", action: "clean" }, context)).toEqual({
    ok: true,
    error: null,
  });
  expect(await janitor?.({ agentId: "idle", action: "reset" }, context)).toEqual({
    ok: true,
    error: null,
  });
  expect(await janitor?.({ agentId: "busy", action: "reset" }, context)).toEqual({
    ok: false,
    error: "The agent is at work; reset it once its turn has ended",
  });
  expect(sent).toEqual([
    { agentId: "idle", text: "/compact", options: undefined },
    { agentId: "idle", text: "/clear", options: undefined },
  ]);
  await stop();
});

test("a script's log is refused while no office is open, when the host has no directory", async () => {
  const { recorded, context, stop } = setup(async () => ON);
  const log = recorded.handlers.get("office.script.log.request");
  expect(await log?.({ workspaceId: "w1", script: "dev" }, context)).toEqual({
    ok: false,
    error: "This host does not know the script",
  });
  await stop();
});

test("the 3D page script is answered from the world the plugin carries", async () => {
  const { recorded, context, stop } = setup(async () => ON);
  const world = recorded.handlers.get("office.world.request");
  expect(await world?.({}, context)).toBe("the scene");
  expect(await recorded.handlers.get("office.world.street")?.({}, context)).toBe("{}");
  expect(await recorded.handlers.get("office.world.words")?.({ language: "vi" }, context)).toBe(
    "words of vi",
  );
  await stop();
});

test("the skills are read from the host's folders, and no workspace's while no office is open", async () => {
  const { recorded, context, stop } = setup(async () => ON);
  const skills = recorded.handlers.get("office.skills.request");
  expect(await skills?.({}, context)).toEqual({
    host: [],
    workspaces: {},
    readAt: "2026-11-11T09:00:00.000Z",
  });
  await stop();
});

test("the entry serves the office state, the 3D page script, the machine, the janitor, a script's log, the skills and the five board calls, and stopping removes its hooks and timers", async () => {
  const { recorded, clock, stop } = setup(async () => ON);
  await settle();
  expect([...recorded.handlers.keys()]).toEqual([
    "office.state",
    "office.wake",
    "office.world.street",
    "office.world.logo",
    "office.session.image",
    "office.session.upload",
    "office.world.request",
    "office.world.words",
    "office.ssh.servers",
    "office.ssh.reading",
    "office.machine.details",
    "office.machine",
    "office.machine.cleanup.request",
    "office.janitor.request",
    "office.script.log.request",
    "office.skills.request",
    "office.notes.read.request",
    "office.post.request",
    "office.update.request",
    "office.task.start.request",
    "office.task.hand_over.request",
    "office.delete.request",
    "office.board.clear_done.request",
    "office.set_wakes_paused.request",
    "office.duties.save.request",
    "office.duty.acted.request",
    "office.notes.write.request",
    "office.notify.test.request",
    "office.notify.secret.request",
    "office.hermes.test.request",
    "office.agent.stop.request",
    "office.branch.request",
    "office.rewrite.request",
    "office.incidents.dismiss.request",
    "office.timeline.request",
    "office.forgotten.request",
    "office.forgotten.act",
    "office.alerts.request",
    "office.alerts.dismiss.request",
    "office.vault.search.request",
    "office.vault.talk.request",
    "office.vault.report.request",
    "office.plan.usage.request",
    "office.team.rename.request",
    "office.session.notes",
    "office.notes.modes.request",
    "office.settings.kept.restore.request",
    "office.settings.kept.dismiss.request",
    "office.trackers.save.request",
    "office.trackers.test.request",
    "office.telegram.save.request",
    "office.telegram.test.request",
    "office.chat.request",
    "office.life",
    "office.street.events",
    "office.home.departure",
    "office.undo",
    "office.tenure.request",
    "office.intake.run.request",
  ]);
  expect([...recorded.scheduleRuns.keys()]).toEqual([
    "standup-notes",
    "duty-board",
    "incidents",
    "intake",
  ]);
  expect([...recorded.hooks.keys()]).toEqual([
    "agent.open.before",
    "agent.turn.before",
    "agent.turn.after",
    "agent.permission.before",
    "agent.close.after",
    "agent.archive.after",
    "workspace.archive.after",
  ]);
  // The hourly prune and the chat's 30 s clock are waiting.
  expect(clock.pending()).toBe(2);
  await stop();
  expect(recorded.hooks.size).toBe(0);
  expect(recorded.scheduleRuns.size).toBe(0);
  expect(clock.pending()).toBe(0);
});

/** Subscribes to office.state as a page does; `events` records what it is pushed. */
function openOffice(recorded: Recorded, context: PluginHandlerContext) {
  const events: {
    type: string;
    state?: { chat?: unknown; settingsKept?: unknown };
    change?: ChatChange;
  }[] = [];
  const leaving = new AbortController();
  const done = recorded.handlers.get("office.state")?.({}, {
    ...context,
    signal: leaving.signal,
    push: async (event: { type: string }) => void events.push(event),
  } as never);
  return {
    events,
    async leave() {
      leaving.abort();
      await done;
    },
  };
}

test("a group message and its no-session reply reach both the open office and the next snapshot", async () => {
  const { recorded, context, stop } = setup(async () => ON);
  await settle();
  const first = openOffice(recorded, context);
  await settle();
  // The engine's own welcome line opens a new conversation.
  expect(first.events.at(-1)?.state?.chat).toMatchObject({
    messages: [{ kind: "sys" }],
    typing: [],
  });

  const chat = recorded.handlers.get("office.chat.request");
  expect(await chat?.({ op: "send", text: "hello" }, context)).toEqual({ ok: true });
  expect(first.events.filter((event) => event.type === "chat")).toMatchObject([
    { type: "chat", change: { op: "add", message: { from: "me", text: "hello", tag: "group" } } },
    {
      type: "chat",
      change: {
        op: "add",
        message: { from: "__director", tag: "delivery", reply: { text: "hello" } },
      },
    },
  ]);

  const second = openOffice(recorded, context);
  await settle();
  expect(second.events.at(-1)?.state?.chat).toMatchObject({
    messages: [
      { kind: "sys" },
      { from: "me", text: "hello" },
      { from: "__director", tag: "delivery", reply: { text: "hello" } },
    ],
  });
  await first.leave();
  await second.leave();
  await stop();
});

test("a chat call with a bad op is refused by the contract", () => {
  expect(chatRpc.input.safeParse({ op: "shout", text: "hello" }).success).toBe(false);
  expect(chatRpc.input.safeParse({ op: "send", text: "hello" }).success).toBe(true);
});

/** The messages the chat events of `events` added. */
function chatAdds(events: { type: string; change?: ChatChange }[]): ChatMessage[] {
  return events.flatMap(({ change }) => (change?.op === "add" ? [change.message] : []));
}

test("a turn that ends answers the chat message that named its agent, as a reply", async () => {
  const { recorded, context, directory, sent, logs, stop } = setup(async () => ON);
  directory.agents.push(listedAgent("a1", "Mjd"));
  await settle();
  const office = openOffice(recorded, context);
  await settle();

  const chat = recorded.handlers.get("office.chat.request");
  expect(await chat?.({ op: "send", text: "@Mjd hi" }, context)).toEqual({ ok: true });
  await settle();
  const mine = chatAdds(office.events).find((message) => message.from === "me");
  expect(sent).toEqual([
    {
      agentId: "a1",
      text: "Team chat message from you: @Mjd hi",
      options: { activeTurnBehavior: "steer", messageId: `office-chat-${mine!.id}` },
    },
  ]);

  directory.timelines.set("a1", [
    { turnId: "t1", item: { type: "user_message", text: "Team chat message from you: @Mjd hi" } },
    { turnId: "t1", item: { type: "assistant_message", text: "Hi, on it." } },
  ]);
  await recorded.hooks.get("agent.turn.after")?.(
    { agent: hookAgent("a1"), turnId: "t1", outcome: { kind: "completed" } },
    context,
  );
  await settle();
  expect(chatAdds(office.events)).toContainEqual(
    expect.objectContaining({
      from: "a1",
      name: "Mjd",
      text: "Hi, on it.",
      reply: { id: mine?.id, name: "Boss", text: "@Mjd hi" },
    }),
  );
  expect(logs).toEqual([]);
  await office.leave();
  await stop();
});

test("an archived agent of the office leaves the chat", async () => {
  const { recorded, context, directory, logs, stop } = setup(async () => ON);
  directory.agents.push(listedAgent("a1", "Mjd"));
  await settle();
  const office = openOffice(recorded, context);
  await settle();

  await recorded.hooks.get("agent.archive.after")?.(
    { agent: hookAgent("a1"), archivedAt: "2026-11-11T09:01:00.000Z" },
    context,
  );
  expect(chatAdds(office.events)).toEqual([
    expect.objectContaining({ kind: "sys", text: chatT("chat.sys.left", { name: "Mjd" }) }),
  ]);
  expect(logs).toEqual([]);
  await office.leave();
  await stop();
});

test("an agent closed while the chat waits for it stops typing", async () => {
  const { recorded, context, directory, logs, stop } = setup(async () => ON);
  directory.agents.push(listedAgent("a1", "Mjd"));
  await settle();
  const office = openOffice(recorded, context);
  await settle();

  const chat = recorded.handlers.get("office.chat.request");
  expect(await chat?.({ op: "send", text: "@Mjd hi" }, context)).toEqual({ ok: true });
  await settle();
  const typingNames = () =>
    office.events.flatMap(({ change }) => (change?.op === "typing" ? [change.names] : []));
  expect(typingNames().at(-1)).toEqual(["Mjd"]);

  await recorded.hooks.get("agent.close.after")?.({ agent: hookAgent("a1") }, context);
  expect(typingNames().at(-1)).toEqual([]);
  expect(logs).toEqual([]);
  await office.leave();
  await stop();
});

test("a chat that cannot start answers its call with an error and the rest of the office goes on", async () => {
  const broken: ChatStore = {
    load: async () => {
      throw new Error("chat.json is locked");
    },
    save: async () => undefined,
  };
  const { recorded, context, logs, stop } = setup(async () => ON, { chatStore: broken });
  await settle();
  const chat = recorded.handlers.get("office.chat.request");
  await expect(chat?.({ op: "send", text: "hello" }, context)).rejects.toThrow(
    "The team chat did not start",
  );
  const post = recorded.handlers.get("office.post.request");
  expect(await post?.({ board: "w1", kind: "note", text: "Still here" }, context)).toMatchObject({
    ok: true,
  });
  expect(logs).toContain("[office] chat unavailable: chat.json is locked");
  await stop();
});

test("the chat's clock beats every 30 s until the office stops", async () => {
  const { clock, stop } = setup(async () => ON);
  await settle();
  // The hourly prune and the chat's clock.
  expect(clock.pending()).toBe(2);
  clock.advance(30_000);
  expect(clock.pending()).toBe(2);
  clock.advance(30_000);
  expect(clock.pending()).toBe(2);
  await stop();
  expect(clock.pending()).toBe(0);
});

test("an office stopped before its chat has loaded stops the chat's clock too", async () => {
  let load: (data: ChatData) => void = () => undefined;
  const slow: ChatStore = {
    load: () =>
      new Promise<ChatData>((resolve) => {
        load = resolve;
      }),
    save: async () => undefined,
  };
  const { clock, stop } = setup(async () => ON, { chatStore: slow });
  await settle();
  const stopping = stop();
  load(emptyChat());
  await stopping;
  await settle();
  expect(clock.pending()).toBe(0);
});

const NOTES_FOLDER = await mkdtemp(join(tmpdir(), "office-notes-"));
afterAll(() => rm(NOTES_FOLDER, { recursive: true, force: true }));

/** Host settings with the notes folder set to a directory that exists. */
const NOTES: SettingsState = {
  status: "ready",
  revision: "notes",
  values: {
    archiveOnDeparture: false,
    agentTools: true,
    ...NO_NOTES,
    notesFolder: NOTES_FOLDER,
    ...NO_TRACKERS,
    floorPlan: "pro",
    streamerMode: true,
    historyVault: false,
    pinnedNotes: "",
    cacheClock: "1h",
    chatCulture: "international",
    planHidden: [],
    stickyNotes: "",
    rosterOn: false,
    rosterEdition: 0,
    uiCards: false,
    keepWatching: false,
    loopGuard: false,
    warnBeforeClash: false,
    agentModels: {},
    undoTurn: false,
    autoStart: false,
    autoStartUnderPct: 70,
    autoStartAtOnce: 3,
    autoStartPerDay: 10,
    jiraIntakeJql: "",
    intakeLands: "backlog",
    intakeWriteBack: false,
    intakeAutoStart: false,
    githubIntakeRepos: [],
    githubIntakeSearch: "label:agent is:open",
    telegramChat: "",
    telegramUsers: [],
    telegramNeeds: true,
    telegramStalled: false,
    telegramDone: true,
    telegramIncidents: true,
    telegramPlan: true,
    telegramCold: false,
    telegramLands: "backlog",
    handOverWhenOut: false,
    macCleanup: false,
    rewriteProvider: "",
    rewriteModel: "",
    notifyUrl: "",
    notifyLevel: "danger",
    hermesTarget: "",
    teams: [],
  },
};

/** Wednesday 11 November 2026, 07:00 in Riyadh: the day's 8:00 run has not come yet. */
const BEFORE_EIGHT = Date.parse("2026-11-11T04:00:00.000Z");

/** The writer leaves the day's entry in the notes: the fake clock's day in Asia/Riyadh. */
function writeEntry(): Promise<void> {
  const text = "# Notes\n\n---\n\n## 11 November 2026\n\nB\n";
  return writeFile(join(NOTES_FOLDER, "daily-standup-202611.md"), text, "utf8");
}

test("a team is given a name of the office's own, kept on its workspace, and an empty one takes it back", async () => {
  const { recorded, directory, context, logs, stop } = setup(async () => ON);
  const rename = recorded.handlers.get("office.team.rename.request");
  expect(await rename?.({ workspaceId: "w1", name: "  Payments \n team " }, context)).toEqual({
    ok: true,
    name: "Payments team",
  });
  expect(directory.workspaceMetadata).toEqual({ "office.team.name": "Payments team" });
  expect(await rename?.({ workspaceId: "w1", name: " " }, context)).toEqual({
    ok: true,
    name: "api",
  });
  expect(directory.workspaceMetadata).toEqual({ "office.team.name": null });

  expect(await rename?.({ workspaceId: "gone", name: "x" }, context)).toEqual({
    ok: false,
    problem: "The workspace is gone",
  });
  directory.metadataFailure = new Error("This host does not keep plugin data on workspaces");
  expect(await rename?.({ workspaceId: "w1", name: "x" }, context)).toEqual({
    ok: false,
    problem: "This host does not keep plugin data on workspaces",
  });
  expect(logs.at(-1)).toContain("team rename failed");
  await stop();
});

test("a team whose typed name is cleared goes back to the workspace's name, roster or not", async () => {
  if (ON.status !== "ready") throw new Error("ON is the ready state");
  const rostered: SettingsState = {
    ...ON,
    values: {
      ...ON.values,
      rosterOn: true,
      rosterEdition: 1,
      teams: [{ id: "dev", name: "GO-DEV", members: [{ id: "rb", name: "RB" }] }],
    },
  };
  const { recorded, directory, context, stop } = setup(async () => rostered);
  // The server follows the settings it read at its start.
  for (const listener of recorded.listeners) await listener(rostered);
  // A team mark of 0.2.13 is still stored: a team is its teammates' now, and it names nothing.
  directory.workspaceMetadata = { "office.roster.team": "dev", "office.team.name": "Payments" };
  const rename = recorded.handlers.get("office.team.rename.request");
  expect(await rename?.({ workspaceId: "w1", name: "" }, context)).toEqual({
    ok: true,
    name: "api",
  });
  expect(directory.workspaceMetadata).toEqual({
    "office.roster.team": "dev",
    "office.team.name": null,
  });
  await stop();
});

test("a settings save that switches the roster on hands the open office's agent a teammate", async () => {
  if (ON.status !== "ready") throw new Error("ON is the ready state");
  const { recorded, directory, context, stop } = setup(async () => ON);
  directory.workspaces = [
    { id: "w1", name: "api", projectDisplayName: "shop", createdAt: "2026-11-11T08:00:00.000Z" },
  ];
  directory.agents.push(listedAgent("a1", "Mjd"));
  await settle();
  const office = openOffice(recorded, context);
  await settle();
  expect(directory.agentMetadata).toBeUndefined();
  const rostered: SettingsState = {
    ...ON,
    revision: "roster",
    values: {
      ...ON.values,
      rosterOn: true,
      rosterEdition: 1,
      teams: [{ id: "dev", name: "GO-DEV", members: [{ id: "rb", name: "RB" }] }],
    },
  };
  for (const listener of recorded.listeners) await listener(rostered);
  await settle();
  expect(directory.agentMetadata).toEqual({ a1: { "office.roster.member": "rb" } });
  // The workspace is not written to: a team is its teammates'.
  expect(directory.workspaceMetadata).toBeUndefined();
  await office.leave();
  await stop();
});

test("the writer starts in the settings' mode, and accepts edits while none is set", async () => {
  const withMode = (notesMode: string): SettingsState => ({
    status: "ready",
    revision: notesMode,
    values: {
      ...NO_TRACKERS,
      ...NO_NOTES,
      notesFolder: NOTES_FOLDER,
      notesMode,
      archiveOnDeparture: false,
      agentTools: true,
      floorPlan: "pro",
      streamerMode: true,
      historyVault: false,
      pinnedNotes: "",
      cacheClock: "1h",
      chatCulture: "international",
      planHidden: [],
      stickyNotes: "",
      rosterOn: false,
      rosterEdition: 0,
      uiCards: false,
      keepWatching: false,
      loopGuard: false,
      warnBeforeClash: false,
      agentModels: {},
      undoTurn: false,
      autoStart: false,
      autoStartUnderPct: 70,
      autoStartAtOnce: 3,
      autoStartPerDay: 10,
      jiraIntakeJql: "",
      intakeLands: "backlog",
      intakeWriteBack: false,
      intakeAutoStart: false,
      githubIntakeRepos: [],
      githubIntakeSearch: "label:agent is:open",
      telegramChat: "",
      telegramUsers: [],
      telegramNeeds: true,
      telegramStalled: false,
      telegramDone: true,
      telegramIncidents: true,
      telegramPlan: true,
      telegramCold: false,
      telegramLands: "backlog",
      handOverWhenOut: false,
      macCleanup: false,
      rewriteProvider: "",
      rewriteModel: "",
      notifyUrl: "",
      notifyLevel: "danger",
      hermesTarget: "",
      teams: [],
    },
  });
  let saved: SettingsState = NOTES;
  const { recorded, writers, context, stop } = setup(async () => saved, { start: BEFORE_EIGHT });
  const modes = recorded.handlers.get("office.notes.modes.request");
  expect(await modes?.({}, context)).toEqual({
    ok: true,
    provider: "Claude",
    modes: [
      { id: "acceptEdits", label: "Accept File Edits" },
      { id: "auto", label: "Auto mode" },
      { id: "bypassPermissions", label: "Bypass" },
    ],
    modeId: "acceptEdits",
    fellBack: false,
  });
  // Codex's mode on a host whose writer is Claude: said, and the writer accepts edits.
  saved = withMode("full-access");
  expect(await modes?.({}, context)).toMatchObject({ modeId: "acceptEdits", fellBack: true });

  saved = withMode("bypassPermissions");
  const write = recorded.handlers.get("office.notes.write.request");
  expect(await write?.({}, context)).toEqual({ started: true });
  expect(writers.modes).toEqual(["bypassPermissions"]);
  await stop();
});

test("the bell's request starts one writer in the notes folder, and its good end with the entry archives it", async () => {
  const { recorded, writers, notesStore, context, clock, stop } = setup(async () => NOTES);
  const write = recorded.handlers.get("office.notes.write.request");
  expect(await write?.({}, context)).toEqual({ started: true });
  expect(await write?.({}, context)).toEqual({ started: false });
  expect(writers.created).toEqual([`${NOTES_FOLDER} claude/opus Stand-up notes`]);
  expect(writers.prompts[0]).toContain("daily-standup-202611.md");
  expect(notesStore.kept?.writerId).toBe("writer-1");

  await writeEntry();
  await recorded.hooks.get("agent.turn.after")?.(
    { agent: hookAgent("writer-1"), turnId: "t1", outcome: { kind: "completed" } },
    context,
  );
  expect(writers.archived).toEqual(["writer-1"]);
  expect(notesStore.kept).toEqual({
    writerId: null,
    writtenAt: clock.now(),
    failedAgentId: null,
    problem: null,
  });
  await stop();
});

test("the 8:00 run starts the writer with the run's Paseo API", async () => {
  const { recorded, writers, logs, clock, open, stop } = setup(async () => NOTES, {
    start: BEFORE_EIGHT,
  });
  await settle();
  // A run has no Paseo API of its own: a handler or hook brought it before.
  await open();
  await recorded.scheduleRuns.get("standup-notes")?.(clock.now());
  expect(writers.created).toHaveLength(1);
  expect(logs.filter((line) => line.includes("waiting for the Paseo API"))).toEqual([]);
  await stop();
});

const NOTES_WAITING =
  "[office] standup-notes run is waiting for the Paseo API: open Paseo, or let an agent open or end a turn";

test("a run due before any handler brought the Paseo API says so once and waits for it", async () => {
  const { recorded, writers, logs, clock, open, stop } = setup(async () => NOTES, {
    start: BEFORE_EIGHT,
  });
  await settle();
  const run = recorded.scheduleRuns.get("standup-notes")?.(clock.now());
  await settle();
  expect(writers.created).toHaveLength(0);
  // An hour later, the same day in Riyadh.
  clock.advance(60 * 60 * 1000);
  await open();
  await run;
  expect(writers.created).toHaveLength(1);
  expect(logs.filter((line) => line === NOTES_WAITING)).toHaveLength(1);
  await stop();
});

test("Paseo open on any screen brings the Paseo API: a waiting run starts with no office open", async () => {
  const { recorded, writers, clock, context, stop } = setup(async () => NOTES, {
    start: BEFORE_EIGHT,
  });
  await settle();
  const run = recorded.scheduleRuns.get("standup-notes")?.(clock.now());
  await settle();
  expect(writers.created).toHaveLength(0);
  // The app is open somewhere and shows no office: only its wake subscription arrives.
  const answer = recorded.handlers.get("office.wake")?.({}, context);
  await run;
  expect(writers.created).toHaveLength(1);
  // The handler returns nothing, so the subscription stays open for as long as its client does.
  expect(answer).toBeUndefined();
  await stop();
});

test("a notes run that could only start the next day starts no writer and says why", async () => {
  const { recorded, writers, logs, clock, open, stop } = setup(async () => NOTES, {
    start: BEFORE_EIGHT,
  });
  await settle();
  const run = recorded.scheduleRuns.get("standup-notes")?.(clock.now());
  await settle();
  clock.advance(24 * 60 * 60 * 1000);
  await open();
  await run;
  expect(writers.created).toHaveLength(0);
  expect(logs).toContain(
    "[office] standup-notes run dropped: it was due on 2026-11-11 and could only start on 2026-11-12",
  );
  await stop();
});

/** The notes folder has no entry: an earlier test may have left one. */
function noEntry(): Promise<void> {
  return rm(join(NOTES_FOLDER, "daily-standup-202611.md"), { force: true });
}

/** The notes settings with their days as given: Sunday to Thursday by default. */
function notesOnDays(days: number[]): SettingsState {
  if (NOTES.status !== "ready") throw new Error("NOTES is the ready state");
  return {
    ...NOTES,
    revision: `days${days.join("")}`,
    values: { ...NOTES.values, notesDays: days },
  };
}

test("a start after 8:00 on a stand-up day with no entry makes up the run, once, when the Paseo API comes", async () => {
  await noEntry();
  // Noon in Riyadh on a Wednesday: the clock's default.
  const { writers, logs, open, stop } = setup(async () => NOTES);
  await settle();
  expect(writers.created).toHaveLength(0);
  expect(logs.filter((line) => line === NOTES_WAITING)).toHaveLength(1);
  await open();
  await vi.waitFor(() =>
    expect(writers.created).toEqual([`${NOTES_FOLDER} claude/opus Stand-up notes`]),
  );
  await stop();
});

test("a start after 8:00 makes up nothing when today's entry is already written", async () => {
  await writeEntry();
  const { writers, open, stop } = setup(async () => NOTES);
  await open();
  await settle();
  expect(writers.created).toHaveLength(0);
  await stop();
});

test("a start after 8:00 on a day that is not a stand-up day makes up nothing", async () => {
  await noEntry();
  const { writers, open, stop } = setup(async () => notesOnDays([0, 1, 2, 4]));
  await open();
  await settle();
  expect(writers.created).toHaveLength(0);
  await stop();
});

test("a start before 8:00 leaves the day's run to the schedule, which starts one writer", async () => {
  const { recorded, writers, clock, open, stop } = setup(async () => NOTES, {
    start: BEFORE_EIGHT,
  });
  await open();
  await settle();
  expect(writers.created).toHaveLength(0);
  clock.advance(60 * 60 * 1000);
  await recorded.scheduleRuns.get("standup-notes")?.(clock.now());
  expect(writers.created).toHaveLength(1);
  await stop();
});

test("a run made up that could only start the next day is dropped like any other", async () => {
  await noEntry();
  const { writers, logs, clock, open, stop } = setup(async () => NOTES);
  await settle();
  clock.advance(24 * 60 * 60 * 1000);
  await open();
  await vi.waitFor(() =>
    expect(logs).toContain(
      "[office] standup-notes run dropped: it was due on 2026-11-11 and could only start on 2026-11-12",
    ),
  );
  expect(writers.created).toHaveLength(0);
  await stop();
});

test("a stored schedule of an earlier version that cannot be removed is logged, and the other is still removed", async () => {
  const removed: string[] = [];
  const { logs, stop } = setup(async () => ON, {
    server: (base) =>
      ({
        ...base,
        schedules: {
          remove: async (name: string) => {
            if (name === "standup-notes") throw new Error("store is down");
            removed.push(name);
            return true;
          },
        },
      }) as unknown as PluginServerContext,
  });
  await settle();
  expect(removed).toEqual(["incidents"]);
  expect(
    logs.some((line) => line.includes("standup-notes") && line.includes("store is down")),
  ).toBe(true);
  await stop();
});

test("on a host that kept plugin schedules the office removes its two stored ones; on stock it touches none", async () => {
  const removed: string[] = [];
  const keeping = setup(async () => ON, {
    server: (base) =>
      ({
        ...base,
        schedules: {
          remove: async (name: string) => {
            removed.push(name);
            return true;
          },
        },
      }) as unknown as PluginServerContext,
  });
  await settle();
  expect(removed).toEqual(["standup-notes", "incidents"]);
  await keeping.stop();

  const stock = setup(async () => ON);
  await settle();
  expect(stock.logs).toEqual([]);
  await stock.stop();
});

test("a writer whose turn fails or is stopped is left, and its reason kept", async () => {
  const { recorded, writers, notesStore, statuses, context, stop } = setup(async () => NOTES);
  const write = recorded.handlers.get("office.notes.write.request");
  const turnEnded = recorded.hooks.get("agent.turn.after");
  await write?.({}, context);
  await turnEnded?.(
    {
      agent: hookAgent("writer-1"),
      turnId: "t1",
      outcome: { kind: "failed", error: { message: "Rate limited" } },
    },
    context,
  );
  expect(notesStore.kept).toMatchObject({ failedAgentId: "writer-1", problem: "Rate limited" });

  // A failed turn leaves the agent idle, so a new writer may start.
  statuses.set("writer-1", "idle");
  await write?.({}, context);
  await turnEnded?.(
    {
      agent: hookAgent("writer-2"),
      turnId: "t2",
      outcome: { kind: "canceled", reason: "interrupted" },
    },
    context,
  );
  expect(notesStore.kept).toMatchObject({ failedAgentId: "writer-2", problem: "interrupted" });
  expect(writers.archived).toEqual([]);
  await stop();
});

test("a writer closed by a graceful restart stays the office's: resumed it blocks the bell, and its end with the entry is recorded", async () => {
  const { recorded, writers, notesStore, statuses, context, clock, stop } = setup(
    async () => NOTES,
  );
  const write = recorded.handlers.get("office.notes.write.request");
  await write?.({}, context);
  // The daemon closes every agent as it shuts down.
  statuses.set("writer-1", "closed");
  await recorded.hooks.get("agent.close.after")?.({ agent: hookAgent("writer-1") }, context);
  expect(notesStore.kept).toMatchObject({
    writerId: null,
    failedAgentId: "writer-1",
    problem: "it was closed before it finished",
  });

  // Started again, the daemon resumes the writer's turn.
  statuses.set("writer-1", "running");
  expect(await write?.({}, context)).toEqual({ started: false });
  expect(writers.created).toHaveLength(1);
  await writeEntry();
  await recorded.hooks.get("agent.turn.after")?.(
    { agent: hookAgent("writer-1"), turnId: "t2", outcome: { kind: "completed" } },
    context,
  );
  expect(writers.archived).toEqual(["writer-1"]);
  expect(notesStore.kept).toEqual({
    writerId: null,
    writtenAt: clock.now(),
    failedAgentId: null,
    problem: null,
  });
  await stop();
});

test("a writer archived by someone else frees the bell", async () => {
  const { recorded, writers, context, stop } = setup(async () => NOTES);
  const write = recorded.handlers.get("office.notes.write.request");
  await write?.({}, context);
  await recorded.hooks.get("agent.archive.after")?.(
    { agent: hookAgent("writer-1"), archivedAt: "2026-11-11T09:01:00.000Z" },
    context,
  );
  expect(await write?.({}, context)).toEqual({ started: true });
  expect(writers.created).toHaveLength(2);
  await stop();
});

test("an open office receives host branding, saved overrides and cleared defaults", async () => {
  const { recorded, context, stop } = setup(async () => NOTES, {
    env: { PASEO_BRAND_NAME: "Host office", PASEO_BRAND_COLOR: "#224466" },
  });
  await settle();
  const events: { type: string; state?: { brand?: unknown } }[] = [];
  const leaving = new AbortController();
  const done = recorded.handlers.get("office.state")?.({}, {
    ...context,
    signal: leaving.signal,
    push: async (event: { type: string }) => {
      if (event.type === "snapshot") events.push(event);
    },
  } as never);
  try {
    await settle();
    const latest = () => events.at(-1)?.state?.brand;
    expect(latest()).toEqual({ name: "Host office", color: "#224466" });
    for (const brandName of ["Studio", ""]) {
      const state = { ...NOTES, values: { ...NOTES.values, brandName } } as SettingsState;
      await Promise.all([...recorded.listeners].map((listener) => listener(state)));
      await settle();
      expect(latest()).toEqual({ name: brandName || "Host office", color: "#224466" });
    }
  } finally {
    leaving.abort();
    await done;
    await stop();
  }
});

test("an open office gets the notes state in its snapshot, and a schedule that fails after a save", async () => {
  const { recorded, context, stop } = setup(async () => NOTES);
  await settle();
  const events: { type: string; state?: { notes?: unknown } }[] = [];
  const leaving = new AbortController();
  const done = recorded.handlers.get("office.state")?.({}, {
    ...context,
    signal: leaving.signal,
    push: async (event: { type: string }) => void events.push(event),
  } as never);
  await settle();
  expect(events.at(-1)?.state?.notes).toEqual({
    folderSet: true,
    writing: false,
    writtenAt: null,
    failedAgentId: null,
    problem: null,
    scheduleError: null,
  });

  recorded.scheduleFailure = new Error("Invalid cron time zone: Mars/Base");
  const zone = {
    ...NOTES,
    revision: "zone",
    values: { ...NOTES.values, notesTimeZone: "Mars/Base" },
  } as SettingsState;
  await Promise.all([...recorded.listeners].map((listener) => listener(zone)));
  await settle();
  expect(events.at(-1)?.state?.notes).toMatchObject({
    scheduleError: "Invalid cron time zone: Mars/Base",
  });

  leaving.abort();
  await done;
  await stop();
});

const servers: Server[] = [];

afterEach(async () => {
  const closing = servers.splice(0).map(
    (server) =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  await Promise.all(closing);
});

interface JiraStandIn {
  base: string;
  /** The JQL of each search. */
  searches: string[];
  /** While set, every request is refused with HTTP 401. */
  refusing: boolean;
}

/** A local server standing in for Jira, with one bug made at 08:58 UTC on the fake clock's day. */
async function jiraStandIn(): Promise<JiraStandIn> {
  const searches: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (standIn.refusing) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ errorMessages: ["Unauthorized"] }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    if (url.pathname === "/rest/api/3/myself") {
      res.end(JSON.stringify({ timeZone: "UTC" }));
      return;
    }
    if (url.pathname === "/rest/api/3/project/search") {
      const values = url.searchParams.getAll("keys").map((key) => ({ key }));
      res.end(JSON.stringify({ values }));
      return;
    }
    const jql = url.searchParams.get("jql") ?? "";
    // The look at what is resolved: nothing is.
    if (jql.startsWith("key in")) {
      res.end(JSON.stringify({ issues: [] }));
      return;
    }
    searches.push(jql);
    const created = "2026-11-11T08:58:00.000+0000";
    const bug = { key: "OPS-7", fields: { summary: "Checkout fails on a split bill", created } };
    res.end(JSON.stringify({ issues: [bug] }));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("expected a TCP address");
  const standIn = { base: `http://127.0.0.1:${address.port}`, searches, refusing: false };
  return standIn;
}

/** The three Jira variables, with placeholder values: no test holds a real token. */
function jiraVariables(base: string): NodeJS.ProcessEnv {
  return {
    ATLASSIAN_BASE_URL: base,
    ATLASSIAN_EMAIL: "office@example.test",
    ATLASSIAN_API_TOKEN: "placeholder-jira-token",
  };
}

/** Host settings that check Jira's OPS project for new bugs. */
const JIRA_ON: SettingsState = {
  status: "ready",
  revision: "jira",
  values: {
    archiveOnDeparture: false,
    agentTools: true,
    ...NO_NOTES,
    ...NO_TRACKERS,
    floorPlan: "pro",
    streamerMode: true,
    historyVault: false,
    pinnedNotes: "",
    cacheClock: "1h",
    chatCulture: "international",
    planHidden: [],
    stickyNotes: "",
    rosterOn: false,
    rosterEdition: 0,
    uiCards: false,
    keepWatching: false,
    loopGuard: false,
    warnBeforeClash: false,
    agentModels: {},
    undoTurn: false,
    autoStart: false,
    autoStartUnderPct: 70,
    autoStartAtOnce: 3,
    autoStartPerDay: 10,
    jiraIntakeJql: "",
    intakeLands: "backlog",
    intakeWriteBack: false,
    intakeAutoStart: false,
    githubIntakeRepos: [],
    githubIntakeSearch: "label:agent is:open",
    telegramChat: "",
    telegramUsers: [],
    telegramNeeds: true,
    telegramStalled: false,
    telegramDone: true,
    telegramIncidents: true,
    telegramPlan: true,
    telegramCold: false,
    telegramLands: "backlog",
    handOverWhenOut: false,
    macCleanup: false,
    rewriteProvider: "",
    rewriteModel: "",
    notifyUrl: "",
    notifyLevel: "danger",
    hermesTarget: "",
    teams: [],
    jiraProjects: "OPS",
    jiraTypes: "Bug",
  },
};

test("a due incidents run calls the check; dismiss answers its count", async () => {
  const jira = await jiraStandIn();
  const { recorded, incidentsStore, context, open, clock, stop } = setup(async () => JIRA_ON, {
    env: jiraVariables(jira.base),
  });
  await settle();
  // Checked 5 minutes ago, so the bug made since is news.
  incidentsStore.kept = {
    version: 1,
    trackers: { jira: { checkedAt: clock.now() - 300_000, seen: {} } },
    open: [],
  };
  // A run has no Paseo API of its own: a handler or hook brought it before.
  await open();
  await recorded.scheduleRuns.get("incidents")?.(clock.now());
  expect(jira.searches).toEqual([
    'project in ("OPS") AND issuetype in ("Bug") AND created >= "2026-11-11 08:45" ORDER BY created ASC',
  ]);
  expect(incidentsStore.kept.open).toEqual([
    {
      id: "jira:OPS-7",
      source: "jira",
      key: "OPS-7",
      title: "Checkout fails on a split bill",
      url: `${jira.base}/browse/OPS-7`,
      createdAt: Date.parse("2026-11-11T08:58:00.000Z"),
      foundAt: clock.now(),
    },
  ]);

  const dismiss = recorded.handlers.get("office.incidents.dismiss.request");
  expect(await dismiss?.({}, context)).toEqual({ dismissed: 1 });
  expect(await dismiss?.({ ids: ["jira:OPS-7"] }, context)).toEqual({ dismissed: 0 });
  expect(incidentsStore.kept.open).toEqual([]);
  await stop();
});

test("a saved Jira connection turns the check on, and its token never reaches a client", async () => {
  const jira = await jiraStandIn();
  const { recorded, trackerStore, context, logs, stop } = setup(async () => JIRA_ON);
  const incidentsCalls = () => recorded.schedules.filter((call) => call.includes(" incidents"));
  await settle();
  // No variable and nothing saved: the project alone does not start the check.
  expect(incidentsCalls()).toEqual(["remove incidents"]);
  const events: { type: string; state?: { incidents?: unknown } }[] = [];
  const leaving = new AbortController();
  const done = recorded.handlers.get("office.state")?.({}, {
    ...context,
    signal: leaving.signal,
    push: async (event: { type: string }) => void events.push(event),
  } as never);
  await settle();

  const save = recorded.handlers.get("office.trackers.save.request");
  const typed = { baseUrl: `${jira.base}/`, email: "office@example.test", token: "typed-token" };
  expect(await save?.({ action: "save-jira", ...typed, token: "" }, context)).toEqual({
    ok: false,
    problem: "Enter the Jira API token",
  });
  expect(await save?.({ action: "save-jira", ...typed }, context)).toEqual({ ok: true });
  await settle();
  expect(trackerStore.kept).toEqual({
    version: 1,
    jira: { baseUrl: jira.base, email: "office@example.test", token: "typed-token" },
  });
  expect(incidentsCalls().at(-1)).toBe("upsert incidents every 300000");
  expect(events.at(-1)?.state?.incidents).toMatchObject({
    jiraReady: true,
    connections: {
      jira: { source: "saved", baseUrl: jira.base, email: "office@example.test" },
      sentry: { source: "none" },
    },
  });
  expect(JSON.stringify(events)).not.toContain("typed-token");
  expect(logs.join("\n")).not.toContain("typed-token");

  // Cleared: no sign-in is left, so the check stops.
  expect(await save?.({ action: "clear", tracker: "jira" }, context)).toEqual({ ok: true });
  await settle();
  expect(trackerStore.kept).toEqual({ version: 1 });
  expect(incidentsCalls().at(-1)).toBe("remove incidents");
  expect(events.at(-1)?.state?.incidents).toMatchObject({ jiraReady: false });
  leaving.abort();
  await done;
  await stop();
});

test("a connection test asks the tracker once and saves nothing", async () => {
  const jira = await jiraStandIn();
  const { recorded, trackerStore, context, stop } = setup(async () => JIRA_ON, {
    savedTrackers: {
      version: 1,
      jira: { baseUrl: jira.base, email: "office@example.test", token: "kept-token" },
    },
  });
  await settle();
  const probe = recorded.handlers.get("office.trackers.test.request");
  const typed = { tracker: "jira", baseUrl: jira.base, email: "office@example.test" };
  // No token typed: the saved one is tried.
  expect(await probe?.({ ...typed, token: "" }, context)).toEqual({ ok: true });
  expect(
    await probe?.({ ...typed, baseUrl: "http://jira.example.test", token: "t" }, context),
  ).toEqual({
    ok: false,
    problem: "The Jira address must be an https address (plain http only on this machine)",
  });
  // The settings name no Sentry organisation to ask about.
  expect(await probe?.({ tracker: "sentry", token: "t" }, context)).toEqual({
    ok: false,
    problem: "Set the Sentry organisation first",
  });
  expect(trackerStore.kept.jira?.token).toBe("kept-token");
  await stop();
});

test("an open office gets the incidents state with which trackers' variables are set, and a schedule that fails after a save", async () => {
  const { recorded, context, stop } = setup(async () => JIRA_ON, {
    env: jiraVariables("https://jira.example.test"),
  });
  const incidentsCalls = () => recorded.schedules.filter((call) => call.includes(" incidents"));
  const follow = (state: SettingsState) =>
    Promise.all([...recorded.listeners].map((listener) => listener(state)));
  await settle();
  const events: { type: string; state?: { incidents?: unknown } }[] = [];
  const leaving = new AbortController();
  const done = recorded.handlers.get("office.state")?.({}, {
    ...context,
    signal: leaving.signal,
    push: async (event: { type: string }) => void events.push(event),
  } as never);
  await settle();
  expect(events.at(-1)?.state?.incidents).toEqual({
    open: [],
    problems: {},
    jiraReady: true,
    sentryReady: false,
    connections: {
      jira: { source: "env", baseUrl: "https://jira.example.test", email: "office@example.test" },
      sentry: { source: "none" },
    },
    scheduleError: null,
  });
  expect(incidentsCalls()).toEqual(["upsert incidents every 300000"]);

  recorded.scheduleFailure = new Error("Plugin schedules are unavailable");
  await follow({ ...JIRA_ON, revision: "again" });
  await settle();
  expect(events.at(-1)?.state?.incidents).toMatchObject({
    scheduleError: "Plugin schedules are unavailable",
  });

  // No project left: the schedule goes, and the error with it.
  recorded.scheduleFailure = null;
  await follow(ON);
  await settle();
  expect(events.at(-1)?.state?.incidents).toMatchObject({ scheduleError: null });
  expect(incidentsCalls()).toEqual([
    "upsert incidents every 300000",
    "upsert incidents every 300000",
    "remove incidents",
  ]);

  leaving.abort();
  await done;
  await stop();
});

test("a tracker's problem goes once no tracker is on", async () => {
  const jira = await jiraStandIn();
  jira.refusing = true;
  // What the daemon reads back is what was saved last.
  let saved = JIRA_ON;
  const { recorded, context, open, clock, stop } = setup(async () => saved, {
    env: jiraVariables(jira.base),
  });
  await settle();
  const events: { type: string; state?: { incidents?: unknown } }[] = [];
  const leaving = new AbortController();
  const done = recorded.handlers.get("office.state")?.({}, {
    ...context,
    signal: leaving.signal,
    push: async (event: { type: string }) => void events.push(event),
  } as never);
  await settle();
  await open();
  await recorded.scheduleRuns.get("incidents")?.(clock.now());
  await settle();
  expect(events.at(-1)?.state?.incidents).toMatchObject({
    problems: { jira: "Jira refused the token: check ATLASSIAN_API_TOKEN" },
  });

  // The last project removed: no run comes again to clear the problem.
  saved = ON;
  await Promise.all([...recorded.listeners].map((listener) => listener(saved)));
  await settle();
  expect(events.at(-1)?.state?.incidents).toMatchObject({
    open: [],
    problems: {},
    jiraReady: true,
    sentryReady: false,
    scheduleError: null,
  });

  leaving.abort();
  await done;
  await stop();
});

test("weather is read only for an open office, reaches its snapshot and stops when it closes", async () => {
  const url = "http://127.0.0.1:9/weather.json?key=SECRET";
  const fetchFn = vi.fn(async () =>
    Response.json({ current: { weather_code: 63, temperature_2m: 14.2, cloud_cover: 90 } }),
  );
  const values = { ...ON.values, weatherMode: "service" as const, weatherUrl: url };
  const { recorded, clock, context, stop } = setup(async () => ({ ...ON, values }), { fetchFn });
  await settle();
  expect(fetchFn).not.toHaveBeenCalled();
  const office = openOffice(recorded, context);
  await settle();
  expect(fetchFn).toHaveBeenCalledExactlyOnceWith(
    url,
    expect.objectContaining({ redirect: "manual" }),
  );
  expect(office.events.at(-1)?.state).toMatchObject({
    weather: {
      scene: { kind: "reading", code: 63, temp: 14.2, cloud: 0.9 },
      problem: null,
      readAt: clock.now(),
    },
  });
  await office.leave();
  clock.advance(3 * 3600_000);
  await settle();
  expect(fetchFn).toHaveBeenCalledTimes(1);
  await stop();
});

test("a page hears the staff scenes' data as it subscribes: the lift is serviced from the start", async () => {
  const { recorded, context, stop } = setup(async () => ON);
  await settle();
  const events: unknown[] = [];
  const leaving = new AbortController();
  const done = recorded.handlers.get("office.life")?.({}, {
    ...context,
    signal: leaving.signal,
    push: async (event: unknown) => void events.push(event),
  } as never);
  for (let round = 0; round < 50 && events.length === 0; round += 1) await settle();

  // "the scene" is the fake world's script: its build is a hash of it, and the first start ever
  // is not a new build.
  expect(events).toEqual([
    {
      type: "life",
      born: {},
      dirty: {},
      // No file to keep the totals in: the shelf starts with the server, the plaque earned.
      trophies: {
        since: expect.any(Number),
        totals: { prompts: 0, edit: 0, read: 0, cmd: 0, web: 0, deploy: 0, sessions: 0, days: 0 },
        earned: { open: expect.any(Number) },
      },
      tenure: { days: 30, choices: [30], projects: [] },
      lift: { left: 180_000, total: 180_000, newBuild: false, sticker: null },
    },
  ]);
  leaving.abort();
  await done;
  await stop();
});

test("a tenure write the ledger does not hold is refused", async () => {
  const { recorded, context, stop } = setup(async () => ON);
  const write = recorded.handlers.get("office.tenure.request");
  expect(await write?.({ op: "official", name: "api" }, context as never)).toEqual({ ok: false });
  await stop();
});

test("a host without a duty list posts the pantry chores at 08:00; a save and the 3D office's report change the board", async () => {
  const { recorded, context, stop } = setup(async () => ON, { duties: null });
  await settle();
  expect(recorded.schedules).toContain("upsert duty-board 0 8 * * * Asia/Riyadh");
  const office = openOffice(recorded, context);
  await settle();
  const snapshot = () =>
    office.events.findLast((event) => event.type === "snapshot")?.state as
      | {
          duties?: { duties: { name: string }[]; day: string | null };
          boards: Record<string, { id: string; state?: string; claimedBy?: string }[]>;
        }
      | undefined;
  expect(snapshot()?.duties?.day).toBe("2026-11-11");
  expect(snapshot()?.duties?.duties.map((duty) => duty.name)).toEqual([
    "Wash the cups",
    "Take out the bin",
    "Water the plants",
    "Wipe the tables",
  ]);
  expect(snapshot()?.boards.duty?.map((post) => post.id)).toEqual(["p1", "p2", "p3", "p4"]);
  const save = recorded.handlers.get("office.duties.save.request");
  expect(await save?.({ duties: [{ name: "", instructions: "", days: [] }] }, context)).toEqual({
    ok: false,
    error: "Unable to save: duty 1 has no name",
  });
  expect(
    await save?.({ duties: [{ id: "cups", name: "Mugs", instructions: "", days: [3] }] }, context),
  ).toEqual({ ok: true });
  await settle();
  expect(snapshot()?.duties?.duties.map((duty) => duty.name)).toEqual(["Mugs"]);
  const acted = recorded.handlers.get("office.duty.acted.request");
  expect(await acted?.({ id: "p1", agentId: "agent-1" }, context)).toMatchObject({
    ok: true,
    post: { id: "p1", state: "done", claimedBy: "agent-1" },
  });
  await settle();
  const board = office.events.findLast((event) => event.type === "board") as unknown as {
    board: string;
    posts: { id: string; state?: string }[];
  };
  expect(board.board).toBe("duty");
  expect(board.posts.map((post) => [post.id, post.state])).toEqual([["p1", "done"]]);
  await office.leave();
  await stop();
});

test("the duty board's 08:00 run takes the instant it was due, so a run a millisecond early posts the day", async () => {
  const { recorded, context, stop } = setup(async () => ON, {
    duties: null,
    // 07:59:59.999 in Riyadh.
    start: Date.parse("2026-11-11T04:59:59.999Z"),
  });
  await settle();
  await recorded.scheduleRuns.get("duty-board")?.(Date.parse("2026-11-11T05:00:00.000Z"));
  const office = openOffice(recorded, context);
  await settle();
  const snapshot = office.events.findLast((event) => event.type === "snapshot")?.state as
    | { duties?: { day: string | null }; boards: Record<string, { id: string }[]> }
    | undefined;
  expect(snapshot?.duties?.day).toBe("2026-11-11");
  expect(snapshot?.boards.duty?.map((post) => post.id)).toEqual(["p1", "p2", "p3", "p4"]);
  await office.leave();
  await stop();
});

test("a notes time zone the host does not know leaves the duty board on the host's zone", async () => {
  const unknownZone: SettingsState = {
    ...ON,
    values: { ...ON.values, notesTimeZone: "Mars/Olympus_Mons" },
  };
  const { recorded, context, logs, stop } = setup(async () => unknownZone, { duties: null });
  await settle();
  expect(recorded.schedules).toContain("upsert duty-board 0 8 * * * Asia/Riyadh");
  expect(logs.filter((line) => line.includes("duty board"))).toEqual([]);
  const office = openOffice(recorded, context);
  await settle();
  const snapshot = office.events.findLast((event) => event.type === "snapshot")?.state as
    | { duties?: { day: string | null }; boards: Record<string, { id: string }[]> }
    | undefined;
  expect(snapshot?.duties?.day).toBe("2026-11-11");
  expect(snapshot?.boards.duty?.map((post) => post.id)).toEqual(["p1", "p2", "p3", "p4"]);
  await office.leave();
  await stop();
});

test("the hand-over call reaches the office, which refuses a task nobody holds", async () => {
  const { recorded, context, stop } = setup(async () => ON);
  const post = recorded.handlers.get("office.post.request");
  await post?.({ board: "lobby", kind: "task", text: "Fix it" }, context);
  const handOver = recorded.handlers.get("office.task.hand_over.request");
  expect(await handOver?.({ id: "p1" }, context)).toEqual({
    ok: false,
    error: "Unable to hand over p1: nobody holds it",
  });
  await stop();
});

test("the plans' limits come from the host's usage, and a host without it says so", async () => {
  const { recorded, context, stop } = setup(async () => ON);
  const usage = recorded.handlers.get("office.plan.usage.request");
  // (this fake host has no provider usage, as a Paseo older than it)
  expect(await usage?.({}, context)).toMatchObject({ ok: false });
  const providers = context.paseo.providers as unknown as Record<string, unknown>;
  providers.listUsage = async () => ({
    providers: [
      {
        providerId: "claude",
        displayName: "Claude",
        status: "available",
        planLabel: "Max",
        windows: [{ id: "5h", label: "5 hours", usedPct: 91, resetsAt: null }],
      },
      { providerId: "codex", displayName: "Codex", status: "unavailable" },
    ],
  });
  expect(await usage?.({}, context)).toEqual({
    ok: true,
    providers: [
      {
        provider: "claude",
        name: "Claude",
        plan: "Max",
        windows: [{ id: "5h", label: "5 hours", usedPct: 91, resetsAt: null }],
      },
    ],
  });
  await stop();
});

function usageOf(usedPct: number) {
  return {
    providers: [
      {
        providerId: "claude",
        displayName: "Claude",
        status: "available",
        windows: [{ id: "5h", label: "5 hours", usedPct, resetsAt: null }],
      },
    ],
  };
}

test("with Keep watching on, a plan limit reaching a threshold is posted once, with no office open", async () => {
  const fetchFn = vi.fn(async () => new Response("ok"));
  const values = {
    ...ON.values,
    keepWatching: true,
    notifyUrl: "https://hooks.test/in/KEY",
    notifyLevel: "warning" as const,
  };
  const { recorded, clock, context, stop } = setup(async () => ({ ...ON, values }), { fetchFn });
  let used = 85;
  const providers = context.paseo.providers as unknown as Record<string, unknown>;
  providers.listUsage = async () => usageOf(used);
  // The first call that brings the Paseo API starts the watching.
  await recorded.handlers.get("office.plan.usage.request")?.({}, context);
  await settle();
  const bodies = () =>
    fetchFn.mock.calls.map((call) =>
      JSON.parse((call as unknown as [string, RequestInit])[1].body as string),
    );
  expect(bodies()).toMatchObject([
    { kind: "plan", severity: "warning", title: "Claude is at 85% of its 5 hours limit" },
  ]);
  clock.advance(PLAN_WATCH_MS);
  await settle();
  expect(fetchFn).toHaveBeenCalledTimes(1);
  used = 100;
  clock.advance(PLAN_WATCH_MS);
  await settle();
  expect(bodies().at(-1)).toMatchObject({ kind: "plan", severity: "danger" });
  expect(fetchFn).toHaveBeenCalledTimes(2);
  await stop();
});

/**
 * An agent that asked for a command at `since` and waits for the answer, as the daemon lists it:
 * Paseo flags no attention for a request, and the agent's last change is the request.
 */
function askingAgent(id: string, title: string, since: number): object {
  return {
    ...listedAgent(id, title),
    status: "running",
    pendingPermissions: [{ id: "r1", kind: "tool", name: "Bash" }],
    updatedAt: new Date(since).toISOString(),
    lastUsage: { contextWindowUsedTokens: 120_400, contextWindowMaxTokens: 200_000 },
  };
}

test("a request heard at the permission hook times its row from then, whatever changes the agent later", async () => {
  const { recorded, clock, context, directory, stop } = setup(async () => ON);
  const asked = clock.now();
  await recorded.hooks.get("agent.permission.before")?.(
    {
      agent: hookAgent("a1"),
      request: { id: "r1", provider: "claude", kind: "tool", name: "Bash" },
    },
    context,
  );
  // A new title 40 minutes into the wait is the agent's last change.
  clock.advance(40 * 60_000);
  directory.agents.push(askingAgent("a1", "Acme billing", clock.now()));
  const office = openOffice(recorded, context);
  await settle();
  expect(office.events.at(-1)?.state).toMatchObject({
    agents: [{ id: "a1", permissionSince: new Date(asked).toISOString() }],
  });
  await office.leave();
  await stop();
});

/** The request `r1` of `askingAgent`, as the permission hook hears it. */
const ASKED_R1 = { id: "r1", provider: "claude", kind: "tool", name: "Bash" };

test("the moment a request was heard is stored on its agent, with no office open on this host", async () => {
  const { recorded, clock, context, directory, stop } = setup(async () => ON);
  const asked = clock.now();
  directory.agents.push(askingAgent("a1", "Acme billing", asked));
  await settle();
  expect(directory.agentMetadata).toBeUndefined();
  // An office on another host may be the only one looking at this agent: it reads the time there.
  await recorded.hooks.get("agent.permission.before")?.(
    { agent: hookAgent("a1"), request: ASKED_R1 },
    context,
  );
  await settle();
  expect(directory.agentMetadata).toEqual({ a1: { "office.asked": { r1: asked } } });
  await stop();
});

test("a request nobody answered for a minute is posted to the webhook as a warning, with no office open", async () => {
  const fetchFn = vi.fn(async () => new Response("ok"));
  const values = {
    ...ON.values,
    streamerMode: false,
    notifyUrl: "https://hooks.test/in/KEY",
    notifyLevel: "warning" as const,
  };
  const { recorded, clock, context, directory, stop } = setup(async () => ({ ...ON, values }), {
    fetchFn,
  });
  await settle();
  directory.agents.push({
    ...askingAgent("a1", "Acme billing", clock.now()),
    pendingPermissions: [{ ...ASKED_R1, detail: { type: "shell", command: "npm run deploy" } }],
  });
  await recorded.hooks.get("agent.permission.before")?.(
    { agent: hookAgent("a1"), request: ASKED_R1 },
    context,
  );
  const waiting = () =>
    fetchFn.mock.calls
      .map((call) => JSON.parse((call as unknown as [string, RequestInit])[1].body as string))
      .filter((body) => body.kind === "waiting");
  clock.advance(WAITING_TELL_MS - 1);
  await settle();
  expect(waiting()).toEqual([]);
  clock.advance(1);
  await settle();
  expect(waiting()).toMatchObject([
    {
      severity: "warning",
      title: "Acme billing waits for your answer",
      detail: "Bash: npm run deploy",
      agent: "Acme billing",
      at: clock.now(),
    },
  ]);
  await stop();
  expect(clock.pending()).toBe(0);
});

test("a request that waits is no danger: the default level posts nothing of it", async () => {
  const fetchFn = vi.fn(async () => new Response("ok"));
  const values = { ...ON.values, notifyUrl: "https://hooks.test/in/KEY" };
  const { recorded, clock, context, directory, stop } = setup(async () => ({ ...ON, values }), {
    fetchFn,
  });
  await settle();
  directory.agents.push(askingAgent("a1", "Acme billing", clock.now()));
  await recorded.hooks.get("agent.permission.before")?.(
    { agent: hookAgent("a1"), request: ASKED_R1 },
    context,
  );
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(fetchFn).not.toHaveBeenCalled();
  await stop();
});

const WARN_ON: SettingsState = {
  ...ON,
  values: { ...ON.values, warnBeforeClash: true },
} as SettingsState;
const EDIT_REQUEST = {
  id: "r2",
  provider: "claude",
  kind: "tool",
  name: "Edit",
  detail: { type: "edit", filePath: "/workspace/src/app.ts" },
};

/** Agent a1 has changed the file, as the office's reads of its timeline see it. */
async function a1ChangedTheFile(
  state: SettingsState,
  tool: { name: string; type: string } = { name: "Edit", type: "edit" },
): Promise<ReturnType<typeof setup> & { office: ReturnType<typeof openOffice> }> {
  const made = setup(async () => state);
  const { recorded, context, clock, directory } = made;
  directory.agents.push(
    { ...listedAgent("a1", "Mjd"), status: "running" },
    {
      ...askingAgent("a2", "Sara", made.clock.now()),
      pendingPermissions: [{ id: "r2", kind: "tool", name: "Edit" }],
    },
  );
  await settle();
  const office = openOffice(recorded, context);
  await settle();
  directory.timelines.set("a1", [
    {
      turnId: "t1",
      item: {
        type: "tool_call",
        callId: "c1",
        name: tool.name,
        status: "completed",
        detail: { type: tool.type, filePath: "/workspace/src/app.ts" },
      },
    },
  ]);
  clock.advance(5_000);
  await settle();
  return { ...made, office };
}

const askEdit = (made: ReturnType<typeof setup>, agentId: string) =>
  made.recorded.hooks.get("agent.permission.before")?.(
    { agent: hookAgent(agentId), request: EDIT_REQUEST },
    made.context,
  );

test("a request to edit a file another agent changed is refused once, and never reaches the wait", async () => {
  const made = await a1ChangedTheFile(WARN_ON);
  const { clock, directory, office, stop } = made;
  await askEdit(made, "a2");
  clock.advance(0);
  await settle();
  expect(directory.answers).toEqual([
    {
      agentId: "a2",
      answer: {
        requestId: "r2",
        response: {
          behavior: "deny",
          message: expect.stringMatching(/\(Mjd\).*Asking again goes through\.$/),
        },
      },
    },
  ]);
  // The refused request was never timed as a wait for the owner.
  await settle();
  expect(directory.agentMetadata).toBeUndefined();

  // Asked again, it goes to the owner as any other.
  await askEdit(made, "a2");
  await settle();
  expect(directory.answers).toHaveLength(1);
  expect(directory.agentMetadata).toEqual({ a2: { "office.asked": { r2: clock.now() } } });
  await office.leave();
  await stop();
});

test("a write of a file another agent changed is refused too", async () => {
  const made = await a1ChangedTheFile(WARN_ON, { name: "Write", type: "write" });
  const { clock, directory, office, stop } = made;
  await made.recorded.hooks.get("agent.permission.before")?.(
    {
      agent: hookAgent("a2"),
      request: {
        ...EDIT_REQUEST,
        name: "Write",
        detail: { type: "write", filePath: "/workspace/src/app.ts" },
      },
    },
    made.context,
  );
  clock.advance(0);
  await settle();
  expect(directory.answers).toHaveLength(1);
  await office.leave();
  await stop();
});

test("a command naming a port another session holds is refused once, by the Host reading", async () => {
  const roots = await fakeHost({
    processes: [{ pid: 10, agentId: "a1", rssKb: 500, sockets: [501] }],
    listening: [{ port: 3000, inode: 501 }],
    cgroup: { max: "16000", current: 6000 },
    cpu: [100, 0, 100, 800, 0, 0, 0, 0],
  });
  const made = setup(async () => WARN_ON, { machineRoots: roots });
  const { recorded, context, clock, directory, stop } = made;
  directory.agents.push(
    { ...listedAgent("a1", "Mjd"), status: "running" },
    {
      ...askingAgent("a2", "Sara", clock.now()),
      pendingPermissions: [{ id: "r3", kind: "tool", name: "Bash" }],
    },
  );
  await settle();
  // A reading is taken for whoever listens to the machine.
  const events: unknown[] = [];
  const leaving = new AbortController();
  const done = recorded.handlers.get("office.machine")?.({}, {
    ...context,
    signal: leaving.signal,
    push: async (event: unknown) => void events.push(event),
  } as never);
  // The reading asks the file system, which takes longer than a round of promises.
  for (let round = 0; round < 500 && events.length === 0; round += 1) await settle();
  expect(events).toHaveLength(1);
  const ask = (agentId: string) =>
    recorded.hooks.get("agent.permission.before")?.(
      {
        agent: hookAgent(agentId),
        request: {
          id: "r3",
          provider: "claude",
          kind: "tool",
          name: "Bash",
          detail: { type: "shell", command: "npm run dev -- --port 3000" },
        },
      },
      context,
    );
  // The holder's own request is never warned.
  await ask("a1");
  clock.advance(0);
  await settle();
  expect(directory.answers).toBeUndefined();
  await ask("a2");
  clock.advance(0);
  await settle();
  expect(directory.answers).toEqual([
    {
      agentId: "a2",
      answer: {
        requestId: "r3",
        response: {
          behavior: "deny",
          message: expect.stringMatching(/port 3000 is held by another session's server \(Mjd\)/),
        },
      },
    },
  ]);
  await ask("a2");
  clock.advance(0);
  await settle();
  expect(directory.answers).toHaveLength(1);
  leaving.abort();
  await done;
  await stop();
});

test("with Warn before a clash off, the same request is left to the owner", async () => {
  const made = await a1ChangedTheFile(ON);
  const { clock, directory, office, stop } = made;
  await askEdit(made, "a2");
  clock.advance(0);
  await settle();
  expect(directory.answers).toBeUndefined();
  expect(directory.agentMetadata).toEqual({ a2: { "office.asked": { r2: clock.now() } } });
  await office.leave();
  await stop();
});

/** A stand-in for the host's `hermes` that records its runs and ends each as `answer` says. */
function recordingHermes(answer: HermesRun = { code: 0, stderr: "" }) {
  const runs: { args: string[]; input: string }[] = [];
  const run: RunHermes = async (args, input) => {
    runs.push({ args, input });
    return answer;
  };
  return { runs, run };
}

test("with a Hermes target and no webhook, a request nobody answered for a minute goes to the host's hermes", async () => {
  const hermes = recordingHermes();
  const values = {
    ...ON.values,
    streamerMode: false,
    hermesTarget: "telegram:-1001234567890",
    notifyLevel: "warning" as const,
  };
  const fetchFn = vi.fn(async () => new Response("ok"));
  const { recorded, clock, context, directory, stop } = setup(async () => ({ ...ON, values }), {
    runHermes: hermes.run,
    fetchFn,
  });
  await settle();
  directory.agents.push({
    ...askingAgent("a1", "Acme billing", clock.now()),
    pendingPermissions: [{ ...ASKED_R1, detail: { type: "shell", command: "npm run deploy" } }],
  });
  await recorded.hooks.get("agent.permission.before")?.(
    { agent: hookAgent("a1"), request: ASKED_R1 },
    context,
  );
  clock.advance(WAITING_TELL_MS - 1);
  await settle();
  expect(hermes.runs).toEqual([]);
  clock.advance(1);
  await settle();
  expect(hermes.runs).toEqual([
    {
      args: ["send", "--to", "telegram:-1001234567890", "--file", "-"],
      input: "Office 3D: Acme billing waits for your answer\nBash: npm run deploy",
    },
  ]);
  // No webhook address is set: nothing is posted.
  expect(fetchFn).not.toHaveBeenCalled();
  await stop();
  expect(clock.pending()).toBe(0);
});

test("Hermes follows the level the webhook follows: danger only leaves a warning out", async () => {
  const hermes = recordingHermes();
  const values = { ...ON.values, keepWatching: true, hermesTarget: "telegram" };
  const { recorded, clock, context, stop } = setup(async () => ({ ...ON, values }), {
    runHermes: hermes.run,
  });
  let used = 85;
  const providers = context.paseo.providers as unknown as Record<string, unknown>;
  providers.listUsage = async () => usageOf(used);
  // The first call that brings the Paseo API starts the watching.
  await recorded.handlers.get("office.plan.usage.request")?.({}, context);
  await settle();
  // A limit at 85% is a warning: the default level, danger only, sends none of it.
  expect(hermes.runs).toEqual([]);
  used = 100;
  clock.advance(PLAN_WATCH_MS);
  await settle();
  expect(hermes.runs).toEqual([
    {
      args: ["send", "--to", "telegram", "--file", "-"],
      input: "Office 3D: Claude is out of its 5 hours limit",
    },
  ]);
  await stop();
});

test("with no Hermes target nothing is run, whatever the level", async () => {
  const unused = recordingHermes();
  const values = { ...ON.values, keepWatching: true, notifyLevel: "warning" as const };
  const { recorded, clock, context, directory, stop } = setup(async () => ({ ...ON, values }), {
    runHermes: unused.run,
  });
  const providers = context.paseo.providers as unknown as Record<string, unknown>;
  providers.listUsage = async () => usageOf(100);
  await recorded.handlers.get("office.plan.usage.request")?.({}, context);
  await settle();
  directory.agents.push(askingAgent("a1", "Acme billing", clock.now()));
  await recorded.hooks.get("agent.permission.before")?.(
    { agent: hookAgent("a1"), request: ASKED_R1 },
    context,
  );
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(unused.runs).toEqual([]);
  await stop();
});

test("a test message goes to the Hermes target through its call, and a host without hermes says so", async () => {
  const hermes = recordingHermes();
  const values = { ...ON.values, hermesTarget: "discord:#ops" };
  const first = setup(async () => ({ ...ON, values }), { runHermes: hermes.run });
  await settle();
  const probe = first.recorded.handlers.get("office.hermes.test.request");
  expect(await probe?.({}, first.context)).toEqual({ ok: true });
  expect(hermes.runs).toEqual([
    {
      args: ["send", "--to", "discord:#ops", "--file", "-"],
      input: "Office 3D: Test message\nThe office can reach this chat.",
    },
  ]);
  await first.stop();

  // The stand-in of a host that has no hermes is the default.
  const second = setup(async () => ({ ...ON, values }));
  await settle();
  expect(
    await second.recorded.handlers.get("office.hermes.test.request")?.({}, second.context),
  ).toEqual({ ok: false, problem: "The hermes command is not installed on this host" });
  expect(second.logs).toContain(
    "[office] hermes (test): The hermes command is not installed on this host",
  );
  await second.stop();

  // No target saved: nothing to test, and nothing is run.
  const unused = recordingHermes();
  const third = setup(async () => ON, { runHermes: unused.run });
  await settle();
  expect(
    await third.recorded.handlers.get("office.hermes.test.request")?.({}, third.context),
  ).toEqual({ ok: false, problem: "No Hermes target is set" });
  expect(unused.runs).toEqual([]);
  await third.stop();
});

test("the Hermes test is sent at once: it does not wait behind a message hermes has not finished", async () => {
  const runs: string[] = [];
  let release: (() => void) | undefined;
  const runHermes: RunHermes = (_args, input) => {
    runs.push(input.split("\n")[0]);
    // The first, a waiting session's, is held by a hermes that does not answer.
    if (runs.length > 1) return Promise.resolve({ code: 0, stderr: "" });
    return new Promise((resolve) => {
      release = () => resolve({ code: 0, stderr: "" });
    });
  };
  const values = { ...ON.values, hermesTarget: "telegram", notifyLevel: "warning" as const };
  const { recorded, clock, context, directory, stop } = setup(async () => ({ ...ON, values }), {
    runHermes,
  });
  await settle();
  directory.agents.push({
    ...askingAgent("a1", "Acme billing", clock.now()),
    pendingPermissions: [ASKED_R1],
  });
  await recorded.hooks.get("agent.permission.before")?.(
    { agent: hookAgent("a1"), request: ASKED_R1 },
    context,
  );
  clock.advance(WAITING_TELL_MS);
  await settle();
  expect(runs).toEqual(["Office 3D: Acme billing waits for your answer"]);
  // A Paseo call has 30 seconds: in line behind that one, the test could only time out.
  const probe = recorded.handlers.get("office.hermes.test.request");
  const answer = await Promise.race([probe?.({}, context), settle().then(() => "held")]);
  expect(answer).toEqual({ ok: true });
  expect(runs).toEqual([
    "Office 3D: Acme billing waits for your answer",
    "Office 3D: Test message",
  ]);
  release?.();
  await settle();
  await stop();
});

test("settings that cannot be read send Hermes nothing", async () => {
  const hermes = recordingHermes();
  let state: SettingsState = { ...ON, values: { ...ON.values, hermesTarget: "telegram" } };
  const { recorded, context, stop } = setup(async () => state, { runHermes: hermes.run });
  await settle();
  state = { status: "invalid", revision: "2", error: "hermesTarget: Required" };
  for (const listener of recorded.listeners) await listener(state);
  await settle();
  expect(await recorded.handlers.get("office.hermes.test.request")?.({}, context)).toEqual({
    ok: false,
    problem: "No Hermes target is set",
  });
  expect(hermes.runs).toEqual([]);
  await stop();
});

const SIGNING_SECRET = "s3cret-of-the-route";

/** The headers and body of the last message posted to the webhook. */
function lastPosted(fetchFn: ReturnType<typeof vi.fn>): {
  headers: Record<string, string>;
  body: string;
} {
  const [, init] = fetchFn.mock.calls.at(-1) as unknown as [string, RequestInit];
  return { headers: init.headers as Record<string, string>, body: init.body as string };
}

test("a signing secret saved through its call signs what the webhook is sent, and is never answered", async () => {
  const fetchFn = vi.fn(async () => new Response("ok"));
  const values = { ...ON.values, notifyUrl: "https://hooks.test/in/KEY" };
  const { recorded, context, clock, secretKept, logs, stop } = setup(
    async () => ({ ...ON, values }),
    { fetchFn },
  );
  await settle();
  const office = openOffice(recorded, context);
  await settle();
  const notify = () =>
    (
      office.events.findLast((event) => event.type === "snapshot")?.state as
        | { notify?: unknown }
        | undefined
    )?.notify;
  expect(notify()).toEqual({ signed: false });
  const save = recorded.handlers.get("office.notify.secret.request");
  // Pasted with the space and the line end a copy often carries.
  expect(await save?.({ secret: ` ${SIGNING_SECRET} \n` }, context)).toEqual({ signed: true });
  expect(secretKept.value).toEqual({ version: 1, secret: SIGNING_SECRET });
  await settle();
  expect(notify()).toEqual({ signed: true });
  const probe = recorded.handlers.get("office.notify.test.request");
  expect(await probe?.({}, context)).toEqual({ ok: true });
  const signed = lastPosted(fetchFn);
  expect(signed.headers["x-webhook-timestamp"]).toBe(String(Math.floor(clock.now() / 1000)));
  expect(signed.headers["x-webhook-signature-v2"]).toBe(
    createHmac("sha256", SIGNING_SECRET)
      .update(`${signed.headers["x-webhook-timestamp"]}.${signed.body}`)
      .digest("hex"),
  );
  expect(signed.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  // An empty one removes it: the next message is posted as before.
  expect(await save?.({ secret: "" }, context)).toEqual({ signed: false });
  expect(secretKept.value).toEqual({ version: 1, secret: "" });
  await settle();
  expect(notify()).toEqual({ signed: false });
  await probe?.({}, context);
  expect(lastPosted(fetchFn).headers).toEqual({ "content-type": "application/json" });
  expect(JSON.stringify({ logs, events: office.events })).not.toContain(SIGNING_SECRET);
  await office.leave();
  await stop();
});

test("a signing secret kept from before signs the first message, though it is raised before the file is read", async () => {
  const fetchFn = vi.fn(async () => new Response("ok"));
  const values = { ...ON.values, notifyUrl: "https://hooks.test/in/KEY" };
  let read: (kept: NotifySecretFile) => void = () => undefined;
  const { recorded, context, stop } = setup(async () => ({ ...ON, values }), {
    fetchFn,
    notifySecret: {
      load: () => new Promise<NotifySecretFile>((resolve) => void (read = resolve)),
      save: async () => undefined,
    },
  });
  await settle();
  const sending = recorded.handlers.get("office.notify.test.request")?.({}, context);
  await settle();
  // Unsigned, the receiver would refuse it and the message would be lost: it waits for the file.
  expect(fetchFn).not.toHaveBeenCalled();
  read({ version: 1, secret: SIGNING_SECRET });
  expect(await sending).toEqual({ ok: true });
  const { headers, body } = lastPosted(fetchFn);
  expect(headers["x-webhook-signature-v2"]).toBe(
    createHmac("sha256", SIGNING_SECRET)
      .update(`${headers["x-webhook-timestamp"]}.${body}`)
      .digest("hex"),
  );
  await stop();
});

test("a signing secret whose file cannot be saved is refused, and messages stay as they were", async () => {
  const fetchFn = vi.fn(async () => new Response("ok"));
  const values = { ...ON.values, notifyUrl: "https://hooks.test/in/KEY" };
  const { recorded, context, logs, stop } = setup(async () => ({ ...ON, values }), {
    fetchFn,
    notifySecret: {
      load: async () => null,
      save: async () => {
        throw new Error("EACCES: permission denied");
      },
    },
  });
  await settle();
  await expect(
    recorded.handlers.get("office.notify.secret.request")?.({ secret: SIGNING_SECRET }, context),
  ).rejects.toThrow("EACCES");
  await recorded.handlers.get("office.notify.test.request")?.({}, context);
  expect(lastPosted(fetchFn).headers).toEqual({ "content-type": "application/json" });
  expect(logs.join("\n")).not.toContain(SIGNING_SECRET);
  await stop();
});

test("a request still to be looked at when the plugin stops is dropped", async () => {
  const { recorded, clock, context, stop } = setup(async () => ON);
  await settle();
  const before = clock.pending();
  await recorded.hooks.get("agent.permission.before")?.(
    { agent: hookAgent("a1"), request: ASKED_R1 },
    context,
  );
  expect(clock.pending()).toBe(before + 1);
  await stop();
  expect(clock.pending()).toBe(0);
});

test("a session that waits is posted to the webhook once, five minutes before its cache goes cold", async () => {
  const fetchFn = vi.fn(async () => new Response("ok"));
  const values = {
    ...ON.values,
    notifyUrl: "https://hooks.test/in/KEY",
    notifyLevel: "warning" as const,
  };
  const { recorded, clock, context, directory, stop } = setup(async () => ({ ...ON, values }), {
    fetchFn,
  });
  directory.agents.push(askingAgent("a1", "Acme billing", clock.now()));
  const office = openOffice(recorded, context);
  await settle();
  const cold = () =>
    fetchFn.mock.calls
      .map((call) => JSON.parse((call as unknown as [string, RequestInit])[1].body as string))
      .filter((body) => body.kind === "cold");
  clock.advance(55 * 60_000 - 1);
  await settle();
  expect(cold()).toEqual([]);
  clock.advance(1);
  await settle();
  expect(cold()).toMatchObject([
    {
      severity: "warning",
      title: "Acme billing goes cold in about 5 min",
      agent: "Acme billing",
      at: clock.now(),
    },
  ]);
  expect(cold()[0].detail).toContain("re-reads about 120k tokens");
  clock.advance(10 * 60_000);
  await settle();
  expect(cold()).toHaveLength(1);
  await office.leave();
  await stop();
});

test("a session about to go cold is no danger: the default level posts nothing of it", async () => {
  const fetchFn = vi.fn(async () => new Response("ok"));
  const values = { ...ON.values, notifyUrl: "https://hooks.test/in/KEY" };
  const { recorded, clock, context, directory, stop } = setup(async () => ({ ...ON, values }), {
    fetchFn,
  });
  directory.agents.push(askingAgent("a1", "Acme billing", clock.now()));
  const office = openOffice(recorded, context);
  await settle();
  clock.advance(56 * 60_000);
  await settle();
  expect(fetchFn).not.toHaveBeenCalled();
  await office.leave();
  await stop();
});

test("with the Prompt cache setting off no session is told of as going cold", async () => {
  const fetchFn = vi.fn(async () => new Response("ok"));
  const values = {
    ...ON.values,
    cacheClock: "off" as const,
    notifyUrl: "https://hooks.test/in/KEY",
    notifyLevel: "warning" as const,
  };
  const { recorded, clock, context, directory, stop } = setup(async () => ({ ...ON, values }), {
    fetchFn,
  });
  directory.agents.push(askingAgent("a1", "Acme billing", clock.now()));
  const office = openOffice(recorded, context);
  await settle();
  clock.advance(56 * 60_000);
  await settle();
  expect(fetchFn).not.toHaveBeenCalled();
  await office.leave();
  await stop();
});

test("with Keep watching off, the plan limits are not read with no office open", async () => {
  const fetchFn = vi.fn(async () => new Response("ok"));
  const values = { ...ON.values, notifyUrl: "https://hooks.test/in/KEY" };
  const { recorded, clock, context, stop } = setup(async () => ({ ...ON, values }), { fetchFn });
  let reads = 0;
  const providers = context.paseo.providers as unknown as Record<string, unknown>;
  providers.listUsage = async () => {
    reads += 1;
    return usageOf(100);
  };
  await recorded.handlers.get("office.plan.usage.request")?.({}, context);
  expect(reads).toBe(1);
  clock.advance(PLAN_WATCH_MS * 3);
  await settle();
  expect(reads).toBe(1);
  expect(fetchFn).not.toHaveBeenCalled();
  await stop();
});

/** The gate on with its default numbers, as the daemon reads them from the schema. */
const GATE = { autoStart: true, autoStartUnderPct: 70, autoStartAtOnce: 3, autoStartPerDay: 10 };

test("with Keep watching on and the gate on, the office starts a held lobby task by itself", async () => {
  const values = { ...ON.values, ...GATE, keepWatching: true };
  const { recorded, context, autoStartKept, stop } = setup(async () => ({ ...ON, values }));
  const providers = context.paseo.providers as unknown as Record<string, unknown>;
  providers.listUsage = async () => usageOf(10);
  const post = recorded.handlers.get("office.post.request");
  const posted = (await post?.(
    { board: "lobby", kind: "task", text: "Held", backlog: true },
    context,
  )) as { ok: true; post: { id: string } };
  // The post brought the Paseo API: the plan watch reads, and the gate looks again.
  await settle();
  const office = openOffice(recorded, context);
  await settle();
  const shown = boardShown(office.events, "lobby").find((item) => item.id === posted.post.id);
  expect(shown).toBeDefined();
  expect(shown?.backlog).toBeUndefined();
  expect(autoStartKept.value).toEqual({ version: 1, day: "2026-11-11", count: 1 });
  const snapshot = office.events.findLast((event) => event.type === "snapshot")?.state as
    | { autoStart?: unknown }
    | undefined;
  expect(snapshot?.autoStart).toEqual({ on: true, reason: "empty", startedToday: 1, perDay: 10 });
  await office.leave();
  await stop();
});

test("with Keep watching off the gate has no reading and starts nothing", async () => {
  const values = { ...ON.values, ...GATE };
  const { recorded, context, autoStartKept, stop } = setup(async () => ({ ...ON, values }));
  const providers = context.paseo.providers as unknown as Record<string, unknown>;
  providers.listUsage = async () => usageOf(10);
  const post = recorded.handlers.get("office.post.request");
  await post?.({ board: "lobby", kind: "task", text: "Held", backlog: true }, context);
  // The pill's own read is not the gate's reading.
  await recorded.handlers.get("office.plan.usage.request")?.({}, context);
  await settle();
  const office = openOffice(recorded, context);
  await settle();
  expect(boardShown(office.events, "lobby")[0]?.backlog).toBe(true);
  expect(autoStartKept.value).toBeNull();
  const snapshot = office.events.findLast((event) => event.type === "snapshot")?.state as
    | { autoStart?: unknown }
    | undefined;
  expect(snapshot?.autoStart).toEqual({
    on: true,
    reason: "no-reading",
    startedToday: 0,
    perDay: 10,
  });
  await office.leave();
  await stop();
});

test("with Agent tools off nobody could take the work, and the gate says so", async () => {
  const values = { ...ON.values, ...GATE, agentTools: false, keepWatching: true };
  const { recorded, context, autoStartKept, stop } = setup(async () => ({ ...ON, values }));
  const providers = context.paseo.providers as unknown as Record<string, unknown>;
  providers.listUsage = async () => usageOf(10);
  const post = recorded.handlers.get("office.post.request");
  await post?.({ board: "lobby", kind: "task", text: "Held", backlog: true }, context);
  await settle();
  const office = openOffice(recorded, context);
  await settle();
  expect(boardShown(office.events, "lobby")[0]?.backlog).toBe(true);
  expect(autoStartKept.value).toBeNull();
  const snapshot = office.events.findLast((event) => event.type === "snapshot")?.state as
    | { autoStart?: unknown }
    | undefined;
  expect(snapshot?.autoStart).toEqual({
    on: true,
    reason: "no-pickup",
    startedToday: 0,
    perDay: 10,
  });
  await office.leave();
  await stop();
});

test("with a JQL and a Jira sign-in the intake's timer is kept, and run now posts the ticket as a held lobby task", async () => {
  const fetchFn = vi.fn(async (url: string | URL | Request) => {
    const asked = new URL(String(url));
    if (asked.pathname !== "/rest/api/3/search/jql") throw new Error("Unexpected request");
    return new Response(
      JSON.stringify({
        issues: [{ key: "OPS-7", fields: { summary: "Checkout fails", description: "It fails." } }],
      }),
      { status: 200 },
    );
  });
  const values = { ...ON.values, agentTools: false, jiraIntakeJql: "project = OPS" };
  const { recorded, context, intakeKept, logs, stop } = setup(async () => ({ ...ON, values }), {
    env: jiraVariables("https://acme.atlassian.example"),
    fetchFn,
  });
  await settle();
  expect(recorded.schedules).toContain("upsert intake every 600000");
  const run = recorded.handlers.get("office.intake.run.request");
  const state = await run?.({}, context);
  expect(state).toEqual({
    jira: {
      configured: true,
      problem: null,
      lastRun: "2026-11-11T09:00:00.000Z",
      imported: 1,
    },
    github: { configured: false, problem: null, lastRun: null, imported: 0 },
    waiting: false,
  });
  expect(new URL(String(fetchFn.mock.calls[0]?.[0])).searchParams.get("jql")).toBe("project = OPS");
  expect(intakeKept.value).toEqual({
    version: 1,
    seen: { "jira:acme.atlassian.example:OPS-7": "2026-11-11T09:00:00.000Z" },
  });
  const office = openOffice(recorded, context);
  await settle();
  expect(boardShown(office.events, "lobby")).toEqual([
    expect.objectContaining({
      text: "OPS-7 Checkout fails\nhttps://acme.atlassian.example/browse/OPS-7\n\nIt fails.",
      backlog: true,
      source: { kind: "jira", key: "OPS-7", url: "https://acme.atlassian.example/browse/OPS-7" },
    }),
  ]);
  const snapshot = office.events.findLast((event) => event.type === "snapshot")?.state as
    | { intake?: unknown }
    | undefined;
  expect(snapshot?.intake).toEqual(state);
  // The scheduled run is the same run.
  await recorded.scheduleRuns.get("intake")?.(Date.now());
  expect(fetchFn).toHaveBeenCalledTimes(2);
  expect(logs.join("\n")).not.toContain("project = OPS");
  expect(logs.join("\n")).not.toContain("placeholder-jira-token");
  await office.leave();
  await stop();
});

test("with no JQL the intake has no timer and reads nothing", async () => {
  const fetchFn = vi.fn(async () => new Response("{}"));
  const { recorded, context, stop } = setup(async () => ON, {
    env: jiraVariables("https://acme.atlassian.example"),
    fetchFn,
  });
  await settle();
  expect(recorded.schedules).toContain("remove intake");
  expect(recorded.schedules).not.toContain("upsert intake every 600000");
  const state = await recorded.handlers.get("office.intake.run.request")?.({}, context);
  expect(state).toMatchObject({ jira: { configured: false, imported: 0 } });
  expect(fetchFn).not.toHaveBeenCalled();
  await stop();
});

test("with a repository the GitHub intake's timer is kept, and run now reads with gh and posts the issue as a held lobby task", async () => {
  const calls: string[][] = [];
  const runGh: RunGh = async (args) => {
    calls.push(args);
    return {
      code: 0,
      stdout: JSON.stringify([
        {
          number: 7,
          title: "Checkout fails",
          body: "It fails.",
          url: "https://github.com/acme/web/issues/7",
        },
      ]),
      stderr: "",
    };
  };
  const values = {
    ...ON.values,
    agentTools: false,
    githubIntakeRepos: ["acme/web"],
    githubIntakeSearch: "label:agent is:open",
  };
  const { recorded, context, intakeKept, stop } = setup(async () => ({ ...ON, values }), { runGh });
  await settle();
  expect(recorded.schedules).toContain("upsert intake every 600000");
  const state = await recorded.handlers.get("office.intake.run.request")?.({}, context);
  expect(state).toMatchObject({
    jira: { configured: false },
    github: { configured: true, problem: null, imported: 1 },
  });
  expect(calls).toEqual([
    [
      "issue",
      "list",
      "--repo",
      "acme/web",
      "--search",
      "label:agent is:open",
      "--limit",
      "20",
      "--json",
      "number,title,body,url",
    ],
  ]);
  expect(intakeKept.value).toEqual({
    version: 1,
    seen: { "github:acme/web#7": "2026-11-11T09:00:00.000Z" },
  });
  await stop();
});

const TELEGRAM_TOKEN = "123456789:AAH-secret_token_value_0123456789abcd";

test("the Telegram token is saved through its call and never answered, and the office's state says where it comes from", async () => {
  const { recorded, context, telegramStore, logs, stop } = setup(async () => ON);
  await settle();
  const save = recorded.handlers.get("office.telegram.save.request");
  const state = await save?.({ token: ` ${TELEGRAM_TOKEN} ` }, context);
  expect(state).toEqual({ on: false, source: "saved", problem: null, dropped: 0 });
  expect(telegramStore.token).toEqual({ token: TELEGRAM_TOKEN, unreadable: false });
  const office = openOffice(recorded, context);
  await settle();
  const snapshot = office.events.findLast((event) => event.type === "snapshot")?.state as
    | { telegram?: unknown }
    | undefined;
  expect(snapshot?.telegram).toEqual(state);
  // With no chat set, the test says so before it calls Telegram.
  const probe = recorded.handlers.get("office.telegram.test.request");
  expect(await probe?.({}, context)).toEqual({ ok: false, problem: "Set the chat id first" });
  await expect(save?.({ token: "not a token" }, context)).rejects.toThrow(
    "That is not a bot token",
  );
  expect(JSON.stringify({ logs, events: office.events })).not.toContain(TELEGRAM_TOKEN);
  await office.leave();
  await stop();
});

test("a /task from a listed user in the chat lands in the lobby's backlog, and stop ends the poll", async () => {
  const sent: string[] = [];
  let polls = 0;
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const method = String(url).split("/").at(-1);
    if (method === "sendMessage") {
      sent.push(String((JSON.parse(String(init?.body)) as { text: string }).text));
      return new Response(JSON.stringify({ ok: true, result: { message_id: 70 } }));
    }
    if (method !== "getUpdates") throw new Error("Unexpected request");
    polls += 1;
    if (polls === 1) {
      const message = {
        message_id: 3,
        from: { id: 501, is_bot: false },
        chat: { id: -1001, type: "supergroup" },
        text: "/task Fix the ledger",
      };
      return new Response(JSON.stringify({ ok: true, result: [{ update_id: 5, message }] }));
    }
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError")));
    });
  });
  const values = { ...ON.values, telegramChat: "-1001", telegramUsers: ["501"] };
  const telegramStore = memoryTelegramStore(
    { token: TELEGRAM_TOKEN, unreadable: false },
    { version: 1, bot: "123456789", offset: 5, sent: [], taskTimes: [] },
  );
  const { recorded, context, stop } = setup(async () => ({ ...ON, values }), {
    fetchFn,
    telegramStore,
  });
  for (let round = 0; round < 20 && sent.length === 0; round += 1) await settle();
  expect(sent).toEqual(["Posted p1 to the backlog."]);
  expect(telegramStore.state?.offset).toBe(6);
  const office = openOffice(recorded, context);
  await settle();
  expect(boardShown(office.events, "lobby")).toEqual([
    expect.objectContaining({ id: "p1", text: "Fix the ledger", author: "user", backlog: true }),
  ]);
  await office.leave();
  await stop();
  expect(polls).toBe(2);
});

/** The office's first snapshot, as a client that opens it gets it. */
async function firstSnapshot(
  recorded: Recorded,
  context: unknown,
): Promise<{ canStop?: boolean } | undefined> {
  const events: { type: string; state?: { canStop?: boolean } }[] = [];
  const leaving = new AbortController();
  const done = recorded.handlers.get("office.state")?.({}, {
    ...(context as object),
    signal: leaving.signal,
    push: async (event: { type: string }) => void events.push(event),
  } as never);
  await settle();
  leaving.abort();
  await done;
  return events.find((event) => event.type === "snapshot")?.state;
}

test("on a host whose SDK cannot cancel, Stop runs the host's paseo agent stop", async () => {
  const runs: (readonly string[])[] = [];
  const { recorded, context, stop } = setup(async () => notesSettings("", "Asia/Riyadh"), {
    stopCli: {
      cli: { file: "/usr/bin/node", args: ["/opt/paseo/cli/bin/paseo"] },
      home: "/home/owner/.paseo",
      run: async (file, args) => {
        runs.push([file, ...args]);
        return { code: 0, stdout: "", stderr: "" };
      },
    },
  });
  await settle();
  expect((await firstSnapshot(recorded, context))?.canStop).toBe(true);
  const ask = recorded.handlers.get("office.agent.stop.request");
  expect(await ask?.({ agentId: "a1" }, context)).toEqual({ ok: true });
  expect(runs).toEqual([
    [
      "/usr/bin/node",
      "/opt/paseo/cli/bin/paseo",
      "agent",
      "stop",
      "a1",
      "--home",
      "/home/owner/.paseo",
    ],
  ]);
  await stop();
});

test("a branch of an agent with no workspace is refused through the entry", async () => {
  const { recorded, context, stop } = setup(async () => notesSettings("", "Asia/Riyadh"));
  await settle();
  const ask = recorded.handlers.get("office.branch.request");
  expect(await ask?.({ agentId: "a1", task: "Write the docs" }, context)).toEqual({
    ok: false,
    problem: "A lobby agent has no workspace to branch in.",
  });
  await stop();
});

test("a Stop the host's command refuses comes back with the command's own words", async () => {
  const { recorded, context, stop } = setup(async () => notesSettings("", "Asia/Riyadh"), {
    stopCli: {
      cli: { file: "/usr/bin/paseo", args: [] },
      home: "/home/owner/.paseo",
      run: async () => ({ code: 1, stdout: "", stderr: "Error: Agent not found: a1\n" }),
    },
  });
  await settle();
  const ask = recorded.handlers.get("office.agent.stop.request");
  expect(await ask?.({ agentId: "a1" }, context)).toEqual({
    ok: false,
    problem: "Error: Agent not found: a1",
  });
  await stop();
});

test("a host with no paseo command and no cancel offers no Stop, and a request says why", async () => {
  const { recorded, context, stop } = setup(async () => notesSettings("", "Asia/Riyadh"));
  await settle();
  expect((await firstSnapshot(recorded, context))?.canStop).toBeUndefined();
  const ask = recorded.handlers.get("office.agent.stop.request");
  expect(await ask?.({ agentId: "a1" }, context)).toEqual({
    ok: false,
    problem: "This host cannot stop a turn",
  });
  await stop();
});

const NOTES_ON: SettingsState =
  ON.status === "ready"
    ? { ...ON, revision: "notes", values: { ...ON.values, pinnedNotes: "Never push to main." } }
    : ON;

const sessionNotes = (made: ReturnType<typeof setup>, input: object) =>
  made.recorded.handlers.get("office.session.notes")?.(input, made.context);

test("a session's notes are added, edited and deleted on a working agent, and listed with the host's", async () => {
  const made = setup(async () => NOTES_ON);
  const { directory, statuses, stop } = made;
  directory.agents.push(listedAgent("a1", "Mjd"));
  statuses.set("a1", "running");
  await settle();
  expect(await sessionNotes(made, { op: "list", agentId: "a1" })).toEqual({
    ok: true,
    notes: [],
    host: "Never push to main.",
    can: true,
  });
  // A list only reads.
  expect(directory.agentMetadata).toBeUndefined();
  const added = (await sessionNotes(made, { op: "add", agentId: "a1", text: " Run tests " })) as {
    notes: { id: string; text: string }[];
  };
  expect(added.notes).toEqual([{ id: expect.any(String), text: "Run tests" }]);
  const id = added.notes[0]!.id;
  expect(directory.agentMetadata?.a1?.["office.notes"]).toEqual({
    v: 1,
    notes: [{ id, text: "Run tests" }],
  });
  expect(await sessionNotes(made, { op: "edit", agentId: "a1", id, text: "Run lint" })).toEqual({
    ok: true,
    notes: [{ id, text: "Run lint" }],
    host: "Never push to main.",
    can: true,
  });
  expect(await sessionNotes(made, { op: "add", agentId: "a1", text: "  " })).toEqual({
    ok: false,
    problem: "Write the note first",
  });
  expect(await sessionNotes(made, { op: "delete", agentId: "a1", id: "nope" })).toEqual({
    ok: false,
    problem: "That note is gone",
  });
  await sessionNotes(made, { op: "delete", agentId: "a1", id });
  // The last note gone takes the key with it.
  expect(directory.agentMetadata?.a1?.["office.notes"]).toBeNull();
  statuses.set("a2", "running");
  expect(await sessionNotes(made, { op: "list", agentId: "a2" })).toMatchObject({ ok: true });
  await stop();
});

test("the host's notes are shown trimmed", async () => {
  const made = setup(async () =>
    NOTES_ON.status === "ready"
      ? { ...NOTES_ON, values: { ...NOTES_ON.values, pinnedNotes: "  Never push.\n " } }
      : NOTES_ON,
  );
  made.directory.agents.push(listedAgent("a1", "Mjd"));
  await settle();
  expect(await sessionNotes(made, { op: "list", agentId: "a1" })).toMatchObject({
    host: "Never push.",
  });
  await made.stop();
});

test("a note added to a resting agent is held, listed and said, and written once the agent works", async () => {
  const file: { value: HeldNotesFile | null } = { value: null };
  const made = setup(async () => NOTES_ON, {
    heldNotesFile: {
      load: async () => file.value,
      save: async (next) => void (file.value = next),
    },
  });
  const { directory, statuses, sent, context, recorded, stop } = made;
  directory.agents.push({ ...listedAgent("a1", "Mjd"), status: "running" });
  await settle();
  const added = (await sessionNotes(made, { op: "add", agentId: "a1", text: "Run tests" })) as {
    ok: true;
    notes: { id: string; text: string }[];
  };
  const id = added.notes[0]!.id;
  // Nothing is written to an agent at rest, and the host's file has the note.
  expect(directory.agentMetadata).toBeUndefined();
  expect(file.value).toEqual({ version: 1, notes: { a1: [{ id, text: "Run tests" }] } });
  expect(await sessionNotes(made, { op: "list", agentId: "a1" })).toMatchObject({
    notes: [{ id, text: "Run tests" }],
    can: true,
  });
  // A compaction's reminder says it though it is not on the agent yet.
  statuses.set("a1", "running");
  const office = openOffice(recorded, context);
  await settle();
  directory.timelines.set("a1", [
    { turnId: "t1", seqEnd: 1, item: { type: "compaction", status: "completed" } },
  ]);
  made.clock.advance(5_000);
  await settle();
  expect(sent.map((item) => item.text).join("\n")).toContain("- Run tests");
  await office.leave();
  // When it works, it is written once and let go of.
  statuses.set("a1", "idle");
  await recorded.hooks.get("agent.turn.before")?.({ agent: hookAgent("a1") }, context);
  await settle();
  expect(directory.agentMetadata?.a1?.["office.notes"]).toEqual({
    v: 1,
    notes: [{ id, text: "Run tests" }],
  });
  expect(file.value).toEqual({ version: 1, notes: {} });
  await stop();
});

test("say steers a running agent and marks the note said", async () => {
  const made = setup(async () => NOTES_ON, { start: Date.parse("2026-11-11T09:00:00.000Z") });
  const { directory, statuses, sent, stop } = made;
  directory.agents.push(listedAgent("a1", "Mjd"));
  directory.agentMetadata = {
    a1: { "office.notes": { v: 1, notes: [{ id: "n1", text: "Run tests" }] } },
  };
  statuses.set("a1", "running");
  await settle();
  const said = await sessionNotes(made, { op: "say", agentId: "a1", id: "n1", confirm: false });
  const at = Date.parse("2026-11-11T09:00:00.000Z");
  expect(said).toEqual({
    ok: true,
    notes: [{ id: "n1", text: "Run tests", said: at }],
    host: "Never push to main.",
    can: true,
  });
  expect(sent).toEqual([
    { agentId: "a1", text: "Run tests", options: { activeTurnBehavior: "steer" } },
  ]);
  expect(directory.agentMetadata?.a1?.["office.notes"]).toEqual({
    v: 1,
    notes: [{ id: "n1", text: "Run tests", said: at }],
  });
  await stop();
});

test("say to a resting agent is refused without confirm and sent with it", async () => {
  const made = setup(async () => NOTES_ON);
  const { directory, sent, stop } = made;
  directory.agents.push(listedAgent("a1", "Mjd"));
  directory.agentMetadata = {
    a1: { "office.notes": { v: 1, notes: [{ id: "n1", text: "Run tests" }] } },
  };
  await settle();
  expect(await sessionNotes(made, { op: "say", agentId: "a1", id: "n1", confirm: false })).toEqual({
    ok: false,
    problem: "Needs a second press",
  });
  expect(sent).toEqual([]);
  expect(
    await sessionNotes(made, { op: "say", agentId: "a1", id: "n1", confirm: true }),
  ).toMatchObject({
    ok: true,
  });
  expect(sent.map((item) => item.text)).toEqual(["Run tests"]);
  expect(await sessionNotes(made, { op: "say", agentId: "a1", id: "zz", confirm: true })).toEqual({
    ok: false,
    problem: "That note is gone",
  });
  await stop();
});

test("a host that refuses the write says so, and the next list says it cannot", async () => {
  const made = setup(async () => NOTES_ON);
  const { directory, statuses, stop } = made;
  directory.agents.push(listedAgent("a1", "Mjd"));
  statuses.set("a1", "running");
  directory.agentMetadataFailure = new Error("needs entityMetadata");
  await settle();
  expect(await sessionNotes(made, { op: "list", agentId: "a1" })).toMatchObject({ can: true });
  expect(await sessionNotes(made, { op: "add", agentId: "a1", text: "x" })).toEqual({
    ok: false,
    problem: "This host keeps no notes on a session",
  });
  expect(await sessionNotes(made, { op: "list", agentId: "a1" })).toEqual({
    ok: true,
    notes: [],
    host: "Never push to main.",
    can: false,
  });
  await stop();
});

test("say does not depend on the host keeping notes: it is said, and the time is not kept", async () => {
  const made = setup(async () => NOTES_ON);
  const { directory, statuses, sent, stop } = made;
  directory.agents.push(listedAgent("a1", "Mjd"));
  directory.agentMetadata = {
    a1: { "office.notes": { v: 1, notes: [{ id: "n1", text: "Run tests" }] } },
  };
  statuses.set("a1", "running");
  directory.agentMetadataFailure = new Error("needs entityMetadata");
  await settle();
  expect(
    await sessionNotes(made, { op: "say", agentId: "a1", id: "n1", confirm: false }),
  ).toMatchObject({ ok: true, notes: [{ id: "n1", text: "Run tests" }] });
  expect(sent.map((item) => item.text)).toEqual(["Run tests"]);
  await stop();
});

/** Agent a1, running, whose compaction is read after a first, empty read of its timeline. */
async function a1Compacts(state: SettingsState, notes: unknown) {
  const made = setup(async () => state);
  const { recorded, context, clock, directory } = made;
  directory.agents.push({ ...listedAgent("a1", "Mjd"), status: "running" });
  if (notes !== undefined) directory.agentMetadata = { a1: { "office.notes": notes } };
  await settle();
  const office = openOffice(recorded, context);
  await settle();
  directory.timelines.set("a1", [
    { turnId: "t1", seqEnd: 1, item: { type: "compaction", status: "completed" } },
  ]);
  clock.advance(5_000);
  await settle();
  return { ...made, office };
}

test("a compaction during a turn says the host's notes and the session's, once", async () => {
  const { sent, office, clock, stop } = await a1Compacts(NOTES_ON, {
    v: 1,
    notes: [{ id: "n1", text: "Run tests" }],
  });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ agentId: "a1", options: { activeTurnBehavior: "steer" } });
  expect(sent[0]?.text).toContain("Never push to main.");
  expect(sent[0]?.text).toContain("- Run tests");
  clock.advance(5_000);
  await settle();
  expect(sent).toHaveLength(1);
  await office.leave();
  await stop();
});

test("a compaction says nothing when the host and the session have no notes", async () => {
  const { sent, office, stop } = await a1Compacts(ON, undefined);
  expect(sent).toEqual([]);
  await office.leave();
  await stop();
});

/** Agent a1 running, at an MCP call, as the office's reads of its timeline see it. */
async function a1AtAServer(streamerMode: boolean) {
  const state = {
    ...ON,
    values: { ...(ON as { values: object }).values, streamerMode },
  } as SettingsState;
  const made = setup(async () => state);
  made.directory.agents.push({ ...listedAgent("a1", "Mjd"), status: "running" });
  await settle();
  const office = openOffice(made.recorded, made.context);
  await settle();
  made.directory.timelines.set("a1", [
    {
      turnId: "t1",
      item: {
        type: "tool_call",
        callId: "c1",
        name: "mcp__acme-ops__run",
        status: "running",
        detail: { type: "unknown" },
      },
    },
  ]);
  made.clock.advance(5_000);
  await settle();
  const sent = made.clock.now();
  const timeline = await made.recorded.handlers.get("office.timeline.request")?.(
    { from: 0, to: sent },
    made.context,
  );
  return { ...made, office, timeline: JSON.stringify(timeline) };
}

test("a step's server never reaches the floor, and streamer mode hides it from the timeline", async () => {
  for (const streamerMode of [false, true]) {
    const { office, timeline, stop } = await a1AtAServer(streamerMode);
    const doing = office.events
      .map((event) => (event as { doing?: Record<string, object> }).doing)
      .filter((entry) => entry !== undefined);
    expect(doing.length).toBeGreaterThan(0);
    expect(JSON.stringify(doing)).not.toContain("use");
    expect(JSON.stringify(doing)).not.toContain("acme-ops");
    expect(timeline).toContain(streamerMode ? "mcp:a server" : "mcp:acme-ops");
    if (streamerMode) expect(timeline).not.toContain("acme-ops");
    await office.leave();
    await stop();
  }
});

const REWRITE_ON: SettingsState = {
  ...ON,
  values: { ...ON.values, rewriteProvider: "claude", rewriteModel: "opus" },
};

/** A rewrite's agent as the daemon would make it: it asks for a command before create returns. */
async function rewriteSetup(read: () => Promise<SettingsState>) {
  const home = await mkdtemp(join(tmpdir(), "office-rewrite-"));
  const made = setup(read, { env: { PASEO_HOME: home } });
  const created: {
    workspaceId?: string;
    agentId?: string;
    config?: unknown;
    background?: boolean;
    title?: string;
  }[] = [];
  const workspaces: unknown[] = [];
  const paseo = made.context.paseo as unknown as {
    workspaces: {
      create: (options: unknown) => Promise<{ id: string }>;
      ref: (id: string) => object;
    };
    agents: { ref: (id: string) => object };
  };
  const ref = paseo.agents.ref;
  paseo.workspaces.create = async (options) => {
    workspaces.push(options);
    return { id: "wks_0123456789abcdef" };
  };
  const workspaceRef = paseo.workspaces.ref;
  paseo.workspaces.ref = (workspaceId: string) => ({
    ...workspaceRef(workspaceId),
    agents: {
      create: async (options: (typeof created)[number]) => {
        created.push({ ...options, workspaceId });
        await made.recorded.hooks.get("agent.permission.before")?.(
          {
            agent: { ...hookAgent(options.agentId ?? ""), background: true },
            request: { id: "r1", provider: "claude", kind: "tool", name: "Bash" },
          },
          made.context,
        );
        return { id: options.agentId ?? "" };
      },
    },
  });
  paseo.agents.ref = (id: string) => ({
    ...ref(id),
    waitForFinish: async () => ({ status: "idle", final: null, error: null, lastMessage: null }),
    timeline: {
      refetch: async () => ({
        entries: [{ turnId: "t", seqEnd: 1, item: { type: "assistant_message", text: "Goal: x" } }],
        hasOlder: false,
      }),
    },
  });
  const rewrite = (text: string) =>
    made.recorded.handlers.get("office.rewrite.request")?.(
      { text, language: "en", photos: 0 },
      made.context,
    );
  return {
    ...made,
    created,
    workspaces,
    rewrite,
    home,
    clean: () => rm(home, { recursive: true, force: true }),
  };
}

test("the hook refuses every request of the rewrite agent by the 0 ms deny, and not another agent's", async () => {
  const { recorded, context, directory, writers, created, rewrite, clock, stop, clean, open } =
    await rewriteSetup(async () => REWRITE_ON);
  await settle();
  // The fake clock holds the deny until it is moved on: the answer comes after the hook returns.
  expect(await rewrite("fix login")).toEqual({ ok: true, text: "Goal: x" });
  clock.advance(0);
  await settle();
  const agentId = created[0]?.agentId ?? "";
  expect(agentId).not.toBe("");
  expect(created[0]?.background).toBe(true);
  expect(created[0]?.workspaceId).toBe("wks_0123456789abcdef");
  expect(created[0]?.title).toBe("Rewrite");
  expect(directory.answers).toEqual([
    {
      agentId,
      answer: {
        requestId: "r1",
        response: { behavior: "deny", message: "The office lets a rewrite use no tool." },
      },
    },
  ]);
  // Not shown to anyone as a request waiting for an answer, and not timed.
  expect(directory.agentMetadata).toBeUndefined();
  expect(writers.archived).toEqual([agentId]);
  // Another agent's request goes to its user: no deny.
  await recorded.hooks.get("agent.permission.before")?.(
    {
      agent: hookAgent("someone-else"),
      request: { id: "r2", provider: "claude", kind: "tool", name: "Bash" },
    },
    context,
  );
  clock.advance(0);
  await settle();
  expect(directory.answers).toHaveLength(1);
  // The rewrite agent gets none of the office's tools; another interactive agent does.
  expect(await open({ agentId, background: true })).toBeUndefined();
  expect((await open({ agentId: "someone-else" }))?.tools.length).toBeGreaterThan(1);
  await stop();
  await clean();
});

test("with Rewrite with empty the call says off and no agent is made", async () => {
  const { created, rewrite, stop, clean } = await rewriteSetup(async () => ON);
  await settle();
  expect(await rewrite("fix login")).toMatchObject({ ok: false, code: "off" });
  expect(created).toEqual([]);
  await stop();
  await clean();
});

test("with the settings unreadable the call says off too", async () => {
  const { created, rewrite, stop, clean } = await rewriteSetup(async () => ({
    status: "invalid",
    revision: "bad",
    error: "nope",
  }));
  await settle();
  expect(await rewrite("fix login")).toMatchObject({ ok: false, code: "off" });
  expect(created).toEqual([]);
  await stop();
  await clean();
});

test("the rewrite agent's own hooks do nothing else in the office", async () => {
  const { recorded, context, created, rewrite, writers, clock, stop, clean } = await rewriteSetup(
    async () => REWRITE_ON,
  );
  await settle();
  await rewrite("fix login");
  clock.advance(0);
  await settle();
  const agent = { ...hookAgent(created[0]?.agentId ?? ""), background: true };
  const before = JSON.stringify(writers);
  await recorded.hooks.get("agent.turn.before")?.({ agent }, context);
  await recorded.hooks.get("agent.turn.after")?.(
    { agent, outcome: { kind: "completed" }, turnId: "t1" },
    context,
  );
  await recorded.hooks.get("agent.archive.after")?.({ agent, archivedAt: "x" }, context);
  await recorded.hooks.get("agent.close.after")?.({ agent }, context);
  expect(JSON.stringify(writers)).toBe(before);
  await stop();
  await clean();
});

test("stopping the plugin during a rewrite archives its agent", async () => {
  const { context, rewrite, writers, stop, clean } = await rewriteSetup(async () => REWRITE_ON);
  await settle();
  const paseo = context.paseo as unknown as {
    agents: { ref: (id: string) => { waitForFinish: () => Promise<unknown> } };
  };
  const ref = paseo.agents.ref;
  let release: () => void = () => undefined;
  const turn = { waiting: false };
  paseo.agents.ref = (id: string) => ({
    ...ref(id),
    waitForFinish: () =>
      new Promise((resolve) => {
        turn.waiting = true;
        release = () => resolve({ status: "idle", final: null, error: null, lastMessage: null });
      }),
  });
  const pending = rewrite("fix login");
  // The folder work is real file system work: wait until the turn is under way.
  for (let round = 0; round < 500 && !turn.waiting; round += 1) await settle();
  expect(turn.waiting).toBe(true);
  await stop();
  expect(writers.archived).toHaveLength(1);
  release();
  expect(await pending).toMatchObject({ ok: false, code: "failed" });
  expect(writers.archived).toHaveLength(1);
  await clean();
});
