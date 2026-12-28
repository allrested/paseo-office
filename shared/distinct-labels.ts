// Two teams or workspaces can have one name: two checkouts of a repository, say. This tells them
// apart in what is drawn.

export interface Labelled {
  id: string;
  label: string;
  /** What is drawn with the label: only items that share both read the same. */
  group: string;
  /** What else is known of it, the most telling first. */
  facts: readonly (string | undefined)[];
}

const ID_END = 4;

/** The end of each id, long enough that no two of them are the same. */
function idEnds(items: readonly Labelled[]): string[] {
  const longest = Math.max(...items.map((item) => item.id.length));
  for (let length = ID_END; ; length += 1) {
    const ends = items.map((item) => item.id.slice(-length));
    if (length >= longest || new Set(ends).size === ends.length) return ends;
  }
}

/** The part that tells each of some same-named items apart; "" for one that needs none. */
function parts(same: readonly Labelled[]): string[] {
  const count = Math.max(...same.map((item) => item.facts.length));
  for (let at = 0; at < count; at += 1) {
    const found = same.map((item) => {
      const fact = item.facts[at] ?? "";
      return fact === item.label ? "" : fact;
    });
    if (new Set(found).size === found.length) return found;
  }
  return idEnds(same);
}

/** Each item's label by its id, the same-named ones with what differs after a " · ". */
export function distinctLabels(items: readonly Labelled[]): Map<string, string> {
  const alike = new Map<string, Labelled[]>();
  for (const item of items) {
    const key = JSON.stringify([item.label, item.group]);
    alike.set(key, [...(alike.get(key) ?? []), item]);
  }
  const labels = new Map(items.map((item) => [item.id, item.label]));
  for (const same of alike.values()) {
    if (same.length < 2) continue;
    const told = parts(same);
    same.forEach((item, at) => {
      if (told[at] !== "") labels.set(item.id, `${item.label} · ${told[at]}`);
    });
  }
  return labels;
}
