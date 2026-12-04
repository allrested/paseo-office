import { createContext } from "react";
import { useSettings } from "@getpaseo/plugin/client";
import { officeHostSettings, type CacheClock } from "../shared/settings.js";

/**
 * The host's Prompt cache setting, for whatever says something of a session's cache: the
 * session's line and a waiting row's word. Off outside the surface, and until the host has said.
 */
export const CacheClockContext = createContext<CacheClock>("off");

/** The host's setting as the surface gives it to the context. */
export function useHostCacheClock(): CacheClock {
  const settings = useSettings(officeHostSettings);
  return settings.status === "ready" ? settings.values.cacheClock : "off";
}
