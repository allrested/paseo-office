import type { PluginTheme } from "@getpaseo/plugin";
import { memo, useCallback, useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text as NativeText, View } from "react-native";
import type { OfficeAgent, OfficeSnapshot } from "../shared/contracts.js";
import { agentTitle, dotTone } from "../shared/model.js";
import {
  agentStateWord,
  floorName,
  hostGroupNote,
  hostGroups,
  offlineLine,
  type Floor,
  type HostGroup,
} from "./floors.js";
import type { OfficeStyles } from "./styles.js";
import { Text } from "./text.js";
import { useT } from "./ui-language.js";
import { useFloorOfficesKnown } from "./use-floor.js";

const layout = StyleSheet.create({
  page: { padding: 12, gap: 16 },
  group: { gap: 4 },
  heading: { flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap" },
  name: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  note: { fontSize: 12, lineHeight: 17 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  title: { flexShrink: 1, fontSize: 13, lineHeight: 18 },
  word: { marginLeft: "auto", fontSize: 12, lineHeight: 17 },
});

interface RowProps {
  floor: Floor;
  agent: OfficeAgent;
  touch: boolean;
  colors: PluginTheme["colors"];
  styles: OfficeStyles;
  onOpen(floorId: string, agentId: string): void;
}

const AgentRow = memo(function AgentRow({ floor, agent, touch, colors, styles, onOpen }: RowProps) {
  const open = useCallback(() => onOpen(floor.id, agent.id), [onOpen, floor.id, agent.id]);
  const title = agentTitle(agent);
  const word = agentStateWord(agent);
  const t = useT();
  const row = useMemo(
    () => [
      layout.row,
      {
        minHeight: touch ? 44 : 34,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      },
    ],
    [touch, colors.border, colors.surface1],
  );
  const titleStyle = useMemo(
    () => [layout.title, { color: colors.foreground }],
    [colors.foreground],
  );
  const wordStyle = useMemo(
    () => [layout.word, { color: colors.foregroundMuted }],
    [colors.foregroundMuted],
  );
  return (
    <Pressable
      accessibilityRole="button"
      // The agent's title is its own; the state and the floor are the office's words.
      accessibilityLabel={`${title}, ${t(word)}, ${t(floorName(floor))}`}
      onPress={open}
      style={row}
    >
      <View style={styles.dot[dotTone(agent)]} />
      {/* The title is the agent's own, never one of the office's words. */}
      <NativeText numberOfLines={1} style={titleStyle}>
        {title}
      </NativeText>
      <Text style={wordStyle}>{word}</Text>
    </Pressable>
  );
});

interface GroupProps extends Omit<RowProps, "floor" | "agent"> {
  group: HostGroup;
}

const Group = memo(function Group({ group, colors, ...row }: GroupProps) {
  const name = useMemo(() => [layout.name, { color: colors.foreground }], [colors.foreground]);
  const note = useMemo(
    () => [layout.note, { color: colors.foregroundMuted }],
    [colors.foregroundMuted],
  );
  return (
    <View style={layout.group}>
      <View style={layout.heading}>
        <Text accessibilityRole="header" style={name}>
          {floorName(group.floor)}
        </Text>
        <Text style={note}>{hostGroupNote(group)}</Text>
      </View>
      {group.agents.map((agent) => (
        <AgentRow key={agent.id} floor={group.floor} agent={agent} colors={colors} {...row} />
      ))}
    </View>
  );
});

/**
 * Every host's agents on one page, a group per floor: who waits on the person first. A row
 * opens that agent on its own floor. The floors themselves are one host each; this is the place
 * that shows them all.
 */
export function AllHostsList({
  floors,
  home,
  touch,
  theme,
  styles,
  onOpen,
}: {
  floors: readonly Floor[];
  /** The office's own agents, as its server sends them. */
  home: OfficeSnapshot;
  touch: boolean;
  theme: PluginTheme;
  styles: OfficeStyles;
  onOpen(floorId: string, agentId: string): void;
}) {
  const known = useFloorOfficesKnown();
  const t = useT();
  const groups = useMemo(() => hostGroups(floors, home, known), [floors, home, known]);
  // The hosts the app has lost have nothing to list: one line names them all.
  const offline = useMemo(() => offlineLine(groups), [groups]);
  const offlineStyle = useMemo(
    () => [layout.note, { color: theme.colors.foregroundMuted }],
    [theme.colors.foregroundMuted],
  );
  return (
    <ScrollView accessibilityLabel={t("Agents on every host")} contentContainerStyle={layout.page}>
      {groups
        .filter((group) => group.state !== "offline")
        .map((group) => (
          <Group
            key={group.floor.id}
            group={group}
            touch={touch}
            colors={theme.colors}
            styles={styles}
            onOpen={onOpen}
          />
        ))}
      {offline === null ? null : <Text style={offlineStyle}>{offline}</Text>}
    </ScrollView>
  );
}
