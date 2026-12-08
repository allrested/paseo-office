import { randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, readdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { AgentSnapshotPayload } from "@getpaseo/protocol/messages";
import {
  ACTIVITY_BACKGROUND_MS,
  ACTIVITY_INTERVAL_MS,
  ACTIVITY_TAIL_LIMIT,
  startActivityPoller,
} from "./activity.js";
import {
  GroupSessionUnavailable,
  lastAssistantText,
  type ChatServicePorts,
} from "./chat-service.js";
import { BRANCH_TEXT_MAX } from "../shared/branch-text.js";
import { branchTurnsOf, type BranchLedger, type BranchPorts } from "./branch.js";
import { PARENT_AGENT_ID_LABEL } from "./directory.js";
import { writerMode, writerModeChoices } from "./writer-mode.js";
import { extra } from "../shared/host-extras.js";
import { REWRITE_LABEL, REWRITE_TITLE, claudeLockdown, type RewritePorts } from "./rewrite.js";
import { rewriteCapable } from "../shared/rewrite-text.js";
import type { ForgottenActPorts } from "./forgotten-work.js";
import type { ChatImage, SentUpload, WriterModes } from "../shared/contracts.js";
import { storeSentImages } from "./sent-upload.js";
import {
  NO_ROSTER,
  ROSTER_MEMBER_KEY,
  findRosterTeam,
  rosterTeamById,
  seatOf,
  storedRosterMark,
  type Roster,
} from "../shared/roster.js";
import type { Hub, HubPorts } from "./hub.js";
import type { JanitorPorts } from "./janitor.js";
import { VaultSessionSchema } from "../shared/vault.js";
import type { VaultPorts } from "./vault.js";
import { wakeTargetOf } from "./mention-queue.js";
import { entryWritten, nodeNotesFs, readNotes } from "./notes-files.js";
import { NOTES_WRITER_TITLE, type NotesPorts } from "./notes-writer.js";
import type { OfficeAgentPorts } from "./office.js";
import { openPaseoDirectory } from "./paseo-directory.js";
import type { Paseo, PaseoHolder } from "./paseo-holder.js";
import type { SkillFolder } from "./paths.js";
import type { ScriptLogPorts } from "./script-log.js";
import { nodeSkillFiles, type SkillsPorts } from "./skills.js";
import type { Clock, Timers } from "./timers.js";
import type { WatchedEntry } from "./watchers.js";

/** Hub ports on the daemon's own API. The holder is set before the first attach. */
export function liveHubPorts(
  holder: PaseoHolder,
  timers: Timers,
  log: (message: string) => void,
  /** Whether steps name what they are at: the host's streamer mode is off. */
  named: () => boolean = () => false,
  /** Told each read's entries, for whoever watches the calls themselves. */
  onTail?: (agentId: string, entries: readonly WatchedEntry[]) => void,
): HubPorts {
  return {
    openDirectory: (onChange, onEnd) => openPaseoDirectory(holder.require(), onChange, log, onEnd),
    startActivity: (running, onChange, watched) => {
      const paseo = holder.require();
      const poller = startActivityPoller({
        running,
        tail: async (agentId) => {
          const page = await paseo.agents
            .ref(agentId)
            .timeline.refetch({ direction: "tail", limit: ACTIVITY_TAIL_LIMIT });
          onTail?.(
            agentId,
            page.entries.map((entry) => ({ seq: entry.seqEnd, item: entry.item })),
          );
          return page.entries.map((entry) => entry.item);
        },
        timers,
        log,
        named,
        onChange,
        interval: () => (watched?.() === false ? ACTIVITY_BACKGROUND_MS : ACTIVITY_INTERVAL_MS),
      });
      return () => poller.stop();
    },
    timers,
    log,
    setAgentMetadata: (agentId, patch) => holder.require().agents.ref(agentId).setMetadata(patch),
  };
}

/**
 * How far back a hand-over looks for the holder's last answer: whole turns, so a turn the plan
 * ran out in, with no answer of its own, still leaves the one before it.
 */
const LAST_ANSWER_TAIL_LIMIT = 50;

/** A finished-turn notification is normal for an available agent. Other attention needs the user. */
function availableForOfficeWork(agent: AgentSnapshotPayload, home = false): boolean {
  const attention = agent.requiresAttention || agent.attentionReason;
  return (
    // Closed and not archived is at home: a task's prompt starts its runtime again. Only a task
    // calls it back (`home`); a line in the group chat does not.
    (agent.status === "idle" || (home && agent.status === "closed")) &&
    !agent.archivedAt &&
    !agent.activeTurn &&
    !agent.backgroundWork?.count &&
    !agent.providerUnavailable &&
    agent.pendingPermissions.length === 0 &&
    (!attention || agent.attentionReason === "finished") &&
    !agent.internal &&
    !agent.background &&
    !agent.labels?.[PARENT_AGENT_ID_LABEL]?.trim() &&
    agent.title !== NOTES_WRITER_TITLE
  );
}

/**
 * Wake ports on the daemon's own API; the holder is set by every hook and handler. `roster` is the
 * roster as the settings now have it; an agent's teammate is the mark stored on it. `costOf` reads
 * the cost the directory last had for an agent, `working` whether it is in a turn.
 */
export function liveAgentPorts(
  holder: PaseoHolder,
  roster: () => Roster = () => NO_ROSTER,
  costOf: (agentId: string) => number | undefined = () => undefined,
  working: (agentId: string) => boolean = () => false,
): OfficeAgentPorts {
  // Resolves null for an agent the daemon does not know; rejects only for an empty id or a start
  // of an id that several agents share.
  const refresh = (agentId: string) => holder.require().agents.ref(agentId).refresh();
  return {
    async lobbyCandidates() {
      if (!holder.held()) return [];
      const agents = holder.require().agents;
      const ids = new Set<string>();
      // Whoever is in the office first; those at home come in only for what is left over, the
      // one that left last first.
      for (const [status, direction] of [
        ["idle", "asc"],
        ["closed", "desc"],
      ] as const) {
        let cursor: string | undefined;
        do {
          const result = await agents.list({
            filter: { statuses: [status] },
            sort: [{ key: "updated_at", direction }],
            page: { limit: 200, cursor },
          });
          for (const { agent } of result.entries) {
            if (availableForOfficeWork(agent, true)) ids.add(agent.id);
          }
          cursor = result.pageInfo.nextCursor ?? undefined;
        } while (cursor);
      }
      return [...ids];
    },
    async lobbyEligible(agentId) {
      const result = await refresh(agentId);
      return result !== null && availableForOfficeWork(result.agent, true);
    },
    async status(agentId) {
      const result = await refresh(agentId);
      return wakeTargetOf(result === null ? null : result.agent);
    },
    async resolve(agentId) {
      const result = await refresh(agentId);
      // The daemon finds archived agents by id too; the queue would drop a post for one unsent.
      return result === null || wakeTargetOf(result.agent) === "gone" ? null : result.agent.id;
    },
    // Waits for the API: the boards load, and copy the lobby claims, before any hook has run.
    async workspaceOf(agentId) {
      const result = await (await holder.wait()).agents.ref(agentId).refresh();
      return result?.agent.workspaceId ?? null;
    },
    // A turn may start between the status read and the send. A prompt with a source agent joins
    // it (the daemon steers agent messages); one as from the user would cut it unless it steers.
    send: (agentId, prompt, source, messageId) =>
      holder
        .require()
        .agents.ref(agentId)
        .send(prompt, {
          ...(source === null
            ? { activeTurnBehavior: "steer" as const }
            : { sourceAgentId: source }),
          ...(messageId ? { messageId } : {}),
        }),
    async teamOf(agentId) {
      const result = await refresh(agentId);
      const mark = storedRosterMark(result?.agent.metadata?.[ROSTER_MEMBER_KEY]);
      return seatOf(roster(), mark)?.team.id ?? null;
    },
    findTeam: async (nameOrId) => findRosterTeam(roster(), nameOrId)?.id ?? null,
    teamName: (teamId) => rosterTeamById(roster(), teamId)?.name ?? null,
    costOf,
    working,
    async providerOf(agentId) {
      const result = await refresh(agentId);
      return result?.agent.provider || null;
    },
    async lastAnswerOf(agentId, since) {
      const page = await holder
        .require()
        .agents.ref(agentId)
        .timeline.refetch({ direction: "tail", limit: LAST_ANSWER_TAIL_LIMIT, wholeTurns: true });
      if (page.error) throw new Error(page.error);
      // An entry with no time cannot be placed after the claim. A turn counts by when it ended.
      const timed = page.entries.flatMap((entry) => {
        const at = Date.parse(entry.timestamp ?? "");
        return Number.isNaN(at) ? [] : [{ entry, at }];
      });
      const ended = new Map<string, number>();
      for (const { entry, at } of timed) {
        const turn = entry.turnId ?? `@${at}`;
        ended.set(turn, Math.max(ended.get(turn) ?? at, at));
      }
      const recent = timed.filter(
        ({ entry, at }) => (ended.get(entry.turnId ?? `@${at}`) ?? at) >= since,
      );
      return lastAssistantText(recent.map(({ entry }) => entry.item));
    },
  };
}

/**
 * What a send names its images by. An image that cannot be kept as an upload still goes to the
 * agent, as bytes.
 */
export async function sentWith(
  images: ChatImage[] | undefined,
  uploads: string | null,
): Promise<{ images?: ChatImage[]; attachments?: SentUpload[] }> {
  if (!images) return {};
  if (uploads === null) return { images };
  try {
    return { attachments: await storeSentImages(images, uploads) };
  } catch {
    return { images };
  }
}

/**
 * The team chat's ports on the daemon's own API; the holder is set by every hook and handler.
 * With the host's uploads folder, a sent image is kept there so the message's row names it.
 */
export function liveChatPorts(
  holder: PaseoHolder,
  uploads: string | null = null,
): Pick<ChatServicePorts, "send" | "readTurn"> {
  return {
    async send(agentId, prompt, images, delivery) {
      const ref = holder.require().agents.ref(agentId);
      if (delivery?.group) {
        const result = await ref.refresh();
        if (!result || !availableForOfficeWork(result.agent))
          throw new GroupSessionUnavailable("The session is no longer available for a group reply");
      }
      await ref.send(prompt, {
        activeTurnBehavior: "steer",
        ...(delivery ? { messageId: delivery.messageId } : {}),
        ...(await sentWith(images, uploads)),
      });
    },
    // The hook's own recipe (PluginHookEvents["agent.turn.after"]): the latest whole turn, kept
    // only when it is the turn that ended. A null turn id has no entries.
    async readTurn(agentId, turnId, group, officeIds = []) {
      const missing = { matches: !group, text: null };
      if (turnId === null) return missing;
      const timeline = holder.require().agents.ref(agentId).timeline;
      const options = { limit: 1, wholeTurns: true };
      let page = await timeline.refetch({ direction: "tail", ...options });
      // Another turn may already have started by the time this hook reads. Only walk back to
      // the reservation; a group message cannot be present in any older turn.
      if (group)
        while (
          !page.error &&
          !page.entries.some((entry) => entry.turnId === turnId) &&
          page.hasOlder &&
          page.startCursor &&
          Date.parse(page.entries[0]?.timestamp ?? "") >= group.sentAt
        ) {
          page = await timeline.refetch({
            direction: "before",
            cursor: page.startCursor,
            ...options,
          });
        }
      if (page.error) throw new Error(page.error);
      const turn = page.entries.filter((entry) => entry.turnId === turnId);
      const items = turn.map((entry) => entry.item);
      if (!group) return { matches: true, text: lastAssistantText(items) };
      const index = items.findIndex(
        (item) =>
          item.type === "user_message" &&
          (item.clientMessageId === group.messageId || item.messageId === group.messageId),
      );
      if (index < 0) return missing;
      const known = new Set([group.messageId, ...officeIds]);
      const privateTurn = items.some(
        (item) =>
          item.type === "user_message" &&
          !known.has(item.clientMessageId ?? "") &&
          !known.has(item.messageId ?? ""),
      );
      if (privateTurn) return { matches: true, privateTurn: true, text: null };
      return { matches: true, text: lastAssistantText(items.slice(index + 1)) };
    },
  };
}

const BRANCH_PAGE = 200;
const BRANCH_PAGES = 5;

/**
 * A branch's ports on the daemon's own API; the holder is set by the handler. The source's
 * conversation is read from the newest whole turns back, a page at a time, until it holds enough
 * text or the pages run out.
 */
export function liveBranchPorts(
  holder: PaseoHolder,
  uploads: string | null,
  ledger: BranchLedger,
  log: (message: string) => void = () => undefined,
  /** The model per provider the settings name; used only where the source reports none. */
  models: () => Readonly<Record<string, string>> = () => ({}),
): BranchPorts {
  return {
    log,
    async source(agentId) {
      const result = await holder.require().agents.ref(agentId).refresh();
      if (result === null) return null;
      const { agent } = result;
      return {
        name: agent.title?.trim() || "Agent",
        provider: agent.provider,
        model: agent.runtimeInfo?.model || agent.model || null,
        workspaceId: agent.workspaceId ?? null,
        folder: agent.cwd,
      };
    },
    async turns(agentId) {
      const timeline = holder.require().agents.ref(agentId).timeline;
      const newestLast: { type: string; text?: unknown }[][] = [];
      let items: { type: string; text?: unknown }[] = [];
      let page = await timeline.refetch({
        direction: "tail",
        limit: BRANCH_PAGE,
        wholeTurns: true,
      });
      for (let pages = 1; ; pages += 1) {
        if (page.error) throw new Error(page.error);
        newestLast.unshift(page.entries.map((entry) => entry.item));
        items = newestLast.flat();
        const said = branchTurnsOf(items).reduce((sum, turn) => sum + turn.text.length, 0);
        if (said >= BRANCH_TEXT_MAX || !page.hasOlder || !page.startCursor || pages >= BRANCH_PAGES)
          break;
        page = await timeline.refetch({
          direction: "before",
          cursor: page.startCursor,
          limit: BRANCH_PAGE,
          wholeTurns: true,
        });
      }
      return branchTurnsOf(items);
    },
    async defaultModel(provider, folder) {
      const paseo = holder.require();
      const { entries } = await paseo.providers.waitForReady({ cwd: folder });
      const entry = entries.find((candidate) => candidate.provider === provider);
      return startingModel({ provider, label: entry?.label, models: entry?.models }, models(), log);
    },
    sentWith: (images) => sentWith(images, uploads),
    async start({ workspaceId, provider, ...rest }) {
      const agent = await holder
        .require()
        .workspaces.ref(workspaceId)
        .agents.create({ config: { provider }, ...rest });
      return agent.id;
    },
    ledger,
  };
}

/** Janitor ports on the daemon's own API; the holder is set by the handler that uses them. */
export function liveJanitorPorts(holder: PaseoHolder): JanitorPorts {
  const ref = (agentId: string) => holder.require().agents.ref(agentId);
  return {
    async status(agentId) {
      const result = await ref(agentId).refresh();
      if (result === null) return null;
      // An archived agent keeps the status it was archived in; it takes no prompt.
      return result.agent.archivedAt ? "closed" : result.agent.status;
    },
    async commands(agentId) {
      const { commands, error } = await ref(agentId).commands();
      if (error !== null && commands.length === 0) throw new Error(error);
      return commands.map((command) => command.name);
    },
    send: (agentId, text) => ref(agentId).send(text),
  };
}

/** Skill ports on the daemon's own disk and API; the holder is set by the handler that uses them. */
export function liveSkillsPorts(
  holder: PaseoHolder,
  hub: Pick<Hub, "workspaceIds">,
  hostFolders: readonly SkillFolder[],
  now: () => number,
  log: (message: string) => void,
): SkillsPorts {
  return {
    files: nodeSkillFiles,
    hostFolders,
    workspaceIds: () => hub.workspaceIds(),
    async workspaceFolder(workspaceId) {
      const snapshot = await holder.require().workspaces.ref(workspaceId).refresh();
      return snapshot?.workspaceDirectory ?? snapshot?.projectRootPath ?? null;
    },
    now,
    log,
  };
}

/** Log ports on the daemon's own API; the holder is set by the handler that uses them. */
export function liveScriptLogPorts(
  holder: PaseoHolder,
  hub: Pick<Hub, "script">,
  now: () => number,
): ScriptLogPorts {
  return {
    script: (workspaceId, name) => hub.script(workspaceId, name),
    async tail(terminalId, rows) {
      // A negative start counts from the end (packages/server/src/terminal/terminal-capture.ts).
      const captured = await holder
        .require()
        .terminals.ref(terminalId)
        .capture({ start: -rows, stripAnsi: true });
      return { lines: captured.lines, total: captured.totalLines };
    },
    now,
  };
}

type AgentConfig = Parameters<Paseo["agents"]["create"]>[0]["config"];

/**
 * The host's default provider, as the host can tell it. The app's new-agent form starts from the
 * provider the device chose last, which the host never sees; so this takes the first enabled,
 * ready provider in the daemon's order, with the model the form gives that provider: its default
 * (else its first selectable one). The mode is `writerMode`'s: the settings' where the provider
 * offers it, else the one that accepts edits, else the provider's default. Nobody watches the
 * 8:00 writer, so by default it edits the notes without asking.
 */
async function writerProvider(paseo: Paseo, cwd: string) {
  const { entries } = await paseo.providers.waitForReady({ cwd });
  const entry = entries.find((candidate) => candidate.enabled && candidate.status === "ready");
  if (entry === undefined) throw new Error("No agent provider is ready on this host");
  return entry;
}

/** The provider the writer would start on now, its modes, and the one `wanted` comes to. */
export async function readWriterModes(
  holder: PaseoHolder,
  cwd: string,
  wanted: string,
): Promise<WriterModes> {
  const entry = await writerProvider(holder.require(), cwd);
  const { modeId, fellBack } = writerMode(entry, wanted);
  return {
    provider: entry.label ?? entry.provider,
    modes: writerModeChoices(entry),
    modeId: modeId ?? null,
    fellBack,
  };
}

type ProviderModels = readonly { id: string; isDefault?: boolean; isSelectable?: boolean }[];

/**
 * The model an agent the office starts runs on: the one the settings name for the provider while
 * the provider still offers it, else the provider's default (else its first selectable one). A
 * name the provider no longer lists does not stop the agent: it starts on the default and the log
 * says so.
 */
export function startingModel(
  entry: { provider: string; label?: string | null; models?: ProviderModels },
  models: Readonly<Record<string, string>>,
  log: (message: string) => void = () => undefined,
): string {
  const offered = (entry.models ?? []).filter((model) => model.isSelectable !== false);
  const wanted = Object.hasOwn(models, entry.provider) ? models[entry.provider]?.trim() : undefined;
  if (wanted) {
    if (offered.some((model) => model.id === wanted)) return wanted;
    log(
      `[office] model ${wanted} is no longer offered by ${entry.label ?? entry.provider}: starting on its default`,
    );
  }
  const model = offered.find((candidate) => candidate.isDefault) ?? offered[0];
  if (model === undefined) {
    throw new Error(`The provider ${entry.label ?? entry.provider} offers no model`);
  }
  return model.id;
}

async function defaultAgentConfig(
  paseo: Paseo,
  cwd: string,
  wanted: string,
  models: Readonly<Record<string, string>> = {},
  log: (message: string) => void = () => undefined,
): Promise<AgentConfig> {
  const entry = await writerProvider(paseo, cwd);
  const model = startingModel(entry, models, log);
  const { modeId } = writerMode(entry, wanted);
  return {
    provider: `${entry.provider}/${model}`,
    ...(modeId ? { modeId } : {}),
  };
}

const AGENT_PAGE = 200;

/** Every agent the daemon lists, of any state, as pages; `keep` picks what is wanted. */
async function listAgents(
  paseo: Paseo,
  filter: {
    statuses?: ("idle" | "running" | "closed" | "error" | "initializing")[];
    archived: boolean;
    labels?: Record<string, string>;
  },
): Promise<AgentSnapshotPayload[]> {
  const found: AgentSnapshotPayload[] = [];
  let cursor: string | undefined;
  do {
    const page = await paseo.agents.list({
      includeBackground: true,
      filter: {
        ...(filter.statuses ? { statuses: filter.statuses } : {}),
        ...(filter.labels ? { labels: filter.labels } : {}),
        includeArchived: filter.archived,
        includeInternal: true,
        includeBackground: true,
      },
      sort: [{ key: "updated_at", direction: "desc" }],
      page: { limit: AGENT_PAGE, cursor },
    });
    for (const { agent } of page.entries) found.push(agent);
    cursor =
      page.pageInfo.hasMore && page.pageInfo.nextCursor !== null
        ? page.pageInfo.nextCursor
        : undefined;
  } while (cursor !== undefined);
  return found;
}

/** What an action on a forgotten-work row asks of the daemon; the holder is set by the handler. */
export function liveForgottenPorts(
  holder: PaseoHolder,
  models: () => Readonly<Record<string, string>> = () => ({}),
  log: (message: string) => void = () => undefined,
): Omit<ForgottenActPorts, "exec" | "real" | "named"> {
  return {
    agentFolders: async () =>
      (await listAgents(holder.require(), { archived: true })).map((agent) => agent.cwd),
    async busyAgent(workspaceId) {
      const working = await listAgents(holder.require(), {
        statuses: ["running", "initializing"],
        archived: false,
      });
      return working.some((agent) => agent.workspaceId === workspaceId);
    },
    async restingAgent(workspaceId) {
      const agents = await listAgents(holder.require(), { statuses: ["idle"], archived: false });
      return (
        agents.find((agent) => agent.workspaceId === workspaceId && availableForOfficeWork(agent))
          ?.id ?? null
      );
    },
    send: (agentId, prompt) => holder.require().agents.ref(agentId).send(prompt),
    async startAgent({ workspaceId, folder, prompt }) {
      const paseo = holder.require();
      const config = await defaultAgentConfig(paseo, folder, "", models(), log);
      await paseo.workspaces
        .ref(workspaceId)
        .agents.create({ config, title: "Forgotten work", prompt });
    },
  };
}

/** The notes writer's ports on the daemon's own API and disk; the caller adds the rest. */
export function liveNotesPorts(
  holder: PaseoHolder,
  hub: Pick<Hub, "read">,
  models: () => Readonly<Record<string, string>> = () => ({}),
  log: (message: string) => void = () => undefined,
): Pick<
  NotesPorts,
  "snapshot" | "isDirectory" | "startAgent" | "archive" | "alive" | "hasEntry" | "earlierMonth"
> {
  return {
    snapshot: () => hub.read(),
    isDirectory: (path) =>
      stat(path).then(
        (found) => found.isDirectory(),
        () => false,
      ),
    async startAgent({ cwd, title, prompt, mode }) {
      const paseo = holder.require();
      const config = await defaultAgentConfig(paseo, cwd, mode ?? "", models(), log);
      const workspace = await paseo.workspaces.open(cwd);
      const agent = await workspace.agents.create({ config, title, prompt });
      return agent.id;
    },
    async archive(agentId) {
      await holder.require().agents.ref(agentId).archive();
    },
    async alive(agentId) {
      const result = await holder.require().agents.ref(agentId).refresh();
      if (result === null || result.agent.archivedAt) return false;
      return result.agent.status === "running" || result.agent.status === "initializing";
    },
    hasEntry: ({ folder, ...day }) => entryWritten(folder, day, nodeNotesFs),
    earlierMonth: ({ folder, month }) =>
      readNotes(folder, month, nodeNotesFs).then((notes) => notes.previous),
  };
}

/**
 * The provider session the vault keeps, from the daemon. `OfficeAgent` carries neither the
 * persistence handle nor the folder, so it is read from the agent itself. An agent the daemon does
 * not know, one with no persistence and one whose fields do not fit the vault's limits have none.
 */
export function liveVaultSession(holder: PaseoHolder): VaultPorts["session"] {
  return async (agentId) => {
    const result = await holder.require().agents.ref(agentId).refresh();
    const persistence = result?.agent.persistence;
    if (result === null || persistence == null) return null;
    const parsed = VaultSessionSchema.safeParse({
      provider: persistence.provider,
      sessionId: persistence.sessionId,
      nativeHandle: persistence.nativeHandle,
      cwd: result.agent.cwd,
    });
    return parsed.success ? parsed.data : null;
  };
}

/** The most pages of a rewrite agent's timeline that are read; more than this is not trusted. */
const REWRITE_PAGE = 100;
const REWRITE_PAGES = 10;
const REWRITE_WORKSPACE_KEY = "office.rewrite.workspace";

// A folder the office makes or uses for a rewrite is a plain folder, never a link that would
// send the run (or its clean-up) somewhere else.
async function plainFolder(path: string): Promise<void> {
  const info = await lstat(path).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  });
  if (info === null) {
    await mkdir(path, { mode: 0o700 });
    return;
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(`${path} is not a plain folder`);
  }
}

/** The rewrite folder and the office folder over it, made owner-only where the office makes them. */
async function rewriteFolder(folder: string): Promise<void> {
  const office = dirname(folder);
  await mkdir(dirname(office), { recursive: true });
  await plainFolder(office);
  await plainFolder(folder);
  // A umask can narrow the mode mkdir was given, and a folder that existed keeps its own.
  await chmod(folder, 0o700);
}

/**
 * A rewrite agent's ports on the daemon's own API. `folder` is the office's own folder for it,
 * owner-only and emptied before and after every run. There is one workspace for all rewrites,
 * hidden (`background`), made with a fixed title and no first prompt, so the host has no draft
 * to name it from; each agent is created in it by its id with a fixed title. A workspace that is
 * made by an agent's own create would take the draft's first line for its title and send the
 * draft to the host's title providers.
 */
export function liveRewritePorts(
  holder: PaseoHolder,
  folder: string,
  target: RewritePorts["target"],
  clock: Clock,
  log: (message: string) => void,
): RewritePorts {
  const ref = (agentId: string) => holder.require().agents.ref(agentId);
  let workspace: Promise<string> | null = null;
  async function makeWorkspace(): Promise<string> {
    const paseo = holder.require();
    let last: unknown;
    // A receipt for a workspace somebody has since archived refuses its key: the next one is tried.
    for (const attempt of [1, 2, 3]) {
      try {
        const created = await paseo.workspaces.create({
          source: { kind: "directory", path: folder },
          title: REWRITE_TITLE,
          background: true,
          idempotencyKey: `${REWRITE_WORKSPACE_KEY}.${attempt}:${folder}`,
        });
        return created.id;
      } catch (error) {
        last = error;
      }
    }
    throw last instanceof Error ? last : new Error("The rewrite workspace could not be made");
  }
  return {
    target,
    async prepare({ provider, model }) {
      // Only a provider whose own options switch every tool off: not asked of the host at all.
      if (!rewriteCapable(provider)) return null;
      await rewriteFolder(folder);
      const { entries } = await holder.require().providers.waitForReady({ cwd: folder });
      const entry = entries.find((candidate) => candidate.provider === provider);
      if (entry === undefined || !entry.enabled || entry.status !== "ready") return null;
      return {
        provider: `${entry.provider}/${startingModel(entry, { [entry.provider]: model }, log)}`,
      };
    },
    async workspace() {
      await rewriteFolder(folder);
      workspace ??= makeWorkspace();
      try {
        return { workspaceId: await workspace };
      } catch (error) {
        workspace = null;
        throw error;
      }
    },
    async empty() {
      await rewriteFolder(folder);
      // `rm` removes a link itself and never follows it.
      for (const name of await readdir(folder)) {
        await rm(join(folder, name), { recursive: true, force: true });
      }
      if ((await readdir(folder)).length > 0) throw new Error("The rewrite folder is not empty");
    },
    newId: () => randomUUID(),
    async create({ agentId, workspaceId, provider, systemPrompt, prompt }) {
      const lock = claudeLockdown();
      await holder
        .require()
        .workspaces.ref(workspaceId)
        .agents.create({
          agentId,
          config: {
            provider,
            systemPrompt,
            options: lock.options,
            mcpServers: lock.mcpServers,
          },
          background: true,
          title: REWRITE_TITLE,
          labels: { [REWRITE_LABEL]: "1" },
          prompt,
        });
    },
    wait: async (agentId, ms) => ({ status: (await ref(agentId).waitForFinish(ms)).status }),
    cancel: async (agentId) => {
      const cancel = extra(ref(agentId), "cancel");
      if (cancel === null) return;
      await cancel();
    },
    async timeline(agentId) {
      const timeline = ref(agentId).timeline;
      const newestLast: { type: string; text?: unknown }[][] = [];
      let page = await timeline.refetch({ direction: "tail", limit: REWRITE_PAGE });
      for (let pages = 1; ; pages += 1) {
        if (page.error) throw new Error(page.error);
        newestLast.unshift(page.entries.map((entry) => entry.item));
        if (!page.hasOlder || !page.startCursor) break;
        // A turn this long is not a rewrite: the rest could hide a tool call, so it is not read.
        if (pages >= REWRITE_PAGES) throw new Error("The timeline is too long to read whole");
        page = await timeline.refetch({
          direction: "before",
          cursor: page.startCursor,
          limit: REWRITE_PAGE,
        });
      }
      return newestLast.flat();
    },
    archive: async (agentId) => {
      await ref(agentId).archive();
    },
    async sweep(keep) {
      let archived = 0;
      for (const agent of await listAgents(holder.require(), {
        archived: false,
        labels: { [REWRITE_LABEL]: "1" },
      })) {
        // The label is read again here: a host that ignored the filter must not cost another agent.
        if (agent.labels?.[REWRITE_LABEL] !== "1" || keep.has(agent.id)) continue;
        await ref(agent.id).archive();
        archived += 1;
      }
      if (archived > 0)
        log(`[office] ${archived} rewrite agent(s) a stopped plugin left were archived`);
    },
    now: () => clock.now(),
    mono: () => performance.now(),
    setTimeout: (run, ms) => clock.setTimeout(run, ms),
    log,
  };
}
