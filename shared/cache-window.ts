import type { CacheClock } from "./settings.js";

const MINUTE = 60_000;

/**
 * How long a session's prompt cache is taken to stay warm after its provider last answered, by
 * the host's Prompt cache setting. The host reports no cache, so this is the provider's
 * documented lifetime.
 */
export const CACHE_TTL_MS: Readonly<Record<Exclude<CacheClock, "off">, number>> = {
  "5m": 5 * MINUTE,
  "1h": 60 * MINUTE,
};

/** How long before it goes cold a session that waits on its owner says so. */
export const CACHE_SOON_MS: Readonly<Record<Exclude<CacheClock, "off">, number>> = {
  "5m": MINUTE,
  "1h": 5 * MINUTE,
};
