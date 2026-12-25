import { useEffect, useRef, useState } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import { helperProvidersRpc, type HelperOff } from "../shared/contracts.js";

/** What the server answered: the ids that may run a helper, and why Claude is off where it is. */
export interface HelperAnswer {
  providers: readonly string[];
  reason: HelperOff | null;
}

/**
 * The provider ids the server lets run a prompt helper (it reads the host's provider config,
 * which the client cannot) and the reason Claude is not one of them. Null until it answers; a
 * failed read answers none, so no button shows.
 */
export function useHelperAnswer(): HelperAnswer | null {
  const read = useRpc(helperProvidersRpc);
  const latest = useRef(read);
  latest.current = read;
  const [answer, setAnswer] = useState<HelperAnswer | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      let next: HelperAnswer;
      try {
        const got = await latest.current({});
        next = { providers: got.providers, reason: got.reason ?? null };
      } catch {
        next = { providers: [], reason: null };
      }
      if (live) setAnswer(next);
    })();
    return () => {
      live = false;
    };
  }, []);
  return answer;
}

/** The provider ids alone, for the button: null until the server answers. */
export function useHelperProviders(): readonly string[] | null {
  return useHelperAnswer()?.providers ?? null;
}
