import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { Text } from "./text.js";
import { TextInput } from "./text.js";
import { ActionButton } from "./action-button.js";
import {
  NOBODY,
  pickerGroups,
  recipientLabels,
  showsSearch,
  teamRows,
} from "./agent-picker-text.js";
import type { DotTone, OfficeRoom } from "../shared/model.js";
import type { RosterTeam } from "../shared/roster.js";
import type { OfficeStyles } from "./styles.js";
import { useT } from "./ui-language.js";
import { focusById, listenForSpace } from "./web-env.web.js";

interface RowProps {
  value: string;
  title: string;
  detail: string;
  /** Null for the row that is nobody: it has no state to show. */
  tone: DotTone | null;
  selected: boolean;
  /** The page opened on this row: it takes the keyboard's focus. */
  takesFocus: boolean;
  onChoose(value: string): void;
  styles: OfficeStyles;
}

/** One choice of the page: a radio drawn as a row. */
export function Row({
  value,
  title,
  detail,
  tone,
  selected,
  takesFocus,
  onChoose,
  styles,
}: RowProps) {
  const press = useCallback(() => onChoose(value), [onChoose, value]);
  const t = useT();
  // Enter presses any Pressable; Space, the key that picks a radio, only a button.
  const id = useId();
  useEffect(() => listenForSpace(id, press), [id, press]);
  // The form's row that opened the page is gone: without this the focus falls to the page's body.
  useEffect(() => {
    if (takesFocus) focusById(id);
  }, [id, takesFocus]);
  const [hovered, setHovered] = useState(false);
  const hoverIn = useCallback(() => setHovered(true), []);
  const hoverOut = useCallback(() => setHovered(false), []);
  const [pressed, setPressed] = useState(false);
  const pressIn = useCallback(() => setPressed(true), []);
  const pressOut = useCallback(() => setPressed(false), []);
  const lit = pressed || hovered;
  return (
    <Pressable
      id={id}
      accessibilityRole="radio"
      aria-checked={selected}
      accessibilityLabel={`${t(title)}: ${t(detail)}`}
      onPress={press}
      onPressIn={pressIn}
      onPressOut={pressOut}
      onHoverIn={hoverIn}
      onHoverOut={hoverOut}
      style={selected ? styles.pickerRowSelected : styles.pickerRow}
    >
      {lit ? <View style={styles.pressedFill} /> : null}
      {/* The slot keeps the dot's width for nobody too, so every title starts on one rail. */}
      <View style={styles.pickerLead}>
        {tone === null ? null : <View style={styles.dot[tone]} />}
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.sheetText} numberOfLines={1}>
          {title}
        </Text>
        <Text style={selected ? styles.pickerDetailSelected : styles.rowMeta} numberOfLines={1}>
          {detail}
        </Text>
      </View>
    </Pressable>
  );
}

export interface AgentPickerProps {
  /** Every room of the office. */
  rooms: readonly OfficeRoom[];
  /** The board's room: its agents come first. */
  roomId: string;
  /** The chosen agent's id, `team:<id>` for a team, or NOBODY. */
  value: string;
  /** The roster's teams, when the lobby's form offers them: a group under the default choice. */
  teams?: readonly RosterTeam[];
  /** A row was pressed: the page's owner takes the choice and shows the form again. */
  onChoose(value: string): void;
  onBack(): void;
  styles: OfficeStyles;
}

const NO_TEAMS: readonly RosterTeam[] = [];

/** The page of a board's sheet that chooses who a post wakes. */
export function AgentPicker({
  rooms,
  roomId,
  value,
  teams = NO_TEAMS,
  onChoose,
  onBack,
  styles,
}: AgentPickerProps) {
  const [query, setQuery] = useState("");
  const labels = recipientLabels(roomId);
  const searchable = showsSearch(rooms);
  const groups = useMemo(
    () => pickerGroups(rooms, roomId, searchable ? query : ""),
    [rooms, roomId, query, searchable],
  );
  const wantedTeams = useMemo(() => {
    const wanted = searchable ? query.trim().toLowerCase() : "";
    return teamRows(teams.filter((team) => team.name.toLowerCase().includes(wanted)));
  }, [teams, query, searchable]);
  return (
    <View style={styles.sheet}>
      <View style={styles.actions}>
        <ActionButton label="Back" pendingLabel="Back" onPress={onBack} styles={styles} />
      </View>
      {searchable ? (
        <TextInput
          accessibilityLabel="Search agents"
          value={query}
          onChangeText={setQuery}
          placeholder="Search by agent or room"
          placeholderTextColor={styles.placeholderColor}
          // On native the keyboard would rise over the list; the host autofocuses on web only too.
          autoFocus={Platform.OS === "web"}
          style={styles.pickerSearch}
        />
      ) : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={labels.field} style={styles.sheet}>
        <View style={styles.pickerRows}>
          <Row
            value={NOBODY}
            title={labels.defaultChoice}
            detail={labels.detail}
            tone={null}
            selected={value === NOBODY}
            takesFocus={!searchable && value === NOBODY}
            onChoose={onChoose}
            styles={styles}
          />
        </View>
        {wantedTeams.length > 0 ? (
          <View style={styles.sheetField}>
            <Text style={styles.sheetLabel}>Teams</Text>
            <View style={styles.pickerRows}>
              {wantedTeams.map((row) => (
                <Row
                  key={row.value}
                  value={row.value}
                  title={row.title}
                  detail={row.detail}
                  tone={null}
                  selected={value === row.value}
                  takesFocus={!searchable && value === row.value}
                  onChoose={onChoose}
                  styles={styles}
                />
              ))}
            </View>
          </View>
        ) : null}
        {groups.map((group) => (
          <View key={group.label} style={styles.sheetField}>
            <Text style={styles.sheetLabel}>{group.label}</Text>
            <View style={styles.pickerRows}>
              {group.rows.map((row) => (
                <Row
                  key={row.agentId}
                  value={row.agentId}
                  title={row.title}
                  detail={row.detail}
                  tone={row.tone}
                  selected={value === row.agentId}
                  takesFocus={!searchable && value === row.agentId}
                  onChoose={onChoose}
                  styles={styles}
                />
              ))}
            </View>
          </View>
        ))}
        {searchable && query.trim() !== "" && groups.length === 0 && wantedTeams.length === 0 ? (
          <Text style={styles.muted}>No agent matches.</Text>
        ) : null}
      </View>
    </View>
  );
}
