import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { Text } from "./text.js";
import { Icon, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useRpc } from "@getpaseo/plugin/client";
import { timelineRpc } from "../shared/contracts.js";
import {
  DAY_MS,
  REPLAY_SPEEDS,
  TIMELINE_RANGES,
  doingAt,
  WEEKDAYS,
  durationText,
  recapLines,
  peopleTimeline,
  weekRecap,
  type ReplaySpeed,
  type Timeline,
  type TimelineLane,
  type TimelineRange,
  type TimelineState,
} from "../shared/timeline.js";
import { ActionButton } from "./action-button.js";
import { OfficeModal as Modal } from "./office-modal.js";
import { PlanEatersCard } from "./plan-eaters-card.js";
import { SegmentPill } from "./segment-pill.js";
import type { OfficeStyles } from "./styles.js";
import { useT } from "./ui-language.js";

type Tab = TimelineRange | "week" | "plan";
const WEEK_MS = 7 * DAY_MS;
/** A replay's head moves this often; each move is this long times the speed. */
const TICK_MS = 100;
/** While nothing is replayed the lanes are read again this often. */
const REFRESH_MS = 30_000;

const layout = StyleSheet.create({
  lanes: { gap: 10 },
  lane: { gap: 4 },
  laneHead: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  laneName: { flexShrink: 1 },
  track: { height: 14, borderRadius: 4, overflow: "hidden" },
  piece: { position: "absolute", top: 0, bottom: 0 },
  step: { position: "absolute", top: 0, bottom: 0, width: 1, opacity: 0.55 },
  head: { position: "absolute", top: 0, bottom: 0, width: 2 },
  controls: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  figures: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  figure: { flexBasis: 120, flexGrow: 1, gap: 2 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 6, height: 112 },
  barColumn: { flex: 1, alignItems: "center", justifyContent: "flex-end", gap: 4, height: "100%" },
  /** What is left of a day's column for its bar, between the time over it and the day under it. */
  barSlot: { flex: 1, width: "100%", justifyContent: "flex-end" },
  barValue: { textAlign: "center" },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  key: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 24, height: 14 },
  fillSwatch: { position: "absolute", left: 0, right: 0 },
  bar: { width: "100%", borderRadius: 3, minHeight: 2 },
});

function clockText(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function stateColor(styles: OfficeStyles, state: TimelineState): string {
  const dot = { work: "running", wait: "warning", fail: "danger", rest: "idle" } as const;
  return String(styles.dot[dot[state]].backgroundColor);
}

const STATE_NAMES: Readonly<Record<TimelineState, string>> = {
  work: "At work",
  wait: "Waiting for you",
  fail: "Stopped on an error",
  rest: "Resting",
};
const STATES = Object.keys(STATE_NAMES) as TimelineState[];

/**
 * How a state is drawn in a 14px track, apart from its colour: at work fills it, waiting is its
 * lower half, an error is hollow between two rails and resting is a thin line.
 */
function stateShape(styles: OfficeStyles, state: TimelineState): ViewStyle {
  const color = stateColor(styles, state);
  if (state === "work") return { top: 0, bottom: 0, backgroundColor: color };
  if (state === "wait") return { top: 7, bottom: 0, backgroundColor: color };
  if (state === "fail") {
    return { top: 0, bottom: 0, borderTopWidth: 4, borderBottomWidth: 4, borderColor: color };
  }
  return { top: 6, bottom: 5, backgroundColor: color, opacity: 0.6 };
}

/** The time a lane spent in each state it was seen in, in words. */
function totalsText(lane: TimelineLane, t: (text: string) => string): string {
  return STATES.flatMap((state) => {
    const ms = lane.spans.reduce(
      (sum, span) => (span.state === state ? sum + span.to - span.from : sum),
      0,
    );
    return ms === 0 ? [] : [`${t(STATE_NAMES[state])} ${t(durationText(ms))}`];
  }).join(" · ");
}

interface LaneProps {
  lane: TimelineLane;
  from: number;
  to: number;
  /** Where the replay is; null while nothing is replayed. */
  head: number | null;
  styles: OfficeStyles;
}

function Lane({ lane, from, to, head, styles }: LaneProps) {
  const width = to - from;
  const pieces = useMemo(() => {
    const percent = (at: number) => `${((at - from) / width) * 100}%` as const;
    return {
      spans: lane.spans.map((span) => ({
        key: `${span.from}`,
        state: span.state,
        style: [
          layout.piece,
          {
            left: percent(span.from),
            width: percent(from + (span.to - span.from)),
          } satisfies ViewStyle,
          stateShape(styles, span.state),
        ],
      })),
      steps: lane.steps.map((step, index) => ({
        key: `${step.at}:${index}`,
        style: [
          layout.step,
          { left: percent(step.at), backgroundColor: String(styles.host.name.color) },
        ],
      })),
    };
  }, [lane, from, width, styles]);
  const headStyle = useMemo(
    () =>
      head === null
        ? null
        : [
            layout.head,
            {
              left: `${((head - from) / width) * 100}%` as const,
              backgroundColor: String(styles.host.name.color),
            },
          ],
    [head, from, width, styles],
  );
  const doing = doingAt(lane, head ?? to - 1);
  const t = useT();
  const totals = totalsText(lane, t);
  const track = useMemo(() => [styles.host.track, layout.track], [styles]);
  const name = useMemo(() => [styles.host.name, layout.laneName], [styles]);
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${lane.name}, ${lane.team}: ${doing}${totals && `. ${totals}`}`}
      style={layout.lane}
    >
      <View style={layout.laneHead}>
        <Text style={name} numberOfLines={1}>
          {lane.name}
        </Text>
        <Text style={styles.host.note} numberOfLines={1}>
          {lane.team} · {doing}
        </Text>
      </View>
      <View style={track}>
        {pieces.spans.map((piece) => (
          <View key={piece.key} testID={`span-${piece.state}`} style={piece.style} />
        ))}
        {pieces.steps.map((piece) => (
          <View key={piece.key} style={piece.style} />
        ))}
        {headStyle && <View style={headStyle} />}
      </View>
      {totals === "" ? null : <Text style={styles.host.note}>{totals}</Text>}
    </View>
  );
}

/** The four states with their shapes, as the lanes draw them. */
function Legend({ styles }: { styles: OfficeStyles }) {
  const t = useT();
  return (
    <View role="group" aria-label={t("Timeline legend")} style={layout.legend}>
      {STATES.map((state) => (
        <View key={state} style={layout.key}>
          <View style={layout.swatch}>
            <View
              testID={`legend-${state}`}
              style={StyleSheet.compose(layout.fillSwatch, stateShape(styles, state))}
            />
          </View>
          <Text style={styles.host.note}>{STATE_NAMES[state]}</Text>
        </View>
      ))}
    </View>
  );
}

function Figure({ label, value, styles }: { label: string; value: string; styles: OfficeStyles }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={layout.figure}>
      <Text style={styles.host.title}>{value}</Text>
      <Text style={styles.host.note}>{label}</Text>
    </View>
  );
}

interface WeekProps {
  timeline: Timeline;
  streamer: boolean;
  onRecapPicture: ((timeline: Timeline) => void) | undefined;
  styles: OfficeStyles;
}

function Week({ timeline, streamer, onRecapPicture, styles }: WeekProps) {
  const recap = useMemo(() => weekRecap(timeline), [timeline]);
  const toast = useToast();
  const t = useT();
  const picture = useCallback(async () => onRecapPicture?.(timeline), [onRecapPicture, timeline]);
  // The picture where there is a 3D floor to draw it; the same figures as text everywhere else.
  const copy = useCallback(async () => {
    await copyText(recapLines(recap, streamer, t).join("\n"));
    toast.show(t("Copied"));
  }, [recap, streamer, t, toast]);
  const most = Math.max(1, ...recap.days.map((day) => day.workMs));
  const bars = useMemo(
    () =>
      recap.days.map((day) => ({
        key: String(day.from),
        // The day a bar's 24 hours end in: the last one is today.
        label: WEEKDAYS[new Date(day.from + DAY_MS - 1).getDay()],
        text: durationText(day.workMs),
        style: [
          layout.bar,
          {
            height: `${(day.workMs / most) * 100}%` as const,
            backgroundColor: stateColor(styles, "work"),
            opacity: day.workMs === 0 ? 0.25 : 1,
          },
        ],
      })),
    [recap.days, most, styles],
  );
  if (recap.workMs === 0) {
    return (
      <Text style={styles.host.empty}>
        Nobody was seen at work in the last seven days. The office sees only while it is open.
      </Text>
    );
  }
  return (
    <View style={styles.host.body}>
      <View style={layout.figures}>
        <Figure label="At work" value={durationText(recap.workMs)} styles={styles} />
        <Figure label="Turns" value={String(recap.prompts)} styles={styles} />
        <Figure label="Edits" value={String(recap.edits)} styles={styles} />
        <Figure label="Commands" value={String(recap.commands)} styles={styles} />
        <Figure
          label="Cost"
          value={recap.costUsd === null ? "Not reported" : `$${recap.costUsd.toFixed(2)}`}
          styles={styles}
        />
        {!streamer && (
          <Figure label="Busiest team" value={recap.busiestTeam ?? "None"} styles={styles} />
        )}
      </View>
      <View style={layout.bars}>
        {bars.map((bar) => (
          <View
            key={bar.key}
            accessible
            role="img"
            accessibilityLabel={`${bar.label}: ${bar.text} at work`}
            style={layout.barColumn}
          >
            <Text style={StyleSheet.compose(styles.host.note, layout.barValue)}>{bar.text}</Text>
            <View style={layout.barSlot}>
              <View style={bar.style} />
            </View>
            <Text style={styles.host.note}>{bar.label}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.host.note}>
        Counted from what the office saw while it was open, in the 24 hours each bar ends.
      </Text>
      <View style={layout.controls}>
        {onRecapPicture === undefined ? (
          <ActionButton
            label="Copy as text"
            pendingLabel="Copy as text"
            onPress={copy}
            styles={styles}
          />
        ) : (
          <ActionButton
            label="Recap picture"
            pendingLabel="Recap picture"
            onPress={picture}
            styles={styles}
          />
        )}
      </View>
    </View>
  );
}

interface Replay {
  head: number;
  playing: boolean;
}

/** A replay's head, moved while it plays; it stops at the end. */
function useReplay(timeline: Timeline | null, speed: ReplaySpeed) {
  const [replay, setReplay] = useState<Replay | null>(null);
  const end = timeline?.to ?? 0;
  const playing = replay?.playing ?? false;
  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(() => {
      setReplay((now) => {
        if (now === null || !now.playing) return now;
        const head = now.head + TICK_MS * speed;
        return head >= end ? { head: end, playing: false } : { head, playing: true };
      });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, speed, end]);
  const toggle = useCallback(() => {
    if (timeline === null) return;
    setReplay((now) => {
      // From the start when there is none, and again when the last one reached the end.
      if (now === null || now.head >= timeline.to) return { head: timeline.from, playing: true };
      return { head: now.head, playing: !now.playing };
    });
  }, [timeline]);
  const stop = useCallback(() => setReplay(null), []);
  return { replay, toggle, stop };
}

interface LanesProps {
  timeline: Timeline;
  replay: Replay | null;
  speed: ReplaySpeed;
  onSpeed(next: ReplaySpeed): void;
  onToggle(): void;
  onStop(): void;
  /** Replays these lanes on the 3D floor; absent where there is none to replay on. */
  onFloor: (() => void) | undefined;
  styles: OfficeStyles;
}

/** The replay's controls over a lane per agent. */
function Lanes({
  timeline,
  replay,
  speed,
  onSpeed,
  onToggle,
  onStop,
  onFloor,
  styles,
}: LanesProps) {
  const floor = useCallback(async () => onFloor?.(), [onFloor]);
  let playLabel = "Replay";
  if (replay?.playing) playLabel = "Pause";
  else if (replay !== null && replay.head < timeline.to) playLabel = "Resume";
  return (
    <>
      <View style={layout.controls}>
        <ActionButton
          label={playLabel}
          pendingLabel={playLabel}
          onPress={onToggle}
          disabled={timeline.lanes.length === 0}
          styles={styles}
          primary
        />
        {replay !== null && (
          <ActionButton label="Now" pendingLabel="Now" onPress={onStop} styles={styles} />
        )}
        {onFloor === undefined ? null : (
          <ActionButton
            label="Replay on the floor"
            pendingLabel="Replay on the floor"
            onPress={floor}
            disabled={timeline.lanes.length === 0}
            styles={styles}
          />
        )}
        <View role="group" aria-label="Replay speed" style={styles.segments}>
          {REPLAY_SPEEDS.map((value) => (
            <SegmentPill
              key={value}
              value={value}
              name={`${value} times the clock`}
              text={`${value}×`}
              on={speed === value}
              disabled={false}
              onPress={onSpeed}
              styles={styles}
            />
          ))}
        </View>
        <Text accessibilityLiveRegion="none" style={styles.machineValue}>
          {clockText(replay?.head ?? timeline.to)}
        </Text>
      </View>
      {timeline.lanes.length === 0 ? (
        <Text style={styles.host.empty}>
          Nobody was seen in this time. The office sees only while it is open.
        </Text>
      ) : (
        <View style={layout.lanes}>
          {timeline.lanes.map((lane) => (
            <Lane
              key={lane.id}
              lane={lane}
              from={timeline.from}
              to={timeline.to}
              head={replay?.head ?? null}
              styles={styles}
            />
          ))}
        </View>
      )}
      <Legend styles={styles} />
      <Text style={styles.host.note}>
        A gap is a time the office was closed. The marks are tool calls.
      </Text>
    </>
  );
}

interface Read {
  timeline: Timeline | null;
  problem: string | null;
}

/** The lanes of the last `ms`, read when the card shows and again while `fresh`. */
function useTimeline(open: boolean, ms: number, fresh: boolean): Read {
  const ask = useRpc(timelineRpc);
  // Kept in a ref: the read restarts with the range, not with the call's identity.
  const asking = useRef(ask);
  asking.current = ask;
  const [read, setRead] = useState<Read & { ms: number }>({ timeline: null, problem: null, ms });
  useEffect(() => {
    if (!open) return undefined;
    let ended = false;
    const load = async () => {
      const to = Date.now();
      try {
        const answer = await asking.current({ from: to - ms, to });
        if (ended) return;
        setRead(
          answer.ok
            ? { timeline: answer.timeline, problem: null, ms }
            : { timeline: null, problem: answer.problem, ms },
        );
      } catch (error) {
        const problem = error instanceof Error ? error.message : String(error);
        if (!ended) setRead({ timeline: null, problem, ms });
      }
    };
    void load();
    const timer = fresh ? setInterval(() => void load(), REFRESH_MS) : null;
    return () => {
      ended = true;
      if (timer !== null) clearInterval(timer);
    };
  }, [open, ms, fresh]);
  // Another range's lanes are not shown under this one's pills.
  return read.ms === ms ? read : { timeline: null, problem: null };
}

export interface TimelineCardProps {
  open: boolean;
  styles: OfficeStyles;
  /**
   * Replays the range on the floor, at the card's speed; the card closes for it. Absent where no
   * 3D floor is showing, and then no button offers it.
   */
  onFloorReplay?(timeline: Timeline, speed: ReplaySpeed): void;
  /**
   * Draws the week as a picture over the floor; the card closes for it. Absent where no live 3D
   * floor can draw one, and then This week offers Copy as text instead.
   */
  onRecapPicture?(timeline: Timeline): void;
  /** Streamer mode: the busiest team is left out of what is copied. */
  streamer: boolean;
  onClose(): void;
}

/**
 * What each agent was at over the last hours, a lane each, replayed at up to 120 times the
 * clock; and the week in figures. It shows what the office saw while it was open.
 */
export function TimelineCard({
  open,
  styles,
  streamer,
  onFloorReplay,
  onRecapPicture,
  onClose,
}: TimelineCardProps) {
  const [tab, setTab] = useState<Tab>("1h");
  const [speed, setSpeed] = useState<ReplaySpeed>(60);
  // The week and the plan read the same seven days.
  const wide = tab === "week" || tab === "plan";
  const ms = wide ? WEEK_MS : (TIMELINE_RANGES.find((r) => r.id === tab)?.ms ?? 0);
  const [replaying, setReplaying] = useState(false);
  const { timeline: whole, problem } = useTimeline(open, ms, !replaying);
  // The prompt helpers' lanes are read for what the plan went on, and shown nowhere else.
  const timeline = useMemo(() => (whole === null ? null : peopleTimeline(whole)), [whole]);
  const { replay, toggle, stop } = useReplay(wide ? null : timeline, speed);
  useEffect(() => setReplaying(replay !== null), [replay]);
  const replayOnFloor = useCallback(() => {
    if (timeline === null || onFloorReplay === undefined) return;
    stop();
    onClose();
    onFloorReplay(timeline, speed);
  }, [timeline, onFloorReplay, stop, onClose, speed]);
  const recapOnFloor = useCallback(
    (week: Timeline) => {
      onClose();
      onRecapPicture?.(week);
    },
    [onClose, onRecapPicture],
  );
  const choose = useCallback(
    (next: Tab) => {
      stop();
      setTab(next);
    },
    [stop],
  );
  const change = useCallback(
    (next: boolean) => {
      if (next) return;
      stop();
      onClose();
    },
    [onClose, stop],
  );
  const icon = useMemo(
    () => <Icon name="History" size={18} color={String(styles.host.label.color)} />,
    [styles],
  );
  return (
    <Modal icon={icon} title="Timeline" open={open} onOpenChange={change}>
      <Modal.Content>
        {open && (
          <View style={styles.host.body}>
            <View role="group" aria-label="Range" style={styles.segments}>
              {TIMELINE_RANGES.map((range) => (
                <SegmentPill
                  key={range.id}
                  value={range.id}
                  name={range.label}
                  on={tab === range.id}
                  disabled={false}
                  onPress={choose}
                  styles={styles}
                />
              ))}
              <SegmentPill
                value="week"
                name="This week"
                on={tab === "week"}
                disabled={false}
                onPress={choose}
                styles={styles}
              />
              <SegmentPill
                value="plan"
                name="Plan breakdown"
                text="Plan"
                on={tab === "plan"}
                disabled={false}
                onPress={choose}
                styles={styles}
              />
            </View>
            {problem && (
              <Text accessibilityRole="alert" style={styles.actionError}>
                The timeline cannot be read: {problem}
              </Text>
            )}
            {timeline === null && problem === null && (
              <Text style={styles.host.empty}>Reading the timeline...</Text>
            )}
            {timeline !== null && tab === "week" && (
              <Week
                timeline={timeline}
                streamer={streamer}
                onRecapPicture={onRecapPicture === undefined ? undefined : recapOnFloor}
                styles={styles}
              />
            )}
            {whole !== null && tab === "plan" && (
              <PlanEatersCard timeline={whole} styles={styles} />
            )}
            {timeline !== null && tab !== "week" && tab !== "plan" && (
              <Lanes
                timeline={timeline}
                replay={replay}
                speed={speed}
                onSpeed={setSpeed}
                onToggle={toggle}
                onStop={stop}
                onFloor={onFloorReplay === undefined ? undefined : replayOnFloor}
                styles={styles}
              />
            )}
          </View>
        )}
      </Modal.Content>
    </Modal>
  );
}
