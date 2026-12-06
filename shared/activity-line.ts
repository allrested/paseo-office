/** At most one read per agent per interval (spec: once per 5 s per agent). */
export const ACTIVITY_INTERVAL_MS = 5000;
/** Timeline items read from the tail of each running agent. */
export const ACTIVITY_TAIL_LIMIT = 10;
// Providers put free text (a command, a path) in a tool name; only identifier-like names are shown.
const TOOL_NAME = /^[A-Za-z0-9_.:-]{1,60}$/;

/** The fields read from a timeline item; every AgentTimelineItem satisfies it. */
export interface ActivityItem {
  type: string;
  name?: unknown;
  status?: unknown;
  callId?: unknown;
  /** A tool call's detail as the host normalises it: `{ type: "shell", command }` and the like. */
  detail?: unknown;
  /** A todo item's steps: `{ text, completed, status? }` each, as the provider wrote them. */
  items?: unknown;
}

/**
 * One line for the newest item it recognises. Never quotes prompt or tool text. The office's
 * server reads it for its own host's agents, the app for the floor of another host.
 */
export function describeActivity(items: readonly ActivityItem[]): string | null {
  // (newest first by index: the phone's engine has no toReversed)
  for (let at = items.length - 1; at >= 0; at -= 1) {
    const item = items[at]!;
    if (item.type === "tool_call") {
      const verb = item.status === "running" ? "Running" : "Ran";
      const tool =
        typeof item.name === "string" && TOOL_NAME.test(item.name) ? item.name : "a tool";
      return `${verb} ${tool}`;
    }
    if (item.type === "assistant_message") return "Writing a reply";
    if (item.type === "reasoning") return "Thinking";
    if (item.type === "user_message") return "Reading the prompt";
  }
  return null;
}
