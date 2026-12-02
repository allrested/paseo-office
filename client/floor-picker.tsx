import type { PluginTheme } from "@getpaseo/plugin";
import { memo, useCallback, useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { OTHER_FLOOR_NOTE, floorName, type Floor } from "./floors.js";
import type { FloorChoice } from "./use-floor.js";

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
});

interface FloorButtonProps {
  floor: Floor;
  shown: boolean;
  touch: boolean;
  colors: PluginTheme["colors"];
  choose(id: string): void;
}

const FloorButton = memo(function FloorButton({
  floor,
  shown,
  touch,
  colors,
  choose,
}: FloorButtonProps) {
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={floor.online ? floorName(floor) : `${floorName(floor)}, offline`}
      accessibilityState={state}
      disabled={!floor.online}
      onPress={press}
      style={style}
    >
      <Text style={numberStyle}>{floor.number}</Text>
      <Text numberOfLines={1} style={labelStyle}>
        {floor.label}
      </Text>
    </Pressable>
  );
});

/**
 * The lift's panel: one button per host the app has, the office's own first. Drawn only when
 * there is more than one floor.
 */
export function FloorPicker({
  choice,
  touch,
  theme,
}: {
  choice: FloorChoice;
  touch: boolean;
  theme: PluginTheme;
}) {
  const { colors } = theme;
  const noteStyle = useMemo(
    () => [layout.note, { color: colors.foregroundMuted }],
    [colors.foregroundMuted],
  );
  if (choice.floors.length < 2) return null;
  return (
    <View accessibilityLabel="Floors" style={layout.bar}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={layout.row}
      >
        {choice.floors.map((floor) => (
          <FloorButton
            key={floor.id}
            floor={floor}
            shown={floor.id === choice.floor.id}
            touch={touch}
            colors={colors}
            choose={choice.choose}
          />
        ))}
      </ScrollView>
      {!choice.floor.home && <Text style={noteStyle}>{OTHER_FLOOR_NOTE}</Text>}
    </View>
  );
}
