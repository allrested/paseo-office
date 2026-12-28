import { isHelperAgent } from "../shared/helper-text.js";
import type { LifeEvent } from "../shared/contracts.js";
import { trophyProgress, type Trophies } from "../shared/trophies.js";
import { createDeskMess, messLevel } from "./desk-mess.js";
import type { DirectoryView } from "./hub.js";
import type { Tenure } from "./tenure.js";

type Snapshot = Omit<LifeEvent, "type">;
export function createLifeFeed(deps: {
  tenure: Tenure;
  age(folder: string): Promise<string | null>;
  /** A checkout's uncommitted files, for the mess on its agents' desks; null when git cannot say. */
  dirty(folder: string): Promise<number | null>;
  /** The trophy shelf as it is now (server/trophies.ts). */
  trophies(): Trophies;
  lift: { pub(now: number): LifeEvent["lift"] };
  days(): { days: number; choices: number[] };
  now(): number;
  emit(snapshot: Snapshot): void;
}) {
  const teams = new Map<string, string>();
  const live = new Set<string>();
  const ages = new Map<string, string | null>();
  const pending = new Map<string, Promise<void>>();
  const folderTeams = new Map<string, Set<string>>();
  let connected = false;
  /** The name each workspace went by at the last view, to tell a rename. */
  const shown = new Map<string, string>();
  /** Workspaces whose shown name's entry this feed made, while they went by it, in this run. */
  const made = new Set<string>();
  let queuedAge = Promise.resolve();
  const mess = createDeskMess({ dirty: deps.dirty, now: deps.now, changed });
  /** Milestones reached and not yet told to the floor. */
  let fresh: string[] = [];
  function snapshot(): Snapshot {
    const born = new Map<string, string>();
    // Map insertion order keeps the first answer when workspaces share a team name.
    for (const [folder, date] of ages) {
      if (!date) continue;
      for (const name of folderTeams.get(folder) ?? []) if (!born.has(name)) born.set(name, date);
    }
    return {
      born: Object.fromEntries(born),
      dirty: mess.pub(),
      trophies: deps.trophies(),
      tenure: { ...deps.days(), projects: deps.tenure.list(live) },
      lift: deps.lift.pub(deps.now()),
    };
  }
  let previous = "";
  function changed() {
    const next = snapshot();
    // Streaming timestamps and counters would redraw the floor on each directory pulse.
    // The scenes act on transitions. A new subscriber still gets the full current ledger.
    const projects = next.tenure.projects
      .map((p) =>
        JSON.stringify([p.name, p.due, p.farewell, p.back, p.intern, p.ready, p.official]),
      )
      .sort();
    // A desk's mess is drawn in steps: a count that stays within one changes nothing on the floor.
    const levels = Object.entries(next.dirty).map(([id, count]) => [id, messLevel(count)]);
    const key = JSON.stringify([
      next.born,
      projects,
      { ...next.lift, left: next.lift.left > 0 },
      levels,
      // The totals rise at every tool call: the floor hears of a trophy, and of the way to the
      // next one in twentieths.
      Object.keys(next.trophies.earned),
      trophyProgress(next.trophies),
    ]);
    if (key !== previous) {
      previous = key;
      deps.emit(fresh.length > 0 ? { ...next, fresh } : next);
      fresh = [];
    }
  }
  async function readAge(folder: string) {
    try {
      ages.set(folder, await deps.age(folder));
      changed();
    } catch {
      ages.set(folder, null);
    } finally {
      pending.delete(folder);
    }
  }
  function readFolders(view: DirectoryView, names: ReadonlyMap<string, string>) {
    for (const [id, folder] of Object.entries(view.folders ?? {})) {
      const name = names.get(id);
      if (!name) continue;
      const atFolder = folderTeams.get(folder) ?? new Set<string>();
      atFolder.add(name);
      folderTeams.set(folder, atFolder);
      if (ages.has(folder) || pending.has(folder)) continue;
      queuedAge = queuedAge.then(() => readAge(folder));
      pending.set(folder, queuedAge);
    }
  }
  /**
   * A workspace that goes by another name since the last view is the same team: its tenure goes
   * with it, so a rename makes nobody an intern again. When the new name has an entry of its own (a
   * team's name handed back), that team is back. The name the workspace showed in between is left
   * to nobody only when this feed made its entry for that workspace today and nobody else goes by
   * it: an entry with days or a start before this run is a team's history, and stays.
   */
  function followRenames(names: ReadonlyMap<string, string>) {
    const inView = new Set(names.values());
    for (const id of made) if (!names.has(id)) made.delete(id);
    const today = new Date(deps.now()).toLocaleDateString("sv");
    for (const [id, name] of names) {
      const before = shown.get(id);
      if (before !== undefined && before !== name) {
        const left = deps.tenure.rename(before, name) ? null : deps.tenure.get(before);
        if (
          left &&
          made.has(id) &&
          left.days <= 1 &&
          left.lastDay === today &&
          deps.tenure.get(name) !== null &&
          !inView.has(before)
        )
          deps.tenure.forget(before);
        made.delete(id);
      }
      shown.set(id, name);
    }
  }
  /** An entry the ledger made just now belongs to the workspaces going by its name. */
  function noteMade(name: string, touched: ReturnType<Tenure["touch"]>) {
    if (touched !== "new") return;
    for (const [id, shownName] of shown) if (shownName === name) made.add(id);
  }
  return {
    snapshot,
    async settled() {
      await Promise.all(pending.values());
      await mess.settled();
    },
    view(view: DirectoryView | null) {
      live.clear();
      teams.clear();
      folderTeams.clear();
      mess.view(view);
      connected = !!view;
      if (!view) {
        changed();
        return;
      }
      const names = new Map(view.workspaces.map((w) => [w.id, w.name]));
      followRenames(names);
      const at = deps.now();
      const today = new Date(at).toDateString();
      const seeds = new Map(
        [...names.values()].map((name) => [name, { first: at, days: new Set([today]) }]),
      );
      // A prompt helper is no member of a team.
      const members = view.agents.filter((agent) => !isHelperAgent(agent));
      const agents = new Map(members.map((a) => [a.id, a]));
      const active = new Set<string>();
      for (const agent of members) {
        let parent = agent;
        const visited = new Set<string>();
        while (parent.parentAgentId && !visited.has(parent.id)) {
          visited.add(parent.id);
          const next = agents.get(parent.parentAgentId);
          if (!next) break;
          parent = next;
        }
        // A roster teammate's turns count for its team, whatever its workspace.
        const name =
          agent.team ?? names.get(agent.workspaceId ?? "") ?? names.get(parent.workspaceId ?? "");
        if (!name) continue;
        if (!seeds.has(name)) seeds.set(name, { first: at, days: new Set([today]) });
        teams.set(agent.id, name);
        if (agent.status === "closed") continue;
        live.add(name);
        if (agent.status !== "idle") active.add(name);
        const seed = seeds.get(name),
          first = Date.parse(agent.createdAt);
        if (seed && Number.isFinite(first)) {
          seed.first = Math.min(seed.first, first);
          seed.days.add(new Date(first).toDateString());
        }
      }
      // The directory tells its agents first and its workspaces after: a ledger seeded before
      // the workspaces would hold nobody, and every team already there would come in as an intern.
      if (view.workspaces.length > 0 && !deps.tenure.seeded())
        deps.tenure.seed(
          [...seeds].map(([name, s]) => ({ name, first: s.first, daysSeen: s.days.size })),
        );
      for (const name of active) noteMade(name, deps.tenure.touch(name, { at }));
      readFolders(view, names);
      changed();
    },
    /** Milestones were reached just now: the floor is told at once, for the party. */
    earned(ids: readonly string[]) {
      fresh.push(...ids);
      changed();
    },
    /** A team now goes by `to`: its tenure goes with it, before the directory says so. */
    renamed(from: string, to: string) {
      if (deps.tenure.rename(from, to)) changed();
    },
    async turnEnded(id: string, lookup?: () => Promise<string | null>) {
      const name = teams.get(id) ?? (await lookup?.());
      if (name) {
        noteMade(name, deps.tenure.touch(name, { at: deps.now(), turn: true }));
        changed();
      }
    },
    write({ op, name }: { op: "official" | "farewell"; name: string }) {
      const ok =
        connected &&
        (op === "official"
          ? deps.tenure.markOfficial(name)
          : deps.tenure.markFarewell(name, live.has(name)));
      if (ok) changed();
      return { ok };
    },
  };
}
