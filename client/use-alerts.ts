import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import type { Alert } from "../shared/alerts.js";
import { alertDismissRpc, alertsRpc } from "../shared/contracts.js";
import type { StripCard } from "./attention-strip.js";

const NO_ALERTS: readonly Alert[] = [];
const NO_WARNED: ReadonlySet<string> = new Set();
/** The office's own reads are 5 s apart: asking every other one is soon enough. */
const EVERY_MS = 10_000;

export interface AlertsState {
  /** A card of the Attention strip for each alert, newest first. */
  cards: StripCard[];
  /** The alert whose card is open; null when none is, and once it is gone. */
  open: Alert | null;
  /** Agents with an open loop, clash (both agents) or port alert: their tag on the floor is red. */
  warned: ReadonlySet<string>;
  close(): void;
  /** Dismisses the open alert and closes its card. */
  dismiss(): Promise<void>;
}

/** What the office noticed, asked for while `live`, as cards that open one alert at a time. */
export function useAlerts(live: boolean): AlertsState {
  const ask = useRpc(alertsRpc);
  const drop = useRpc(alertDismissRpc);
  // Kept in a ref: the poll restarts when the office goes live, not when the call's identity changes.
  const asking = useRef(ask);
  asking.current = ask;
  const [alerts, setAlerts] = useState<readonly Alert[]>(NO_ALERTS);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    if (!live) {
      setAlerts(NO_ALERTS);
      return undefined;
    }
    let ended = false;
    const read = async () => {
      try {
        const answer = await asking.current({});
        if (!ended) setAlerts(answer.alerts);
      } catch {
        // (the host went away: the next reading says)
      }
    };
    void read();
    const timer = setInterval(() => void read(), EVERY_MS);
    return () => {
      ended = true;
      clearInterval(timer);
    };
  }, [live]);
  const cards = useMemo(
    () =>
      alerts.map(
        (alert): StripCard => ({
          title: alert.title,
          note: { text: alert.detail || "Open to act on it", tone: "warning" },
          onOpen: () => setOpenId(alert.id),
        }),
      ),
    [alerts],
  );
  const warned = useMemo(() => {
    const ids = new Set<string>();
    for (const alert of alerts) {
      if (alert.kind !== "loop" && alert.kind !== "clash" && alert.kind !== "port") continue;
      if (alert.agentId !== undefined) ids.add(alert.agentId);
      if (alert.kind === "clash" && alert.otherAgentId !== undefined) ids.add(alert.otherAgentId);
    }
    return ids.size === 0 ? NO_WARNED : ids;
  }, [alerts]);
  const open = useMemo(() => alerts.find((alert) => alert.id === openId) ?? null, [alerts, openId]);
  const close = useCallback(() => setOpenId(null), []);
  const dismiss = useCallback(async () => {
    if (openId === null) return;
    const answer = await drop({ id: openId });
    setAlerts(answer.alerts);
    setOpenId(null);
  }, [drop, openId]);
  return { cards, open, warned, close, dismiss };
}
