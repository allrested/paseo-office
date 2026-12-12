import { useEffect, useRef, useState } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import { helperProvidersRpc } from "../shared/contracts.js";

/**
 * The provider ids the server lets run a prompt helper: it reads the host's provider config, which
 * the client cannot. Null until it answers; a failed read answers none, so no button shows.
 */
export function useHelperProviders(): readonly string[] | null {
  const read = useRpc(helperProvidersRpc);
  const latest = useRef(read);
  latest.current = read;
  const [ids, setIds] = useState<readonly string[] | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      let next: readonly string[];
      try {
        next = (await latest.current({})).providers;
      } catch {
        next = [];
      }
      if (live) setIds(next);
    })();
    return () => {
      live = false;
    };
  }, []);
  return ids;
}
