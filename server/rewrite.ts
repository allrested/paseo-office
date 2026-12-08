import {
  REWRITE_TEXT_MAX,
  cleanRewrite,
  rewriteSystem,
  wrapDraft,
  type RewriteLanguage,
} from "../shared/rewrite-text.js";
import type { RewriteResult } from "../shared/contracts.js";
import { lastAssistantText } from "./chat-service.js";
import type { ProviderModes } from "./writer-mode.js";

/** One rewrite at a time, this many an hour, and this long at most. */
export const REWRITE_PER_HOUR = 20;
export const REWRITE_TIMEOUT_MS = 45_000;
const HOUR_MS = 3_600_000;
/**
 * A permission request can reach the hook after the agent is archived. Its id is still known
 * this long after, so the late request is refused too; then it is forgotten.
 */
export const REWRITE_RECOGNISED_AFTER_MS = 120_000;

/** Why the office refuses every request of a rewrite agent. */
export const REWRITE_REFUSED = "The office lets a rewrite use no tool.";

// Fixed texts: nothing a provider says, and nothing of the draft, reaches the client. Each has
// its words in the three languages.
export const REWRITE_AT_ONCE_PROBLEM = "A rewrite is already at work. Try again in a moment.";
const PROBLEMS = {
  off: "Rewrite is off: no model is chosen for it.",
  empty: "There is nothing to rewrite.",
  busy: REWRITE_AT_ONCE_PROBLEM,
  tooMany: "20 rewrites were made in the last hour. Try again later.",
  timeout: "The rewrite took too long and was stopped.",
  failed: "The rewrite could not be made.",
  unavailable: "The model chosen for Rewrite is not available on this host.",
  usedTool: "The rewrite tried to use a tool, so its answer was thrown away.",
} as const;
export const REWRITE_PROBLEMS: readonly string[] = Object.values(PROBLEMS);

type Code = Exclude<Extract<RewriteResult, { ok: false }>["code"], never>;
const no = (code: Code, problem: keyof typeof PROBLEMS = code as keyof typeof PROBLEMS) =>
  ({ ok: false, code, problem: PROBLEMS[problem] }) satisfies RewriteResult;

// Modes that read only, then none that edits or skips asking.
const READ_ONLY_MODES = ["plan", "read-only", "readonly"];
const NOT_RESTRICTED = /bypass|full|edit|accept|yolo|danger/i;

/**
 * The most restricted mode the provider offers: its plan or read-only mode; else its default
 * unless that one edits or skips asking, else the first that does not; else none (the provider's
 * own default). Whatever the mode, the office refuses every request the agent makes.
 */
export function rewriteMode(provider: ProviderModes): string | undefined {
  const ids = (provider.modes ?? []).map((mode) => mode.id);
  const readOnly = READ_ONLY_MODES.find((id) => ids.includes(id));
  if (readOnly !== undefined) return readOnly;
  const fallback = provider.defaultModeId;
  if (fallback && !NOT_RESTRICTED.test(fallback)) return fallback;
  return ids.find((id) => !NOT_RESTRICTED.test(id));
}

// What a timeline holds when the model only talked. Anything else (a tool call, a sub-agent, a
// plan or to-do it wrote through a tool, a plugin's item, one this code does not know) throws
// the answer away.
const SPOKEN = new Set([
  "user_message",
  "assistant_message",
  "reasoning",
  "thread_started",
  "notification",
  "compaction",
  "error",
]);

export interface RewriteTarget {
  provider: string;
  model: string;
}

export interface RewritePrepared {
  /** The office's own empty folder, made. */
  folder: string;
  /** `provider/model`. */
  provider: string;
  modeId?: string;
}

export interface RewritePorts {
  /** The settings now: an empty provider is off. */
  target(): RewriteTarget;
  /** Makes the folder and finds the provider on this host; null when it is not installed or ready. */
  prepare(target: RewriteTarget): Promise<RewritePrepared | null>;
  /** The id of the next agent, chosen before it exists so the permission hook can know it. */
  newId(): string;
  create(input: {
    agentId: string;
    folder: string;
    provider: string;
    modeId?: string;
    systemPrompt: string;
    prompt: string;
  }): Promise<void>;
  /** Resolves when the turn finishes, needs a permission or `ms` have passed. */
  wait(
    agentId: string,
    ms: number,
  ): Promise<{ status: "idle" | "error" | "permission" | "timeout" }>;
  cancel(agentId: string): Promise<void>;
  /** The agent's whole timeline, oldest first; throws when it cannot be read whole. */
  timeline(agentId: string): Promise<readonly { type: string; text?: unknown }[]>;
  archive(agentId: string): Promise<void>;
  now(): number;
  log?(message: string): void;
}

export interface Rewriter {
  rewrite(input: {
    text: string;
    language: RewriteLanguage;
    photos: number;
  }): Promise<RewriteResult>;
  /** Whether the agent is a rewrite's: at work, or archived a moment ago. */
  isRewriteAgent(agentId: string): boolean;
  /** How many ids are held, for a test. */
  known(): number;
  /** The plugin is going: every rewrite agent still at work is cancelled and archived. */
  dispose(): Promise<void>;
}

interface Run {
  agentId: string;
  archiving: Promise<void> | null;
}

/**
 * Rewrites a draft on the model the owner chose, through a hidden agent that can do nothing: every
 * permission it asks is refused by the hook, it starts in the most restricted mode in a folder
 * with nothing in it, and an answer from a turn that touched any tool is thrown away. The agent
 * is archived whatever happens. The draft is never logged, and an error text of the provider's,
 * which could hold it, is never returned or logged.
 */
export function createRewriter(ports: RewritePorts): Rewriter {
  let busy = false;
  let disposed = false;
  let starts: number[] = [];
  const active = new Set<Run>();
  // Id -> when it stops being known: null while the agent is at work.
  const ids = new Map<string, number | null>();

  function prune(): void {
    const now = ports.now();
    for (const [id, until] of ids) if (until !== null && until <= now) ids.delete(id);
  }

  function archive(run: Run): Promise<void> {
    run.archiving ??= (async () => {
      try {
        await ports.archive(run.agentId);
      } catch {
        ports.log?.(`[office] the rewrite agent ${run.agentId} could not be archived`);
      }
      ids.set(run.agentId, ports.now() + REWRITE_RECOGNISED_AFTER_MS);
      active.delete(run);
    })();
    return run.archiving;
  }

  async function stop(run: Run): Promise<void> {
    try {
      await ports.cancel(run.agentId);
    } catch {
      ports.log?.(`[office] the rewrite agent ${run.agentId} could not be cancelled`);
    }
  }

  async function work(
    text: string,
    language: RewriteLanguage,
    photos: number,
    target: RewriteTarget,
  ): Promise<RewriteResult> {
    let prepared: RewritePrepared | null;
    try {
      prepared = await ports.prepare(target);
    } catch {
      ports.log?.("[office] a rewrite could not find its provider");
      return no("failed");
    }
    if (prepared === null) return no("failed", "unavailable");
    if (disposed) return no("failed");
    starts.push(ports.now());
    // Chosen, and known to the hook, before the agent exists: no request can come first.
    const agentId = ports.newId();
    const run: Run = { agentId, archiving: null };
    ids.set(agentId, null);
    active.add(run);
    try {
      try {
        await ports.create({
          agentId,
          folder: prepared.folder,
          provider: prepared.provider,
          ...(prepared.modeId ? { modeId: prepared.modeId } : {}),
          systemPrompt: rewriteSystem(language),
          prompt: wrapDraft(text, photos),
        });
      } catch {
        ports.log?.(`[office] the rewrite agent ${agentId} could not be started`);
        return no("failed");
      }
      let status: Awaited<ReturnType<RewritePorts["wait"]>>["status"];
      try {
        status = (await ports.wait(agentId, REWRITE_TIMEOUT_MS)).status;
      } catch {
        ports.log?.(`[office] waiting for the rewrite agent ${agentId} failed`);
        return no("failed");
      }
      if (disposed) return no("failed");
      if (status === "timeout") {
        await stop(run);
        return no("timeout");
      }
      // It stopped to ask for a tool: the hook refuses it, and the answer is not trusted.
      if (status === "permission") {
        await stop(run);
        return no("usedTool");
      }
      if (status === "error") return no("failed");
      let items: Awaited<ReturnType<RewritePorts["timeline"]>>;
      try {
        items = await ports.timeline(agentId);
      } catch {
        ports.log?.(`[office] the rewrite agent ${agentId} could not be read`);
        return no("failed");
      }
      // From the timeline, never from what the model says about itself.
      if (items.some((item) => !SPOKEN.has(item.type))) return no("usedTool");
      const said = cleanRewrite(lastAssistantText(items) ?? "");
      return said === "" ? no("failed") : { ok: true, text: said };
    } finally {
      await archive(run);
    }
  }

  return {
    async rewrite(input) {
      const target = ports.target();
      if (target.provider.trim() === "") return no("off");
      const text = input.text.trim().slice(0, REWRITE_TEXT_MAX);
      if (text === "") return no("empty");
      if (disposed) return no("failed");
      if (busy) return no("busy");
      starts = starts.filter((at) => at > ports.now() - HOUR_MS);
      if (starts.length >= REWRITE_PER_HOUR) return no("tooMany");
      prune();
      busy = true;
      try {
        return await work(text, input.language, input.photos, target);
      } finally {
        busy = false;
      }
    },
    isRewriteAgent(agentId) {
      prune();
      return ids.has(agentId);
    },
    known() {
      prune();
      return ids.size;
    },
    async dispose() {
      disposed = true;
      await Promise.all(
        [...active].map(async (run) => {
          await stop(run);
          await archive(run);
        }),
      );
    },
  };
}
