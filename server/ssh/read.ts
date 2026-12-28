// Adapted from Paseo Resource Manager. See LICENSE.paseo.
import type { SshHost, SshHosts, SshReading } from "../../shared/ssh.js";
import { parseMeminfo } from "../machine/proc.js";
import type { McpStdioClient } from "./client.js";

type Reader = Pick<McpStdioClient, "listTools" | "callTool">;

// Only aggregate metrics. No client input, process lists, file contents, or config values enter
// this command. Markers delimit the Linux proc and POSIX df output exactly as in Resources.
export const METRICS =
  "echo @@mem; cat /proc/meminfo; echo @@load; cat /proc/loadavg; echo @@cores; nproc; echo @@disk; LC_ALL=C df -Pk";
export const UNAVAILABLE: SshReading = { status: "unavailable", host: null };
export const NO_HOSTS: SshHosts = { status: "unavailable", hosts: [] };
/** Out of time says nothing about the server's hosts, so it is not "unavailable". */
export const SLOW_HOSTS: SshHosts = { status: "timeout", hosts: [] };
export const SLOW_READING: SshReading = { status: "timeout", host: null };

/** The ssh-mcp client's own words for a request, its start among them, that ran out of time. */
export function ranOutOfTime(error: unknown): boolean {
  return error instanceof Error && error.message.includes("did not answer");
}

function empty(name: string): SshHost {
  return {
    name,
    reachable: false,
    memoryUsedBytes: null,
    memoryTotalBytes: null,
    load1: null,
    load5: null,
    load15: null,
    cores: null,
    diskMount: null,
    diskUsedBytes: null,
    diskTotalBytes: null,
  };
}

function parse(name: string, text: string): SshHost {
  const host = empty(name);
  const sections = new Map<string, string[]>();
  let section: string[] | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (line === "[stderr]" || /^\[(exit |killed by SIG)/.test(line)) break;
    if (/^@@(mem|load|cores|disk)$/.test(line)) {
      section = [];
      sections.set(line, section);
    } else {
      section?.push(line);
    }
  }
  const memory = parseMeminfo((sections.get("@@mem") ?? []).join("\n"));
  if (memory && Number.isSafeInteger(memory.totalBytes) && Number.isSafeInteger(memory.usedBytes)) {
    host.memoryUsedBytes = memory.usedBytes;
    host.memoryTotalBytes = memory.totalBytes;
  }
  const loads = sections.get("@@load")?.[0]?.trim().split(/\s+/).slice(0, 3).map(Number);
  if (loads?.length === 3 && loads.every((value) => Number.isFinite(value) && value >= 0)) {
    [host.load1, host.load5, host.load15] = loads;
  }
  const cores = Number(sections.get("@@cores")?.[0]);
  if (Number.isSafeInteger(cores) && cores > 0) host.cores = cores;
  fullestDisk(host, sections.get("@@disk") ?? []);
  host.reachable = [host.memoryTotalBytes, host.load1, host.cores, host.diskTotalBytes].some(
    (metric) => metric !== null,
  );
  return host;
}

function fullestDisk(host: SshHost, lines: string[]): void {
  let highest = -1;
  for (const row of lines) {
    const [device, total, used, , percent, ...mount] = row.trim().split(/\s+/);
    if (
      !mount.length ||
      !/^\d+%$/.test(percent) ||
      /^(tmpfs|devtmpfs|shm|udev|none|efivarfs)$/.test(device)
    )
      continue;
    const totalBytes = Number(total) * 1024;
    const usedBytes = Number(used) * 1024;
    if (
      !Number.isSafeInteger(totalBytes) ||
      totalBytes <= 0 ||
      !Number.isSafeInteger(usedBytes) ||
      usedBytes < 0
    )
      continue;
    const fraction = usedBytes / totalBytes;
    if (fraction <= highest) continue;
    highest = fraction;
    host.diskMount = mount.join(" ");
    host.diskUsedBytes = usedBytes;
    host.diskTotalBytes = totalBytes;
  }
}

const RUN_TOOLS = ["run-command", "exec"];

/** The hosts of a server: its profiles, or itself where it has none. Nothing is run on them. */
export async function listSshHosts(client: Reader, name: string): Promise<SshHosts> {
  const tools = await client.listTools();
  if (!RUN_TOOLS.some((tool) => tools.includes(tool))) return NO_HOSTS;
  if (!tools.includes("list-connections")) return { status: "ok", hosts: [name] };
  const result = await client.callTool("list-connections", {});
  if (result.isError) {
    if (result.text.includes("No config file found and missing required --host/--user."))
      return { status: "ok", hosts: [] };
    return NO_HOSTS;
  }
  const profiles = new Set<string>();
  for (const line of result.text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const profile = /^(.+?): \S+@\S+:\d+ \[[^\]]*\] sessions=\d+ role=.*$/.exec(line)?.[1];
    if (!profile) return NO_HOSTS;
    profiles.add(profile);
  }
  return { status: "ok", hosts: [...profiles] };
}

/** One listed host's metrics. A name the server does not list is never sent back to it. */
export async function readSshHost(client: Reader, name: string, host: string): Promise<SshReading> {
  const listed = await listSshHosts(client, name);
  if (!listed.hosts.includes(host)) return UNAVAILABLE;
  const tools = await client.listTools();
  const run = RUN_TOOLS.find((tool) => tools.includes(tool));
  if (!run) return UNAVAILABLE;
  const profile = tools.includes("list-connections") ? { profile: host } : {};
  try {
    const result = await client.callTool(run, { command: METRICS, ...profile });
    return { status: "ok", host: parse(host, result.text) };
  } catch (error) {
    if (ranOutOfTime(error)) return SLOW_READING;
    return { status: "ok", host: empty(host) };
  }
}
