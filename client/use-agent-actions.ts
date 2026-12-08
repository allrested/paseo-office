import { useMemo } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import { useFloorHost, useFloorPaseo } from "./use-floor.js";
import {
  agentStopRpc,
  branchRpc,
  sessionUploadRpc,
  type BranchResult,
  type ChatImage,
  type SentUpload,
} from "../shared/contracts.js";
import { extra } from "../shared/host-extras.js";
import { alwaysAnswer } from "../shared/permission-answer.js";
import type { AskResponse } from "./ask-form.js";
import type { SessionCommand } from "./session-extras.js";

/** What a send may ask for: "steer" joins the running turn, where the daemon interrupts it by default. */
export interface SendOptions {
  activeTurnBehavior?: "steer" | "interrupt";
  /** Images that go with the prompt, as the team chat sends them. */
  images?: ChatImage[];
  /** The same images once the host keeps them as uploads: its row then names them. */
  attachments?: SentUpload[];
}

/**
 * The options with their images kept on the host as uploads, where it can: sent as bytes they
 * reach the agent and no chat shows them. They stay bytes on a host that has no uploads, on
 * another host's floor (this office's server cannot write there) and when keeping them fails.
 */
export async function withUploads(
  options: SendOptions,
  upload: ((images: ChatImage[]) => Promise<SentUpload[] | null>) | null,
): Promise<SendOptions> {
  const { images, ...rest } = options;
  if (!images?.length || upload === null) return options;
  const attachments = await upload(images).catch(() => null);
  return attachments ? { ...rest, attachments } : options;
}

export interface AgentActions {
  send(agentId: string, text: string, options?: SendOptions): Promise<void>;
  respond(agentId: string, requestId: string, allow: boolean): Promise<void>;
  /**
   * The provider's own request behind one the agent waits on, for a plan's text or a question's
   * form; null when the agent no longer waits on it. Absent where requests cannot be read.
   */
  pending?(agentId: string, requestId: string): Promise<unknown>;
  /** Answers a plan or a question with more than yes or no. */
  answer?(agentId: string, requestId: string, response: AskResponse): Promise<void>;
  /**
   * Allows a request and the same from now on, with the provider's own rule or choice. Rejects
   * where the agent no longer waits on it or it no longer offers that. Absent where requests
   * cannot be read.
   */
  always?(agentId: string, requestId: string): Promise<void>;
  /** The slash commands and skills the running session lists. Absent where they cannot be read. */
  commands?(agentId: string): Promise<SessionCommand[]>;
  /** The session's own options and how its provider wants them drawn; null for an agent that is gone. */
  controls?(agentId: string): Promise<{ controls: unknown; options: unknown } | null>;
  /** Changes one of the session's options; rejects when the provider cannot apply it live. */
  setOption?(agentId: string, key: string, value: string | boolean): Promise<void>;
  /**
   * Starts a new agent that begins with this session's text and a task. Absent on another host's
   * floor, which this office's server cannot start agents on.
   */
  branch?(agentId: string, task: string, images: ChatImage[]): Promise<BranchResult>;
  /**
   * Stops the running turn: with the host SDK's cancel(), or through this host's office where
   * it says it can. Null where neither can, so no Stop is offered.
   */
  cancel: ((agentId: string) => Promise<void>) | null;
}

/**
 * `hostCanStop`: this host's office says it can stop a turn (the snapshot's `canStop`). It stops
 * nothing on another host's floor.
 */
export function useAgentActions(hostCanStop = false): AgentActions {
  const paseo = useFloorPaseo();
  const ownFloor = useFloorHost() === null;
  const keep = useRpc(sessionUploadRpc);
  const stopTurn = useRpc(agentStopRpc);
  const startBranch = useRpc(branchRpc);
  return useMemo((): AgentActions => {
    const throughOffice =
      ownFloor && hostCanStop
        ? async (agentId: string) => {
            const result = await stopTurn({ agentId });
            if (!result.ok) throw new Error(result.problem);
          }
        : null;
    const upload = ownFloor
      ? async (images: ChatImage[]) => (await keep({ images })).uploads
      : null;
    // `agents.ref` sends nothing, so a made-up id is enough to ask whether the handle can cancel.
    const canCancel = extra(paseo.agents.ref("probe"), "cancel") !== null;
    return {
      send: async (agentId, text, options) =>
        options === undefined
          ? paseo.agents.ref(agentId).send(text)
          : paseo.agents.ref(agentId).send(text, await withUploads(options, upload)),
      respond: (agentId, requestId, allow) =>
        paseo.agents.ref(agentId).respondToPermission({
          requestId,
          response: allow ? { behavior: "allow" } : { behavior: "deny" },
        }),
      pending: async (agentId, requestId) => {
        const result = await paseo.agents.ref(agentId).refresh();
        return result?.agent.pendingPermissions.find((request) => request.id === requestId) ?? null;
      },
      answer: (agentId, requestId, response) =>
        paseo.agents.ref(agentId).respondToPermission({ requestId, response }),
      always: async (agentId, requestId) => {
        const result = await paseo.agents.ref(agentId).refresh();
        const request = result?.agent.pendingPermissions.find((one) => one.id === requestId);
        const always = request === undefined ? null : alwaysAnswer(request);
        if (always === null) throw new Error("the request no longer offers it");
        await paseo.agents
          .ref(agentId)
          .respondToPermission({ requestId, response: always.response });
      },
      commands: async (agentId) => {
        const { commands, error } = await paseo.agents.ref(agentId).commands();
        if (error !== null && commands.length === 0) throw new Error(error);
        return commands.map(({ name, description }) => ({ name, description }));
      },
      controls: async (agentId) => {
        const result = await paseo.agents.ref(agentId).refresh();
        if (result === null) return null;
        return { controls: result.agent.controls, options: result.agent.options };
      },
      setOption: (agentId, key, value) => paseo.agents.ref(agentId).setOptions({ [key]: value }),
      ...(ownFloor && {
        branch: (agentId: string, task: string, images: ChatImage[]) =>
          startBranch({ agentId, task, ...(images.length > 0 && { images }) }),
      }),
      cancel: canCancel
        ? (agentId) => extra(paseo.agents.ref(agentId), "cancel")!()
        : throughOffice,
    };
  }, [paseo, ownFloor, keep, hostCanStop, stopTurn, startBranch]);
}
