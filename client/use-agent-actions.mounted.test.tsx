/**
 * @vitest-environment jsdom
 */
// The agent actions as the host's SDK gives them: Stop exists only where an agent's handle has
// cancel(), and asking for it costs one ref("probe") and no request.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useAgentActions, type AgentActions } from "./use-agent-actions.js";

/** What the host's `agents.ref(id)` returns; a handle with `cancel` is a host's whose SDK has it. */
let handle: Record<string, unknown>;
let refs: string[];
/** The office server's answer to "keep these images": its uploads, or null on an older host. */
const keep = vi.hoisted(() => vi.fn());
/** The office server's answer to "stop this agent's turn". */
const stopTurn = vi.hoisted(() => vi.fn());
/** Whether this host's office says it can stop a turn (the snapshot's `canStop`). */
let hostCanStop = false;
let floorHost: string | null = null;

vi.mock("./use-floor.js", async (original) => ({
  ...(await original<typeof import("./use-floor.js")>()),
  useFloorHost: () => floorHost,
}));

vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: (contract: { name: string }) =>
    contract.name === "office.agent.stop.request" ? stopTurn : keep,
  getPaseoClient: () => ({ agents: { ref: () => handle } }),
  usePaseo: () => ({
    agents: {
      ref: (id: string) => {
        refs.push(id);
        return handle;
      },
    },
  }),
}));

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

let container: HTMLElement;
let root: Root;
let actions: AgentActions | null;

function Probe() {
  actions = useAgentActions(hostCanStop);
  return null;
}

beforeEach(() => {
  keep.mockReset();
  stopTurn.mockReset();
  hostCanStop = false;
  floorHost = null;
  refs = [];
  actions = null;
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
});

test("where the handle has cancel(), the actions cancel through it, bound to the handle", async () => {
  const stopped: string[] = [];
  handle = {
    id: "a1",
    async cancel(this: { id: string }) {
      stopped.push(this.id);
    },
  };
  await act(async () => root.render(<Probe />));
  expect(actions?.cancel).not.toBeNull();
  expect(refs).toEqual(["probe"]);
  expect(stopped).toEqual([]);
  await actions?.cancel?.("a1");
  expect(refs).toEqual(["probe", "a1"]);
  expect(stopped).toEqual(["a1"]);
});

test("where the handle has no cancel(), the actions have none", async () => {
  const sent: string[] = [];
  handle = { send: async (text: string) => void sent.push(text) };
  await act(async () => root.render(<Probe />));
  expect(actions?.cancel).toBeNull();
  expect(refs).toEqual(["probe"]);
  expect(sent).toEqual([]);
});

test("send passes the options it is given, and with none sends the text alone", async () => {
  const sent: unknown[][] = [];
  handle = { send: async (...args: unknown[]) => void sent.push(args) };
  await act(async () => root.render(<Probe />));
  await actions?.send("a1", "plain");
  await actions?.send("a1", "added", { activeTurnBehavior: "steer" });
  expect(sent).toEqual([["plain"], ["added", { activeTurnBehavior: "steer" }]]);
});

const IMAGE = { mimeType: "image/jpeg" as const, data: "/9j/AAAA" };
const UPLOAD = {
  type: "uploaded_file" as const,
  role: "image" as const,
  id: "upload_1",
  fileName: "image-1.jpg",
  mimeType: "image/jpeg",
  size: 6,
  path: "/home/paseo/.paseo/uploads/upload_1/image-1.jpg",
};

async function sendWithImage(): Promise<unknown[]> {
  const sent: unknown[] = [];
  handle = { send: async (text: string, options?: unknown) => void sent.push({ text, options }) };
  await act(async () => root.render(<Probe />));
  await actions?.send("a1", "look", { activeTurnBehavior: "steer", images: [IMAGE] });
  return sent;
}

test("a reply's images are kept on the host first and sent as its uploads", async () => {
  keep.mockResolvedValue({ uploads: [UPLOAD] });
  expect(await sendWithImage()).toEqual([
    { text: "look", options: { activeTurnBehavior: "steer", attachments: [UPLOAD] } },
  ]);
  expect(keep.mock.calls).toEqual([[{ images: [IMAGE] }]]);
});

test("on a host without uploads, and when keeping them fails, the images go as bytes", async () => {
  const bytes = [{ text: "look", options: { activeTurnBehavior: "steer", images: [IMAGE] } }];
  keep.mockResolvedValue({ uploads: null });
  expect(await sendWithImage()).toEqual(bytes);
  act(() => root.unmount());
  root = createRoot(container);
  keep.mockRejectedValue(new Error("offline"));
  expect(await sendWithImage()).toEqual(bytes);
});

test("on another host's floor the images go as bytes: this office cannot write there", async () => {
  floorHost = "srv_other";
  expect(await sendWithImage()).toEqual([
    { text: "look", options: { activeTurnBehavior: "steer", images: [IMAGE] } },
  ]);
  expect(keep).not.toHaveBeenCalled();
});

test("a send without images asks the host for nothing", async () => {
  const sent: unknown[] = [];
  handle = { send: async (text: string, options?: unknown) => void sent.push({ text, options }) };
  await act(async () => root.render(<Probe />));
  await actions?.send("a1", "hi", { activeTurnBehavior: "steer" });
  expect(sent).toEqual([{ text: "hi", options: { activeTurnBehavior: "steer" } }]);
  expect(keep).not.toHaveBeenCalled();
});

const RULE = {
  type: "addRules",
  rules: [{ toolName: "Bash", ruleContent: "npm config *" }],
  behavior: "allow",
  destination: "localSettings",
};

/** An agent's handle whose newest reading holds these requests; what it was answered with. */
function waiting(pendingPermissions: unknown[]): unknown[] {
  const answered: unknown[] = [];
  handle = {
    refresh: async () => ({ agent: { pendingPermissions } }),
    respondToPermission: async (answer: unknown) => void answered.push(answer),
  };
  return answered;
}

test("Always allow reads the request again and answers with the provider's own rule", async () => {
  const answered = waiting([
    { id: "r0", name: "Read", kind: "tool" },
    { id: "r1", name: "Bash", kind: "tool", suggestions: [RULE] },
  ]);
  await act(async () => root.render(<Probe />));
  await actions?.always?.("a1", "r1");
  expect(answered).toEqual([
    { requestId: "r1", response: { behavior: "allow", updatedPermissions: [RULE] } },
  ]);
});

test("Always allow answers with the provider's own choice where it has one", async () => {
  const answered = waiting([
    {
      id: "r1",
      name: "bash",
      kind: "tool",
      actions: [
        { id: "once", label: "Allow once", behavior: "allow" },
        { id: "always", label: "Always allow", behavior: "allow" },
      ],
    },
  ]);
  await act(async () => root.render(<Probe />));
  await actions?.always?.("a1", "r1");
  expect(answered).toEqual([
    { requestId: "r1", response: { behavior: "allow", selectedActionId: "always" } },
  ]);
});

test("Always allow answers nothing for a request that is gone or no longer offers it", async () => {
  const answered = waiting([{ id: "r1", name: "Bash", kind: "tool" }]);
  await act(async () => root.render(<Probe />));
  await expect(actions?.always?.("a1", "r1")).rejects.toThrow("the request no longer offers it");
  await expect(actions?.always?.("a1", "gone")).rejects.toThrow("the request no longer offers it");
  expect(answered).toEqual([]);
});

test("where the handle has no cancel() but this host's office can stop a turn, Stop asks it", async () => {
  handle = {};
  hostCanStop = true;
  stopTurn.mockResolvedValue({ ok: true });
  await act(async () => root.render(<Probe />));
  expect(actions?.cancel).not.toBeNull();
  await actions?.cancel?.("a1");
  expect(stopTurn.mock.calls).toEqual([[{ agentId: "a1" }]]);
});

test("a Stop the office's server could not do rejects with its reason", async () => {
  handle = {};
  hostCanStop = true;
  stopTurn.mockResolvedValue({ ok: false, problem: "Error: Agent not found: a1" });
  await act(async () => root.render(<Probe />));
  await expect(actions?.cancel?.("a1")).rejects.toThrow("Error: Agent not found: a1");
});

test("the handle's own cancel() is used though the office could stop the turn too", async () => {
  const stopped: string[] = [];
  handle = {
    async cancel() {
      stopped.push("sdk");
    },
  };
  hostCanStop = true;
  await act(async () => root.render(<Probe />));
  await actions?.cancel?.("a1");
  expect(stopped).toEqual(["sdk"]);
  expect(stopTurn).not.toHaveBeenCalled();
});

test("on another host's floor this office's server stops nothing: no Stop there", async () => {
  handle = {};
  hostCanStop = true;
  floorHost = "h2";
  await act(async () => root.render(<Probe />));
  expect(actions?.cancel).toBeNull();
});
