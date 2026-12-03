/** A pattern of a shell command that deserves a second look, and the key that names why. */
export const DANGER: readonly (readonly [RegExp, string])[];
/** The key of the reason a shell command's request is risky, or null. `type` is "bash" for a command. */
export function dangerKey(
  request: { kind?: string; type?: string; detail?: string } | null | undefined,
): string | null;
