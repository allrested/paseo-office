import { join } from "node:path";
import type { SshDiscovery, SshHosts, SshReading } from "../../shared/ssh.js";
import type { Paseo } from "../paseo-holder.js";
import { officeDir, claudeConfigFile } from "../paths.js";
import { startMcpStdioClient, serverEnv, type McpStdioClient } from "./client.js";
import { discoverSshServers, type SshServer } from "./discovery.js";
import { listPidFiles, reclaimPidFile } from "./pid-files.js";
import {
  listSshHosts,
  NO_HOSTS,
  ranOutOfTime,
  readSshHost,
  SLOW_HOSTS,
  SLOW_READING,
  UNAVAILABLE,
} from "./read.js";

export function createSshMonitor(env: NodeJS.ProcessEnv, home: string, procRoot: string) {
  const runDir = join(officeDir(env, home), "ssh-run");
  const active = new Map<string, { cancel: AbortController; result: Promise<unknown> }>();
  let stopped = false;
  let reclaiming: Promise<unknown> | undefined;
  async function findServers(paseo: Paseo) {
    const directories = new Set<string>();
    let cursor: string | undefined;
    let incomplete = false;
    try {
      do {
        const page = await paseo.workspaces.list({ page: { limit: 200, cursor } });
        for (const entry of page.entries)
          directories.add(entry.workspaceDirectory ?? entry.projectRootPath);
        cursor = page.pageInfo.hasMore ? (page.pageInfo.nextCursor ?? undefined) : undefined;
      } while (cursor);
    } catch {
      incomplete = true;
    }
    const result = await discoverSshServers({
      claudeConfigFile: claudeConfigFile(env, home),
      workspaceDirectories: [...directories],
      env: serverEnv({}, env),
    });
    return {
      servers: result.servers,
      discoveryIncomplete: incomplete || result.problems.length > 0,
    };
  }

  // The UI reads each entry separately. Concurrent requests share the same filesystem scan.
  let scanning: ReturnType<typeof findServers> | null = null;
  function discover(paseo: Paseo) {
    scanning ??= findServers(paseo).finally(() => {
      scanning = null;
    });
    return scanning;
  }

  /** One ssh-mcp session for one question, stopped when it is answered. */
  async function ask<Answer>(
    server: SshServer,
    signal: AbortSignal,
    failed: Answer,
    late: Answer,
    answer: (client: McpStdioClient) => Promise<Answer>,
  ): Promise<Answer> {
    try {
      reclaiming ??= Promise.all(
        listPidFiles(runDir).map((name) => reclaimPidFile(join(runDir, name), procRoot)),
      );
      await reclaiming;
      const client = await startMcpStdioClient(
        server,
        {
          runDir,
          procRoot,
          name: server.id,
          baseEnv: env,
          startTimeoutMs: 8_000,
          requestTimeoutMs: 12_000,
        },
        signal,
      );
      const close = () => {
        void client.close();
      };
      signal.addEventListener("abort", close, { once: true });
      try {
        return signal.aborted ? failed : await answer(client);
      } finally {
        signal.removeEventListener("abort", close);
        await client.close();
      }
    } catch (error) {
      return ranOutOfTime(error) ? late : failed;
    }
  }

  /** The configured server of this id, asked once however many callers want the same answer. */
  async function shared<Answer>(
    paseo: Paseo,
    id: string,
    question: string,
    failed: Answer,
    late: Answer,
    use: (client: McpStdioClient, server: SshServer) => Promise<Answer>,
  ): Promise<Answer> {
    const { servers } = await discover(paseo);
    const server = servers.find((entry) => entry.id === id);
    if (stopped || !server || server.missingVariables.length) return failed;
    const key = JSON.stringify([server.id, server.fingerprint, question]);
    const current = active.get(key);
    if (current) return current.result as Promise<Answer>;
    const cancel = new AbortController();
    const result = ask(server, cancel.signal, failed, late, (client) =>
      use(client, server),
    ).finally(() => active.delete(key));
    active.set(key, { cancel, result });
    return result;
  }
  return {
    async list(paseo: Paseo): Promise<SshDiscovery> {
      const { servers, discoveryIncomplete } = await discover(paseo);
      return { servers: servers.map(({ id, name }) => ({ id, name })), discoveryIncomplete };
    },
    hosts(paseo: Paseo, id: string): Promise<SshHosts> {
      return shared(paseo, id, "list", NO_HOSTS, SLOW_HOSTS, (client, server) =>
        listSshHosts(client, server.name),
      );
    },
    read(paseo: Paseo, id: string, host: string): Promise<SshReading> {
      return shared(paseo, id, `read ${host}`, UNAVAILABLE, SLOW_READING, (client, server) =>
        readSshHost(client, server.name, host),
      );
    },
    async stop() {
      stopped = true;
      for (const work of active.values()) work.cancel.abort();
      await Promise.all([...active.values()].map((work) => work.result));
    },
  };
}
