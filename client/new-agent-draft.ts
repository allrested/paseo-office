import { useCallback, useMemo, useRef, useState } from "react";
import { failureText } from "./action-button.js";
import { EMPTY_CHOICE, type NewAgentChoice } from "./new-agent-model.js";
import type { NewAgentDraft } from "./office-link.js";

const unheard = (): void => undefined;

/**
 * What is chosen and typed in the New agent form, and the create it has out: the surface's, as the
 * chat's is, so closing the form neither allows a second create nor loses the first one's failure.
 * `tell` gets a failure that arrives while no form is on screen.
 */
export function useNewAgentDraft(
  tell: (message: string) => void = unheard,
  initial: NewAgentChoice = EMPTY_CHOICE,
): NewAgentDraft {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<NewAgentChoice>(initial);
  const change = useCallback((patch: Partial<NewAgentChoice>) => {
    const entries = Object.entries(patch) as [keyof NewAgentChoice, string | null][];
    setChoice((current) =>
      entries.every(([key, value]) => current[key] === value) ? current : { ...current, ...patch },
    );
  }, []);
  const [creating, setCreating] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef(false);
  const forms = useRef(0);
  const attach = useCallback(() => {
    forms.current += 1;
    return () => void (forms.current -= 1);
  }, []);
  const latestTell = useRef(tell);
  latestTell.current = tell;
  const run = useCallback(async (create: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setCreating(true);
    setFailure(null);
    try {
      await create();
    } catch (error) {
      const message = failureText("Create", error);
      setFailure(message);
      if (forms.current === 0) latestTell.current(message);
    } finally {
      inFlight.current = false;
      setCreating(false);
    }
  }, []);
  return useMemo(
    () => ({ open, setOpen, choice, change, creating, failure, run, attach }),
    [open, choice, change, creating, failure, run, attach],
  );
}
