import type { CleanupResult } from "../../shared/contracts.js";
import { errorMessage } from "../errors.js";
import type { DirectoryView } from "../hub.js";
import type { Clock } from "../timers.js";

const HOUR_MS = 3_600_000;
/** How often the directory's last view is looked at again: an idle agent's view changes nothing. */
export const IDLE_TICK_MS = 60_000;
/** A close that failed is tried again after this long at the earliest. */
export const RETRY_MS = HOUR_MS;
/**
 * At most this many closes start in any window of this length, a view's own or a tick's: a first
 * run after a long absence does not close every session in one sweep.
 */
export const CLOSES_PER_WINDOW = 3;
export const CLOSE_WINDOW_MS = 10 * 60_000;

/** What the host says of an agent when it is asked fresh, just before a close. */
export interface IdleCloseAgent {
  status: string;
  /** The agent's last change as the host has it now: the view's `idleSince` for the same spell. */
  idleSince: string | undefined;
  /**
   * Nothing keeps the office off it: no request waiting, no turn or background work going, no
   * attention to give, not archived, not a sub-agent, and not one of the office's own helpers
   * (the stand-up writer, a branch or a rewrite, which the host marks internal or background).
   */
  available: boolean;
  /** It has a saved session, so its next prompt resumes it. */
  closable: boolean;
}

export interface IdleCloserPorts {
  clock: Clock;
  /** The setting's hours; null when off. */
  after(): number | null;
  /** Whether the host can close a runtime and, on a Mac, the owner's clean-up switch is on. */
  allowed(): boolean;
  /** Whether a lobby or duty task is claimed by the agent; true while the boards are unread. */
  claimed(agentId: string): boolean;
  /** Null when the host does not know the agent. */
  read(agentId: string): Promise<IdleCloseAgent | null>;
  /** The idle path of the clean-up, which closes the runtime and signals nothing. */
  closeRuntime(agentId: string): Promise<CleanupResult>;
  log(message: string): void;
}

/**
 * Whether the host may close an idle session unasked: it holds the Paseo API, its SDK can close a
 * runtime, and on a Mac the owner switched clean-up on, since this must not be a way round that.
 */
export function idleCloseAllowed(host: {
  held: boolean;
  canCloseRuntime: boolean;
  platform: string;
  macCleanup: boolean;
}): boolean {
  return host.held && host.canCloseRuntime && (host.platform !== "darwin" || host.macCleanup);
}

export interface IdleCloser {
  /** The directory's view, each time it changes; null while there is none. */
  view(view: DirectoryView | null): void;
  /** The setting, or whether the host may close, changed: it is looked at again, off stops it. */
  settingsChanged(): void;
  stop(): void;
}

/** One agent's idle spell: from its `idleSince` until it works again. */
interface Spell {
  /** The `idleSince` text that names the spell. */
  since: string;
  /** When it is counted from, in ms. */
  from: number;
  /** A close was made: not again for this spell. */
  closed: boolean;
  /** A failed close is not tried again before this. */
  retryAt: number;
  failureLogged: boolean;
}

/**
 * Closes the runtime of a session left idle for the owner's hours, through the clean-up's idle
 * path, where the host can. Nothing here signals a process or touches a closed agent's leftovers.
 *
 * What "idle for N hours" means: counted by the wall clock from the agent's `idleSince`, but only
 * from when this process started to watch with the setting on. An agent whose `idleSince` is
 * older than that (a restart, or the setting just switched on) is counted from when it was first
 * seen idle, so a restart never makes every agent look idle for days. A sleep counts: the agent
 * did sit idle through it. An `idleSince` that is missing, zero, in the future or unreadable
 * closes nothing.
 */
export function createIdleCloser(ports: IdleCloserPorts): IdleCloser {
  const { clock } = ports;
  let latest: DirectoryView | null = null;
  let cancelTick: (() => void) | null = null;
  let sweeping = false;
  let stopped = false;
  // Set while the setting is effective; what came before it is not held against an agent.
  let armedAt: number | null = null;
  const spells = new Map<string, Spell>();
  // When each close was started, within the window.
  let started: number[] = [];

  /** The hours now in force, or null; the first time they are in force starts the count. */
  function armed(): number | null {
    const hours = ports.allowed() ? ports.after() : null;
    if (hours === null) {
      armedAt = null;
      spells.clear();
      started = [];
      return null;
    }
    armedAt ??= clock.now();
    return hours;
  }

  function track(view: DirectoryView, now: number): void {
    const seen = new Set<string>();
    for (const agent of view.agents) {
      const idleMs = agent.idleSince === undefined ? Number.NaN : Date.parse(agent.idleSince);
      const valid = Number.isFinite(idleMs) && idleMs > 0 && idleMs <= now;
      if (agent.status !== "idle" || agent.idleSince === undefined || !valid) continue;
      seen.add(agent.id);
      if (spells.get(agent.id)?.since === agent.idleSince) continue;
      const from = idleMs >= (armedAt ?? now) ? idleMs : now;
      spells.set(agent.id, {
        since: agent.idleSince,
        from,
        closed: false,
        retryAt: 0,
        failureLogged: false,
      });
    }
    for (const id of spells.keys()) if (!seen.has(id)) spells.delete(id);
  }

  async function close(id: string, spell: Spell, hours: number): Promise<void> {
    let result: CleanupResult;
    try {
      result = await ports.closeRuntime(id);
    } catch (error) {
      result = { agentId: id, ok: false, error: errorMessage(error) };
    }
    // Gone from the spells while it waited: the agent worked, or the setting went off.
    if (spells.get(id) !== spell) return;
    if (result.ok) {
      spell.closed = true;
      ports.log(`[office] closed idle session ${id} after ${hours} hours idle`);
      return;
    }
    spell.retryAt = clock.now() + RETRY_MS;
    if (spell.failureLogged) return;
    spell.failureLogged = true;
    ports.log(
      `[office] could not close idle session ${id}: ${result.error ?? "no reason given"}; trying again in an hour at the earliest`,
    );
  }

  /** The agent as the host has it now: only then is it closed. */
  async function stillIdle(id: string, spell: Spell): Promise<boolean> {
    let fresh: IdleCloseAgent | null;
    try {
      fresh = await ports.read(id);
    } catch {
      return false;
    }
    return (
      fresh !== null &&
      spells.get(id) === spell &&
      fresh.status === "idle" &&
      fresh.available &&
      fresh.closable &&
      fresh.idleSince === spell.since &&
      !ports.claimed(id)
    );
  }

  async function sweep(): Promise<void> {
    if (sweeping || latest === null) return;
    sweeping = true;
    try {
      const hours = armed();
      if (hours === null) return;
      track(latest, clock.now());
      const due = latest.agents
        .filter((agent) => agent.permissions.length === 0 && !ports.claimed(agent.id))
        .flatMap((agent) => {
          const spell = spells.get(agent.id);
          return spell === undefined ? [] : [{ id: agent.id, spell }];
        })
        .sort((a, b) => a.spell.from - b.spell.from);
      for (const { id, spell } of due) {
        const now = clock.now();
        started = started.filter((at) => now - at < CLOSE_WINDOW_MS);
        if (started.length >= CLOSES_PER_WINDOW) break;
        if (spell.closed || now < spell.retryAt || now - spell.from < hours * HOUR_MS) continue;
        if (!(await stillIdle(id, spell))) continue;
        // The owner may have switched it off while the read was under way.
        if (armed() === null || spells.get(id) !== spell) break;
        started.push(clock.now());
        await close(id, spell, hours);
      }
    } finally {
      sweeping = false;
    }
  }

  function tick(): void {
    cancelTick = null;
    schedule();
    void sweep();
  }

  /** The next look, while there is a view and the setting is in force. */
  function schedule(): void {
    if (stopped || cancelTick !== null || latest === null || armed() === null) return;
    cancelTick = clock.setTimeout(tick, IDLE_TICK_MS);
  }

  function cancel(): void {
    cancelTick?.();
    cancelTick = null;
  }

  function look(): void {
    if (armed() === null) cancel();
    else schedule();
    void sweep();
  }

  return {
    view(view) {
      latest = view;
      if (view === null) {
        cancel();
        spells.clear();
        armedAt = null;
        return;
      }
      look();
    },
    settingsChanged: look,
    stop() {
      stopped = true;
      latest = null;
      cancel();
    },
  };
}
