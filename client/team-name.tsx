import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "./text.js";
import { useRpc } from "@getpaseo/plugin/client";
import { TextInput } from "./text.js";
import { Icon } from "@getpaseo/plugin/client/ui";
import { teamRenameRpc } from "../shared/contracts.js";
import type { OfficeRoom } from "../shared/model.js";
import { TEAM_NAME_MAX } from "../shared/team-name.js";
import { ActionButton } from "./action-button.js";
import type { OfficeStyles } from "./styles.js";
import { useT } from "./ui-language.js";

interface TeamNameProps {
  room: OfficeRoom;
  styles: OfficeStyles;
}

const HINT = "The office's own name for this team. Empty goes back to the workspace's name.";

/**
 * Gives a room's team a name of the office's own: a button under the room's title that opens a
 * field. The workspace keeps its name in Paseo; while the team goes by another, a line above the
 * button says which workspace it is.
 */
export function TeamName({ room, styles }: TeamNameProps) {
  const rename = useRpc(teamRenameRpc);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const t = useT();
  const workspace = room.workspace;
  const own = workspace?.workspaceName;
  const start = useCallback(() => {
    // The field starts from the team's own name, empty while it goes by the workspace's.
    setDraft(own === undefined ? "" : room.baseName);
    setOpen(true);
  }, [own, room.baseName]);
  const cancel = useCallback(() => setOpen(false), []);
  const save = useCallback(async () => {
    if (!workspace) return;
    const answer = await rename({ workspaceId: workspace.id, name: draft });
    if (!answer.ok) throw new Error(answer.problem);
    setOpen(false);
  }, [rename, workspace, draft]);
  if (!workspace) return null;
  if (!open) {
    return (
      <>
        {own === undefined ? null : (
          <Text style={styles.fieldHint}>
            {t("Workspace")} {own}
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t("Rename team")} ${room.name}`}
          onPress={start}
          style={styles.quietButton}
        >
          <Icon name="Pencil" size={14} color={styles.iconColor} />
          <Text style={styles.sidebarButtonText}>Rename team</Text>
        </Pressable>
      </>
    );
  }
  return (
    <View style={styles.headerField}>
      <TextInput
        accessibilityLabel="Team name"
        accessibilityHint={HINT}
        value={draft}
        onChangeText={setDraft}
        maxLength={TEAM_NAME_MAX}
        placeholder={own ?? room.baseName}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.fieldInput}
      />
      <Text style={styles.fieldHint}>{HINT}</Text>
      <View style={styles.actions}>
        <ActionButton
          label="Save team name"
          pendingLabel="Saving..."
          onPress={save}
          primary
          styles={styles}
        />
        <ActionButton label="Cancel" pendingLabel="Cancel" onPress={cancel} styles={styles} />
      </View>
    </View>
  );
}
