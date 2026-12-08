import { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { Text } from "./text.js";
import { useRpc } from "@getpaseo/plugin/client";
import { forgottenActRpc, forgottenRpc, type OfficeAgent } from "../shared/contracts.js";
import {
  coordinatorModels,
  forgottenText,
  subModelsText,
  type Forgotten,
} from "../shared/forgotten.js";
import { useT } from "./ui-language.js";
import { ActionButton } from "./action-button.js";
import type { OfficeStyles } from "./styles.js";

// The plugin kit has no confirm dialog; as with the notes' Say now, a second press within this
// window is the yes. The server asks for it too.
const CONFIRM_MS = 5000;

type Act = (op: "give" | "remove", id: string, confirm: boolean) => Promise<void>;

interface RowProps {
  item: Forgotten;
  act: Act;
  /** Absent where the surface cannot open a workspace. */
  onOpenWorkspace: ((workspaceId: string) => void) | undefined;
  /** Read the list again, as it is after a worktree went. */
  refresh(): Promise<void>;
  styles: OfficeStyles;
}

/** What a row says of its place and its counts, in the interface's language. */
function rowWords(item: Forgotten, t: (text: string) => string) {
  // Both are null while Streamer mode is on: the row then has only its workspace's name.
  // A place git could not be read in says so: its other fields are not to be believed.
  const place = item.unread
    ? []
    : [
        item.branch === null ? null : `${t("Branch")}: ${item.branch}`,
        item.branch === null && item.folder !== null ? t("no branch checked out") : null,
        item.kind === "linked" ? t("linked worktree") : null,
        item.locked ? t("locked") : null,
      ].filter((part) => part !== null);
  const unfinished = forgottenText(item);
  const nothing = t(
    item.locked
      ? "Nothing is unfinished here. The worktree is locked."
      : "Nothing is unfinished here. The worktree can be removed.",
  );
  const orphan = item.workspaceId === null ? " (a worktree no workspace has)" : "";
  const counts = item.unread
    ? t("could not be read")
    : `${unfinished === "" ? nothing : unfinished}${orphan}`;
  return { place, counts };
}

function ForgottenRow({ item, act, onOpenWorkspace, refresh, styles }: RowProps) {
  const t = useT();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  const { id, workspaceId, name } = item;
  const open = useCallback(() => {
    if (workspaceId !== null) onOpenWorkspace?.(workspaceId);
  }, [onOpenWorkspace, workspaceId]);
  const give = useCallback(() => act("give", id, false), [act, id]);
  const remove = useCallback(async () => {
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    await act("remove", id, true);
    await refresh();
  }, [armed, act, id, refresh]);
  const { place, counts } = rowWords(item, t);
  // Only a worktree no workspace has is removed from here; the server decides what is safe.
  const canRemove = item.kind === "linked" && !item.unread && workspaceId === null;
  const archiveFirst = item.kind === "linked" && !item.unread && workspaceId !== null;
  const canGive = workspaceId !== null && !item.unread;
  return (
    <View>
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={[name, item.folder, ...place, counts]
          .filter((part) => part !== null)
          .join(", ")}
      >
        <Text style={styles.host.name}>{name}</Text>
        {item.folder !== null && <Text style={styles.host.note}>{item.folder}</Text>}
        {place.length > 0 && <Text style={styles.host.note}>{place.join(" · ")}</Text>}
        <Text style={styles.host.note}>{counts}</Text>
        {archiveFirst ? (
          <Text style={styles.host.note}>
            {t("Archive the workspace in Paseo to remove its worktree.")}
          </Text>
        ) : null}
      </View>
      <View style={styles.actions}>
        {workspaceId !== null && onOpenWorkspace ? (
          <ActionButton
            label="Open"
            pendingLabel="Opening..."
            name="Open"
            target={name}
            onPress={open}
            styles={styles}
          />
        ) : null}
        {canGive ? (
          <ActionButton
            label="Give to an agent"
            pendingLabel="Sending..."
            name="Give to an agent"
            target={name}
            onPress={give}
            styles={styles}
          />
        ) : null}
        {canRemove ? (
          <ActionButton
            label="Remove worktree"
            pendingLabel="Removing..."
            name="Remove worktree"
            target={name}
            onPress={remove}
            styles={styles}
          />
        ) : null}
      </View>
      {armed ? (
        <Text accessibilityRole="alert" style={styles.rowMeta}>
          {t(
            "Press again within 5 s. This runs git worktree remove without force. Files git ignores, such as .env, local databases and build output, are deleted with the folder.",
          )}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Checkouts with work nobody finished: changed files, commits on no remote, a stash. Read when
 * asked, since it runs git in every workspace's folder. Each row can be opened, given to an agent,
 * or, when it is a linked worktree, removed; the row names itself to the server by its id.
 */
export function ForgottenWork({
  styles,
  onOpenWorkspace,
}: {
  styles: OfficeStyles;
  onOpenWorkspace?: (workspaceId: string) => void;
}) {
  const read = useRpc(forgottenRpc);
  const send = useRpc(forgottenActRpc);
  const [found, setFound] = useState<readonly Forgotten[] | null>(null);
  const check = useCallback(async () => {
    const answer = await read({});
    setFound(answer.items);
  }, [read]);
  const act = useCallback<Act>(
    async (op, id, confirm) => {
      const answer = await send({ op, id, ...(confirm ? { confirm } : {}) });
      if (!answer.ok) throw new Error(answer.problem);
    },
    [send],
  );
  return (
    <View style={styles.host.group}>
      <View style={styles.host.groupHead}>
        <Text accessibilityRole="header" style={styles.host.title}>
          Forgotten work
        </Text>
        <ActionButton
          label={found === null ? "Check" : "Check again"}
          pendingLabel="Checking..."
          name="Check for forgotten work"
          onPress={check}
          styles={styles}
        />
      </View>
      {found === null && (
        <Text style={styles.host.note}>
          Looks in each workspace&apos;s folder, and its repository&apos;s other worktrees, for
          files not committed, commits no remote has, and stashes.
        </Text>
      )}
      {found !== null && found.length === 0 && (
        <Text style={styles.host.empty}>Every checkout is committed and pushed.</Text>
      )}
      {found?.map((item) => (
        <ForgottenRow
          key={item.id}
          item={item}
          act={act}
          onOpenWorkspace={onOpenWorkspace}
          refresh={check}
          styles={styles}
        />
      ))}
    </View>
  );
}

/** Each agent that has sub-agents, with its model and the models they run on; nothing while none has. */
export function SubagentModels({
  agents,
  styles,
}: {
  agents: readonly OfficeAgent[];
  styles: OfficeStyles;
}) {
  const coordinators = useMemo(() => coordinatorModels(agents), [agents]);
  if (coordinators.length === 0) return null;
  return (
    <View style={styles.host.group}>
      <Text accessibilityRole="header" style={styles.host.title}>
        Models
      </Text>
      {coordinators.map((lead) => {
        const text = `${lead.model ?? "an unnamed model"}; sub-agents: ${subModelsText(lead.subs)}`;
        return (
          <View
            key={lead.id}
            accessible
            accessibilityRole="text"
            accessibilityLabel={`${lead.name}: ${text}`}
          >
            <Text style={styles.host.name}>{lead.name}</Text>
            <Text style={styles.host.note}>{text}</Text>
          </View>
        );
      })}
    </View>
  );
}
