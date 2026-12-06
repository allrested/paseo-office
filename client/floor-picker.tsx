import type { PluginTheme } from "@getpaseo/plugin";
import { memo, useCallback, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";
import { OTHER_FLOOR_NOTE, floorButtonLabel, type Floor } from "./floors.js";
import { Text } from "./text.js";
import { useT } from "./ui-language.js";
import { useFloorsWaiting, type FloorChoice } from "./use-floor.js";

const layout = StyleSheet.create({
  bar: { gap: 4, paddingHorizontal: 12, paddingVertical: 6 },
  row: { flexDirection: "row", gap: 6, alignItems: "center" },
  floor: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  number: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  label: { fontSize: 12, lineHeight: 17, maxWidth: 160 },
  note: { fontSize: 12, lineHeight: 17 },
  off: { opacity: 0.5 },
  // A finger's 44 px, with the one line in the middle of it.
  noteButton: { minHeight: 44, justifyContent: "center" },
  waiting: {
    minWidth: 18,
    paddingHorizontal: 5,
    borderRadius: 6,
    borderWidth: 1,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: "700",
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
});

interface FloorButtonProps {
  floor: Floor;
  shown: boolean;
  /** How many of the floor's agents wait on the person. */
  waiting: number;
  touch: boolean;
  colors: PluginTheme["colors"];
  choose(id: string): void;
}

const FloorButton = memo(function FloorButton({
  floor,
  shown,
  waiting,
  touch,
  colors,
  choose,
}: FloorButtonProps) {
  const t = useT();
  const press = useCallback(() => choose(floor.id), [choose, floor.id]);
  const style = useMemo(
    () => [
      layout.floor,
      {
        minHeight: touch ? 44 : 30,
        borderColor: shown ? colors.accent : colors.border,
        backgroundColor: shown ? colors.surface2 : colors.surface1,
      },
      !floor.online && layout.off,
    ],
    [touch, shown, colors, floor.online],
  );
  const state = useMemo(
    () => ({ selected: shown, disabled: !floor.online }),
    [shown, floor.online],
  );
  const numberStyle = useMemo(() => [layout.number, { color: colors.accent }], [colors.accent]);
  const labelStyle = useMemo(
    () => [layout.label, { color: colors.foreground }],
    [colors.foreground],
  );
  // The count is in the text colour on the page's ground: the accent falls short of contrast there.
  const waitingStyle = useMemo(
    () => [layout.waiting, { color: colors.foreground, borderColor: colors.foreground }],
    [colors.foreground],
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(floorButtonLabel(floor, waiting))}
      accessibilityState={state}
      disabled={!floor.online}
      onPress={press}
      style={style}
    >
      <NativeText style={numberStyle}>{floor.number}</NativeText>
      {/* The host's own name, never one of the office's words. */}
      <NativeText numberOfLines={1} style={labelStyle}>
        {floor.label}
      </NativeText>
      {floor.online && waiting > 0 ? (
        <Text accessible={false} style={waitingStyle}>
          {waiting > 99 ? "99+" : waiting}
        </Text>
      ) : null}
    </Pressable>
  );
});

/**
 * What another host's floor shows and what it leaves to that host's own office. Under a finger
 * it is one line that a tap opens: three lines above a phone's floor are a tenth of the floor.
 */
function FloorNote({ touch, style }: { touch: boolean; style: StyleProp<TextStyle> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((value) => !value), []);
  const state = useMemo(() => ({ expanded: open }), [open]);
  if (!touch) return <Text style={style}>{OTHER_FLOOR_NOTE}</Text>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("About another host's floor")}
      accessibilityState={state}
      onPress={toggle}
      style={layout.noteButton}
    >
      <Text numberOfLines={open ? undefined : 1} style={style}>
        {OTHER_FLOOR_NOTE}
      </Text>
    </Pressable>
  );
}

/** Every host's agents on one page: the button before the floors. */
const AllButton = memo(function AllButton({
  shown,
  touch,
  colors,
  onPress,
}: {
  shown: boolean;
  touch: boolean;
  colors: PluginTheme["colors"];
  onPress(): void;
}) {
  const t = useT();
  const style = useMemo(
    () => [
      layout.floor,
      {
        minHeight: touch ? 44 : 30,
        borderColor: shown ? colors.accent : colors.border,
        backgroundColor: shown ? colors.surface2 : colors.surface1,
      },
    ],
    [touch, shown, colors],
  );
  const state = useMemo(() => ({ selected: shown }), [shown]);
  const labelStyle = useMemo(
    () => [layout.label, { color: colors.foreground }],
    [colors.foreground],
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("All hosts")}
      accessibilityState={state}
      onPress={onPress}
      style={style}
    >
      <Text style={labelStyle}>All</Text>
    </Pressable>
  );
});

/**
 * The lift's panel: one button per host the app has, the office's own first. Drawn only when
 * there is more than one floor.
 */
export function FloorPicker({
  choice,
  homeWaiting,
  touch,
  theme,
}: {
  choice: FloorChoice;
  /** How many of the office's own agents wait on the person; the other floors' come from their hosts. */
  homeWaiting: number;
  touch: boolean;
  theme: PluginTheme;
}) {
  const { colors } = theme;
  const noteStyle = useMemo(
    () => [layout.note, { color: colors.foregroundMuted }],
    [colors.foregroundMuted],
  );
  const waiting = useFloorsWaiting();
  const t = useT();
  if (choice.floors.length < 2) return null;
  return (
    <View accessibilityLabel={t("Floors")} style={layout.bar}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={layout.row}
      >
        <AllButton
          shown={choice.overview}
          touch={touch}
          colors={colors}
          onPress={choice.showOverview}
        />
        {choice.floors.map((floor) => (
          <FloorButton
            key={floor.id}
            floor={floor}
            shown={!choice.overview && floor.id === choice.floor.id}
            waiting={floor.home ? homeWaiting : (waiting.get(floor.id) ?? 0)}
            touch={touch}
            colors={colors}
            choose={choice.choose}
          />
        ))}
      </ScrollView>
      {!choice.floor.home && !choice.overview && <FloorNote touch={touch} style={noteStyle} />}
    </View>
  );
}
