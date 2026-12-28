/** The settings' tabs, in the order they stand. */
export const SECTIONS = [
  "Appearance",
  "Teams",
  "Automation",
  "Privacy and safety",
  "Services",
] as const;
export type Section = (typeof SECTIONS)[number];

// A button elsewhere in the office asks for a tab before the settings exist, or while they are
// open: the settings are the office's own dialog or the host's screen, so no prop reaches both.
let wanted: Section | null = null;
const watchers = new Set<(section: Section) => void>();

export function requestSection(section: Section): void {
  wanted = watchers.size === 0 ? section : null;
  for (const watcher of watchers) watcher(section);
}

/** The tab asked for before the settings were there; asking is used up by reading it. */
export function takeSection(): Section | null {
  const section = wanted;
  wanted = null;
  return section;
}

export function watchSections(watcher: (section: Section) => void): () => void {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}
