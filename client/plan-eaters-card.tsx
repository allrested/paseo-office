import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "./text.js";
import { closestLimit, resetText, type PlanUsage } from "../shared/plan-usage.js";
import {
  DAY_MS,
  WEEKDAYS,
  callCounts,
  durationText,
  groupLanes,
  weekRecap,
  type Timeline,
  type TimelineLane,
} from "../shared/timeline.js";
import { SegmentPill } from "./segment-pill.js";
import type { OfficeStyles } from "./styles.js";
import { useT } from "./ui-language.js";
import { usePlanUsageValue } from "./use-plan-usage.js";

type Breakdown = "agent" | "provider" | "team" | "day" | "call";

const VIEWS: readonly { id: Breakdown; name: string }[] = [
  { id: "agent", name: "By agent" },
  { id: "provider", name: "By provider" },
  { id: "team", name: "By team" },
  { id: "day", name: "By day" },
  { id: "call", name: "By kind of call" },
];

const layout = StyleSheet.create({
  row: { gap: 3 },
  head: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  name: { flexShrink: 1 },
  figures: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 },
  bar: { height: 6, borderRadius: 3 },
});

interface Row {
  key: string;
  /** A fixed word of the office's, translated: "Reads", "MCP server". */
  words?: string;
  /** What arrived as it is and is never translated: an agent, team, server or skill name. */
  name?: string;
  /** A line between the rows, not a row: it has no figures and no bar. */
  divider?: string;
  /** What the row shows after its name, in order: a cost, a time, a count, a limit. */
  figures: string[];
  /** 0 to 1, of the most among the rows measured in the same unit. */
  share: number;
}

const workOf = (lane: TimelineLane) =>
  lane.spans.reduce((sum, span) => sum + (span.state === "work" ? span.to - span.from : 0), 0);

function spentText(costUsd: number | null, workMs: number): string[] {
  const worked = `${durationText(workMs)} at work`;
  return costUsd === null ? [worked] : [`$${costUsd.toFixed(2)}`, worked];
}

/**
 * Rows from lanes gathered by `groupLanes`. Groups with a reported cost come first, by cost, each
 * bar against the largest cost; then those with none, by time at work, each bar against the
 * longest time among them. The two units are not set against each other, and a line says where the
 * second kind begins.
 */
function laneRows(
  timeline: Timeline,
  by: "agent" | "provider" | "team",
  usage: readonly PlanUsage[],
): Row[] {
  const groups = groupLanes(timeline, by)
    .map(({ key, lanes }) => {
      const costs = lanes.flatMap((lane) => (lane.costUsd === null ? [] : [lane.costUsd]));
      const plan = by === "provider" ? usage.find((one) => one.provider === key) : undefined;
      const label = by === "agent" ? lanes[0].name : (plan?.name ?? key);
      return {
        key,
        // A provider the lane does not name is not shown as an empty label.
        words: label === "" ? "Unknown provider" : undefined,
        name: label === "" ? undefined : label,
        costUsd: costs.length === 0 ? null : costs.reduce((sum, cost) => sum + cost, 0),
        partial: costs.length > 0 && costs.length < lanes.length,
        workMs: lanes.reduce((sum, lane) => sum + workOf(lane), 0),
        plan,
      };
    })
    .filter((group) => group.workMs > 0 || (group.costUsd ?? 0) > 0);
  const costed = groups
    .filter((group) => group.costUsd !== null)
    .sort((a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0) || b.workMs - a.workMs);
  const costless = groups
    .filter((group) => group.costUsd === null)
    .sort((a, b) => b.workMs - a.workMs);
  const mostCost = Math.max(1e-9, ...costed.map((group) => group.costUsd ?? 0));
  const mostTime = Math.max(1, ...costless.map((group) => group.workMs));
  const row = (group: (typeof groups)[number], share: number): Row => {
    const figures = spentText(group.costUsd, group.workMs);
    if (group.partial) figures.push("part of it reports no cost");
    const limit = group.plan === undefined ? null : closestLimit([group.plan]);
    if (limit !== null) {
      figures.push(`${limit.window.label} ${Math.floor(limit.window.usedPct)}%`);
      const resets = resetText(limit.window.resetsAt, Date.now());
      if (resets !== "") figures.push(resets);
    }
    return { key: group.key, words: group.words, name: group.name, figures, share };
  };
  const rows = costed.map((group) => row(group, (group.costUsd ?? 0) / mostCost));
  if (costed.length > 0 && costless.length > 0) {
    rows.push({
      key: "no-cost",
      divider: "No cost reported: by time at work",
      figures: [],
      share: 0,
    });
  }
  return rows.concat(costless.map((group) => row(group, group.workMs / mostTime)));
}

/** The seven days by time at work, today first: a lane's cost is not told by day. */
function dayRows(timeline: Timeline): Row[] {
  const oldest = weekRecap(timeline).days;
  // Newest first, written without `toReversed`, which the phone's engine lacks.
  const days = oldest.map((_, index) => oldest[oldest.length - 1 - index]);
  const most = Math.max(1, ...days.map((day) => day.workMs));
  return days.map((day) => ({
    key: String(day.from),
    name: WEEKDAYS[new Date(day.from + DAY_MS - 1).getDay()],
    figures: [`${durationText(day.workMs)} at work`],
    share: day.workMs / most,
  }));
}

const KIND_NAMES: Readonly<Record<string, string>> = {
  read: "Reads",
  edit: "Edits",
  command: "Commands",
  web: "Web",
  subagent: "Sub-agents",
  skill: "Skills",
};

function kindRow(kind: string): Pick<Row, "words" | "name"> {
  if (kind.startsWith("mcp:")) return { words: "MCP server", name: kind.slice(4) };
  if (kind.startsWith("skill:")) return { words: "Skill", name: kind.slice(6) };
  return { words: KIND_NAMES[kind] ?? kind };
}

/** Calls by kind, as counted: a server or skill is named as it arrives, which Streamer mode has hidden. */
function callRows(timeline: Timeline): Row[] {
  const counts = callCounts(timeline, true);
  const most = Math.max(1, ...counts.map((one) => one.count));
  return counts.map(({ kind, count }) => {
    const figures = [count === 1 ? "1 call" : `${count} calls`];
    const { words, name } = kindRow(kind);
    return { key: kind, words, name, figures, share: count / most };
  });
}

function PlanRow({ row, styles }: { row: Row; styles: OfficeStyles }) {
  const t = useT();
  const name = useMemo(() => [styles.host.name, layout.name], [styles]);
  const title = [row.words === undefined ? null : t(row.words), row.name]
    .filter((part) => part !== null && part !== undefined)
    .join(": ");
  const fill = useMemo(
    () => [
      layout.bar,
      {
        width: `${Math.max(row.share * 100, 1)}%` as const,
        backgroundColor: String(styles.dot.running.backgroundColor),
      },
    ],
    [row.share, styles],
  );
  if (row.divider !== undefined) return <Text style={styles.host.note}>{row.divider}</Text>;
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${title}: ${row.figures.map(t).join(", ")}`}
      style={layout.row}
    >
      <View style={layout.head}>
        <Text style={name} numberOfLines={1}>
          {/* In an array so `Text` leaves it as it is: a name is not the office's to translate. */}
          {[title]}
        </Text>
        <View style={layout.figures}>
          {row.figures.map((figure) => (
            <Text key={figure} style={styles.host.note}>
              {figure}
            </Text>
          ))}
        </View>
      </View>
      <View style={fill} />
    </View>
  );
}

export interface PlanEatersCardProps {
  /** The last seven days. */
  timeline: Timeline;
  styles: OfficeStyles;
}

/**
 * What the last seven days used, five ways. The first four are by cost where the lanes report one
 * and by time at work otherwise; kinds of call are counts only, since nothing reports a cost per
 * server, skill or model.
 */
export function PlanEatersCard({ timeline, styles }: PlanEatersCardProps) {
  const [view, setView] = useState<Breakdown>("agent");
  const t = useT();
  const usage = usePlanUsageValue();
  const rows = useMemo(() => {
    if (view === "day") return dayRows(timeline);
    if (view === "call") return callRows(timeline);
    return laneRows(timeline, view, usage);
  }, [view, timeline, usage]);
  const nobody = !timeline.lanes.some((lane) => workOf(lane) > 0 || (lane.costUsd ?? 0) > 0);
  if (nobody) {
    return (
      <Text style={styles.host.empty}>
        Nobody was seen at work in the last seven days. The office sees only while it is open.
      </Text>
    );
  }
  return (
    <View style={styles.host.body}>
      <View role="group" aria-label={t("Break the plan down")} style={styles.segments}>
        {VIEWS.map(({ id, name }) => (
          <SegmentPill
            key={id}
            value={id}
            name={name}
            on={view === id}
            disabled={false}
            onPress={setView}
            styles={styles}
          />
        ))}
      </View>
      <View style={styles.host.group}>
        <Text accessibilityRole="header" style={styles.host.title}>
          What eats your plan
        </Text>
        {rows.map((row) => (
          <PlanRow key={row.key} row={row} styles={styles} />
        ))}
      </View>
      <Text style={styles.host.note}>
        Counted from what the office saw while it was open. Cost is as each provider reports it, and
        where it reports none the rows go by time at work.
      </Text>
      {view === "day" && (
        <Text style={styles.host.note}>
          Counted from what the office saw while it was open, in the 24 hours each bar ends.
        </Text>
      )}
      {view === "call" && (
        <Text style={styles.host.note}>
          Calls cover the whole seven days as far as the log reaches back: it keeps at most 40,000
          marks, and drops the oldest first.
        </Text>
      )}
      <Text style={styles.host.note}>
        Calls are counted, not costed: nothing reports a cost for an MCP server, a skill or a model,
        and a share of the weekly limit in money is not shown either.
      </Text>
    </View>
  );
}
