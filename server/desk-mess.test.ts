import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { MESS_AT, MESS_EVERY, createDeskMess, messLevel, readDirty } from "./desk-mess.js";
import type { DirectoryView } from "./hub.js";
import type { Exec } from "./repo-age.js";

const view = (agents: { id: string; workspaceId: string | null; status?: string }[]) =>
  ({
    agents: agents.map((agent) => ({ status: "running", ...agent })),
    workspaces: [],
    folders: { w1: "/work/api", w2: "/work/web", w3: "/work/api" },
  }) as unknown as DirectoryView;

function mess(counts: Record<string, number | null | Error>) {
  let at = 0;
  const changed = vi.fn();
  const dirty = vi.fn(async (folder: string) => {
    const count = counts[folder] ?? null;
    if (count instanceof Error) throw count;
    return count;
  });
  const desk = createDeskMess({ dirty, now: () => at, changed });
  return { desk, dirty, changed, counts, later: (ms: number) => (at += ms) };
}

test("the steps are the scene's own", () => {
  const scene = readFileSync(
    new URL("../vendor/my-office/src/office/world/desks.js", import.meta.url),
    "utf8",
  );
  const steps = /const MESS_AT = \[([^\]]+)\]/.exec(scene)?.[1];
  expect(steps?.split(",").map((step) => Number(step.trim()))).toEqual([...MESS_AT]);
  expect([0, 1, 5, 6, 15, 16, 40, 41, 900].map(messLevel)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
});

test("a checkout's uncommitted files are counted, a line of git's each", async () => {
  const calls: unknown[][] = [];
  const exec: Exec = async (command, args, options) => {
    calls.push([command, args, options.cwd, options.env.GIT_OPTIONAL_LOCKS]);
    return { stdout: " M a.ts\n?? b.ts\nR  c.ts -> d.ts\n", stderr: "" };
  };
  expect(await readDirty("/work/api", exec)).toBe(3);
  expect(calls).toEqual([["git", ["status", "--porcelain"], "/work/api", "0"]]);
  expect(await readDirty("/work/api", async () => ({ stdout: "", stderr: "" }))).toBe(0);
  expect(await readDirty("", exec)).toBeNull();
  expect(
    await readDirty("/tmp/plain", async () => {
      throw new Error("not a git repository");
    }),
  ).toBeNull();
});

test("each workspace with an agent carries its checkout's count, and a clean one carries none", async () => {
  const { desk, dirty, changed } = mess({ "/work/api": 7, "/work/web": 0 });
  desk.view(
    view([
      { id: "a1", workspaceId: "w1" },
      { id: "a2", workspaceId: "w2" },
      { id: "a3", workspaceId: "w3" },
      { id: "a4", workspaceId: null },
      { id: "a5", workspaceId: "unknown" },
    ]),
  );
  await desk.settled();
  // Two workspaces share a checkout: it is read once.
  expect(dirty.mock.calls).toEqual([["/work/api"], ["/work/web"]]);
  expect(desk.pub()).toEqual({ w1: 7, w3: 7 });
  expect(changed).toHaveBeenCalledTimes(1);
});

test("a count stands for a minute, then the next change of the directory reads it again", async () => {
  const { desk, dirty, changed, counts, later } = mess({ "/work/api": 2 });
  const agents = [{ id: "a1", workspaceId: "w1" }];
  desk.view(view(agents));
  desk.view(view(agents));
  await desk.settled();
  expect(dirty).toHaveBeenCalledTimes(1);

  counts["/work/api"] = 5;
  later(MESS_EVERY - 1);
  desk.view(view(agents));
  await desk.settled();
  expect(dirty).toHaveBeenCalledTimes(1);

  later(1);
  desk.view(view(agents));
  await desk.settled();
  expect(dirty).toHaveBeenCalledTimes(2);
  expect(desk.pub()).toEqual({ w1: 5 });
  // Two and five files are the same level: nothing to redraw.
  expect(changed).toHaveBeenCalledTimes(1);

  counts["/work/api"] = 6;
  later(MESS_EVERY);
  desk.view(view(agents));
  await desk.settled();
  expect(changed).toHaveBeenCalledTimes(2);

  // Committed: the desk is cleared.
  counts["/work/api"] = 0;
  later(MESS_EVERY);
  desk.view(view(agents));
  await desk.settled();
  expect(desk.pub()).toEqual({});
  expect(changed).toHaveBeenCalledTimes(3);
});

test("a checkout git cannot read has no mess, and one nobody works in is forgotten", async () => {
  const { desk, dirty, changed, later } = mess({
    "/work/api": new Error("spawn git ENOENT"),
    "/work/web": 9,
  });
  desk.view(
    view([
      { id: "a1", workspaceId: "w1" },
      { id: "a2", workspaceId: "w2" },
    ]),
  );
  await desk.settled();
  expect(desk.pub()).toEqual({ w2: 9 });

  // The agent of w2 is archived: its checkout is not read again, and comes back as new.
  desk.view(
    view([
      { id: "a1", workspaceId: "w1" },
      { id: "a2", workspaceId: "w2", status: "closed" },
    ]),
  );
  expect(desk.pub()).toEqual({});
  later(1);
  desk.view(view([{ id: "a2", workspaceId: "w2" }]));
  await desk.settled();
  expect(dirty.mock.calls.filter(([folder]) => folder === "/work/web")).toHaveLength(2);
  expect(desk.pub()).toEqual({ w2: 9 });
  expect(changed).toHaveBeenCalledTimes(2);

  desk.view(null);
  expect(desk.pub()).toEqual({});
});

test("a read still running is not asked for twice", async () => {
  let release: (count: number) => void = () => undefined;
  const slow = new Promise<number>((resolve) => (release = resolve));
  const dirty = vi.fn(() => slow);
  let at = 0;
  const desk = createDeskMess({ dirty, now: () => at, changed: () => undefined });
  const agents = [{ id: "a1", workspaceId: "w1" }];
  desk.view(view(agents));
  at += MESS_EVERY * 3;
  desk.view(view(agents));
  release(3);
  await desk.settled();
  expect(dirty).toHaveBeenCalledTimes(1);
  expect(desk.pub()).toEqual({ w1: 3 });
});
