// The surface's cards for this host: whether one is open, and the Host card's entry in the strip.
import { useCallback, useMemo, useState } from "react";
import type { Machine } from "../shared/contracts.js";
import { hostNote } from "../shared/machine-text.js";
import type { StripCard } from "./attention-strip.js";
import { useSshServers } from "./ssh-hosts.js";

/** A card of the toolbar's, the timeline's or the history's: offered and shown only while the office's data is live. */
export function useTimelineCard(live: boolean) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);
  return { open: open && live, onOpen: live ? show : undefined, close };
}

export function useHostResources(machine: Machine | null, live: boolean) {
  const [machineOpen, setMachineOpen] = useState(false);
  const openMachine = useCallback(() => setMachineOpen(true), []);
  const closeMachine = useCallback(() => setMachineOpen(false), []);
  const ssh = useSshServers(live && (machineOpen || machine === null));
  const hasSsh = ssh.servers.length > 0;
  const hostEntry = useMemo((): StripCard | null => {
    if (machine) return { title: "Host", note: hostNote(machine), onOpen: openMachine };
    if (hasSsh)
      return { title: "Host", note: { text: "SSH hosts", tone: "muted" }, onOpen: openMachine };
    return null;
  }, [machine, hasSsh, openMachine]);
  return { machineOpen: machineOpen && live, openMachine, closeMachine, hostEntry, ssh };
}
