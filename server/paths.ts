import { join, resolve } from "node:path";

// Paseo's home as the daemon finds it (resolvePaseoHome in
// packages/server/src/server/paseo-home.ts), which a plugin cannot import.
function expandHomeDir(input: string, home: string): string {
  if (input.startsWith("~/")) return join(home, input.slice(2));
  if (input === "~") return home;
  return input;
}

/** The plugin runs in a subprocess the daemon starts, which inherits the daemon's env. */
export function paseoHome(env: NodeJS.ProcessEnv, home: string): string {
  return resolve(expandHomeDir(env.PASEO_HOME ?? "~/.paseo", home));
}

export function claudeConfigFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(expandHomeDir(env.CLAUDE_CONFIG_DIR || home, home), ".claude.json");
}

export function officeDir(env: NodeJS.ProcessEnv, home: string): string {
  return join(paseoHome(env, home), "office");
}

/** The empty folder a rewrite agent runs in: nothing of the owner's is in it. */
export function rewriteDir(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "rewrite");
}

export function boardsFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "boards.json");
}

/** The stand-up notes writer's state: the writer at work and how the last write went. */
export function notesWriterFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "notes-writer.json");
}

/** What the incidents check has seen in each tracker, and the open incidents. */
export function incidentsFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "incidents.json");
}

/** The tracker connections saved from the settings. It holds tokens: owner-only. */
export function trackersFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "trackers.json");
}

/** The Telegram bot's token, saved from the settings. It is a secret: owner-only. */
export function telegramFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "telegram.json");
}

/** Roster marks held back from agents a write would disturb, until they work (server/hub.ts). */
export function heldRosterFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "roster-held.json");
}

/** Session notes held back from agents a write would disturb, until they work. */
export function heldNotesFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "session-notes-held.json");
}

/** The webhook's signing secret, saved from the settings. It is a secret: owner-only. */
export function notifySecretFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "notify-secret.json");
}

/** Where the Telegram bridge's poll has got to, and which of its messages names which task. */
export function telegramStateFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "telegram-state.json");
}

/** The team chat's conversation, kept as upstream's engine writes it. */
export function chatFile(env: NodeJS.ProcessEnv, home: string): string {
  return join(officeDir(env, home), "chat.json");
}

/** A folder skills are read from, and the name the card gives it. */
export interface SkillFolder {
  label: string;
  path: string;
}

const SKILL_HOMES = [".claude", ".agents", ".codex"] as const;

/**
 * The host's skills folders. The Claude config folder is `CLAUDE_CONFIG_DIR`, else `~/.claude`, as
 * Claude Code finds it; the other two are where Paseo installs its own skills
 * (packages/server/src/server/orchestration-skills/internal/paths.ts).
 */
export function hostSkillFolders(env: NodeJS.ProcessEnv, home: string): SkillFolder[] {
  const claude = resolve(expandHomeDir(env.CLAUDE_CONFIG_DIR || "~/.claude", home));
  return [
    { label: ".claude", path: join(claude, "skills") },
    { label: ".agents", path: join(home, ".agents", "skills") },
    { label: ".codex", path: join(home, ".codex", "skills") },
  ];
}

/** A workspace's own skills folders, named as the host's are. */
export function workspaceSkillFolders(folder: string): SkillFolder[] {
  return SKILL_HOMES.map((label) => ({ label, path: join(folder, label, "skills") }));
}

export function liftFile(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "lift.json");
}

/** What the office saw each agent do, for the timeline and the week's recap. */
export function timelineFile(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "timeline.jsonl");
}

/** The timeline as versions up to 0.2.14 kept it: read once, then replaced by the file above. */
export function timelineLegacyFile(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "timeline.json");
}

/** What was said in each conversation, while the owner has the history vault on: a file each. */
export function vaultDir(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "vault");
}

/** The vault as versions up to 0.2.14 kept it: moved into the folder above when first read. */
export function vaultLegacyFile(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "vault.json");
}

export function tenureFile(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "tenure.json");
}

/** The all-time totals behind the director's trophy shelf (server/trophies.ts). */
export function trophiesFile(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "trophies.json");
}

/** The owner's duty list; the day's duties are posts on the duty board in boards.json. */
export function dutiesFile(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "duties.json");
}

/** How many backlog tasks the office started by itself today, in the notes' zone. */
export function autoStartFile(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "auto-start.json");
}

/** The tickets the intake has posted, so a task deleted from the board does not come back. */
export function intakeFile(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "intake.json");
}

/**
 * The host settings as they last were (server/settings-kept.ts). In the office's own folder,
 * which Paseo leaves alone when it deletes a removed plugin's settings. Owner-only: a webhook
 * address in it may hold a key.
 */
export function settingsKeptFile(env: NodeJS.ProcessEnv, home: string) {
  return join(officeDir(env, home), "settings-kept.json");
}
