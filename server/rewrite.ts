import {
  REWRITE_TEXT_MAX,
  cleanRewrite,
  rewriteCapable,
  rewriteSystem,
  wrapDraft,
  type RewriteLanguage,
} from "../shared/rewrite-text.js";
import type { RewriteResult } from "../shared/contracts.js";
import { lastAssistantText } from "./chat-service.js";

/** One rewrite at a time, this many an hour, and this long at most for the whole call. */
export const REWRITE_PER_HOUR = 20;
export const REWRITE_TIMEOUT_MS = 45_000;
const HOUR_MS = 3_600_000;
// A step that is not the model's own turn (finding the provider, starting, archiving) gets this.
const STEP_MS = 20_000;
const ARCHIVE_MS = 10_000;
// After a failed archive: wait, try again, wait longer, try a last time.
const ARCHIVE_RETRY_MS = [2_000, 4_000];
/**
 * A permission request can reach the hook after the agent is archived. Its id is still known
 * this long after, so the late request is refused too; then it is forgotten. An agent that
 * could not be archived at all stays known for an hour.
 */
export const REWRITE_RECOGNISED_AFTER_MS = 120_000;

/** Why the office refuses every request of a rewrite agent. */
export const REWRITE_REFUSED = "The office lets a rewrite use no tool.";
/** The label every rewrite agent carries, so a sweep finds what a stopped plugin left. */
export const REWRITE_LABEL = "office.rewrite";
/** The fixed title of the one background workspace and of each agent in it. */
export const REWRITE_TITLE = "Rewrite";

// Fixed texts: nothing a provider says, and nothing of the draft, reaches the client. Each has
// its words in the three languages.
export const REWRITE_AT_ONCE_PROBLEM = "A rewrite is already at work. Try again in a moment.";
export const REWRITE_NOT_CAPABLE_PROBLEM = "Rewrite cannot run on this provider.";
const PROBLEMS = {
  off: "Rewrite is off: no model is chosen for it.",
  empty: "There is nothing to rewrite.",
  busy: REWRITE_AT_ONCE_PROBLEM,
  tooMany: "20 rewrites were made in the last hour. Try again later.",
  timeout: "The rewrite took too long and was stopped.",
  failed: "The rewrite could not be made.",
  unavailable: "The model chosen for Rewrite is not available on this host.",
  notCapable: REWRITE_NOT_CAPABLE_PROBLEM,
  usedTool: "The rewrite tried to use a tool, so its answer was thrown away.",
} as const;
export const REWRITE_PROBLEMS: readonly string[] = Object.values(PROBLEMS);

type Code = Extract<RewriteResult, { ok: false }>["code"];
const no = (code: Code, problem: keyof typeof PROBLEMS = code as keyof typeof PROBLEMS) =>
  ({ ok: false, code, problem: PROBLEMS[problem] }) satisfies RewriteResult;

// Every built-in tool of Claude Code, by name. `--tools ""` already leaves none; the names are
// a second list in the options and a third in the flag settings.
const CLAUDE_TOOLS = [
  "Agent",
  "AskUserQuestion",
  "Bash",
  "BashOutput",
  "Edit",
  "EnterPlanMode",
  "ExitPlanMode",
  "Glob",
  "Grep",
  "KillBash",
  "KillShell",
  "ListMcpResources",
  "LS",
  "Monitor",
  "MultiEdit",
  "NotebookEdit",
  "NotebookRead",
  "Read",
  "ReadMcpResource",
  "Skill",
  "SlashCommand",
  "Task",
  "TaskOutput",
  "TaskStop",
  "TodoWrite",
  "ToolSearch",
  "WebFetch",
  "WebSearch",
  "Write",
];
// The host adds its own MCP server, named paseo, to every agent that is not internal: it holds
// create_agent, send_terminal_keys, respond_to_permission and the rest.
const PASEO_MCP = "paseo";
const CLAUDE_DENIED = [...CLAUDE_TOOLS, `mcp__${PASEO_MCP}`, `mcp__${PASEO_MCP}__*`];

/**
 * What a Claude rewrite agent is started with, so that it has no tool to call:
 * - `extraArgs.tools: ""` is the CLI's `--tools ""`, which the SDK documents as "disable all
 *   built-in tools" (`tools: []` in the SDK's own options);
 * - `extraArgs["strict-mcp-config"]` (`--strict-mcp-config`): only the MCP servers passed
 *   with the agent, none from the owner's `.mcp.json`, user settings or plugins;
 * - `extraArgs.settings` is the CLI's `--settings`, a flag-settings layer that the host merges
 *   in whole: `disableAllHooks` (the owner's hooks do not run) and `permissions.deny` of every
 *   tool name and of the host's paseo server;
 * - `disallowedTools` names the same, in the SDK's own option;
 * - `mcpServers.paseo` is a server that is not the host's: the host adds its own only when no
 *   server of that name is given (agent/runtime-mcp-config.ts, `withRuntimePaseoMcpServer`),
 *   so the real one is never configured. The address is a closed port.
 * No plan mode and no mode at all: the mode is the provider's default. The option schema is
 * strict, so nothing else can be passed, and nothing more is.
 */
export function claudeLockdown(): {
  options: { disallowedTools: string[]; extraArgs: Record<string, string | null> };
  mcpServers: Record<string, { type: "http"; url: string }>;
} {
  return {
    options: {
      disallowedTools: [...CLAUDE_DENIED],
      extraArgs: {
        tools: "",
        "strict-mcp-config": null,
        settings: JSON.stringify({
          disableAllHooks: true,
          permissions: { deny: CLAUDE_DENIED },
        }),
      },
    },
    mcpServers: { [PASEO_MCP]: { type: "http", url: "http://127.0.0.1:9/office-rewrite-none" } },
  };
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
  /** `provider/model`. */
  provider: string;
}

export interface RewritePorts {
  /** The settings now: an empty provider is off. */
  target(): RewriteTarget;
  /** Finds the provider on this host and its model; null when it is not installed or ready. */
  prepare(target: RewriteTarget): Promise<RewritePrepared | null>;
  /**
   * The one background workspace for rewrites, made once, in the office's own folder (checked
   * to hold no link on the way); a folder or workspace that cannot be trusted throws.
   */
  workspace(): Promise<{ workspaceId: string }>;
  /** Removes everything in that folder; throws when anything is left. */
  empty(): Promise<void>;
  /** The id of the next agent, chosen before it exists so the permission hook can know it. */
  newId(): string;
  create(input: {
    agentId: string;
    workspaceId: string;
    provider: string;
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
  /** Archives each rewrite agent the host still has, but those in `keep`. */
  sweep(keep: ReadonlySet<string>): Promise<void>;
  now(): number;
  /** A clock that does not jump: the hour's limit is counted on it when it is given. */
  mono?(): number;
  setTimeout(run: () => void, ms: number): () => void;
  log?(message: string): void;
}

export interface Rewriter {
  rewrite(input: {
    text: string;
    language: RewriteLanguage;
    photos: number;
    maxChars?: number;
  }): Promise<RewriteResult>;
  /** Whether the agent is a rewrite's: at work, or archived a moment ago. */
  isRewriteAgent(agentId: string): boolean;
  /** How many ids are held, for a test. */
  known(): number;
  /** Archives what an earlier run of the plugin left; once, and before the first rewrite. */
  sweep(): Promise<void>;
  /** The plugin is going: every rewrite agent still at work is cancelled and archived. */
  dispose(): Promise<void>;
}

interface Run {
  agentId: string;
  archived: boolean;
  tries: number;
  inflight: Promise<boolean> | null;
  retry: (() => void) | null;
}

class TimedOut extends Error {}

/**
 * Rewrites a draft on the model the owner chose, through a hidden agent that has no tool to use:
 * it is started with the provider's own options switched everything off (`claudeLockdown`), in a
 * workspace of its own that is hidden and emptied before and after each run, and as second and
 * third lines every permission it asks is refused by the hook and an answer from a turn that
 * touched any tool is thrown away. The agent is archived whatever happens. The draft is never
 * logged, and an error text of the provider's, which could hold it, is never returned or logged.
 */
export function createRewriter(ports: RewritePorts): Rewriter {
  const mono = () => (ports.mono ?? ports.now)();
  let busy = false;
  let disposed = false;
  let starts: number[] = [];
  let swept: Promise<void> | null = null;
  const active = new Set<Run>();
  // Id -> when it stops being known: null while the agent is at work or not yet archived.
  const ids = new Map<string, number | null>();

  function prune(): void {
    const now = ports.now();
    for (const [id, until] of ids) if (until !== null && until <= now) ids.delete(id);
  }

  /** Rejects with TimedOut when `work` has not answered in `ms`. */
  function within<T>(job: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const cancel = ports.setTimeout(() => reject(new TimedOut()), Math.max(0, ms));
      job.then(
        (value) => {
          cancel();
          resolve(value);
          return undefined;
        },
        (error: unknown) => {
          cancel();
          reject(error instanceof Error ? error : new Error("failed"));
        },
      );
    });
  }

  function attempt(run: Run): Promise<boolean> {
    if (run.archived) return Promise.resolve(true);
    run.tries += 1;
    run.inflight ??= (async () => {
      try {
        await within(ports.archive(run.agentId), ARCHIVE_MS);
        run.archived = true;
        return true;
      } catch {
        ports.log?.(`[office] the rewrite agent ${run.agentId} could not be archived`);
        return false;
      } finally {
        run.inflight = null;
      }
    })();
    return run.inflight;
  }

  function retire(run: Run, after: number): void {
    run.retry?.();
    run.retry = null;
    ids.set(run.agentId, ports.now() + after);
    active.delete(run);
  }

  /** One try now; a failure is tried again later, three tries in all. */
  async function archive(run: Run): Promise<void> {
    if (await attempt(run)) {
      retire(run, REWRITE_RECOGNISED_AFTER_MS);
      return;
    }
    const wait = ARCHIVE_RETRY_MS[run.tries - 1];
    if (wait === undefined || disposed) {
      retire(run, HOUR_MS);
      return;
    }
    run.retry = ports.setTimeout(() => {
      run.retry = null;
      void archive(run);
    }, wait);
  }

  async function stop(run: Run): Promise<void> {
    try {
      await within(ports.cancel(run.agentId), STEP_MS);
    } catch {
      ports.log?.(`[office] the rewrite agent ${run.agentId} could not be cancelled`);
    }
  }

  /** What a run needs before its agent exists, or the result that ends it. */
  async function prepare(
    target: RewriteTarget,
    left: () => number,
  ): Promise<{ workspaceId: string; provider: string } | RewriteResult> {
    try {
      try {
        await within(sweepOnce(), left());
      } catch (error) {
        // A sweep that hangs is asked for again by the next rewrite, not waited on for ever.
        if (error instanceof TimedOut) swept = null;
        throw error;
      }
      const prepared = await within(ports.prepare(target), left());
      if (prepared === null) return no("failed", "unavailable");
      const { workspaceId } = await within(ports.workspace(), left());
      await within(ports.empty(), left());
      return { workspaceId, provider: prepared.provider };
    } catch (error) {
      if (error instanceof TimedOut) return no("timeout");
      ports.log?.("[office] a rewrite could not be prepared");
      return no("failed");
    }
  }

  /** The agent's one turn, read from its timeline; the run's agent is archived by the caller. */
  async function converse(
    run: Run,
    start: Parameters<RewritePorts["create"]>[0],
    maxChars: number | undefined,
    left: () => number,
  ): Promise<RewriteResult> {
    try {
      await within(ports.create(start), left());
    } catch (error) {
      // The agent may exist or appear later: whatever archive ran before is not enough.
      run.archived = false;
      if (error instanceof TimedOut) {
        await stop(run);
        return no("timeout");
      }
      ports.log?.(`[office] the rewrite agent ${run.agentId} could not be started`);
      return no("failed");
    }
    // An archive begun by a stopping plugin may have come before the agent existed.
    run.archived = false;
    let status: Awaited<ReturnType<RewritePorts["wait"]>>["status"];
    try {
      const ms = Math.max(1, left());
      status = (await within(ports.wait(run.agentId, ms), ms + 2_000)).status;
    } catch (error) {
      if (error instanceof TimedOut) {
        await stop(run);
        return no("timeout");
      }
      ports.log?.(`[office] waiting for the rewrite agent ${run.agentId} failed`);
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
      items = await within(ports.timeline(run.agentId), STEP_MS);
    } catch {
      ports.log?.(`[office] the rewrite agent ${run.agentId} could not be read`);
      return no("failed");
    }
    // From the timeline, never from what the model says about itself.
    if (items.some((item) => !SPOKEN.has(item.type))) return no("usedTool");
    const said = cleanRewrite(lastAssistantText(items) ?? "", maxChars);
    return said === "" ? no("failed") : { ok: true, text: said };
  }

  async function runRewrite(
    text: string,
    input: { language: RewriteLanguage; photos: number; maxChars?: number },
    target: RewriteTarget,
  ): Promise<RewriteResult> {
    const started = mono();
    const left = () => REWRITE_TIMEOUT_MS - (mono() - started);
    const ready = await prepare(target, left);
    if ("ok" in ready) return ready;
    if (disposed) return no("failed");
    starts.push(mono());
    // Chosen, and known to the hook, before the agent exists: no request can come first.
    const agentId = ports.newId();
    const run: Run = { agentId, archived: false, tries: 0, inflight: null, retry: null };
    ids.set(agentId, null);
    active.add(run);
    try {
      return await converse(
        run,
        {
          agentId,
          workspaceId: ready.workspaceId,
          provider: ready.provider,
          systemPrompt: rewriteSystem(input.language, input.maxChars),
          prompt: wrapDraft(text, input.photos),
        },
        input.maxChars,
        left,
      );
    } finally {
      await archive(run);
      // Nothing of this run is left for the next one to read.
      try {
        await within(ports.empty(), STEP_MS);
      } catch {
        ports.log?.("[office] the rewrite folder could not be emptied");
      }
    }
  }

  function sweepOnce(): Promise<void> {
    swept ??= (async () => {
      try {
        await ports.sweep(new Set(ids.keys()));
      } catch {
        ports.log?.("[office] leftover rewrite agents could not be swept");
      }
    })();
    return swept;
  }

  return {
    async rewrite(input) {
      const target = ports.target();
      if (target.provider.trim() === "") return no("off");
      if (!rewriteCapable(target.provider.trim())) return no("failed", "notCapable");
      const text = input.text.trim().slice(0, REWRITE_TEXT_MAX);
      if (text === "") return no("empty");
      if (disposed) return no("failed");
      if (busy) return no("busy");
      starts = starts.filter((at) => at > mono() - HOUR_MS);
      if (starts.length >= REWRITE_PER_HOUR) return no("tooMany");
      prune();
      busy = true;
      try {
        return await runRewrite(text, input, { ...target, provider: target.provider.trim() });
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
    sweep: sweepOnce,
    async dispose() {
      disposed = true;
      await Promise.all(
        [...active].map(async (run) => {
          run.retry?.();
          run.retry = null;
          await stop(run);
          for (let tries = 0; tries < 3 && !(await attempt(run)); tries += 1) {
            // Tried at once, without waiting: the plugin is going.
          }
          retire(run, run.archived ? REWRITE_RECOGNISED_AFTER_MS : HOUR_MS);
        }),
      );
    },
  };
}
