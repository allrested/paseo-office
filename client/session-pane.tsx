import { memo, useCallback, useMemo, type SetStateAction } from "react";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import type { OfficeAgent } from "../shared/contracts.js";
import { agentTitle, dotTone, type OfficeModel } from "../shared/model.js";
import type { ColumnSession } from "./office-column.js";
import { GenuiSessionContext } from "./genui-card.js";
import { SessionPanel } from "./session-panel.js";
import type { OfficeStyles } from "./styles.js";
import type { AgentActions } from "./use-agent-actions.js";
import type { ReplyFiles, ReplyImages } from "./reply-send.js";
import type { ReplyDrafts } from "./use-reply-drafts.js";

/** The tab for an open session; one whose agent has left keeps a tab that names its id. */
export function sessionTabsOf(
  agentIds: readonly string[],
  agents: OfficeModel["agents"],
): ColumnSession[] {
  return agentIds.map((agentId) => {
    const agent = agents.get(agentId);
    return agent === undefined
      ? { agentId, title: `Agent ${agentId.slice(0, 8)}`, tone: "idle" }
      : { agentId, title: agentTitle(agent), tone: dotTone(agent) };
  });
}

/** What the surface holds for its sessions: the model, and what a pane takes of it. */
export interface SessionContext extends SessionPaneContext {
  model: OfficeModel;
  replies: ReplyDrafts;
}

/** What a pane takes from the surface, the same for every session; never the office model. */
export interface SessionPaneContext {
  actions: AgentActions;
  showWorkspace?(agentId: string): void;
  openSettings?(): void;
  closeSession(agentId: string): void;
}

/** One agent as the office lists it, and the name of its room: all a session's panel reads of the model. */
export function sessionOf(
  model: OfficeModel,
  agentId: string,
): { agent: OfficeAgent | null; room: string | null } {
  const roomId = model.roomOfAgent.get(agentId);
  return {
    agent:
      model.agents.get(agentId) ?? model.home.get(agentId) ?? model.helpers.get(agentId) ?? null,
    room: model.rooms.find((candidate) => candidate.id === roomId)?.name ?? null,
  };
}

export function sessionChildren(model: OfficeModel, agentId: string): OfficeAgent[] {
  return [...model.agents.values()].filter((agent) => agent.parentAgentId === agentId);
}

export interface SessionPaneProps {
  agentId: string;
  hideClose?: boolean;
  inSheet?: boolean;
  subagents?: readonly OfficeAgent[];
  onOpenSubagent?(id: string): void;
  /** Opens a session, for the agent a branch starts. */
  onOpenAgent?(id: string): void;
  /** The agent as the office lists it; null when it does not. */
  agent: OfficeAgent | null;
  room: string | null;
  /** What is typed in this session's reply box, and where a change to it goes. */
  reply: string;
  setReply: ReplyDrafts["setText"];
  /** What is attached to this session's reply, and where a change to it goes. */
  replyImages: ReplyImages;
  setReplyImages: ReplyDrafts["setImages"];
  /** The text files attached to this session's reply, and where a change to them goes. */
  replyFiles: ReplyFiles;
  setReplyFiles: ReplyDrafts["setFiles"];
  context: SessionPaneContext;
  styles: OfficeStyles;
  layout: PluginSurfaceProps["layout"];
}

/**
 * The office's agents arrive as new objects with every update, so the pane compares its agent by
 * what it holds: another agent's change, or the same agent again, does not draw it.
 */
function samePane(before: SessionPaneProps, after: SessionPaneProps): boolean {
  return (
    before.agentId === after.agentId &&
    before.room === after.room &&
    before.inSheet === after.inSheet &&
    before.hideClose === after.hideClose &&
    before.reply === after.reply &&
    before.setReply === after.setReply &&
    before.replyImages === after.replyImages &&
    before.setReplyImages === after.setReplyImages &&
    before.replyFiles === after.replyFiles &&
    before.setReplyFiles === after.setReplyFiles &&
    before.context.actions === after.context.actions &&
    before.context.showWorkspace === after.context.showWorkspace &&
    before.context.openSettings === after.context.openSettings &&
    before.context.closeSession === after.context.closeSession &&
    before.onOpenSubagent === after.onOpenSubagent &&
    before.onOpenAgent === after.onOpenAgent &&
    JSON.stringify(before.subagents) === JSON.stringify(after.subagents) &&
    before.styles === after.styles &&
    before.layout === after.layout &&
    JSON.stringify(before.agent) === JSON.stringify(after.agent)
  );
}

/** One open session as the column or the sheet shows it. */
export const SessionPane = memo(function SessionPane({
  agentId,
  hideClose,
  inSheet,
  subagents,
  onOpenSubagent,
  onOpenAgent,
  agent,
  room,
  reply,
  setReply,
  replyImages,
  setReplyImages,
  replyFiles,
  setReplyFiles,
  context,
  styles,
  layout,
}: SessionPaneProps) {
  const { actions, showWorkspace, openSettings, closeSession } = context;
  const draft = useMemo(
    () => ({
      text: reply,
      setText: (next: SetStateAction<string>) => setReply(agentId, next),
      images: replyImages,
      setImages: (next: SetStateAction<ReplyImages>) => setReplyImages(agentId, next),
      files: replyFiles,
      setFiles: (next: SetStateAction<ReplyFiles>) => setReplyFiles(agentId, next),
    }),
    [reply, setReply, replyImages, setReplyImages, replyFiles, setReplyFiles, agentId],
  );
  const onOpenWorkspace = useMemo(
    () => (showWorkspace ? () => showWorkspace(agentId) : undefined),
    [showWorkspace, agentId],
  );
  const onClose = useCallback(() => closeSession(agentId), [closeSession, agentId]);
  // A `ui` card's buttons send a reply to this agent, as the reply box does.
  const genui = useMemo(
    () => ({ agentId, send: (text: string) => actions.send(agentId, text) }),
    [actions, agentId],
  );
  return (
    <GenuiSessionContext.Provider value={genui}>
      <SessionPanel
        key={agentId}
        agent={agent}
        agentId={agentId}
        room={room}
        subagents={subagents}
        onOpenSubagent={onOpenSubagent}
        onOpenAgent={onOpenAgent}
        draft={draft}
        actions={actions}
        styles={styles}
        layout={layout}
        onOpenWorkspace={onOpenWorkspace}
        onOpenSettings={openSettings}
        hideClose={hideClose}
        inSheet={inSheet}
        onClose={onClose}
      />
    </GenuiSessionContext.Provider>
  );
}, samePane);
