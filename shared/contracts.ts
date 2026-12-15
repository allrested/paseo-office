import { TrophiesSchema } from "./trophies.js";
import { BrandingSchema } from "./branding.js";
import { AppearanceSchema } from "./appearance.js";
import { WORDS_LANGUAGES } from "./scene-language.js";
import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { PlanUsageSchema } from "./plan-usage.js";
import { TimelineSchema } from "./timeline.js";
import { AlertSchema } from "./alerts.js";
import { ForgottenSchema } from "./forgotten.js";
import { PromptReportSchema, VaultHitSchema, VaultTalkSchema } from "./vault.js";
import { HELPER_DRAFT_MAX, HELPER_FOLLOW_UP_MAX, HELPER_LANGUAGES } from "./helper-text.js";
import { z } from "zod";
import type { SessionNote } from "./session-notes.js";
// In their own file, so code that needs only a name does not load the schemas.
import { ACTIVITY_KINDS, TEST_RESULTS } from "./names.js";

export { ACTIVITY_KINDS, DUTY, LOBBY, USER_AUTHOR } from "./names.js";
export type { ActivityKind, ActivityStep, TestResult } from "./names.js";
export const POST_TEXT_MAX = 2000;
/** The checks of one pull request the office carries. */
export const CHECK_RUNS_MAX = 40;
export const BOARD_POST_MAX = 200;
/** The tasks one task waits on. */
export const AFTER_MAX = 5;
export const DONE_TASK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const READ_POST_MAX = 30;
export const WAKES_PER_HOUR = 6;

export const AgentStatusSchema = z.enum(["initializing", "idle", "running", "error", "closed"]);
export type AgentStatus = z.output<typeof AgentStatusSchema>;

export const PermissionKindSchema = z.enum(["tool", "plan", "question", "mode", "other"]);
export type PermissionKind = z.output<typeof PermissionKindSchema>;

export const OfficePermissionSchema = z.object({
  id: z.string(),
  kind: PermissionKindSchema,
  title: z.string(),
  /** What is asked beyond the title (the command, the file); absent when there is nothing more. */
  detail: z.string().optional(),
  /**
   * Why its command deserves a second look, as upstream's key (shared/permission-answer.ts);
   * absent for a command that does not, and for a request that is no command.
   */
  risk: z.string().optional(),
  /**
   * Present where the request can be allowed from now on: the rules that would save, as the
   * provider writes them, and where it saves them (shared/permission-answer.ts). Neither for a
   * provider's own choice that lasts, whose reach is the provider's to decide. Absent where the
   * provider offers nothing that lasts, and for a risky command.
   */
  always: z.object({ rule: z.string().optional(), where: z.string().optional() }).optional(),
});
export type OfficePermission = z.output<typeof OfficePermissionSchema>;

/** How full an agent's context window is, as its provider last said. */
export const AgentContextSchema = z.object({
  usedTokens: z.number().nonnegative(),
  maxTokens: z.number().positive(),
});
export type AgentContext = z.output<typeof AgentContextSchema>;

/**
 * What a host's office says of an agent on the agent itself (shared/agent-facts.ts), for an
 * office on another host: the roster's name and team for it, and when each of its pending
 * requests was asked, in ms by request id.
 */
export const AgentFactsSchema = z.object({
  name: z.string().optional(),
  team: z.string().optional(),
  asked: z.record(z.string(), z.number()).optional(),
});
export type AgentFacts = z.output<typeof AgentFactsSchema>;

export const OfficeAgentSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  provider: z.string(),
  model: z.string().nullable(),
  status: AgentStatusSchema,
  /** Null for an agent without a workspace; it sits in the lobby. */
  workspaceId: z.string().nullable(),
  parentAgentId: z.string().nullable(),
  /** Present, and true, only for a prompt helper (its label): the owner's tool, not a worker. */
  helper: z.literal(true).optional(),
  permissions: z.array(OfficePermissionSchema),
  createdAt: z.string(),
  /** Absent for a provider that reports no context window, and before an agent's first turn. */
  context: AgentContextSchema.optional(),
  appearance: AppearanceSchema.optional(),
  /** A sub-agent's number among its parent's, as the office stored it on the agent. */
  number: z.number().int().positive().optional(),
  /** On a parent: the number its next sub-agent gets. */
  next: z.number().int().positive().optional(),
  /** The roster teammate it holds, by id, or the edition it was passed over at; absent before either. */
  roster: z.union([z.string(), z.number()]).optional(),
  /** The roster team its teammate is of; absent where the workspace has a team name typed by hand. */
  team: z.string().optional(),
  /** The office's name for a numbered sub-agent: `<parent's name>-<number>`. */
  name: z.string().optional(),
  /**
   * For an idle agent: when anything about it last changed on the host, its turn's end at the
   * earliest. Absent for any other status: a running agent's time moves with every step.
   */
  idleSince: z.string().optional(),
  /**
   * Since when the agent waits on its pending request: when the office heard it asked, or for a
   * request it did not hear, the host's flag for it or when anything about the agent last changed.
   */
  permissionSince: z.string().optional(),
  /** What the agent's turns have cost so far; absent when its provider says no cost. */
  costUsd: z.number().nonnegative().optional(),
  /** When the agent was last prompted; on a running or starting agent only. */
  promptedAt: z.string().optional(),
  /**
   * The facts stored on the agent, as the directory read them. The host's own office compares
   * them with what it knows and takes them off before it sends its floor; another host's floor
   * takes its roster names from them.
   */
  facts: AgentFactsSchema.optional(),
});
export type OfficeAgent = z.output<typeof OfficeAgentSchema>;

/** The ticket a workspace was started on, read from its `tasks.key` and `tasks.url` metadata. */
export const WorkspaceTicketSchema = z.object({ key: z.string(), url: z.string().nullable() });
export type WorkspaceTicket = z.output<typeof WorkspaceTicketSchema>;

/** One check of a pull request: a job of its pipeline. */
export const WorkspaceCheckSchema = z.object({
  name: z.string(),
  status: z.enum(["success", "failure", "pending", "skipped", "cancelled"]),
  /** The run's page on the forge, where its log is. */
  url: z.string().nullable(),
  workflow: z.string().optional(),
  duration: z.string().optional(),
});
export type WorkspaceCheck = z.output<typeof WorkspaceCheckSchema>;

/** A script or a service of a workspace, from the project's own configuration. */
export const WorkspaceScriptSchema = z.object({
  name: z.string(),
  kind: z.enum(["script", "service"]),
  running: z.boolean(),
  /** A service's health check; null for a script and for a service without one. */
  health: z.enum(["healthy", "unhealthy"]).nullable(),
  /** How its last run ended; null while it runs and before its first run. */
  exitCode: z.number().nullable(),
  port: z.number().nullable(),
  /** The terminal it runs in, or ran in; null before its first run. */
  terminalId: z.string().nullable(),
});
export type WorkspaceScript = z.output<typeof WorkspaceScriptSchema>;

/** The pull or merge request of a workspace's branch, as the host's forge reports it. */
export const WorkspacePullRequestSchema = z.object({
  number: z.number().nullable(),
  url: z.string(),
  title: z.string(),
  /** The branch it would be merged into; null when the forge did not say. */
  base: z.string().nullable(),
  /** The branch it comes from; absent when the daemon does not say, null when it says none. */
  head: z.string().nullable().optional(),
  state: z.enum(["open", "draft", "merged", "closed"]),
  /** Its checks taken together. */
  checks: z.enum(["none", "pending", "success", "failure"]),
  /** Its checks one by one, the failing and the running first; at most CHECK_RUNS_MAX of them. */
  runs: z.array(WorkspaceCheckSchema),
  review: z.enum(["approved", "changes_requested", "pending"]).nullable(),
  /** It cannot be merged as it is. */
  conflicts: z.boolean(),
});
export type WorkspacePullRequest = z.output<typeof WorkspacePullRequestSchema>;

/**
 * A sub-agent a provider runs inside an agent's own session, as the tool call that started it.
 * It is no Paseo agent: it has no session of its own. `type` is the kind of sub-agent the
 * provider names ("Explore"), never its task.
 */
export const SubagentCallSchema = z.object({ id: z.string(), type: z.string() });
export type SubagentCall = z.output<typeof SubagentCallSchema>;
export const SubagentCallsSchema = z.record(z.string(), z.array(SubagentCallSchema));
export type SubagentCalls = z.output<typeof SubagentCallsSchema>;

export const OfficeWorkspaceSchema = z.object({
  id: z.string(),
  /** The name its team goes by: the office's own when the owner gave one, else the workspace's. */
  name: z.string(),
  /** The workspace's own name in Paseo; present only while the team goes by another. */
  workspaceName: z.string().optional(),
  /** When it was made; absent on a host that does not say. */
  createdAt: z.string().optional(),
  projectName: z.string(),
  branch: z.string().optional(),
  ticket: WorkspaceTicketSchema.optional(),
  /** The lines its checkout adds and removes, as the sidebar counts them; absent when none. */
  changes: z.object({ additions: z.number(), deletions: z.number() }).optional(),
  /** Its scripts and services; absent when the project has none. */
  scripts: z.array(WorkspaceScriptSchema).optional(),
  pullRequest: WorkspacePullRequestSchema.optional(),
});
export type OfficeWorkspace = z.output<typeof OfficeWorkspaceSchema>;

export const PostKindSchema = z.enum(["task", "note"]);
export type PostKind = z.output<typeof PostKindSchema>;

export const TaskStateSchema = z.enum(["open", "claimed", "done"]);
export type TaskState = z.output<typeof TaskStateSchema>;

export const UpdateActionSchema = z.enum(["claim", "done", "reopen", "block"]);
export type UpdateAction = z.output<typeof UpdateActionSchema>;

/** Where an imported task came from: a Jira ticket, or (Change 4) a GitHub issue. */
export const POST_SOURCE_KINDS = ["jira", "github"] as const;
export type PostSourceKind = (typeof POST_SOURCE_KINDS)[number];

/** How a heading and a board read name a source's kind. */
export const SOURCE_NAMES: Record<PostSourceKind, string> = { jira: "Jira", github: "GitHub" };

/**
 * The shape of each kind's key. A key reaches an assignment's heading and a link, so one of
 * another shape is never taken from a tracker.
 */
export const SOURCE_KEYS: Record<PostSourceKind, RegExp> = {
  jira: /^[A-Z][A-Z0-9_]*-\d+$/,
  github: /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+#\d+$/,
};

export const PostSourceSchema = z.object({
  kind: z.enum(POST_SOURCE_KINDS),
  key: z.string(),
  url: z.string(),
});
export type PostSource = z.output<typeof PostSourceSchema>;

export const PostSchema = z.object({
  /** `p` and the post's seq at creation. */
  id: z.string(),
  /** Raised on every change; office_read's cursor. */
  seq: z.number().int().nonnegative(),
  /** A workspace id, or "lobby". */
  board: z.string(),
  kind: PostKindSchema,
  text: z.string(),
  /** An agent id, or "user". */
  author: z.string(),
  to: z.string().optional(),
  /** Tasks only. */
  state: TaskStateSchema.optional(),
  claimedBy: z.string().optional(),
  /** Named lobby tasks created with tracked pickup. Older named posts may already have woken their agent. */
  namedPickup: z.literal(true).optional(),
  /** Persisted until Paseo acknowledges an automatic lobby assignment. */
  pickupMessageId: z.string().optional(),
  /**
   * On a task the pickup handed out: its seq at that claim, the number its prompt's completion
   * line names. Later changes raise the seq and leave this; a reopen drops it.
   */
  assignment: z.number().int().nonnegative().optional(),
  /** On the duty board: the duty of the list it was posted for, and its day (YYYY-MM-DD). */
  duty: z.object({ id: z.string(), day: z.string() }).optional(),
  /** A claimed lobby task's copy on the claimer's board, and the copy's lobby task: each other's id. */
  link: z.string().optional(),
  /** A done task's result: what the one who finished it reported. */
  result: z.string().optional(),
  /** A claimed task's block: what its holder needs before it can go on. */
  blocked: z.string().optional(),
  /** On a note: the task it answers; the note goes when the task does. */
  replyTo: z.string().optional(),
  /** On a lobby task: the roster team, by id, whose idle agents alone are handed it. */
  team: z.string().optional(),
  /** On a task: the tasks, on any board, it waits on; it is not handed out while one is not done. */
  after: z.array(z.string()).max(AFTER_MAX).optional(),
  /** On an open lobby task: held until the owner starts it; nothing is handed out or claimed by an agent. */
  backlog: z.literal(true).optional(),
  /** On a lobby task the intake posted: the ticket it came from. A reopen keeps it. */
  source: PostSourceSchema.optional(),
  /** On a done task from a ticket: its result was commented on the ticket. A reopen drops it. */
  wroteBack: z.literal(true).optional(),
  /**
   * On a task handed over: the provider whose agent held it, whose agents are not handed it again.
   * A reopen and a claim keep it; done drops it.
   */
  notProvider: z.string().optional(),
  /** On a claimed or done task: when its holder took it (ISO time); the claim's first, not a repeat's. */
  claimedAt: z.string().optional(),
  /** On a done task: when it was marked done (ISO time). */
  doneAt: z.string().optional(),
  /** What its agent holder's turns had cost when it took the task; absent when no cost was known. */
  costAtClaim: z.number().nonnegative().optional(),
  /** What the holder's turns cost from the claim to done; absent when either end had no cost. */
  spentUsd: z.number().nonnegative().optional(),
  /** On a done task: its agent was still at work when it was marked done, so `spentUsd` waits for the turn's end. */
  spentPending: z.literal(true).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Post = z.output<typeof PostSchema>;

/** The scene's four pantry chores, which a duty of the starting list is acted out as. */
export const DUTY_CHORES = ["cups", "trash", "plants", "table"] as const;
export type DutyChore = (typeof DUTY_CHORES)[number];

/**
 * A duty's time of day, HH:MM from 08:00 to 23:59: the duty board's day begins at 08:00, so an
 * earlier time would fall on the day before.
 */
export const DUTY_TIME_PATTERN = /^(0[89]|1\d|2[0-3]):[0-5]\d$/;

/** A duty of the owner's list. Without instructions it is pretend: the 3D office acts it out. */
export const DutySchema = z.object({
  id: z.string(),
  name: z.string(),
  /** What an agent handed the duty is asked to do; empty for a pretend duty. */
  instructions: z.string(),
  /** The weekdays it comes due, 0 for Sunday to 6 for Saturday. */
  days: z.array(z.number().int().min(0).max(6)),
  /** The chore the 3D office acts it out as; absent for a duty the owner added. */
  chore: z.enum(DUTY_CHORES).optional(),
  /** When it comes due on its days, in the notes' zone; absent for 08:00. */
  time: z.string().regex(DUTY_TIME_PATTERN).optional(),
});
export type Duty = z.output<typeof DutySchema>;

/** The duty list, and the day the duty board was last brought up to (null before the first). */
export const DutyBoardSchema = z.object({
  duties: z.array(DutySchema),
  day: z.string().nullable(),
});
export type DutyBoard = z.output<typeof DutyBoardSchema>;

export const WakeStateSchema = z.object({
  paused: z.boolean(),
  /** Deliveries waiting, per agent id; agents with none are absent. */
  queued: z.record(z.string(), z.number().int().nonnegative()),
});
export type WakeState = z.output<typeof WakeStateSchema>;

/** A running agent's newest tool call: what it is for, and a key that changes with each call. */
/** The most characters of what a step is at. */
export const STEP_LABEL_MAX = 80;

export const ActivityStepSchema = z.object({
  kind: z.enum(ACTIVITY_KINDS),
  key: z.string(),
  result: z.enum(TEST_RESULTS).optional(),
  label: z.string().max(STEP_LABEL_MAX).optional(),
});

/** The most steps of one agent's checklist the office sends. */
export const CHECKLIST_STEP_MAX = 50;
/** The most characters of a step's text; longer text is cut to one line this long. */
export const CHECKLIST_TEXT_MAX = 200;

/** An unfinished step of an agent's own checklist; finished steps are not sent. */
export const ChecklistStepSchema = z.object({
  text: z.string(),
  status: z.enum(["pending", "in_progress"]),
});
export type ChecklistStep = z.output<typeof ChecklistStepSchema>;

/** Each agent's unfinished steps, by agent id; an agent with none is absent. */
export const ChecklistsSchema = z.record(z.string(), z.array(ChecklistStepSchema));
export type Checklists = z.output<typeof ChecklistsSchema>;

/** Full step counts, independently of the cap on unfinished step text. */
const ChecklistProgressSchema = z.object({
  completed: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type ChecklistProgress = z.output<typeof ChecklistProgressSchema>;
const ChecklistCountsSchema = z.record(z.string(), ChecklistProgressSchema);
export type ChecklistCounts = z.output<typeof ChecklistCountsSchema>;

/** The stand-up notes writer, and the 8:00 schedule that starts it. */
export const NotesStateSchema = z.object({
  /** A notes folder is set in the office's settings. */
  folderSet: z.boolean(),
  /** A writer is at work. */
  writing: z.boolean(),
  /** Epoch ms of the last finished write; null before the first. */
  writtenAt: z.number().nullable(),
  /** The writer that stopped on an error, left for the owner. */
  failedAgentId: z.string().nullable(),
  /** Why the last write could not start or stopped; null when it went well. */
  problem: z.string().nullable(),
  /** Why the 8:00 schedule could not follow the settings; null once it does. */
  scheduleError: z.string().nullable(),
});
export type NotesState = z.output<typeof NotesStateSchema>;

export const INCIDENT_SOURCES = ["jira", "sentry", "cloudwatch"] as const;
export type IncidentSource = (typeof INCIDENT_SOURCES)[number];

/** A new bug in Jira, a new issue in Sentry or an alarm in CloudWatch, open until dismissed or a day after it was found. */
export const IncidentSchema = z.object({
  id: z.string(),
  source: z.enum(INCIDENT_SOURCES),
  key: z.string(),
  title: z.string(),
  url: z.string(),
  /** Epoch ms the tracker says the issue was created. */
  createdAt: z.number(),
  /** Epoch ms the office's check found it. */
  foundAt: z.number(),
});
export type Incident = z.output<typeof IncidentSchema>;

/** Where a tracker's sign-in is: saved from the settings, in the daemon's environment, or nowhere. */
export const TRACKER_SOURCES = ["saved", "env", "none"] as const;
export type TrackerSource = (typeof TRACKER_SOURCES)[number];

/** The open incidents, and what keeps a tracker from being checked. */
export const IncidentsStateSchema = z.object({
  open: z.array(IncidentSchema),
  /** Why a tracker's last check failed; absent once one succeeds. */
  problems: z.object({
    jira: z.string().optional(),
    sentry: z.string().optional(),
    cloudwatch: z.string().optional(),
  }),
  /** The tracker has a sign-in on the host, saved or in its environment. Never the values. */
  jiraReady: z.boolean(),
  sentryReady: z.boolean(),
  /**
   * Where each tracker's sign-in comes from, and Jira's address and email. Never a token. Absent
   * from a server older than the settings' connections.
   */
  connections: z
    .object({
      jira: z.object({
        source: z.enum(TRACKER_SOURCES),
        baseUrl: z.string(),
        email: z.string(),
      }),
      sentry: z.object({ source: z.enum(TRACKER_SOURCES) }),
    })
    .optional(),
  /** Why the check's schedule could not follow the settings; null once it does. */
  scheduleError: z.string().nullable(),
});
export type IncidentsState = z.output<typeof IncidentsStateSchema>;

/** What the 3D scene is told of the weather. `season` leaves the weather to the scene's own season. */
export const WeatherSceneSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("season") }),
  z.object({
    kind: z.literal("reading"),
    /** A WMO weather code. */
    code: z.number().int().min(0).max(99),
    /** Degrees Celsius; null when not known. */
    temp: z.number().nullable(),
    /** Cloud as a share, 0 to 1. */
    cloud: z.number().min(0).max(1),
  }),
]);
export type WeatherScene = z.output<typeof WeatherSceneSchema>;

/** The weather the host holds: what the scene draws, why a service could not be read, and when it last was. */
export const WeatherStateSchema = z.object({
  scene: WeatherSceneSchema,
  /** Why the service's last read failed, one sentence that never holds the address; null once one succeeds. */
  problem: z.string().nullable(),
  /** Epoch ms of the answer the scene is drawing; null when it draws no service's answer. */
  readAt: z.number().nullable(),
});
export type WeatherState = z.output<typeof WeatherStateSchema>;

/** The most characters of one chat message the office takes. */
export const CHAT_TEXT_MAX = 600;
export const CHAT_IMAGE_LIMIT = 4;
export const CHAT_IMAGE_CHARS = 1_000_000;
// The group picture is the renderer's 480 × 360 JPEG, or the recap's 288 × 360.
// Six fit in a single office snapshot.
export const GROUP_PHOTO_MAX = 96_000;
export const GROUP_PHOTO_COUNT = 6;
export const GroupPhotoSchema = z
  .string()
  .max(GROUP_PHOTO_MAX)
  .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/);
const ChatImageSchema = z.object({
  mimeType: z.literal("image/jpeg"),
  data: z
    .string()
    .min(4)
    .max(CHAT_IMAGE_CHARS)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export type ChatImage = z.output<typeof ChatImageSchema>;
/** The most chat messages kept, as upstream's engine keeps them. */
export const CHAT_MESSAGE_MAX = 300;

/** The message a chat message answers, as it was when the answer was sent. */
export const ChatReplySchema = z.object({ id: z.string(), name: z.string(), text: z.string() });

/** A poll's question, and each option with who voted for it. */
export const ChatPollSchema = z.object({
  q: z.string(),
  opts: z.array(z.object({ t: z.string(), by: z.array(z.string()) })),
});

/** A reminder: its title, its time, how it repeats, and who is going and who is not. */
export const ChatRemindSchema = z.object({
  title: z.string(),
  at: z.number(),
  repeat: z.string(),
  yes: z.array(z.string()),
  no: z.array(z.string()),
  done: z.boolean().optional(),
});

/**
 * A message of the team chat, as upstream's engine keeps it. Older photos may have no picture.
 */
export const ChatMessageSchema = z.object({
  id: z.string(),
  at: z.number(),
  /**
   * "text", "sticker", "poll", "remind" and "sys" show; the engine has more kinds, which the
   * office never shows.
   */
  kind: z.string(),
  /** An agent id, "me", or a staff key like "__director"; absent on a system line. */
  from: z.string().optional(),
  name: z.string().optional(),
  text: z.string(),
  sticker: z.number().int().nullable().optional(),
  photo: GroupPhotoSchema.nullable().optional().catch(null),
  poll: ChatPollSchema.nullable().optional(),
  remind: ChatRemindSchema.nullable().optional(),
  reply: ChatReplySchema.nullable().optional(),
  /** Routing of a plain group exchange or delivery notice. Older messages have no tag. */
  tag: z.string().optional().catch(undefined),
  /** Emoji → who reacted with it. */
  reacts: z.record(z.string(), z.array(z.string())),
  recalled: z.boolean().optional(),
});
export type ChatMessage = z.output<typeof ChatMessageSchema>;

/** The conversation, and the names typing now. */
export const ChatSnapshotSchema = z.object({
  messages: z.array(ChatMessageSchema),
  typing: z.array(z.string()),
  pinned: z.string().nullable().optional(),
});
export type ChatSnapshot = z.output<typeof ChatSnapshotSchema>;

/**
 * One change of the chat, as the engine emits it. "act" asks the open scenes to gather at the
 * bell; a client drops an act it already saw by its id.
 */
export const ChatChangeSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), message: ChatMessageSchema }),
  z.object({ op: z.literal("update"), message: ChatMessageSchema }),
  z.object({ op: z.literal("typing"), names: z.array(z.string()) }),
  z.object({
    op: z.literal("all"),
    messages: z.array(ChatMessageSchema),
    pinned: z.string().nullable().optional(),
  }),
  z.object({ op: z.literal("act"), what: z.literal("meeting"), id: z.string() }),
]);
export type ChatChange = z.output<typeof ChatChangeSchema>;

/** What the owner does in the chat; each op goes to the engine's function of that name. */
export const ChatRequestSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("photo"),
    requestId: z.string().min(1).max(80),
    data: GroupPhotoSchema,
  }),
  z.object({
    op: z.literal("life"),
    kind: z.string().min(1).max(40),
    vars: z.record(z.string().max(40), z.string().max(200)).default({}),
  }),
  z.object({
    op: z.literal("send"),
    text: z.string().max(CHAT_TEXT_MAX).optional(),
    sticker: z.number().int().min(0).optional(),
    replyTo: z.string().min(1).optional(),
    to: z.string().min(1).optional(),
    images: z.array(ChatImageSchema).min(1).max(CHAT_IMAGE_LIMIT).optional(),
  }),
  z.object({
    op: z.literal("poll"),
    question: z.string().trim().min(1).max(120),
    options: z.array(z.string().trim().min(1).max(60)).min(2).max(6),
  }),
  z.object({ op: z.literal("pin"), id: z.string().min(1) }),
  z.object({ op: z.literal("react"), id: z.string().min(1), emoji: z.string().min(1) }),
  z.object({ op: z.literal("vote"), id: z.string().min(1), index: z.number().int().min(0) }),
  z.object({ op: z.literal("rsvp"), id: z.string().min(1), yes: z.boolean() }),
  z.object({ op: z.literal("recall"), id: z.string().min(1) }),
  /** Every message and the pin go, for all who have the chat open. */
  z.object({ op: z.literal("clear") }),
]);
export type ChatRequest = z.output<typeof ChatRequestSchema>;

/** Whether the chat took the call; `error` says why not. */
export const ChatResultSchema = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
export type ChatResult = z.output<typeof ChatResultSchema>;

/** Why the office does not start a backlog task by itself now, in the order it looks. */
export const AUTO_START_REASONS = [
  "off",
  "no-pickup",
  "empty",
  "no-reading",
  "limit",
  "at-once",
  "per-day",
  "no-count",
] as const;
export const AutoStartReasonSchema = z.enum(AUTO_START_REASONS);
export type AutoStartReason = z.output<typeof AutoStartReasonSchema>;

/** The plan limit that stopped the gate: the provider's name, the window's label, its percent. */
export const AutoStartLimitSchema = z.object({
  provider: z.string(),
  window: z.string(),
  usedPct: z.number(),
});
export type AutoStartLimit = z.output<typeof AutoStartLimitSchema>;

/** The lobby's work already committed (claimed, or started and waiting), that stopped the gate. */
export const AutoStartCommittedSchema = z.object({ count: z.number().int().nonnegative() });
export type AutoStartCommitted = z.output<typeof AutoStartCommittedSchema>;

/** The auto-start gate: on, why it waits (null while open) and the day's count. */
export const AutoStartStateSchema = z.object({
  on: z.boolean(),
  reason: AutoStartReasonSchema.nullable(),
  /** With `limit`: the worst window; with `at-once`: the committed work's count. */
  detail: z.union([AutoStartLimitSchema, AutoStartCommittedSchema]).optional(),
  startedToday: z.number().int().nonnegative(),
  perDay: z.number().int().nonnegative(),
});
export type AutoStartState = z.output<typeof AutoStartStateSchema>;

/** One source of the intake: set up, why its last run failed, when it ran, what that run posted. */
export const IntakeSourceStateSchema = z.object({
  configured: z.boolean(),
  problem: z.string().nullable(),
  /** ISO time of its last run; null before one. */
  lastRun: z.string().nullable(),
  /** The tasks its last run posted. */
  imported: z.number().int().nonnegative(),
});

/** The intake: each source's state, and whether it waits for imported tasks to be done. */
export const IntakeStateSchema = z.object({
  jira: IntakeSourceStateSchema,
  github: IntakeSourceStateSchema,
  /** The last run stopped at the open imported tasks' limit. */
  waiting: z.boolean(),
});
export type IntakeState = z.output<typeof IntakeStateSchema>;

/** Where the Telegram bot's token comes from: saved from the settings, or the daemon's environment. */
export const TelegramSourceSchema = z.enum(["saved", "env"]);

/**
 * The Telegram bridge: whether it is polling, where its token comes from (null for none), why it
 * stopped or what last failed, and how many messages it dropped since the daemon started.
 */
export const TelegramStateSchema = z.object({
  on: z.boolean(),
  source: TelegramSourceSchema.nullable(),
  problem: z.string().nullable(),
  dropped: z.number().int().nonnegative(),
});
export type TelegramState = z.output<typeof TelegramStateSchema>;

/** What the office's messages carry: `signed` when the host holds a signing secret for the webhook. */
export const NotifyStateSchema = z.object({ signed: z.boolean() });
export type NotifyState = z.output<typeof NotifyStateSchema>;

/**
 * The host settings the office kept and offers to bring back, after a wipe of the stored ones
 * (server/settings-kept.ts).
 */
export const KeptOfferSchema = z.object({
  /** Epoch ms the copy was taken. */
  keptAt: z.number(),
  /** How many settings the copy holds that are back at their defaults. */
  lost: z.number().int().positive(),
  /** The stored settings cannot be read at all, so nothing of them is kept by bringing the copy back. */
  unreadable: z.boolean(),
});
export type KeptOffer = z.output<typeof KeptOfferSchema>;

export const OfficeSnapshotSchema = z.object({
  brand: BrandingSchema.optional(),
  agents: z.array(OfficeAgentSchema),
  workspaces: z.array(OfficeWorkspaceSchema),
  /** The "doing now" line of each running agent that has one. */
  activity: z.record(z.string(), z.string()),
  /** The step of each running agent: the tool call it is at, or made since the read before. */
  doing: z.record(z.string(), ActivityStepSchema).optional(),
  /** The provider's own sub-agents each running agent has at work now; absent from an older server. */
  subagents: SubagentCallsSchema.optional(),
  /** Each agent's own checklist, kept after the agent stops. */
  checklists: ChecklistsSchema.optional(),
  checklistProgress: ChecklistCountsSchema.optional(),
  boards: z.record(z.string(), z.array(PostSchema)),
  wake: WakeStateSchema,
  /** Absent until the office's server has read the writer's state. */
  notes: NotesStateSchema.optional(),
  /** Absent until the office's server has read the incidents. */
  incidents: IncidentsStateSchema.optional(),
  weather: WeatherStateSchema.optional(),
  /** Absent until the office's server has loaded the chat. */
  chat: ChatSnapshotSchema.optional(),
  /** The duty list; absent until the office's server has read it. Its posts are `boards.duty`. */
  duties: DutyBoardSchema.optional(),
  /** The auto-start gate; absent until the office's server has looked once. */
  autoStart: AutoStartStateSchema.optional(),
  /** The intake; absent until the office's server has read the settings. */
  intake: IntakeStateSchema.optional(),
  /** The Telegram bridge; absent until the office's server has read its token. */
  telegram: TelegramStateSchema.optional(),
  /** Whether the webhook's messages are signed; absent until the office's server has read its secret, and from an older server. */
  notify: NotifyStateSchema.optional(),
  /** The offer to bring kept host settings back; absent while nothing is offered. */
  settingsKept: KeptOfferSchema.optional(),
  /**
   * This host's office can stop a running turn (`agentStopRpc`), so Stop is offered though the
   * host's SDK has no cancel(). Absent where it cannot, and from an older server.
   */
  canStop: z.boolean().optional(),
});
export type OfficeSnapshot = z.output<typeof OfficeSnapshotSchema>;

export const OfficeEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("snapshot"), state: OfficeSnapshotSchema }),
  z.object({ type: z.literal("agents"), agents: z.array(OfficeAgentSchema) }),
  z.object({ type: z.literal("workspaces"), workspaces: z.array(OfficeWorkspaceSchema) }),
  z.object({
    type: z.literal("activity"),
    activity: z.record(z.string(), z.string()),
    doing: z.record(z.string(), ActivityStepSchema).optional(),
    subagents: SubagentCallsSchema.optional(),
    checklists: ChecklistsSchema.optional(),
    checklistProgress: ChecklistCountsSchema.optional(),
  }),
  z.object({ type: z.literal("board"), board: z.string(), posts: z.array(PostSchema) }),
  z.object({ type: z.literal("board-removed"), board: z.string() }),
  z.object({ type: z.literal("wake"), wake: WakeStateSchema }),
  z.object({ type: z.literal("auto-start"), autoStart: AutoStartStateSchema }),
  z.object({ type: z.literal("intake"), intake: IntakeStateSchema }),
  z.object({ type: z.literal("telegram"), telegram: TelegramStateSchema }),
  z.object({ type: z.literal("chat"), change: ChatChangeSchema }),
]);
export type OfficeEvent = z.output<typeof OfficeEventSchema>;

export const PostResultSchema = z.union([
  z.object({ ok: z.literal(true), post: PostSchema }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
export type PostResult = z.output<typeof PostResultSchema>;

export const DeleteResultSchema = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
export type DeleteResult = z.output<typeof DeleteResultSchema>;

/** An idle agent that has had a port open this long has forgotten its server. */
export const FORGOTTEN_AFTER_MS = 30 * 60 * 1000;

/** What one agent's processes hold on the host. */
export const MachineAgentSchema = z.object({
  agentId: z.string(),
  title: z.string().nullable(),
  /** "closed" for an agent whose runtime ended and left processes behind. */
  status: AgentStatusSchema,
  rssBytes: z.number(),
  processCount: z.number().int(),
  /** The TCP ports its processes listen on, lowest first. */
  ports: z.array(z.number().int()),
  /** Since when an idle agent has been idle; null in any other state. */
  idleSince: z.string().nullable(),
  /** Idle for FORGOTTEN_AFTER_MS with a port open, or closed with processes left. */
  forgotten: z.boolean(),
  /**
   * For an idle agent: whether closing its runtime can work, which needs a saved session to
   * resume and no request waiting on the owner. Absent from an older version of this server and
   * for an agent in another state: read it as true.
   */
  closable: z.boolean().optional(),
});
export type MachineAgent = z.output<typeof MachineAgentSchema>;

export const MachineSchema = z.object({
  readAt: z.string(),
  /** The daemon's cgroup when it has a cap, else the host; null when neither can be read. */
  memory: z.object({ usedBytes: z.number(), totalBytes: z.number() }).nullable(),
  /** 0 to 100 over every core since the reading before; null on the first. */
  cpuPercent: z.number().nullable(),
  /** The agents with a process on the host: the forgotten first, then by memory. */
  agents: z.array(MachineAgentSchema),
  /**
   * Whether this host can close an agent's runtime, which the clean-up of an idle agent needs.
   * Absent from an older version of this server, which ran only on hosts that can: read it as true.
   */
  canCloseRuntime: z.boolean().optional(),
  /**
   * Whether each process could be tied to the agent that started it. False on a Mac, which does
   * not let a process read another's environment: `agents` is then empty, and no clean-up is
   * offered. Absent from an older version of this server, which ran only on Linux: read it as true.
   */
  perAgent: z.boolean().optional(),
  /**
   * On a Mac only: whether the host setting that switches clean-up on is on. Absent elsewhere and
   * from an older version of this server: clean-up is then not held back.
   */
  macCleanup: z.boolean().optional(),
  /**
   * The memory pressure macOS reports (`kern.memorystatus_vm_pressure_level`: 1, 2, 4). Absent
   * where the host has none (Linux), when the read failed, and from an older version of this server.
   */
  pressure: z.enum(["normal", "warning", "critical"]).optional(),
});
export type Machine = z.output<typeof MachineSchema>;

export const MachineEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("reading"), machine: MachineSchema }),
  /** The host has nothing to read: not Linux or macOS (Windows). */
  z.object({ type: z.literal("unavailable") }),
]);
export type MachineEvent = z.output<typeof MachineEventSchema>;

/** A reading now, then one every MACHINE_INTERVAL_MS while someone listens. */
export const machineSubscription = defineSubscription({
  name: "office.machine",
  input: z.object({}),
  event: MachineEventSchema,
});

export const CleanupResultSchema = z.object({
  agentId: z.string(),
  ok: z.boolean(),
  error: z.string().nullable(),
  /** Said with an ok result: something the clean-up could not verify. Absent from an older server. */
  note: z.string().nullable().optional(),
});
export type CleanupResult = z.output<typeof CleanupResultSchema>;

/**
 * Frees what the named agents hold: closes an idle agent's runtime, which its next prompt
 * resumes, and stops the processes a closed agent left behind.
 */
export const cleanupRpc = defineRpc({
  name: "office.machine.cleanup.request",
  input: z.object({ agentIds: z.array(z.string().min(1)).min(1).max(50) }),
  output: z.object({ results: z.array(CleanupResultSchema) }),
});

export const JANITOR_ACTIONS = ["clean", "reset"] as const;
export type JanitorAction = (typeof JANITOR_ACTIONS)[number];

export const JanitorResultSchema = z.object({ ok: z.boolean(), error: z.string().nullable() });
export type JanitorResult = z.output<typeof JanitorResultSchema>;

/**
 * Tidies an idle agent's conversation with its provider's own command: "clean" compacts it, so
 * the agent keeps a summary, and "reset" starts a new one, so the agent keeps nothing.
 */
export const janitorRpc = defineRpc({
  name: "office.janitor.request",
  input: z.object({ agentId: z.string().min(1), action: z.enum(JANITOR_ACTIONS) }),
  output: JanitorResultSchema,
});

export const ScriptLogResultSchema = z.union([
  z.object({
    ok: z.literal(true),
    /** The newest lines of the script's output, colour codes removed. */
    lines: z.array(z.string()),
    /** Rows of output above these that the terminal still holds. */
    earlier: z.number().int().nonnegative(),
    readAt: z.string(),
  }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
export type ScriptLogResult = z.output<typeof ScriptLogResultSchema>;

/** The end of a workspace script's output, read from the terminal the script runs in. */
export const scriptLogRpc = defineRpc({
  name: "office.script.log.request",
  input: z.object({ workspaceId: z.string().min(1), script: z.string().min(1) }),
  output: ScriptLogResultSchema,
});

/** A skill as the library lists it: one per name, with the folders it is in. */
export const SkillInfoSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  /** ".claude", ".agents", ".codex": where it was found. */
  folders: z.array(z.string()),
});
export type SkillInfo = z.output<typeof SkillInfoSchema>;

export const SkillsResultSchema = z.object({
  /** The host's own skills: every agent of the tool that reads the folder has them. */
  host: z.array(SkillInfoSchema),
  /** Each workspace's skills, by workspace id; a workspace without a folder is absent. */
  workspaces: z.record(z.string(), z.array(SkillInfoSchema)),
  readAt: z.string(),
});
export type SkillsResult = z.output<typeof SkillsResultSchema>;

/** The skills in the host's skills folders and in every workspace's. */
export const skillsRpc = defineRpc({
  name: "office.skills.request",
  input: z.object({}),
  output: SkillsResultSchema,
});

/**
 * A month of the stand-up notes, `YYYYMM`, read from the notes folder; this month in the notes
 * time zone when none is asked for. Only six digits are taken, so a month cannot name a path.
 */
export const notesReadRpc = defineRpc({
  name: "office.notes.read.request",
  input: z.object({
    month: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
  }),
  output: z.object({
    folderSet: z.boolean(),
    month: z.string(),
    /** The file's text; null when the month has no file. */
    text: z.string().nullable(),
    /** The nearest earlier and later months that have a file; null where none. */
    previous: z.string().nullable(),
    next: z.string().nullable(),
  }),
});

/** A snapshot, then changes. */
export const officeStateSubscription = defineSubscription({
  name: "office.state",
  input: z.object({}),
  event: OfficeEventSchema,
});

/**
 * Open for as long as a Paseo client has the plugin loaded, on whatever screen, and never sends
 * an event. Opening it brings the host side the Paseo API, which stock Paseo gives a plugin only
 * with a client's call or an agent's hook: a run that came due after a restart then does not
 * wait for the office itself to be opened.
 */
export const wakeSubscription = defineSubscription({
  name: "office.wake",
  input: z.object({}),
  event: z.object({}),
});

export const postRpc = defineRpc({
  name: "office.post.request",
  input: z.object({
    board: z.string().min(1),
    kind: PostKindSchema,
    text: z.string().min(1).max(POST_TEXT_MAX),
    to: z.string().min(1).optional(),
    replyTo: z.string().min(1).optional(),
    /** A roster team's id (or name): the lobby task goes to that team. */
    team: z.string().min(1).optional(),
    /** Task ids it waits on; the service checks them and their count. */
    after: z.array(z.string().min(1)).optional(),
    /** Holds a lobby task in the backlog until the owner starts it. */
    backlog: z.boolean().optional(),
  }),
  output: PostResultSchema,
});

/** Takes a task out of the backlog, so the office hands it out. */
export const startRpc = defineRpc({
  name: "office.task.start.request",
  input: z.object({ id: z.string().min(1) }),
  output: PostResultSchema,
});

/** Takes a claimed lobby task or duty from its agent, for an agent of another provider. */
export const handOverRpc = defineRpc({
  name: "office.task.hand_over.request",
  input: z.object({ id: z.string().min(1) }),
  output: PostResultSchema,
});

export const updateRpc = defineRpc({
  name: "office.update.request",
  input: z.object({
    id: z.string().min(1),
    action: UpdateActionSchema,
    note: z.string().max(POST_TEXT_MAX).optional(),
  }),
  output: PostResultSchema,
});

export const deleteRpc = defineRpc({
  name: "office.delete.request",
  input: z.object({ id: z.string().min(1) }),
  output: DeleteResultSchema,
});

/** Deletes every done task of a board. */
export const clearDoneRpc = defineRpc({
  name: "office.board.clear_done.request",
  input: z.object({ board: z.string().min(1) }),
  output: DeleteResultSchema,
});

export const setWakesPausedRpc = defineRpc({
  name: "office.set_wakes_paused.request",
  input: z.object({ paused: z.boolean() }),
  output: WakeStateSchema,
});

/** The duty list as the editor saves it: a duty already listed keeps its id. */
export const DutyDraftSchema = z.object({
  id: z.string().min(1).max(80).optional(),
  name: z.string().max(400),
  instructions: z.string().max(20_000),
  days: z.array(z.number()).max(14),
  /** Checked by the save, which names the duty a time outside 08:00 to 23:59 is refused for. */
  time: z.string().max(20).optional(),
});

export const DutiesResultSchema = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
export type DutiesResult = z.output<typeof DutiesResultSchema>;

/** Saves the whole duty list; a duty due today that has no post yet is posted at once. */
export const dutiesSaveRpc = defineRpc({
  name: "office.duties.save.request",
  input: z.object({ duties: z.array(DutyDraftSchema).max(50) }),
  output: DutiesResultSchema,
});

/**
 * The 3D office acted out a pretend duty with this agent's figure: it is done by that agent. The
 * first report wins; one for a duty an agent is handed is refused.
 */
export const dutyActedRpc = defineRpc({
  name: "office.duty.acted.request",
  input: z.object({ id: z.string().min(1), agentId: z.string().min(1).max(80) }),
  output: PostResultSchema,
});

/**
 * Starts the stand-up notes writer, as the bell does. `started` is false when none started: one
 * is at work, no folder is set, or it could not start (the snapshot's `notes.problem` says why).
 */
export const notesWriteRpc = defineRpc({
  name: "office.notes.write.request",
  input: z.object({}),
  output: z.object({ started: z.boolean() }),
});

/**
 * Gives a workspace's team a name of the office's own, kept on the workspace; an empty name goes
 * back to the workspace's. The team's tenure follows the name.
 */
export const teamRenameRpc = defineRpc({
  name: "office.team.rename.request",
  input: z.object({ workspaceId: z.string().min(1), name: z.string().max(200) }),
  output: z.union([
    z.object({ ok: z.literal(true), name: z.string() }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

const SessionNoteSchema = z.object({
  id: z.string(),
  text: z.string(),
  said: z.number().optional(),
}) satisfies z.ZodType<SessionNote>;

const sessionNoteAgent = { agentId: z.string().min(1) };

/**
 * A session's own notes, kept on the agent (`office.notes`): read, added, edited, deleted, or said
 * into its turn. `say` steers a running turn; to an agent that rests it is a prompt, and takes a
 * second press (`confirm`). `host` is the host's own pinned notes, shown read-only; `can` is false
 * on a host that keeps no data on agents, where only `host` is offered.
 */
export const sessionNotesRpc = defineRpc({
  name: "office.session.notes",
  input: z.discriminatedUnion("op", [
    z.object({ op: z.literal("list"), ...sessionNoteAgent }),
    z.object({ op: z.literal("add"), ...sessionNoteAgent, text: z.string() }),
    z.object({ op: z.literal("edit"), ...sessionNoteAgent, id: z.string(), text: z.string() }),
    z.object({ op: z.literal("delete"), ...sessionNoteAgent, id: z.string() }),
    z.object({ op: z.literal("say"), ...sessionNoteAgent, id: z.string(), confirm: z.boolean() }),
  ]),
  output: z.union([
    z.object({
      ok: z.literal(true),
      notes: z.array(SessionNoteSchema),
      host: z.string(),
      can: z.boolean(),
    }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

/**
 * The plans of the providers Paseo can read, with their limits. Read when asked, from Paseo's own
 * usage sources: the office keeps none of it.
 */
export const planUsageRpc = defineRpc({
  name: "office.plan.usage.request",
  input: z.object({}),
  output: z.union([
    z.object({ ok: z.literal(true), providers: z.array(PlanUsageSchema) }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

/**
 * What the office saw each agent do between two times (epoch ms), a lane per agent. It holds
 * what was seen while an office was open, for the last eight days.
 */
export const timelineRpc = defineRpc({
  name: "office.timeline.request",
  input: z.object({ from: z.number(), to: z.number() }),
  output: z.union([
    z.object({ ok: z.literal(true), timeline: TimelineSchema }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

/**
 * The history vault. `on` false means the owner has it off: nothing is kept and nothing found.
 * A search answers with the newest messages that hold every word of the query.
 */
export const vaultSearchRpc = defineRpc({
  name: "office.vault.search.request",
  input: z.object({ query: z.string().max(200) }),
  output: z.object({ on: z.boolean(), hits: z.array(VaultHitSchema) }),
});

/** One kept conversation; null when the vault has none for this agent. */
export const vaultTalkRpc = defineRpc({
  name: "office.vault.talk.request",
  input: z.object({ agentId: z.string() }),
  output: z.object({ talk: VaultTalkSchema.nullable() }),
});

/** The last seven days' prompts against the prompt helper's rules, worked out on the host. */
export const vaultReportRpc = defineRpc({
  name: "office.vault.report.request",
  input: z.object({}),
  output: z.object({ on: z.boolean(), report: PromptReportSchema }),
});

/**
 * The checkouts with unfinished work, by their counts. It runs git in each workspace's folder, so
 * it is read when the owner asks.
 */
export const forgottenRpc = defineRpc({
  name: "office.forgotten.request",
  input: z.object({}),
  output: z.object({ items: z.array(ForgottenSchema) }),
});

/**
 * Something to do about a row of the last check, named by the row's opaque `id` alone: the server
 * holds the folder, so a client never sends one. `give` hands the work to an agent; `remove` takes
 * a clean linked worktree away and needs `confirm`, the second press.
 */
export const forgottenActRpc = defineRpc({
  name: "office.forgotten.act",
  input: z.object({
    op: z.enum(["give", "remove"]),
    id: z.string().min(1).max(100),
    confirm: z.boolean().optional(),
  }),
  output: z.union([
    z.object({ ok: z.literal(true) }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

/** What the office noticed and nobody dismissed, newest first. */
export const alertsRpc = defineRpc({
  name: "office.alerts.request",
  input: z.object({}),
  output: z.object({ alerts: z.array(AlertSchema) }),
});

/** Dismisses an alert; the same thing is not raised again while it lasts. */
export const alertDismissRpc = defineRpc({
  name: "office.alerts.dismiss.request",
  input: z.object({ id: z.string() }),
  output: z.object({ alerts: z.array(AlertSchema) }),
});

export const WriterModesSchema = z.object({
  /** The provider the writer would start on now, by its label. */
  provider: z.string(),
  /** Its modes the writer can start in, by the provider's own names. */
  modes: z.array(z.object({ id: z.string(), label: z.string() })),
  /** The mode the settings come to; null where the provider names none. */
  modeId: z.string().nullable(),
  /** The settings name a mode this provider does not offer. */
  fellBack: z.boolean(),
});
export type WriterModes = z.output<typeof WriterModesSchema>;

/**
 * The settings to save to bring the copy back: the settings as they are with the lost ones put
 * back. `dropped` names those this build no longer accepts, which stay as they are. `revision`
 * is the reading they were built on, the one the save goes against; with `unreadable` that
 * reading cannot be read, and Paseo saves over it only once it is reset.
 */
export const settingsKeptRestoreRpc = defineRpc({
  name: "office.settings.kept.restore.request",
  input: z.object({}),
  output: z.union([
    z.object({
      ok: z.literal(true),
      values: z.record(z.string(), z.unknown()),
      dropped: z.array(z.string()),
      revision: z.string(),
      unreadable: z.boolean(),
    }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

/** Keeps the settings as they are now, which closes the offer. */
export const settingsKeptDismissRpc = defineRpc({
  name: "office.settings.kept.dismiss.request",
  input: z.object({}),
  output: z.object({ ok: z.literal(true) }),
});

/**
 * The modes the stand-up writer can start in, for the settings. `problem` when no provider is
 * ready or the settings cannot be read.
 */
export const notesModesRpc = defineRpc({
  name: "office.notes.modes.request",
  input: z.object({}),
  output: z.union([
    WriterModesSchema.extend({ ok: z.literal(true) }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

const JiraConnectionSchema = z.object({
  baseUrl: z.string().max(500),
  email: z.string().max(320),
  /** Empty for the token already saved. */
  token: z.string().max(4000),
});
const SentryConnectionSchema = z.object({ token: z.string().max(4000) });

export const TrackersChangeSchema = z.discriminatedUnion("action", [
  JiraConnectionSchema.extend({ action: z.literal("save-jira") }),
  SentryConnectionSchema.extend({ action: z.literal("save-sentry") }),
  z.object({ action: z.literal("clear"), tracker: z.enum(["jira", "sentry"]) }),
]);
export type TrackersChange = z.output<typeof TrackersChangeSchema>;

/** `problem` is why it failed, in words safe to show: never a token. */
export const TrackersResultSchema = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), problem: z.string() }),
]);
export type TrackersResult = z.output<typeof TrackersResultSchema>;

/**
 * Saves or clears a tracker's connection on the host, in a file only the daemon's user can read.
 * The token is never sent back; the office's state names where each sign-in comes from.
 */
export const trackersSaveRpc = defineRpc({
  name: "office.trackers.save.request",
  input: TrackersChangeSchema,
  output: TrackersResultSchema,
});

/** One signed-in request to the tracker with the connection as typed; nothing is saved. */
const TrackersProbeSchema = z.discriminatedUnion("tracker", [
  JiraConnectionSchema.extend({ tracker: z.literal("jira") }),
  SentryConnectionSchema.extend({ tracker: z.literal("sentry") }),
]);
export type TrackersProbe = z.output<typeof TrackersProbeSchema>;

export const trackersTestRpc = defineRpc({
  name: "office.trackers.test.request",
  input: TrackersProbeSchema,
  output: TrackersResultSchema,
});

/** Posts one test message to the webhook the settings hold; `problem` says why it did not arrive. */
/**
 * Stops an agent's running turn from the office's server, for a host whose SDK cannot: with the
 * host's own `paseo agent stop` (server/agent-stop.ts).
 */
export const agentStopRpc = defineRpc({
  name: "office.agent.stop.request",
  input: z.object({ agentId: z.string() }),
  output: z.union([
    z.object({ ok: z.literal(true) }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

const BranchResultSchema = z.union([
  z.object({ ok: z.literal(true), agentId: z.string() }),
  z.object({ ok: z.literal(false), problem: z.string() }),
]);
export type BranchResult = z.output<typeof BranchResultSchema>;
/**
 * Starts a new agent in the source session's workspace, on its provider and model, whose prompt
 * is `task` and then the source's last turns as text. The source is not touched. `problem` says
 * why none was started, among them the limits: three at once, twelve an hour.
 */
export const branchRpc = defineRpc({
  name: "office.branch.request",
  input: z.object({
    agentId: z.string().min(1),
    task: z.string().min(1).max(POST_TEXT_MAX),
    images: z.array(ChatImageSchema).min(1).max(CHAT_IMAGE_LIMIT).optional(),
  }),
  output: BranchResultSchema,
});

/** Where a prompt helper is. `working` and `needs_approval` are in a turn; the rest are at rest. */
export const HELPER_STATES = [
  "working",
  "needs_approval",
  "proposal",
  "no_proposal",
  "refused",
  "failed",
  "cancelled",
  "closed",
] as const;
export type HelperState = (typeof HELPER_STATES)[number];

export const HelperSourceSchema = z.object({
  kind: z.enum(["mcp", "file", "search", "web"]),
  /** Empty while the host's Streamer mode hides names: only the kind and the count are sent then. */
  label: z.string(),
  /** A fetched page's address had a query string, which the label leaves out. */
  query: z.boolean().optional(),
});
export type HelperSource = z.output<typeof HelperSourceSchema>;

/**
 * One prompt helper as the client draws it. `sources` come from the helper's own tool calls in the
 * timeline, never from what it says it read. `proposal`, `notes` and `text` hold the helper's words
 * with control and invisible characters taken out; `notes` is the text after the prompt block (what
 * was read, the questions) and `text` the helper's whole last answer when it had no prompt block.
 */
export const HelperViewSchema = z.object({
  /** The helper's agent id: it is also a session in Sessions, where its approvals show. */
  helperId: z.string(),
  state: z.enum(HELPER_STATES),
  /** `provider/model` it runs on. */
  provider: z.string(),
  /** 1 for the first answer, one more for each request for changes. */
  turn: z.number().int().positive(),
  /** When the turn in hand began, and the server's clock when this was sent (milliseconds). */
  startedAt: z.number(),
  now: z.number(),
  proposal: z.string().nullable(),
  /** The proposal was longer than the limit and is cut. */
  cut: z.boolean(),
  notes: z.string().nullable(),
  text: z.string().nullable(),
  sources: z.array(HelperSourceSchema),
  /**
   * The request waiting in the office's approval UI, with the tool and what it asks about (a path
   * or an address; empty while Streamer mode hides names); null when none waits.
   */
  pending: z
    .object({
      tool: z.string(),
      label: z.string(),
      /** The page asked about had a query string, which the label leaves out. */
      query: z.literal(true).optional(),
    })
    .nullable(),
  /**
   * The `@words` the helper wrote in the proposal that the owner had not: they are neutralised
   * as `(at)` there and listed here as written, so the card can say so.
   */
  attachments: z.array(z.string()),
  /**
   * The protected files the helper tried to read and the CLI refused, from its timeline (labels;
   * "…" each while Streamer mode hides names). A refused call, not the model's claim.
   */
  blocked: z.array(z.string()),
  /** The proposal begins with `/`, which the Claude CLI runs as a slash command. */
  leading: z.literal("/").nullable(),
  /** The helper's prompt block was never closed: the proposal runs to the end and may be incomplete. */
  truncated: z.boolean(),
  /** A fixed text that says the helper did not run where the settings put it; null otherwise. */
  note: z.string().nullable(),
  /** A fixed text, for refused, failed and cancelled; null otherwise. */
  problem: z.string().nullable(),
});
export type HelperView = z.output<typeof HelperViewSchema>;

export const HELPER_CODES = [
  "empty",
  "notCapable",
  "busy",
  "tooMany",
  "noWorkspace",
  "unavailable",
  "toolsNotRemoved",
  "unsafeProfile",
  "failed",
  "unknown",
  "notReady",
] as const;
export type HelperCode = (typeof HELPER_CODES)[number];

const HelperResultSchema = z.union([
  z.object({ ok: z.literal(true), helper: HelperViewSchema }),
  z.object({ ok: z.literal(false), code: z.enum(HELPER_CODES), problem: z.string() }),
]);
export type HelperResult = z.output<typeof HelperResultSchema>;

/** Why the helper is off on a host, as the settings say it. `notClaude` is no Claude provider at all. */
export const HELPER_OFF_CODES = [
  "notClaude",
  "command",
  "flag",
  "missing",
  "unsafe",
  "original-command",
] as const;

/** `flag` is a forbidden `extraArgs` name (a config key, cut to the characters one can hold). */
export const HelperOffSchema = z.object({
  code: z.enum(HELPER_OFF_CODES),
  flag: z
    .string()
    .regex(/^[a-z0-9_-]{1,40}$/)
    .optional(),
});
export type HelperOff = z.output<typeof HelperOffSchema>;

/**
 * The provider ids the server lets run a helper: `claude`, and a profile that extends it with no
 * command of its own (but for the account switcher's launcher, once it is checked) and no flag
 * that would undo the limits. The settings row and the button offer these and no other. `reason`
 * is why `claude` is not one of them, and is absent when it is, or when the config cannot be read.
 */
export const helperProvidersRpc = defineRpc({
  name: "office.helper.providers.request",
  input: z.object({}),
  output: z.object({ providers: z.array(z.string()), reason: HelperOffSchema.optional() }),
});

/**
 * Starts a prompt helper: a visible agent in the task's workspace, in the provider's read-only mode
 * and without its shell and file-writing tools, whose one message is the instructions and then
 * the draft. It answers at once with the helper in `working`; the answer comes by `helperSubscription`.
 * Give the workspace's id, or its folder where the workspace is not open yet; `provider` is the
 * workspace's provider and `language` the owner's interface language. `code` says why none started.
 */
export const helperStartRpc = defineRpc({
  name: "office.helper.start.request",
  input: z.object({
    draft: z.string().min(1).max(HELPER_DRAFT_MAX),
    workspaceId: z.string().min(1).optional(),
    folder: z.string().min(1).optional(),
    provider: z.string().min(1).max(100),
    language: z.enum(HELPER_LANGUAGES),
  }),
  output: HelperResultSchema,
});

/** Asks a helper at rest for changes: counted against the hour's limit like a start. */
export const helperFollowUpRpc = defineRpc({
  name: "office.helper.followup.request",
  input: z.object({
    helperId: z.string().min(1),
    text: z.string().min(1).max(HELPER_FOLLOW_UP_MAX),
    language: z.enum(HELPER_LANGUAGES),
  }),
  output: HelperResultSchema,
});

/** Stops a helper's turn and archives it. The helper ends `cancelled`. */
export const helperCancelRpc = defineRpc({
  name: "office.helper.cancel.request",
  input: z.object({ helperId: z.string().min(1) }),
  output: HelperResultSchema,
});

/**
 * Use and Discard: archives the helper, which ends `closed`. Use returns nothing new: the client
 * already holds the proposal. A failed archive is retried and logged; `archived` says whether the
 * first try worked.
 */
export const helperCloseRpc = defineRpc({
  name: "office.helper.close.request",
  input: z.object({ helperId: z.string().min(1), action: z.enum(["use", "discard"]) }),
  output: z.union([
    z.object({ ok: z.literal(true), archived: z.boolean() }),
    z.object({ ok: z.literal(false), code: z.enum(HELPER_CODES), problem: z.string() }),
  ]),
});

export const HelperEventSchema = z.discriminatedUnion("type", [
  /** Every helper the office still tracks: sent when the subscription opens. */
  z.object({ type: z.literal("snapshot"), helpers: z.array(HelperViewSchema) }),
  /** One helper changed: a new state, a new answer, or a request waiting. */
  z.object({ type: z.literal("helper"), helper: HelperViewSchema }),
]);
export type HelperEvent = z.output<typeof HelperEventSchema>;
export const helperSubscription = defineSubscription({
  name: "office.helper.events",
  input: z.object({}),
  event: HelperEventSchema,
});

export const notifyTestRpc = defineRpc({
  name: "office.notify.test.request",
  input: z.object({}),
  output: z.union([
    z.object({ ok: z.literal(true) }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

/**
 * Saves the webhook's signing secret on the host, in a file only the daemon's user can read; an
 * empty one removes it. The secret is never sent back: the answer is whether messages are signed.
 */
export const notifySecretRpc = defineRpc({
  name: "office.notify.secret.request",
  input: z.object({ secret: z.string().max(200) }),
  output: NotifyStateSchema,
});

/** Sends one message to the Hermes target through the host's own `hermes send`; `problem` says why not. */
export const hermesTestRpc = defineRpc({
  name: "office.hermes.test.request",
  input: z.object({}),
  output: z.union([
    z.object({ ok: z.literal(true) }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

/**
 * Saves the Telegram bot's token on the host, in a file only the daemon's user can read; an empty
 * token removes the saved one. The token is never sent back: the answer is the bridge's state.
 */
export const telegramSaveRpc = defineRpc({
  name: "office.telegram.save.request",
  input: z.object({ token: z.string().max(200) }),
  output: TelegramStateSchema,
});

/** Asks Telegram who the bot is, then sends one message to the chat; `problem` says why not. */
export const telegramTestRpc = defineRpc({
  name: "office.telegram.test.request",
  input: z.object({}),
  output: z.union([
    z.object({ ok: z.literal(true), bot: z.string() }),
    z.object({ ok: z.literal(false), problem: z.string() }),
  ]),
});

/** Runs the intake now, as its timer would, and answers its state: the settings' test of a JQL. */
export const intakeRunRpc = defineRpc({
  name: "office.intake.run.request",
  input: z.object({}),
  output: IntakeStateSchema,
});

/** Closes the named open incidents, or all of them when none are named. Their keys stay seen. */
export const incidentsDismissRpc = defineRpc({
  name: "office.incidents.dismiss.request",
  input: z.object({ ids: z.array(z.string()).optional() }),
  output: z.object({ dismissed: z.number().int().nonnegative() }),
});

/** Something the owner does in the team chat: send, react, vote, answer a reminder, recall. */
export const chatRpc = defineRpc({
  name: "office.chat.request",
  input: ChatRequestSchema,
  output: ChatResultSchema,
});

/**
 * The daemon's copy of an image sent with a message, as a data URL; null when it cannot be read.
 * `url` is what the message's row names: a file URL, or an upload's path on Paseo 0.18.2 and later.
 */
export const sentImageRpc = defineRpc({
  name: "office.session.image",
  input: z.object({ url: z.string().max(2000) }),
  output: z.object({ data: z.string().nullable() }),
});

/** An image kept in the host's uploads folder, as a send names it in `attachments`. */
const SentUploadSchema = z.object({
  type: z.literal("uploaded_file"),
  role: z.literal("image"),
  id: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
  path: z.string(),
});
export type SentUpload = z.output<typeof SentUploadSchema>;

/**
 * Keeps a reply's images as uploads on the host, so its row names them and every chat draws
 * them. `uploads` is null on a host older than Paseo 0.18.2: the images are then sent as bytes.
 */
export const sessionUploadRpc = defineRpc({
  name: "office.session.upload",
  input: z.object({ images: z.array(ChatImageSchema).min(1).max(CHAT_IMAGE_LIMIT) }),
  output: z.object({ uploads: z.array(SentUploadSchema).nullable() }),
});

export const worldLogoRpc = defineRpc({
  name: "office.world.logo",
  input: z.object({}),
  output: z.object({ url: z.string(), data: z.string().nullable() }).nullable(),
});

/**
 * The script of the page that draws the 3D office: the vendored my-office scene with three.js,
 * one self-contained file. A browser evaluates it in a frame of its own.
 */
export const worldRpc = defineRpc({
  name: "office.world.request",
  input: z.object({}),
  output: z.string(),
});

export const WorldTenureSchema = z.object({
  days: z.number(),
  choices: z.array(z.number()),
  projects: z.array(
    z.object({
      name: z.string(),
      last: z.number(),
      days: z.number(),
      turns: z.number(),
      due: z.boolean(),
      farewell: z.number(),
      back: z.number(),
      intern: z.boolean(),
      ready: z.boolean(),
      official: z.number(),
    }),
  ),
});
export const LifeEventSchema = z.object({
  type: z.literal("life"),
  born: z.record(z.string(), z.string()),
  /**
   * Uncommitted files by workspace, for the checkouts that have any: the mess on the desks of the
   * agents that work there (server/desk-mess.ts).
   */
  dirty: z.record(z.string(), z.number().int().positive()),
  /** The director's trophy shelf: the all-time totals and the milestones reached. */
  trophies: TrophiesSchema,
  /** Milestones reached just now, only in the event that tells of them: the floor holds a party. */
  fresh: z.array(z.string()).optional(),
  tenure: WorldTenureSchema,
  lift: z.object({
    left: z.number(),
    total: z.number(),
    newBuild: z.boolean(),
    sticker: z.object({ version: z.string(), at: z.number(), build: z.string() }).nullable(),
  }),
});
export type LifeEvent = z.output<typeof LifeEventSchema>;
export const lifeSubscription = defineSubscription({
  name: "office.life",
  input: z.object({}),
  event: LifeEventSchema,
});
export const homeDepartureRpc = defineRpc({
  name: "office.home.departure",
  input: z.object({ agentId: z.string().min(1), idleSince: z.string().min(1) }),
  output: z.object({ archived: z.boolean() }),
});
/**
 * Why an undo leaves a file as it is: changed since the turn, already as before it, out of the
 * work tree, in `.git`, ignored by git, a link, under a linked folder, a submodule, a write that
 * failed, not reached because git stopped part-way or an agent began a turn, or left for an undo
 * again because the undo had just removed something on its way, or a folder with other files
 * standing where a file is to come back.
 */
export const UNDO_SKIPS = [
  "changed",
  "same",
  "outside",
  "git",
  "ignored",
  "link",
  "linkedFolder",
  "submodule",
  "write",
  "stopped",
  "began",
  "retry",
  "crowded",
] as const;
export type UndoSkip = (typeof UNDO_SKIPS)[number];
/** What a turn did to one file, by git's diff of its two snapshots; a binary file has no counts. */
export const CheckpointFileSchema = z.object({
  path: z.string(),
  kind: z.enum(["added", "modified", "deleted"]),
  added: z.number().int().nonnegative().nullable(),
  removed: z.number().int().nonnegative().nullable(),
});
export type CheckpointFile = z.infer<typeof CheckpointFileSchema>;
/** A kept turn: the files it changed (200 at most, `more` the rest), and whether git still has its snapshots. */
export const CheckpointSchema = z.object({
  turnId: z.string(),
  endedAt: z.string(),
  files: z.array(CheckpointFileSchema),
  more: z.number().int().nonnegative(),
  usable: z.boolean(),
});
export type Checkpoint = z.infer<typeof CheckpointSchema>;
/**
 * A session's checkpoints: `status` answers the turns kept, newest first, and why the list was
 * emptied when a turn could not be snapshotted; `undo` puts back the turn the owner was shown
 * (refused when it is no longer the newest), says what it did and answers the turns left.
 */
export const undoRpc = defineRpc({
  name: "office.undo",
  input: z.discriminatedUnion("op", [
    z.object({ agentId: z.string().min(1), op: z.literal("status") }),
    z.object({ agentId: z.string().min(1), op: z.literal("undo"), turnId: z.string().min(1) }),
  ]),
  output: z.object({
    turns: z.array(CheckpointSchema),
    gap: z.string().nullable(),
    turnId: z.string().nullable(),
    restored: z.number().int().nonnegative(),
    skipped: z.array(z.object({ reason: z.enum(UNDO_SKIPS), count: z.number().int().positive() })),
  }),
});
export const tenureRpc = defineRpc({
  name: "office.tenure.request",
  input: z.object({ op: z.enum(["farewell", "official"]), name: z.string().min(1).max(200) }),
  output: z.object({ ok: z.boolean() }),
});

/** Optional car models for the street outside. */
export const streetRpc = defineRpc({
  name: "office.world.street",
  input: z.object({}),
  output: z.string(),
});

/**
 * One language's words for the 3D office, as JSON text `{ dict, ours? }`: the scene carries English and the
 * host sends the rest on request, so a device loads its own language only.
 */
export const worldWordsRpc = defineRpc({
  name: "office.world.words",
  input: z.object({ language: z.enum(WORDS_LANGUAGES) }),
  output: z.string(),
});

const StreetEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("release"), tag: z.string().min(1) }),
  z.object({
    type: z.literal("claude"),
    reading: z.object({ version: z.string(), at: z.number() }).nullable(),
  }),
]);
export type StreetEvent = z.output<typeof StreetEventSchema>;
export const streetSubscription = defineSubscription({
  name: "office.street.events",
  input: z.object({}),
  event: StreetEventSchema,
});
