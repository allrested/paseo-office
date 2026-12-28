import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, View, type ViewStyle } from "react-native";
import { Text } from "./text.js";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import {
  sshHostsRpc,
  sshReadingRpc,
  sshServersRpc,
  type SshDiscovery,
  type SshHost,
  type SshHosts,
} from "../shared/ssh.js";
import { ActionButton } from "./action-button.js";
import { summarizeHost, usedOf, type HostSummary, type RemoteMeter } from "./ssh-metrics.js";
import type { OfficeStyles } from "./styles.js";
import { useT } from "./ui-language.js";

export type { SshDiscovery } from "../shared/ssh.js";
export const NO_SSH: SshDiscovery = { servers: [], discoveryIncomplete: false };

const DISCOVERY_UNAVAILABLE: SshDiscovery = { servers: [], discoveryIncomplete: true };

export function useSshServers(enabled: boolean): SshDiscovery {
  const discover = useRpc(sshServersRpc);
  const [result, setResult] = useState(NO_SSH);
  useEffect(() => {
    if (!enabled) {
      setResult(NO_SSH);
      return;
    }
    let current = true;
    async function load() {
      let found: SshDiscovery;
      try {
        found = await discover({});
      } catch {
        found = DISCOVERY_UNAVAILABLE;
      }
      if (current) setResult(found);
    }
    void load();
    return () => {
      current = false;
    };
  }, [enabled, discover]);
  return enabled ? result : NO_SSH;
}

interface TabProps {
  id: string;
  label: string;
  selected: boolean;
  select(id: string): void;
  styles: OfficeStyles;
}

function Tab({ id, label, selected, select, styles }: TabProps) {
  const press = useCallback(() => select(id), [id, select]);
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      aria-selected={selected}
      style={styles.segment}
      onPress={press}
    >
      {selected && <View style={styles.segmentFill} />}
      <Text style={selected ? styles.segmentTextSelected : styles.segmentText}>{label}</Text>
    </Pressable>
  );
}

function SshMeter({ meter, styles }: { meter: RemoteMeter; styles: OfficeStyles }) {
  const { host } = styles;
  const color = host[meter.tone].color;
  const fill = useMemo(
    (): ViewStyle => ({
      height: "100%",
      borderRadius: 3,
      width: `${Math.min(100, Math.max(0, meter.value ?? 0))}%`,
      backgroundColor: color,
    }),
    [meter.value, color],
  );
  return (
    <View style={host.remoteMeter} accessible accessibilityLabel={`${meter.label}: ${meter.text}`}>
      <Text style={host.note}>{meter.label}</Text>
      <Text style={host.name}>{meter.text}</Text>
      <View style={host.track}>{meter.value !== null && <View style={fill} />}</View>
    </View>
  );
}

const TONES = {
  OK: "healthy",
  Partial: "warning",
  Warning: "warning",
  Critical: "critical",
  Unreachable: "critical",
} as const;
const ICONS = {
  OK: "CircleCheck",
  Partial: "CircleHelp",
  Warning: "TriangleAlert",
  Critical: "CircleAlert",
  Unreachable: "CircleX",
} as const;

function HostDetails({ summary, styles }: { summary: HostSummary; styles: OfficeStyles }) {
  const { host } = summary;
  const averages = [host.load1, host.load5, host.load15]
    .map((v) => v?.toFixed(2) ?? "-")
    .join(" / ");
  return (
    <View style={styles.host.details}>
      <Text style={styles.host.note}>
        Memory used / total · {usedOf(host.memoryUsedBytes, host.memoryTotalBytes)}
      </Text>
      <Text style={styles.host.note}>Load averages (1 / 5 / 15 min) · {averages}</Text>
      <Text style={styles.host.note}>CPU cores · {host.cores ?? "Unavailable"}</Text>
      <Text style={styles.host.note}>
        Disk used / total{host.diskMount && ` (${host.diskMount})`} ·{" "}
        {usedOf(host.diskUsedBytes, host.diskTotalBytes)}
      </Text>
    </View>
  );
}

/** Where one host's check stands. No entry: it was never asked. */
type Check =
  | { state: "waiting" }
  | { state: "checking" }
  | { state: "done"; host: SshHost; at: number }
  | { state: "timeout" }
  | { state: "failed" };

/** The most hosts asked at once: each is an ssh-mcp process of its own on the server. */
const AT_ONCE = 4;

const pending = (check: Check | undefined) =>
  check?.state === "waiting" || check?.state === "checking";

/**
 * The checks of one server's hosts. A host is connected to only when `check` names it: opening
 * the tab lists and no more. Leaving the tab drops what was not sent yet.
 */
function useChecks(id: string) {
  const read = useRpc(sshReadingRpc);
  const [checks, setChecks] = useState<Readonly<Record<string, Check>>>({});
  /** The hosts of the presses still running, to count how far they are. */
  const [batch, setBatch] = useState<readonly string[]>([]);
  const queue = useRef<string[]>([]);
  const busy = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queue.current = [];
    };
  }, []);
  const set = useCallback((name: string, check: Check) => {
    if (mounted.current) setChecks((now) => ({ ...now, [name]: check }));
  }, []);
  const pump = useCallback(() => {
    while (busy.current.size < AT_ONCE) {
      const name = queue.current.shift();
      if (name === undefined) return;
      busy.current.add(name);
      set(name, { state: "checking" });
      void read({ id, host: name })
        .then(
          (reading) => {
            if (reading.status === "timeout") set(name, { state: "timeout" });
            else if (reading.host === null) set(name, { state: "failed" });
            else set(name, { state: "done", host: reading.host, at: Date.now() });
            return undefined;
          },
          () => set(name, { state: "failed" }),
        )
        .finally(() => {
          busy.current.delete(name);
          if (mounted.current) pump();
        });
    }
  }, [id, read, set]);
  const check = useCallback(
    (names: readonly string[]) => {
      const added = names.filter(
        (name) => !busy.current.has(name) && !queue.current.includes(name),
      );
      if (added.length === 0) return;
      const fresh = busy.current.size === 0 && queue.current.length === 0;
      queue.current.push(...added);
      setBatch((now) =>
        fresh ? added : [...now.filter((name) => !added.includes(name)), ...added],
      );
      for (const name of added) set(name, { state: "waiting" });
      pump();
    },
    [pump, set],
  );
  return { checks, batch, check };
}

const clock = (at: number) => {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** What a row says in place of readings while it has none. */
function CheckLine({ name, check, styles }: { name: string; check?: Check; styles: OfficeStyles }) {
  const t = useT();
  const { note, critical } = styles.host;
  // The host's name is the config's own: it goes through no translation.
  if (check === undefined) return <Text style={note}>Not checked</Text>;
  if (check.state === "waiting")
    return (
      <Text style={note}>
        {t("Waiting to check")} {name}
      </Text>
    );
  if (check.state === "checking")
    return (
      <Text accessibilityLiveRegion="polite" style={note}>
        {t("Checking")} {name}…
      </Text>
    );
  if (check.state === "timeout")
    return (
      <Text accessibilityLiveRegion="polite" style={critical}>
        {name} {t("did not answer in time.")}
      </Text>
    );
  if (check.state === "failed")
    return (
      <Text accessibilityLiveRegion="polite" style={critical}>
        Unable to check this host.
      </Text>
    );
  return <Text style={note}>{`Checked at ${clock(check.at)}`}</Text>;
}

/** A row's word, icon and colour; null while there is nothing to judge. */
function statusOf(check: Check | undefined): HostSummary["status"] | null {
  if (check?.state === "done") return summarizeHost(check.host).status;
  return check?.state === "timeout" || check?.state === "failed" ? "Unreachable" : null;
}

function HostRow({
  name,
  check,
  run,
  expanded,
  toggle,
  styles,
}: {
  name: string;
  check: Check | undefined;
  run(names: readonly string[]): void;
  expanded: boolean;
  toggle(name: string): void;
  styles: OfficeStyles;
}) {
  const t = useT();
  const summary = check?.state === "done" ? summarizeHost(check.host) : null;
  const status = statusOf(check);
  const tone = status === null ? styles.host.note : styles.host[TONES[status]];
  const press = useCallback(() => toggle(name), [toggle, name]);
  const rerun = useCallback(() => run([name]), [run, name]);
  // What the button does next; null while this host's check is on its way.
  let again: string | null = check === undefined ? "Check" : "Check again";
  if (pending(check)) again = null;
  return (
    <View style={styles.host.remoteCard}>
      <View style={styles.host.remoteHeading}>
        <Icon name={status === null ? "Server" : ICONS[status]} size={15} color={tone.color} />
        <Text style={styles.host.remoteName}>{name}</Text>
        {status === null ? null : <Text style={tone}>{status}</Text>}
      </View>
      <CheckLine name={name} check={check} styles={styles} />
      {summary?.host.reachable && (
        <>
          <View style={styles.host.meters}>
            {summary.meters.map((meter) => (
              <SshMeter key={meter.label} meter={meter} styles={styles} />
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t("Details for")} ${name}`}
            aria-expanded={expanded}
            onPress={press}
            style={styles.host.detailsButton}
          >
            <Text style={styles.host.note}>Details</Text>
            <Icon
              name={expanded ? "ChevronUp" : "ChevronDown"}
              size={14}
              color={styles.host.note.color}
            />
          </Pressable>
          {expanded && <HostDetails summary={summary} styles={styles} />}
        </>
      )}
      <ActionButton
        label={again === null ? "Checking..." : again}
        pendingLabel="Checking..."
        name={again === null ? "Checking..." : again}
        target={name}
        onPress={rerun}
        disabled={pending(check)}
        keepFocus
        styles={styles}
      />
    </View>
  );
}

/** The names a server lists; null while it is asked. Reading them connects to no host. */
function useHostList(id: string) {
  const list = useRpc(sshHostsRpc);
  const [result, setResult] = useState<SshHosts | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let current = true;
    setResult(null);
    list({ id }).then(
      (listed) => {
        if (current) setResult(listed);
        return undefined;
      },
      () => {
        if (current) setResult({ status: "unavailable", hosts: [] });
      },
    );
    return () => {
      current = false;
    };
  }, [id, list, asked]);
  const retry = useCallback(() => setAsked((now) => now + 1), []);
  return { result, retry };
}

/** "3 hosts", with how many of the checked ones are not OK. */
function heading(total: number, attention: number): string {
  const hosts = `${total} ${total === 1 ? "host" : "hosts"}`;
  if (attention === 0) return hosts;
  return `${hosts} · ${attention} need${attention === 1 ? "s" : ""} attention`;
}

function ServerPanel({ id, styles }: { id: string; styles: OfficeStyles }) {
  const { result, retry } = useHostList(id);
  const { checks, batch, check } = useChecks(id);
  const [expanded, setExpanded] = useState<string[]>([]);
  const toggle = useCallback(
    (name: string) =>
      setExpanded((prev) =>
        prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name],
      ),
    [],
  );
  const names = useMemo(() => result?.hosts ?? [], [result]);
  const available = names.filter((name) => {
    const one = checks[name];
    return one?.state === "done" && one.host.reachable;
  });
  const allOpen = available.every((name) => expanded.includes(name));
  const toggleAll = useCallback(() => setExpanded(allOpen ? [] : available), [allOpen, available]);
  const checkAll = useCallback(() => check(names), [check, names]);
  if (!result) return <Text style={styles.host.note}>Listing SSH hosts…</Text>;
  if (result.status !== "ok")
    return (
      <View style={styles.host.group}>
        <Text accessibilityRole="alert" style={styles.host.critical}>
          {result.status === "timeout"
            ? "This SSH server did not answer in time."
            : "Unable to read this SSH server."}
        </Text>
        <ActionButton label="Try again" pendingLabel="Trying..." onPress={retry} styles={styles} />
      </View>
    );
  if (!names.length)
    return <Text style={styles.host.note}>No SSH hosts configured on this server.</Text>;
  const attention = names.filter((name) => {
    const status = statusOf(checks[name]);
    return status !== null && status !== "OK";
  }).length;
  const running = batch.some((name) => pending(checks[name]));
  const done = batch.filter((name) => !pending(checks[name])).length;
  return (
    <View style={styles.host.group}>
      <View style={styles.host.groupHead}>
        <Text accessibilityRole="header" style={styles.host.title}>
          {heading(names.length, attention)}
        </Text>
        {available.length > 1 && (
          <Pressable
            accessibilityRole="button"
            onPress={toggleAll}
            style={styles.host.detailsButton}
          >
            <Text style={styles.host.note}>{allOpen ? "Collapse all" : "Expand all"}</Text>
          </Pressable>
        )}
      </View>
      <ActionButton
        label="Check all"
        pendingLabel="Check all"
        onPress={checkAll}
        disabled={names.every((name) => pending(checks[name]))}
        keepFocus
        styles={styles}
        primary
      />
      {running && batch.length > 1 ? (
        <Text accessibilityLiveRegion="polite" style={styles.host.note}>
          {`${done} of ${batch.length} checked`}
        </Text>
      ) : null}
      {names.map((name) => (
        <HostRow
          key={name}
          name={name}
          check={checks[name]}
          run={check}
          expanded={expanded.includes(name)}
          toggle={toggle}
          styles={styles}
        />
      ))}
    </View>
  );
}

function SshPanel({ discovery, styles }: { discovery: SshDiscovery; styles: OfficeStyles }) {
  const { servers } = discovery;
  const [id, select] = useState(servers[0].id);
  const server = servers.find((each) => each.id === id) ?? servers[0];
  return (
    <View style={styles.host.group}>
      {servers.length > 1 && (
        <View accessibilityRole="tablist" accessibilityLabel="SSH servers" style={styles.host.tabs}>
          {servers.map((each) => (
            <Tab
              key={each.id}
              id={each.id}
              label={each.name}
              selected={each.id === server.id}
              select={select}
              styles={styles}
            />
          ))}
        </View>
      )}
      {discovery.discoveryIncomplete && (
        <Text style={styles.host.note}>Some SSH configurations could not be read.</Text>
      )}
      <ServerPanel key={server.id} id={server.id} styles={styles} />
    </View>
  );
}

export function HostViews({
  discovery,
  hasLocal,
  styles,
  children,
}: {
  discovery: SshDiscovery;
  hasLocal: boolean;
  styles: OfficeStyles;
  children: ReactNode;
}) {
  const [tab, select] = useState(hasLocal ? "local" : "ssh");
  if (!discovery.servers.length) return children;
  const ssh = tab === "ssh";
  return (
    <View style={styles.host.body}>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Host resources"
        style={styles.host.tabs}
      >
        <Tab id="local" label="This instance" selected={!ssh} select={select} styles={styles} />
        <Tab id="ssh" label="SSH" selected={ssh} select={select} styles={styles} />
      </View>
      {ssh ? <SshPanel discovery={discovery} styles={styles} /> : children}
    </View>
  );
}
