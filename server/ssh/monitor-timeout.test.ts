// An ssh-mcp that is too slow to start or to list reads as out of time, not as a failed host.
// The session's start is stood in for: its real limits are seconds long.
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import type { Paseo } from "../paseo-holder.js";
import { McpSessionError, startMcpStdioClient, type McpStdioClient } from "./client.js";
import { createSshMonitor } from "./monitor.js";

vi.mock("./client.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./client.js")>()),
  startMcpStdioClient: vi.fn(),
}));

const homes: string[] = [];
afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true });
});

async function monitorWithServer() {
  const home = await mkdtemp(join(tmpdir(), "office-ssh-slow-"));
  homes.push(home);
  const server = join(home, "ssh-mcp");
  await writeFile(server, "");
  await chmod(server, 0o755);
  await writeFile(
    join(home, ".claude.json"),
    JSON.stringify({ mcpServers: { cluster: { command: server } } }),
  );
  const api = {
    workspaces: { list: async () => ({ entries: [], pageInfo: { hasMore: false } }) },
  } as unknown as Paseo;
  const monitor = createSshMonitor({ HOME: home, PATH: home, PASEO_HOME: home }, home, "/proc");
  const { servers } = await monitor.list(api);
  return { monitor, api, id: servers[0]!.id };
}

const slow = (method: string) => new McpSessionError(`ssh-mcp did not answer ${method} within 8 s`);
const slowToList = {
  listTools: async () => {
    throw slow("tools/list");
  },
  close: async () => undefined,
} as unknown as McpStdioClient;

test.each([
  ["start", () => Promise.reject(slow("initialize"))],
  ["list its tools", () => Promise.resolve(slowToList)],
])("a server too slow to %s is out of time", async (_what, start) => {
  vi.mocked(startMcpStdioClient).mockImplementation(start);
  const { monitor, api, id } = await monitorWithServer();
  expect(await monitor.hosts(api, id)).toEqual({ status: "timeout", hosts: [] });
  expect(await monitor.read(api, id, "cluster")).toEqual({ status: "timeout", host: null });
  await monitor.stop();
});

test("any other failure to start stays unavailable", async () => {
  vi.mocked(startMcpStdioClient).mockRejectedValue(new McpSessionError("ssh-mcp exited (1)"));
  const { monitor, api, id } = await monitorWithServer();
  expect(await monitor.hosts(api, id)).toEqual({ status: "unavailable", hosts: [] });
  expect(await monitor.read(api, id, "cluster")).toEqual({ status: "unavailable", host: null });
  await monitor.stop();
});
