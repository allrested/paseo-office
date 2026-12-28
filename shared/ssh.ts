import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const host = z.object({
  name: z.string(),
  reachable: z.boolean(),
  memoryUsedBytes: z.number().nullable(),
  memoryTotalBytes: z.number().nullable(),
  load1: z.number().nullable(),
  load5: z.number().nullable(),
  load15: z.number().nullable(),
  cores: z.number().nullable(),
  diskMount: z.string().nullable(),
  diskUsedBytes: z.number().nullable(),
  diskTotalBytes: z.number().nullable(),
});
const hosts = z.object({
  status: z.enum(["ok", "unavailable", "timeout"]),
  hosts: z.array(z.string()),
});
// "timeout": the server did not answer in time, which says nothing about the host itself.
const reading = z.object({
  status: z.enum(["ok", "unavailable", "timeout"]),
  host: host.nullable(),
});
const servers = z.object({
  servers: z.array(z.object({ id: z.string(), name: z.string() })),
  discoveryIncomplete: z.boolean(),
});
export type SshHost = z.output<typeof host>;
export type SshReading = z.output<typeof reading>;
export type SshHosts = z.output<typeof hosts>;
export type SshDiscovery = z.output<typeof servers>;
export const sshServersRpc = defineRpc({
  name: "office.ssh.servers",
  input: z.strictObject({}),
  output: servers,
});
/** The host names a server lists. It runs no command on any of them. */
export const sshHostsRpc = defineRpc({
  name: "office.ssh.hosts",
  input: z.strictObject({ id: z.string().regex(/^[0-9a-f]{16}$/) }),
  output: hosts,
});
/** Connects to one listed host and reads its metrics: only ever on the owner's press. */
export const sshReadingRpc = defineRpc({
  name: "office.ssh.reading",
  input: z.strictObject({
    id: z.string().regex(/^[0-9a-f]{16}$/),
    host: z.string().min(1).max(200),
  }),
  output: reading,
});
