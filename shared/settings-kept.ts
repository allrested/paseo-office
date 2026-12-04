// The office keeps a copy of its host settings as they last were, in its own folder. Paseo
// deletes a plugin's settings when the plugin is removed, and a document it cannot read comes
// back only as the defaults, by the first change saved over it or by a reset; either way a host
// is back at the defaults with nothing said. These are the rules that tell such a wipe from the
// owner changing a setting.

/** The host settings as plain values, by setting. */
export type SettingValues = Readonly<Record<string, unknown>>;

/** What the settings make of a set of values: the values as they are stored, or the settings they refuse. */
export type SettingsParse<T> = (
  values: Record<string, unknown>,
) => { ok: true; values: T } | { ok: false; keys: string[] };

// The values are JSON as the settings wrote them, each object's keys in the schema's order.
function same(one: unknown, other: unknown): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

/**
 * The settings that are not at their defaults. Only those this version has: a copy may be of
 * a version that had others, and nothing of those can be read back.
 */
export function customised(values: SettingValues, defaults: SettingValues): string[] {
  return Object.keys(values).filter(
    (key) => Object.hasOwn(defaults, key) && !same(values[key], defaults[key]),
  );
}

/**
 * The kept copy's own settings that are back at their defaults now. A setting given another
 * value is not lost, and neither is one that was never set.
 */
export function lostSettings(
  kept: SettingValues,
  now: SettingValues,
  defaults: SettingValues,
): string[] {
  return customised(kept, defaults).filter((key) => same(now[key], defaults[key]));
}

/**
 * Whether the settings as they are now read as a wipe of the kept copy. A form saves one setting
 * at a time, so half or more of what was set going back to the defaults at once is no edit; with
 * the stored document gone (`missing`), one setting is enough.
 */
export function looksWiped(
  kept: SettingValues,
  now: SettingValues,
  defaults: SettingValues,
  missing: boolean,
): boolean {
  const lost = lostSettings(kept, now, defaults).length;
  if (lost === 0) return false;
  if (missing) return true;
  return lost >= 2 && lost * 2 >= customised(kept, defaults).length;
}

/**
 * The settings as they are now with the lost ones put back from the copy. One the settings
 * refuse stays as it is now and is named in `dropped`; a refusal that names none of them brings
 * nothing back. Null when the settings refuse even what is there now.
 */
export function broughtBack<T>(
  kept: SettingValues,
  now: SettingValues,
  defaults: SettingValues,
  parse: SettingsParse<T>,
): { values: T; dropped: string[] } | null {
  let back = lostSettings(kept, now, defaults);
  const dropped: string[] = [];
  for (;;) {
    const parsed = parse({ ...now, ...Object.fromEntries(back.map((key) => [key, kept[key]])) });
    if (parsed.ok) return { values: parsed.values, dropped };
    if (back.length === 0) return null;
    const refused = back.filter((key) => parsed.keys.includes(key));
    const out = refused.length > 0 ? refused : back;
    dropped.push(...out);
    back = back.filter((key) => !out.includes(key));
  }
}
