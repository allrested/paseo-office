import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./text.js";
import { Icon, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { TextInput } from "./text.js";
import { useRpc } from "@getpaseo/plugin/client";
import { vaultReportRpc, vaultSearchRpc, vaultTalkRpc } from "../shared/contracts.js";
import {
  RULE_TEXT,
  resumeCommand,
  type PromptReport,
  type VaultHit,
  type VaultMessage,
  type VaultTalk,
} from "../shared/vault.js";
import { ActionButton } from "./action-button.js";
import { OfficeModal as Modal } from "./office-modal.js";
import { SegmentPill } from "./segment-pill.js";
import { OpenSettings } from "./open-settings.js";
import type { OfficeStyles } from "./styles.js";

type Tab = "search" | "report";

const OFF =
  "The history vault is off. With History vault on in the office's settings, the office keeps what is said in each conversation in a file on this host, and it can be searched here.";

interface Offer {
  /** Closes the card. */
  close(): void;
  /** Absent on a host that gives no way to its settings. */
  open: (() => void) | undefined;
}

const layout = StyleSheet.create({
  search: { flexDirection: "row", alignItems: "center", gap: 8 },
  field: { flex: 1 },
  list: { gap: 12 },
  hit: { gap: 2 },
  head: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  rule: { gap: 3 },
});

/** Why nothing is shown, and the way to the switch where the host has one. */
function VaultOff({ offer, styles }: { offer: Offer; styles: OfficeStyles }) {
  return (
    <>
      <Text style={styles.host.empty}>{OFF}</Text>
      {offer.open === undefined ? null : (
        <OpenSettings
          section="Privacy and safety"
          close={offer.close}
          open={offer.open}
          styles={styles}
        />
      )}
    </>
  );
}

function whenText(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const WHO = { user: "You", assistant: "Agent" } as const;

function Hit({
  hit,
  onOpen,
  styles,
}: {
  hit: VaultHit;
  onOpen(agentId: string): void;
  styles: OfficeStyles;
}) {
  const press = useCallback(() => onOpen(hit.agentId), [onOpen, hit.agentId]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${hit.name}, ${whenText(hit.at)}: ${hit.snippet}`}
      onPress={press}
      style={layout.hit}
    >
      <View style={layout.head}>
        <Text style={styles.host.name} numberOfLines={1}>
          {hit.name}
        </Text>
        <Text style={styles.host.note}>
          {hit.team} · {whenText(hit.at)}
        </Text>
      </View>
      <Text style={styles.host.note}>
        {WHO[hit.role]}: {hit.snippet}
      </Text>
    </Pressable>
  );
}

function Message({ message, styles }: { message: VaultMessage; styles: OfficeStyles }) {
  return (
    <View style={layout.hit}>
      <Text style={styles.host.note}>
        {WHO[message.role]} · {whenText(message.at)}
      </Text>
      <Text selectable style={styles.rowMeta}>
        {message.text}
      </Text>
    </View>
  );
}

const NEEDS_STREAMER_OFF =
  "Streamer mode is on, so the resume command is not sent to the office. Turn Streamer mode off in the office's settings to copy it.";

interface TalkProps {
  talk: VaultTalk;
  onBack(): void;
  onOpenAgent(agentId: string): void;
  styles: OfficeStyles;
}

/** Open agent and Copy resume command, for a conversation that has an agent or a kept session. */
function TalkActions({ talk, onOpenAgent, styles }: Omit<TalkProps, "onBack">) {
  const toast = useToast();
  const command = talk.resume ? resumeCommand(talk.resume) : null;
  const open = useCallback(() => onOpenAgent(talk.agentId), [onOpenAgent, talk.agentId]);
  const copy = useCallback(async () => {
    if (command === null) return;
    await copyText(command);
    toast.show("Resume command copied");
  }, [command, toast]);
  return (
    <View style={layout.list}>
      <View style={layout.search}>
        {talk.agentOpen === true && (
          <ActionButton
            label="Open agent"
            pendingLabel="Opening..."
            onPress={open}
            styles={styles}
          />
        )}
        {command !== null && (
          <ActionButton
            label="Copy resume command"
            pendingLabel="Copying..."
            onPress={copy}
            styles={styles}
          />
        )}
      </View>
      {talk.resumeHeld === true && <Text style={styles.host.note}>{NEEDS_STREAMER_OFF}</Text>}
    </View>
  );
}

function Talk({ talk, onBack, onOpenAgent, styles }: TalkProps) {
  return (
    <View style={styles.host.body}>
      <View style={layout.head}>
        <Text accessibilityRole="header" style={styles.host.title}>
          {talk.name} · {talk.team}
        </Text>
        <ActionButton label="Back" pendingLabel="Back" onPress={onBack} styles={styles} />
      </View>
      <TalkActions talk={talk} onOpenAgent={onOpenAgent} styles={styles} />
      <View style={layout.list}>
        {talk.messages.map((message) => (
          <Message key={`${message.at}:${message.role}`} message={message} styles={styles} />
        ))}
      </View>
    </View>
  );
}

function Report({ report, styles }: { report: PromptReport; styles: OfficeStyles }) {
  if (report.total === 0) {
    return <Text style={styles.host.empty}>No prompt of the last seven days is in the vault.</Text>;
  }
  return (
    <View style={styles.host.body}>
      <Text style={styles.host.title}>
        {report.clean} of {report.total} prompts had nothing to improve
      </Text>
      <View style={layout.list}>
        {report.rules.map((entry) => (
          <View key={entry.rule} style={layout.rule}>
            <Text style={styles.host.name}>
              {RULE_TEXT[entry.rule].title}: {entry.count}
            </Text>
            <Text style={styles.host.note}>{RULE_TEXT[entry.rule].advice}</Text>
            {entry.examples.map((example, index) => (
              // (two prompts of the same words are two examples)
              // oxlint-disable-next-line react/no-array-index-key
              <Text key={`${index}:${example}`} style={styles.rowMeta}>
                “{example}”
              </Text>
            ))}
          </View>
        ))}
      </View>
      <Text style={styles.host.note}>
        The prompt helper&apos;s rules, applied on this host to the prompts of the last seven days
        that are in the vault. No model reads them.
      </Text>
    </View>
  );
}

interface Found {
  on: boolean;
  hits: VaultHit[];
  query: string;
}

function problemOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The search: what was asked last, what it found, and the conversation that is open. */
function useVaultSearch() {
  const search = useRpc(vaultSearchRpc);
  const read = useRpc(vaultTalkRpc);
  const [draft, setDraft] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [talk, setTalk] = useState<VaultTalk | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = useCallback(async () => {
    const query = draft.trim();
    setProblem(null);
    try {
      const answer = await search({ query });
      setFound({ ...answer, query });
    } catch (error) {
      setProblem(`The vault cannot be searched: ${problemOf(error)}`);
    }
  }, [draft, search]);
  const open = useCallback(
    (agentId: string) => {
      setProblem(null);
      read({ agentId }).then(
        (answer) => {
          if (answer.talk === null) setProblem("That conversation is no longer in the vault.");
          else setTalk(answer.talk);
          return undefined;
        },
        (error: unknown) => setProblem(`The conversation cannot be read: ${problemOf(error)}`),
      );
    },
    [read],
  );
  const back = useCallback(() => setTalk(null), []);
  return { draft, setDraft, found, talk, problem, submit, open, back };
}

function Search({
  onOpenAgent,
  offer,
  styles,
}: {
  onOpenAgent(agentId: string): void;
  offer: Offer;
  styles: OfficeStyles;
}) {
  const { draft, setDraft, found, talk, problem, submit, open, back } = useVaultSearch();
  const submitNow = useCallback(() => void submit(), [submit]);
  const field = useMemo(() => [styles.fieldInput, layout.field], [styles]);
  if (talk !== null) {
    return <Talk talk={talk} onBack={back} onOpenAgent={onOpenAgent} styles={styles} />;
  }
  return (
    <View style={styles.host.body}>
      <View style={layout.search}>
        <TextInput
          accessibilityLabel="Search the history"
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={submitNow}
          placeholder="Words said in a conversation"
          autoCapitalize="none"
          autoCorrect={false}
          style={field}
        />
        <ActionButton
          label="Find"
          pendingLabel="Finding..."
          onPress={submit}
          disabled={draft.trim() === ""}
          styles={styles}
          primary
        />
      </View>
      {draft.trim() === "" ? <Text style={styles.fieldHint}>Type words to find.</Text> : null}
      {problem && (
        <Text accessibilityRole="alert" style={styles.actionError}>
          {problem}
        </Text>
      )}
      {found !== null && !found.on && <VaultOff offer={offer} styles={styles} />}
      {found !== null && found.on && found.hits.length === 0 && (
        <Text style={styles.host.empty}>Nothing in the vault has “{found.query}”.</Text>
      )}
      {found !== null && found.hits.length > 0 && (
        <View style={layout.list}>
          {found.hits.map((hit) => (
            <Hit
              key={`${hit.agentId}:${hit.at}:${hit.role}`}
              hit={hit}
              onOpen={open}
              styles={styles}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function ReportTab({ offer, styles }: { offer: Offer; styles: OfficeStyles }) {
  const ask = useRpc(vaultReportRpc);
  // Kept in a ref: the report is read once when the tab shows, whatever the call's identity.
  const asking = useRef(ask);
  asking.current = ask;
  const [read, setRead] = useState<{ on: boolean; report: PromptReport } | string | null>(null);
  useEffect(() => {
    let ended = false;
    asking.current({}).then(
      (answer) => {
        if (!ended) setRead(answer);
        return undefined;
      },
      (error: unknown) => {
        if (!ended) setRead(`The report cannot be read: ${problemOf(error)}`);
      },
    );
    return () => {
      ended = true;
    };
  }, []);
  if (read === null) return <Text style={styles.host.empty}>Reading the prompts...</Text>;
  if (typeof read === "string") {
    return (
      <Text accessibilityRole="alert" style={styles.actionError}>
        {read}
      </Text>
    );
  }
  if (!read.on) return <VaultOff offer={offer} styles={styles} />;
  return <Report report={read.report} styles={styles} />;
}

export interface VaultCardProps {
  open: boolean;
  styles: OfficeStyles;
  onClose(): void;
  /** Opens the agent's own page; the card is already closed when it is called. */
  onOpenAgent(agentId: string): void;
  onOpenSettings?: () => void;
}

/** The history vault: a search of what was said, and the week's prompts against the prompt helper's rules. */
export function VaultCard({ open, styles, onClose, onOpenAgent, onOpenSettings }: VaultCardProps) {
  const [tab, setTab] = useState<Tab>("search");
  const change = useCallback(
    (next: boolean) => {
      if (!next) onClose();
    },
    [onClose],
  );
  const openAgent = useCallback(
    (agentId: string) => {
      onClose();
      onOpenAgent(agentId);
    },
    [onClose, onOpenAgent],
  );
  const offer = useMemo(
    () => ({ close: onClose, open: onOpenSettings }),
    [onClose, onOpenSettings],
  );
  const icon = useMemo(
    () => <Icon name="Archive" size={18} color={String(styles.host.label.color)} />,
    [styles],
  );
  return (
    <Modal icon={icon} title="History" open={open} onOpenChange={change}>
      <Modal.Content>
        {open && (
          <View style={styles.host.body}>
            <View role="group" aria-label="History" style={styles.segments}>
              <SegmentPill<Tab>
                value="search"
                name="Search"
                on={tab === "search"}
                disabled={false}
                onPress={setTab}
                styles={styles}
              />
              <SegmentPill<Tab>
                value="report"
                name="Prompt report"
                on={tab === "report"}
                disabled={false}
                onPress={setTab}
                styles={styles}
              />
            </View>
            {tab === "search" ? (
              <Search onOpenAgent={openAgent} offer={offer} styles={styles} />
            ) : (
              <ReportTab offer={offer} styles={styles} />
            )}
          </View>
        )}
      </Modal.Content>
    </Modal>
  );
}
