import { expect, test } from "vitest";
import type { Paseo, PaseoHolder } from "../paseo-holder.js";
import { liveCleanupPorts, liveIdleReader, liveMachinePorts } from "./live-ports.js";

/** A holder whose agent handles are `handle`; a handle with `closeRuntime` is a host's whose SDK has it. */
function holderOf(handle: object, refs: string[] = []): PaseoHolder {
  const paseo = {
    agents: {
      ref: (id: string) => {
        refs.push(id);
        return handle;
      },
    },
  } as unknown as Paseo;
  return {
    remember: () => undefined,
    require: () => paseo,
    held: () => true,
    wait: async () => paseo,
  };
}

test("a host with closeRuntime closes through the agent's handle", async () => {
  const closed: string[] = [];
  const refs: string[] = [];
  const ports = liveCleanupPorts(
    holderOf(
      {
        id: "a1",
        async closeRuntime(this: { id: string }) {
          closed.push(this.id);
        },
      },
      refs,
    ),
  );
  expect(ports.canCloseRuntime()).toBe(true);
  await ports.closeRuntime("a1");
  expect(closed).toEqual(["a1"]);
});

test("a host without closeRuntime cannot close, and says so", async () => {
  const ports = liveCleanupPorts(holderOf({ refresh: async () => null }));
  expect(ports.canCloseRuntime()).toBe(false);
  await expect(ports.closeRuntime("a1")).rejects.toThrow(
    "This host cannot close an agent's runtime",
  );
});

function snapshot(id: string, patch: object) {
  return { id, title: null, status: "idle", updatedAt: "2026-11-18T08:00:00.000Z", ...patch };
}

test("a live agent can be closed when it has a saved session and no request waits on it", async () => {
  const entries = [
    { agent: snapshot("saved", { persistence: { provider: "x" }, pendingPermissions: [] }) },
    { agent: snapshot("unsaved", { persistence: null, pendingPermissions: [] }) },
    { agent: snapshot("asking", { persistence: {}, pendingPermissions: [{ id: "p" }] }) },
    { agent: snapshot("bare", {}) },
  ];
  const paseo = {
    agents: { list: async () => ({ entries, pageInfo: { hasMore: false, nextCursor: null } }) },
  } as unknown as Paseo;
  const holder: PaseoHolder = {
    remember: () => undefined,
    require: () => paseo,
    held: () => true,
    wait: async () => paseo,
  };
  const live = await liveMachinePorts(holder, () => 0).liveAgents();
  expect(live.map((agent) => [agent.id, agent.closable])).toEqual([
    ["saved", true],
    ["unsaved", false],
    ["asking", false],
    ["bare", false],
  ]);
});

test("the agent a clean-up reads carries whether a request waits on the owner", async () => {
  const agent = (pendingPermissions: unknown[]) => ({
    id: "a1",
    title: null,
    status: "idle",
    updatedAt: "2026-01-01T00:00:00.000Z",
    persistence: {},
    pendingPermissions,
  });
  const read = async (pendingPermissions: unknown[]) =>
    liveCleanupPorts(
      holderOf({ refresh: async () => ({ agent: agent(pendingPermissions) }) }),
    ).agent("a1");
  expect(await read([])).toEqual({ status: "idle", resumable: true, pending: false });
  expect(await read([{ id: "p" }])).toEqual({ status: "idle", resumable: true, pending: true });
});

test("the agent an idle close reads is fresh, and only an agent the office has no claim on is available", async () => {
  const base = {
    id: "a1",
    title: "Billing",
    status: "idle",
    updatedAt: "2026-01-01T00:00:00.000Z",
    persistence: {},
    pendingPermissions: [] as unknown[],
  };
  const read = async (patch: object) =>
    liveIdleReader(holderOf({ refresh: async () => ({ agent: { ...base, ...patch } }) }))("a1");
  expect(await read({})).toEqual({
    status: "idle",
    idleSince: "2026-01-01T00:00:00.000Z",
    available: true,
    closable: true,
  });
  const quiet = { available: false, closable: true };
  expect(await read({ pendingPermissions: [{ id: "p" }] })).toMatchObject({
    available: false,
    closable: false,
  });
  expect(await read({ background: true })).toMatchObject(quiet);
  expect(await read({ internal: true })).toMatchObject(quiet);
  expect(await read({ title: "Stand-up notes" })).toMatchObject(quiet);
  expect(await read({ activeTurn: { id: "t" } })).toMatchObject(quiet);
  expect(await read({ backgroundWork: { count: 1 } })).toMatchObject(quiet);
  expect(await read({ labels: { "paseo.parent-agent-id": "p1" } })).toMatchObject(quiet);
  expect(await read({ persistence: null })).toMatchObject({ available: true, closable: false });
  expect(await read({ archivedAt: "2026-01-02T00:00:00.000Z" })).toMatchObject({
    status: "closed",
    available: false,
  });
});

test("an agent the host does not know reads as null", async () => {
  expect(await liveIdleReader(holderOf({ refresh: async () => null }))("gone")).toBeNull();
});
