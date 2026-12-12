import { BRANCH_TEXT_MAX, branchPrompt, type BranchTurn } from "../shared/branch-text.js";
import type { BranchResult, ChatImage, SentUpload } from "../shared/contracts.js";
import { errorMessage } from "./errors.js";

/** The branches that may be at work at once, and that may start in an hour. */
export const BRANCH_AT_ONCE = 3;
export const BRANCH_PER_HOUR = 12;
const HOUR_MS = 3_600_000;
// A slot nothing freed (no end hook fired for the agent, or the start hung) is dropped after this.
export const BRANCH_SLOT_MAX_MS = HOUR_MS;

/** Said of a prompt helper, which is never branched. */
export const BRANCH_HELPER_PROBLEM = "A prompt helper cannot be branched.";

/** The label a branch's agent carries: the id of the session it was branched from. */
export const BRANCH_LABEL = "office.branch";

/** What a branch takes from the session it copies. `workspaceId` is null for a lobby agent. */
export interface BranchSource {
  name: string;
  provider: string;
  /** Null when the source reports none: the provider's default is used. */
  model: string | null;
  workspaceId: string | null;
  /** Its folder, where the provider's models are asked for. */
  folder: string;
  /** A prompt helper: the owner's tool, not a conversation of work. */
  helper: boolean;
}

export interface BranchStart {
  workspaceId: string;
  /** `provider/model`. */
  provider: string;
  title: string;
  prompt: string;
  labels: Record<string, string>;
  images?: ChatImage[];
  attachments?: SentUpload[];
}

export interface BranchPorts {
  /** Null for an agent the daemon does not know. */
  source(agentId: string): Promise<BranchSource | null>;
  /** The source's prompts and replies, oldest first: at least the newest BRANCH_TEXT_MAX characters. */
  turns(agentId: string): Promise<BranchTurn[]>;
  /** The default model id of a provider, for a source that reports none. */
  defaultModel(provider: string, folder: string): Promise<string>;
  /** Where the images go: kept as uploads where the host shows them, else sent as bytes. */
  sentWith(
    images: ChatImage[] | undefined,
  ): Promise<{ images?: ChatImage[]; attachments?: SentUpload[] }>;
  /** Starts the agent; answers its id. */
  start(input: BranchStart): Promise<string>;
  ledger: BranchLedger;
  log?(message: string): void;
}

interface Slot {
  at: number;
  agentId: string | null;
}

export type Reserved = { ok: true; slot: BranchSlot } | { ok: false; problem: string };

export interface BranchSlot {
  /** The agent now holds the slot, until its first turn ends or it is archived or closed. */
  bind(agentId: string): void;
  /** The agent was not started: the slot and its place in the hour are given back. */
  fail(): void;
}

export interface BranchLedger {
  reserve(): Reserved;
  /** An agent's first turn ended, or it was archived or closed. Any other agent is ignored. */
  ended(agentId: string): void;
}

/**
 * Counts the branches, in memory: a restart forgets them, so the hourly limit starts again with
 * the office. The codebase keeps no store of started agents, and a limit that survives a restart
 * would need one. A reservation is made before the agent is started, so two calls at once cannot
 * both take the last slot.
 */
export function createBranchLedger(now: () => number): BranchLedger {
  const held = new Set<Slot>();
  let starts: Slot[] = [];
  // An agent's turn can end before its slot is bound to it; only kept while a slot is unbound.
  const endedEarly = new Set<string>();
  function free(slot: Slot): void {
    held.delete(slot);
  }
  function settled(): void {
    if (![...held].some((slot) => slot.agentId === null)) endedEarly.clear();
  }
  return {
    reserve() {
      const at = now();
      starts = starts.filter((slot) => slot.at > at - HOUR_MS);
      for (const slot of held) if (slot.at <= at - BRANCH_SLOT_MAX_MS) free(slot);
      settled();
      if (held.size >= BRANCH_AT_ONCE) {
        return {
          ok: false,
          problem: `${BRANCH_AT_ONCE} branches are already at work. Wait for one to finish its first turn.`,
        };
      }
      if (starts.length >= BRANCH_PER_HOUR) {
        const oldest = Math.min(...starts.map((slot) => slot.at));
        const minutes = Math.max(1, Math.ceil((oldest + HOUR_MS - at) / 60_000));
        return {
          ok: false,
          problem: `${BRANCH_PER_HOUR} branches have started in the last hour. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
        };
      }
      const slot: Slot = { at, agentId: null };
      held.add(slot);
      starts.push(slot);
      return {
        ok: true,
        slot: {
          bind(agentId) {
            if (endedEarly.has(agentId)) free(slot);
            else slot.agentId = agentId;
            settled();
          },
          fail() {
            free(slot);
            starts = starts.filter((entry) => entry !== slot);
            settled();
          },
        },
      };
    },
    ended(agentId) {
      for (const slot of held) {
        if (slot.agentId === agentId) {
          free(slot);
          return;
        }
      }
      if ([...held].some((slot) => slot.agentId === null)) endedEarly.add(agentId);
    },
  };
}

/**
 * Items of a timeline, oldest first, as turns: each prompt is one, and the pieces of a reply with
 * nothing between them are one. Tool calls, reasoning and the rest are not copied.
 */
export function branchTurnsOf(items: readonly { type: string; text?: unknown }[]): BranchTurn[] {
  const turns: BranchTurn[] = [];
  let reply: string[] | null = null;
  const closeReply = () => {
    if (reply !== null) turns.push({ role: "assistant", text: reply.join("") });
    reply = null;
  };
  for (const item of items) {
    if (item.type === "assistant_message" && typeof item.text === "string") {
      reply ??= [];
      reply.push(item.text);
      continue;
    }
    // A tool call, reasoning or anything else ends the reply: the next text is a new one.
    closeReply();
    if (item.type === "user_message" && typeof item.text === "string") {
      turns.push({ role: "user", text: item.text });
    }
  }
  closeReply();
  return turns;
}

/** Starts the branch, or says why not. The source agent is only read. */
export async function createBranch(
  ports: BranchPorts,
  input: { agentId: string; task: string; images?: ChatImage[] },
): Promise<BranchResult> {
  let source: BranchSource | null;
  try {
    source = await ports.source(input.agentId);
  } catch (error) {
    ports.log?.(`[office] branch could not read ${input.agentId}: ${errorMessage(error)}`);
    // A daemon error may name a folder, which streamer mode hides: only the log keeps its text.
    return { ok: false, problem: "The conversation could not be read" };
  }
  if (source === null) return { ok: false, problem: "That agent is not known to Paseo." };
  if (source.workspaceId === null) {
    return { ok: false, problem: "A lobby agent has no workspace to branch in." };
  }
  if (source.helper) return { ok: false, problem: BRANCH_HELPER_PROBLEM };
  const reserved = ports.ledger.reserve();
  if (!reserved.ok) return reserved;
  try {
    const turns = await ports.turns(input.agentId);
    const model = source.model ?? (await ports.defaultModel(source.provider, source.folder));
    const title = `${source.name} (branch)`;
    const agentId = await ports.start({
      workspaceId: source.workspaceId,
      provider: `${source.provider}/${model}`,
      title,
      prompt: branchPrompt(input.task, turns, source.name, BRANCH_TEXT_MAX),
      labels: { [BRANCH_LABEL]: input.agentId },
      ...(await ports.sentWith(input.images)),
    });
    reserved.slot.bind(agentId);
    return { ok: true, agentId };
  } catch (error) {
    reserved.slot.fail();
    ports.log?.(`[office] branch of ${input.agentId} could not be started: ${errorMessage(error)}`);
    return { ok: false, problem: "The branch could not be started" };
  }
}
