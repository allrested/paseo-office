import { useSyncExternalStore } from "react";
import type { HelperView } from "../shared/contracts.js";
import type { Held } from "./helper-text.js";

/**
 * The helper each composer started, kept outside the composer so closing and reopening it finds
 * the card where it was (the office's own session lasts as long as this module does; a reload
 * forgets it, and the helper stays in Sessions). A composer is named by `composerKey`.
 */
export interface Claim {
  helperId: string;
  /** The workspace (or folder) and provider the helper was started for: Use only fits there. */
  place: string;
  provider: string | null;
  /** The text that was sent: Use puts the proposal back only over exactly this. */
  draft: string;
  view: HelperView;
  /** The last proposal that arrived, kept in sight while a request for changes is out. */
  held: Held | null;
  /** The card was closed to open the helper's session; it comes back with a press. */
  hidden: boolean;
  /**
   * Use was pressed after the draft had changed: the proposal was not put into the composer, and
   * the card keeps it to copy. The helper is archived by then.
   */
  kept: string | null;
}

const claims = new Map<string, Claim>();
const listeners = new Set<() => void>();
let version = 0;

function changed() {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function claimOf(composerKey: string): Claim | null {
  return claims.get(composerKey) ?? null;
}

export function setClaim(composerKey: string, claim: Claim): void {
  claims.set(composerKey, claim);
  changed();
}

/** Takes a claim away; whatever still arrives for its helper has no card to go to. */
export function dropClaim(composerKey: string): void {
  if (claims.delete(composerKey)) changed();
}

/** Applies one helper's change to the claim that holds it, if any. An unknown helper is ignored. */
export function applyView(view: HelperView, held: (before: Held | null) => Held | null): void {
  for (const [key, claim] of claims) {
    if (claim.helperId !== view.helperId) continue;
    claims.set(key, { ...claim, view, held: held(claim.held) });
    changed();
  }
}

export function patchClaim(composerKey: string, patch: Partial<Claim>): void {
  const claim = claims.get(composerKey);
  if (claim === undefined) return;
  claims.set(composerKey, { ...claim, ...patch });
  changed();
}

/** The claim a composer holds, redrawn when it changes. */
export function useClaim(composerKey: string): Claim | null {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => version,
  );
  return claims.get(composerKey) ?? null;
}

/** For tests: forgets every claim. */
export function resetClaims(): void {
  claims.clear();
  changed();
}
