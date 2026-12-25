import { useCallback, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { Text, TextInput } from "./text.js";
import { POST_TEXT_MAX, type BranchResult, type ChatImage } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { ImageDrafts, ImagePicker } from "./chat-compose-tools.js";
import type { ChatDraft } from "./office-link.js";
import { OfficeModal } from "./office-modal.js";
import type { OfficeStyles } from "./styles.js";

// Said before the press: what the new agent gets, and where it goes.
export const BRANCH_COPY_NOTE =
  "This copies what was said, as text: prompts and replies, not tool calls, the newest part. It is not the provider's own context.";
export const BRANCH_PROVIDER_NOTE =
  "The task, the copied text and any images go to the new agent's provider.";

export interface BranchFormProps {
  agentId: string;
  /** Asks the office to branch; absent where it cannot, and then the form is not offered. */
  branch(agentId: string, task: string, images: ChatImage[]): Promise<BranchResult>;
  /** The composer offers uploads here: images may be attached. */
  web: boolean;
  /** The new agent exists: the form is closed and its session opened. */
  onStarted(agentId: string): void;
  close(): void;
  styles: OfficeStyles;
}

/** A task and, on the web, up to four images, for a new agent that starts with this session's text. */
export function BranchForm({ agentId, branch, web, onStarted, close, styles }: BranchFormProps) {
  const [task, setTask] = useState("");
  const [images, setImages] = useState<ChatDraft["images"]>([]);
  const [reading, setReading] = useState(false);
  // A dismissed form forgets its press: reopened, it would start a second branch.
  const starting = useRef(false);
  const modalChange = useCallback(
    (open: boolean) => {
      if (!open && !starting.current) close();
    },
    [close],
  );
  const start = useCallback(async () => {
    starting.current = true;
    let result: BranchResult;
    try {
      result = await branch(
        agentId,
        task.trim(),
        images.map(({ mimeType, data }) => ({ mimeType, data })),
      );
    } finally {
      starting.current = false;
    }
    // A refusal is thrown so the button shows it where it was pressed.
    if (!result.ok) throw new Error(result.problem);
    close();
    onStarted(result.agentId);
  }, [branch, agentId, task, images, close, onStarted]);
  const imageDraft = useMemo(() => ({ images, setImages }), [images]);
  return (
    <OfficeModal open title="Branch" onOpenChange={modalChange}>
      <OfficeModal.Content>
        <View style={styles.sheet}>
          <TextInput
            accessibilityLabel="Task for the new agent"
            placeholder="What should the new agent do?"
            placeholderTextColor={styles.placeholderColor}
            multiline
            value={task}
            onChangeText={setTask}
            maxLength={POST_TEXT_MAX}
            style={styles.fieldInput}
          />
          {web && (
            <View style={styles.sheetField}>
              <ImagePicker draft={imageDraft} styles={styles} onReading={setReading} />
              {images.length > 0 && <ImageDrafts draft={imageDraft} styles={styles} />}
            </View>
          )}
          <Text style={styles.muted}>{BRANCH_COPY_NOTE}</Text>
          <Text style={styles.muted}>{BRANCH_PROVIDER_NOTE}</Text>
          {task.trim() === "" ? (
            <Text style={styles.fieldHint}>Write the task to start.</Text>
          ) : null}
          <ActionButton
            label="Start branch"
            pendingLabel="Starting…"
            primary
            disabled={task.trim() === "" || reading}
            onPress={start}
            styles={styles}
          />
        </View>
      </OfficeModal.Content>
    </OfficeModal>
  );
}
