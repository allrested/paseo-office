/**
 * @vitest-environment jsdom
 */
// The new-agent form's host side, mounted on its own: the first choice waits for the device's and
// the host's settings, and the host's model for a provider counts there and when one is picked.
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EMPTY_CHOICE, type NewAgentChoice } from "./new-agent-model.js";
import {
  useNewAgent,
  useProviderOptions,
  type HostProviders,
  type NewAgent,
} from "./use-new-agent.js";

const state = vi.hoisted(() => ({
  device: { status: "loading" } as Record<string, unknown>,
  host: { status: "loading" } as Record<string, unknown>,
}));

const ENTRIES = [
  {
    provider: "claude",
    status: "ready",
    enabled: true,
    label: "Claude",
    models: [
      { provider: "claude", id: "opus", label: "Opus", isDefault: true },
      { provider: "claude", id: "sonnet", label: "Sonnet" },
    ],
  },
  {
    provider: "codex",
    status: "ready",
    enabled: true,
    label: "Codex",
    models: [
      { provider: "codex", id: "gpt", label: "GPT", isDefault: true },
      { provider: "codex", id: "mini", label: "Mini" },
    ],
  },
];

const sdk = vi.hoisted(() => ({
  workspaces: { list: async () => ({ entries: [], pageInfo: { hasMore: false } }) },
  providers: {
    waitForReady: async () => ({ entries: ENTRIES }),
    snapshot: async () => ({ entries: ENTRIES }),
  },
}));

// This plugin's own host, apart from the floor shown: the host card lists its providers.
const LOCAL_ENTRIES = [
  { provider: "local", status: "ready", enabled: true, label: "Local", models: [] },
];
const LOCAL = vi.hoisted(() => ({
  workspaces: { list: async () => ({ entries: [], pageInfo: { hasMore: false } }) },
  providers: {
    waitForReady: async () => ({ entries: LOCAL_ENTRIES }),
    snapshot: async () => ({ entries: LOCAL_ENTRIES }),
  },
}));
const failing = vi.hoisted(() => ({ on: false }));
const BROKEN = vi.hoisted(() => ({
  providers: {
    waitForReady: async () => Promise.reject(new Error("away")),
    snapshot: async () => Promise.reject(new Error("away")),
  },
}));
vi.mock("./use-floor.js", () => ({ useFloorPaseo: () => sdk }));
vi.mock("@getpaseo/plugin/client", async () => {
  const settings = await import("../shared/settings.js");
  return {
    usePaseo: () => (failing.on ? BROKEN : LOCAL),
    useSettings: (which: unknown) => ({
      ...(which === settings.officeDeviceSettings ? state.device : state.host),
      saving: false,
      saveError: null,
      save: async () => true,
      reset: async () => true,
      reload: async () => undefined,
    }),
  };
});

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

let latest: { choice: NewAgentChoice; form: NewAgent };
let container: HTMLElement;
let root: Root;

function Harness() {
  const [choice, setChoice] = useState<NewAgentChoice>(EMPTY_CHOICE);
  const form = useNewAgent({
    choice,
    change: (patch) => setChoice((then) => ({ ...then, ...patch })),
  });
  latest = { choice, form };
  return null;
}

let listed: HostProviders;
function Listing() {
  listed = useProviderOptions();
  return null;
}

const render = () => act(async () => root.render(<Harness />));
const flush = () => act(async () => undefined);

const READY_DEVICE = { status: "ready", revision: "d1", values: { lastAgent: undefined } };
const hostWith = (agentModels: Record<string, string>) => ({
  status: "ready",
  revision: "h1",
  values: { agentModels },
});

beforeEach(() => {
  state.device = { status: "loading" };
  state.host = { status: "loading" };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

test("the host card's providers are the local host's, not the floor shown", async () => {
  await act(async () => root.render(<Listing />));
  await flush();
  expect(listed.providers.map((entry) => entry.id)).toEqual(["local"]);
});

test("providers that cannot be read are said, not shown as none", async () => {
  failing.on = true;
  await act(async () => root.render(<Listing />));
  await flush();
  failing.on = false;
  expect(listed.providers).toEqual([]);
  expect(listed.problem).toContain("read the providers");
});

test("the first choice waits for the host setting, then uses its model", async () => {
  state.device = READY_DEVICE;
  await render();
  await flush();
  expect(latest.form.status).toBe("ready");
  expect(latest.choice.provider).toBeNull();

  state.host = hostWith({ claude: "sonnet" });
  await render();
  await flush();
  expect(latest.choice).toMatchObject({ provider: "claude", model: "sonnet" });
});

test("a host setting that cannot be read leaves the provider's default as the first choice", async () => {
  state.device = READY_DEVICE;
  state.host = { status: "error", error: "unreadable" };
  await render();
  await flush();
  expect(latest.choice).toMatchObject({ provider: "claude", model: "opus" });
});

test("a provider picked by hand starts on the host's model for it", async () => {
  state.device = READY_DEVICE;
  state.host = hostWith({ claude: "opus", codex: "mini" });
  await render();
  await flush();
  await act(async () => latest.form.chooseProvider("codex"));
  expect(latest.choice).toMatchObject({ provider: "codex", model: "mini" });
});
