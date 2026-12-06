import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "./text.js";
import type { OfficePermission } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import {
  planLines,
  planResponse,
  readAsk,
  type Ask,
  type AskAction,
  type AskResponse,
} from "./ask-form.js";
import type { OfficeStyles } from "./styles.js";
import { useT } from "./ui-language.js";
import type { AgentActions } from "./use-agent-actions.js";

/**
 * The request behind a plan or a question; null while it is read, and where it cannot be. With
 * `on` false nothing is read: a tool's request has neither.
 */
export function useAsk(
  agentId: string,
  requestId: string,
  actions: AgentActions,
  on = true,
): Ask | null {
  const [ask, setAsk] = useState<Ask | null>(null);
  const { pending } = actions;
  useEffect(() => {
    let current = true;
    setAsk(null);
    if (pending === undefined || !on) return undefined;
    void (async () => {
      try {
        const request = await pending(agentId, requestId);
        if (current) setAsk(readAsk(request));
      } catch {
        // Left unread: the card keeps the words that say where to answer it.
      }
    })();
    return () => {
      current = false;
    };
  }, [agentId, requestId, pending, on]);
  return ask;
}

/**
 * Sends a plan's or a question's answer. One answer per request, as Approve and Deny: a second
 * press while one is on its way does nothing.
 */
export function useSend(
  agentId: string,
  requestId: string,
  actions: AgentActions,
): (response: AskResponse) => Promise<void> {
  const { answer } = actions;
  const sending = useRef(false);
  return useCallback(
    async (response: AskResponse) => {
      if (answer === undefined || sending.current) return;
      sending.current = true;
      try {
        await answer(agentId, requestId, response);
      } finally {
        sending.current = false;
      }
    },
    [answer, agentId, requestId],
  );
}

export interface PlanActionProps {
  action: AskAction;
  /** What to change, sent with a refusal; empty where the place has no field for it. */
  feedback: string;
  send(response: AskResponse): Promise<void>;
  styles: OfficeStyles;
}

/** One of the request's own answers to a plan, under the provider's label. */
export function PlanAction({ action, feedback, send, styles }: PlanActionProps) {
  const press = useCallback(() => send(planResponse(action, feedback)), [send, action, feedback]);
  return (
    <ActionButton
      label={action.label}
      pendingLabel={action.label}
      onPress={press}
      primary={action.behavior === "allow"}
      styles={styles}
    />
  );
}

/** A plan read off its request, and the way its answer goes back. */
export interface PlanInPlace {
  ask: Extract<Ask, { kind: "plan" }>;
  send(response: AskResponse): Promise<void>;
}

/**
 * A plan to answer where its request is listed; null for a request that is no plan, while the
 * plan is read, and on a host or for a shape it cannot be read or answered from.
 */
export function usePlan(
  agentId: string,
  permission: OfficePermission,
  actions: AgentActions,
): PlanInPlace | null {
  const ask = useAsk(agentId, permission.id, actions, permission.kind === "plan");
  const send = useSend(agentId, permission.id, actions);
  const canAnswer = actions.answer !== undefined;
  return useMemo(
    () => (ask !== null && ask.kind === "plan" && canAnswer ? { ask, send } : null),
    [ask, send, canAnswer],
  );
}

function moreLines(more: number): string {
  return more === 1 ? "1 more line in the session" : `${more} more lines in the session`;
}

export interface PlanAnswerProps {
  plan: PlanInPlace;
  /** In a row: the session, for the whole plan and for a refusal that says what to change. */
  onOpenSession: (() => void) | undefined;
  styles: OfficeStyles;
}

/**
 * A plan answered where its request is listed: its first lines as plain words and the request's
 * own answers. The session has the whole plan and the field for what to change.
 */
export function PlanAnswer({ plan, onOpenSession, styles }: PlanAnswerProps) {
  const { lines, more } = useMemo(() => {
    const read = planLines(plan.ask.plan);
    // A plan may say a line twice: each gets a key of its own.
    const seen = new Map<string, number>();
    const keyed = read.lines.map((line) => {
      const nth = (seen.get(line) ?? 0) + 1;
      seen.set(line, nth);
      return { key: `${line}#${nth}`, line };
    });
    return { lines: keyed, more: read.more };
  }, [plan.ask.plan]);
  return (
    <>
      <View style={styles.planLines}>
        {lines.map(({ key, line }) => (
          <Text key={key} numberOfLines={1} style={styles.planLine}>
            {line}
          </Text>
        ))}
      </View>
      {more > 0 ? <Text style={styles.muted}>{moreLines(more)}</Text> : null}
      <View style={styles.actions}>
        {plan.ask.actions.map((action) => (
          <PlanAction
            key={action.id}
            action={action}
            feedback=""
            send={plan.send}
            styles={styles}
          />
        ))}
        {onOpenSession ? (
          <ActionButton
            label="Open session"
            pendingLabel="Opening..."
            onPress={onOpenSession}
            styles={styles}
          />
        ) : null}
      </View>
    </>
  );
}

/** What a plan request is called in the office's own words, where Paseo's title is only "Plan". */
const PLAN_TITLE = "Plan to review";

/**
 * A request's title as the office shows it. A plan's is Paseo's own word for the kind, so it is
 * put in the interface's language; English keeps Paseo's title. Any other request's title is a
 * tool's own name and is shown as it is.
 */
export function usePermissionTitle(permission: OfficePermission): string {
  const t = useT();
  if (permission.kind !== "plan") return permission.title;
  const words = t(PLAN_TITLE);
  return words === PLAN_TITLE ? permission.title : words;
}
