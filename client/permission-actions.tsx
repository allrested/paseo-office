import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "./text.js";
import type { OfficePermission } from "../shared/contracts.js";
import { ActionButton, failureText } from "./action-button.js";
import { claimAnswerKeys } from "./answer-keys.js";
import { PlanAnswer, usePlan, type PlanInPlace } from "./plan-answer.js";
import { answerableInOffice } from "../shared/model.js";
import { riskWords } from "../shared/permission-answer.js";
import type { OfficeStyles } from "./styles.js";
import { useT } from "./ui-language.js";
import type { AgentActions } from "./use-agent-actions.js";

/**
 * Whether Y, N and A answer the first request on screen (client/answer-keys.ts). The surface
 * gives the device's choice; outside it the keys answer nothing.
 */
export const AnswerKeysContext = createContext(false);

/** How long the first press of a risky command's Approve waits for the second. */
export const ARMED_MS = 6000;

export interface PermissionActionsProps {
  agentId: string;
  permission: OfficePermission;
  actions: AgentActions;
  styles: OfficeStyles;
  /**
   * Opens the agent's session. A row passes it, so a plan or a question has a button beside it.
   * The card does not: its own "Open session" is the next thing down.
   */
  onOpenSession?(): void;
  /** In an agent's card or session, in front of the lists: the answer keys take it first. */
  front?: boolean;
}

interface OtherAnswerProps {
  styles: OfficeStyles;
  onOpenSession: (() => void) | undefined;
  /** A plan read off its request; null for a question, and for a plan that cannot be read here. */
  plan: PlanInPlace | null;
}

/**
 * A request Approve and Deny do not answer. A plan is answered here from its first lines; a
 * question, and a plan that cannot be read, in the session: the way there, or the words for it.
 */
function OtherAnswer({ styles, onOpenSession, plan }: OtherAnswerProps) {
  if (plan !== null) {
    return <PlanAnswer plan={plan} onOpenSession={onOpenSession} styles={styles} />;
  }
  if (!onOpenSession) return <Text style={styles.muted}>Answer in the session</Text>;
  return (
    <View style={styles.actions}>
      <ActionButton
        label="Open session"
        pendingLabel="Opening..."
        onPress={onOpenSession}
        styles={styles}
      />
    </View>
  );
}

type Answer = "approve" | "deny" | "always";

const ANSWER_LABEL: Readonly<Record<Answer, string>> = {
  approve: "Approve",
  deny: "Deny",
  always: "Always allow",
};

/** The first press of a risky command's Approve, kept for a few seconds: the second approves. */
function useArmed(): { armed: boolean; arm(): void; disarm(): void } {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), ARMED_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  const arm = useCallback(() => setArmed(true), []);
  const disarm = useCallback(() => setArmed(false), []);
  return { armed, arm, disarm };
}

/**
 * Puts the request under the answer keys while they are on and the office can answer it. True
 * while the keys answer this one: its buttons then show the letters.
 */
function useAnswerKeys(id: string, on: boolean, front: boolean, always: boolean): boolean {
  const [keyed, setKeyed] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    const release = claimAnswerKeys({
      elementId: `${id}h`,
      front,
      buttons: { y: `${id}y`, n: `${id}n`, ...(always ? { a: `${id}a` } : {}) },
      show: setKeyed,
    });
    return () => {
      release();
      setKeyed(false);
    };
  }, [id, on, front, always]);
  return keyed;
}

/**
 * What "Always allow" does, under its button: the rules it saves and where, or that the
 * provider decides. A rule is the provider's own text and stays as written.
 */
function savedBy(always: OfficePermission["always"], t: (english: string) => string): string {
  if (always?.rule === undefined) return t("The provider decides what Always allow covers.");
  const where = always.where === undefined ? "" : ` ${t(always.where)}`;
  return `${t("Always allow saves")}: ${always.rule}${where}`;
}

/** What a plan request is called in the office's own words, where Paseo's title is only "Plan". */
const PLAN_TITLE = "Plan to review";

/**
 * A request's title as the office shows it. A plan's is Paseo's own word for the kind, so it is
 * put in the interface's language; English keeps Paseo's title. Any other request's title is a
 * tool's own name and is shown as it is.
 */
function usePermissionTitle(permission: OfficePermission): string {
  const t = useT();
  if (permission.kind !== "plan") return permission.title;
  const words = t(PLAN_TITLE);
  return words === PLAN_TITLE ? permission.title : words;
}

/** One request and its answer. The caller places it: a row's text rail, or the card. */
export function PermissionActions({
  agentId,
  permission,
  actions,
  styles,
  onOpenSession,
  front = false,
}: PermissionActionsProps) {
  const t = useT();
  // One answer per request: while one is in flight, a tap on another does nothing, and the
  // others are dimmed to say so.
  const answering = useRef(false);
  const [inFlight, setInFlight] = useState<Answer | null>(null);
  // The error belongs to the buttons together, so it has the request's width. Under its own
  // button it would be as narrow as "Deny", or stretch that button and push the others away.
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { always } = actions;
  const answer = useCallback(
    async (kind: Answer) => {
      if (answering.current) return;
      answering.current = true;
      setInFlight(kind);
      setError(null);
      let failure: string | null = null;
      try {
        if (kind === "always") await always?.(agentId, permission.id);
        else await actions.respond(agentId, permission.id, kind === "approve");
      } catch (caught) {
        failure = failureText(ANSWER_LABEL[kind], caught);
      }
      answering.current = false;
      // An answer that lands takes the request, and this view with it, out of the model.
      if (!mounted.current) return;
      setInFlight(null);
      setError(failure);
    },
    [actions, always, agentId, permission.id],
  );
  const { armed, arm, disarm } = useArmed();
  const approve = useCallback(() => answer("approve"), [answer]);
  const deny = useCallback(() => {
    disarm();
    return answer("deny");
  }, [answer, disarm]);
  const allowAlways = useCallback(() => answer("always"), [answer]);

  const answerable = answerableInOffice(permission.kind);
  // A plan is answered here too, from its first lines; a question's form is the session's.
  const plan = usePlan(agentId, permission, actions);
  const title = usePermissionTitle(permission);
  const risky = permission.risk !== undefined;
  // A risky command is allowed once at a time; the directory offers it no rule either.
  const offersAlways = !risky && permission.always !== undefined && always !== undefined;
  const id = useId();
  const keyed = useAnswerKeys(id, useContext(AnswerKeysContext) && answerable, front, offersAlways);
  const key = (letter: string) => (keyed ? letter : undefined);
  return (
    <View nativeID={`${id}h`} style={styles.permission}>
      <Text style={styles.permissionTitle} numberOfLines={2}>
        {title}
      </Text>
      {/* A plan's own lines stand where the request's general line would. */}
      {permission.detail === undefined || plan !== null ? null : (
        <Text style={styles.permissionDetail} numberOfLines={4}>
          {permission.detail}
        </Text>
      )}
      {permission.risk === undefined ? null : (
        <Text style={styles.permissionRisk}>
          {`${t("Possibly dangerous")}: ${t(riskWords(permission.risk))}. ${t("Approve takes two presses.")}`}
        </Text>
      )}
      {answerable ? (
        <View style={styles.actions}>
          {risky && !armed ? (
            <ActionButton
              id={`${id}y`}
              hint={key("Y")}
              label="Approve"
              // The first press only arms: nothing is sent, so nothing is shown as under way.
              pendingLabel="Approve"
              onPress={arm}
              disabled={inFlight !== null}
              styles={styles}
              primary
            />
          ) : (
            <ActionButton
              id={`${id}y`}
              hint={key("Y")}
              label={risky ? "Press again to approve" : "Approve"}
              pendingLabel="Approving..."
              onPress={approve}
              disabled={inFlight !== null && inFlight !== "approve"}
              styles={styles}
              primary
            />
          )}
          {offersAlways ? (
            <ActionButton
              id={`${id}a`}
              hint={key("A")}
              label="Always allow"
              pendingLabel="Allowing..."
              onPress={allowAlways}
              disabled={inFlight !== null && inFlight !== "always"}
              styles={styles}
            />
          ) : null}
          <ActionButton
            id={`${id}n`}
            hint={key("N")}
            label="Deny"
            pendingLabel="Denying..."
            onPress={deny}
            disabled={inFlight !== null && inFlight !== "deny"}
            styles={styles}
          />
        </View>
      ) : (
        <OtherAnswer styles={styles} onOpenSession={onOpenSession} plan={plan} />
      )}
      {offersAlways ? (
        <Text style={styles.permissionNote}>{savedBy(permission.always, t)}</Text>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.actionError}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
