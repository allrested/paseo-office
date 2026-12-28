/**
 * @vitest-environment jsdom
 */
// Help me write this, mounted: the host is a stand-in whose answers and events the test chooses,
// so what the card does with each state, and what it never does, is read from the page.
import { act, useCallback, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { HelperEvent, HelperView } from "../shared/contracts.js";
import { HelpMeWrite, type HelpMeWriteProps } from "./help-me-write.js";
import { resetClaims } from "./helper-claims.js";
import { useOfficeStyles } from "./styles.js";

const START = 1_000_000;
let calls: { name: string; input: Record<string, unknown> }[];
let answers: Record<string, (input: Record<string, unknown>) => unknown>;
let emit: (event: HelperEvent) => void;
let settings: { helperProvider: string; streamerMode: boolean };
const copied: string[] = [];

vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: (rpc: { name: string }) => async (input: Record<string, unknown>) => {
    calls.push({ name: rpc.name, input });
    return answers[rpc.name]?.(input);
  },
  useSubscription: (_contract: unknown, _input: unknown, onEvent: (event: HelperEvent) => void) => {
    emit = onEvent;
    return { status: "open" };
  },
  useSettings: () => ({ status: "ready", values: settings }),
}));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { TextInput } = await import("react-native");
  return {
    TextInput,
    Icon: () => null,
    copyText: async (text: string) => void copied.push(text),
    useToast: () => ({ show: () => undefined, error: () => undefined }),
  };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

function view(patch: Partial<HelperView> = {}): HelperView {
  return {
    helperId: "h1",
    state: "working",
    provider: "claude/haiku",
    turn: 1,
    startedAt: START,
    now: START,
    proposal: null,
    cut: false,
    notes: null,
    text: null,
    sources: [],
    pending: null,
    attachments: [],
    blocked: [],
    leading: null,
    truncated: false,
    note: null,
    problem: null,
    ...patch,
  };
}
const proposal = (patch: Partial<HelperView> = {}) =>
  view({
    state: "proposal",
    proposal: "Goal: fix BWLT-3525.\nVerify: run the tests.",
    notes: "Read the ticket. Which branch?",
    sources: [{ kind: "mcp", label: "jira: BWLT-3525" }],
    ...patch,
  });

let container: HTMLElement;
let root: Root;
let composer = "";
let setComposer: (next: string) => void;
let focused = 0;
let opened: string[];

function Harness(props: Partial<HelpMeWriteProps> & { initial?: string }) {
  const styles = useOfficeStyles(THEME, true, false);
  const [text, setText] = useState(props.initial ?? "do BWLT-3525");
  composer = text;
  setComposer = setText;
  const focusComposer = useCallback(() => void (focused += 1), []);
  const open = useRef((id: string) => void opened.push(id));
  return (
    <HelpMeWrite
      composerKey="test"
      text={text}
      setText={setText}
      workspaceId="w1"
      provider="claude"
      focusComposer={focusComposer}
      onOpenSession={open.current}
      styles={styles}
      {...props}
    />
  );
}
let drawn = 0;
// A new key each time: a drawn composer starts again from its own `initial` text.
const draw = (props: Partial<HelpMeWriteProps> & { initial?: string } = {}) =>
  act(async () => root.render(<Harness key={(drawn += 1)} {...props} />));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: START });
  calls = [];
  copied.length = 0;
  opened = [];
  focused = 0;
  settings = { helperProvider: "", streamerMode: false };
  answers = {
    "office.helper.providers.request": () => ({ providers: ["claude", "claude-work"] }),
    "office.helper.start.request": () => ({ ok: true, helper: view() }),
    "office.helper.followup.request": () => ({ ok: true, helper: view({ turn: 2, now: START }) }),
    "office.helper.cancel.request": () => ({
      ok: true,
      helper: view({ state: "cancelled", problem: "The prompt helper was stopped." }),
    }),
    "office.helper.close.request": () => ({ ok: true, archived: true }),
  };
  resetClaims();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const maybe = (label: string) => container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
function labelled(label: string): HTMLElement {
  const found = maybe(label);
  if (!found) throw new Error(`Nothing is labelled "${label}"`);
  return found;
}
const press = (label: string) => act(async () => labelled(label).click());
const text = () => container.textContent ?? "";
async function type(label: string, value: string) {
  const field = labelled(label) as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
      field,
      value,
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const field = (label: string) => labelled(label) as HTMLTextAreaElement;
const send = (event: HelperEvent) => act(async () => emit(event));
const at = (helper: HelperView) => send({ type: "helper", helper });
const callsTo = (name: string) => calls.filter((call) => call.name === name);

async function started() {
  await draw();
  await press("Help me write this");
}

test("before any draft the button is there, off, and says why", async () => {
  await draw({ initial: "  " });
  const button = labelled("Help me write this");
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(text()).toContain("Type a draft first.");
  await press("Help me write this");
  expect(callsTo("office.helper.start.request")).toHaveLength(0);
  await act(async () => setComposer("do BWLT-3525"));
  expect(labelled("Help me write this").getAttribute("aria-disabled")).not.toBe("true");
  expect(text()).not.toContain("Type a draft first.");
});

test("it is not offered on a provider that cannot run it", async () => {
  await draw({ provider: "codex" });
  expect(maybe("Help me write this")).toBeNull();
  await draw({ provider: "codex", initial: "" });
  expect(maybe("Help me write this")).toBeNull();
  expect(text()).not.toContain("Type a draft first.");
  await draw({ provider: "claude" });
  expect(maybe("Help me write this")).not.toBeNull();
  await draw({ provider: "claude-work", workspaceId: null });
  expect(maybe("Help me write this")).toBeNull();
});

test("it is not offered for a profile the server does not list, though its id looks like Claude's", async () => {
  await draw({ provider: "claude-wrapped" });
  expect(maybe("Help me write this")).toBeNull();
  await draw({ provider: "claude-work" });
  expect(maybe("Help me write this")).not.toBeNull();
});

test("it is not offered while the server's list is unknown, or when it cannot be read", async () => {
  answers["office.helper.providers.request"] = () => {
    throw new Error("no");
  };
  await draw({ provider: "claude" });
  expect(maybe("Help me write this")).toBeNull();
});

test("a stored provider the server refuses falls back to the task's provider, as the server does", async () => {
  settings = { helperProvider: "claude-wrapped", streamerMode: false };
  await draw({ provider: "claude" });
  expect(maybe("Help me write this")).not.toBeNull();
});

test("the provider the settings name decides, not the workspace's", async () => {
  settings = { helperProvider: "claude", streamerMode: false };
  await draw({ provider: "codex" });
  expect(maybe("Help me write this")).not.toBeNull();
  // A stored provider that cannot run it falls back to the task's, which can.
  settings = { helperProvider: "codex", streamerMode: false };
  await draw({ provider: "claude" });
  expect(maybe("Help me write this")).not.toBeNull();
  // Neither can: nothing is offered.
  await draw({ provider: "codex" });
  expect(maybe("Help me write this")).toBeNull();
});

test("start sends the draft and the workspace, shows the running state with time, and then the proposal", async () => {
  await started();
  expect(callsTo("office.helper.start.request")[0]?.input).toEqual({
    draft: "do BWLT-3525",
    workspaceId: "w1",
    provider: "claude",
    language: "en",
  });
  expect(maybe("Help me write this")).toBeNull();
  expect(text()).toContain("Writing the prompt...");
  expect(text()).toContain("0:00");
  expect(maybe("Cancel")).not.toBeNull();
  await act(async () => vi.advanceTimersByTime(7_000));
  expect(text()).toContain("0:07");

  await at(view({ sources: [{ kind: "file", label: "src/a.ts" }] }));
  expect(text()).toContain("src/a.ts");

  await at(proposal({ now: START + 9_000 }));
  expect(text()).not.toContain("Writing the prompt...");
  expect(field("Proposal").value).toContain("Goal: fix BWLT-3525.");
  expect(field("Your draft").value).toBe("do BWLT-3525");
  expect(text()).toContain("jira: BWLT-3525");
  expect(text()).toContain("Which branch?");
  expect(text()).toContain("claude/haiku");
  expect(container.querySelector("[aria-live=polite]")?.textContent).toBe("The prompt is ready.");
  // Focus moved into the card, onto the element that names it.
  expect(document.activeElement?.textContent).toBe("Prompt helper");
  expect(maybe("Use")).not.toBeNull();
  // Nothing has gone into the composer.
  expect(composer).toBe("do BWLT-3525");
});

test("a start the office refuses shows its fixed text and starts no card", async () => {
  answers["office.helper.start.request"] = () => ({
    ok: false,
    code: "tooMany",
    problem: "The hourly limit of prompt helper requests is used up. Try again later.",
  });
  await started();
  expect(text()).toContain("Unable to help me write this: The hourly limit");
  expect(maybe("Help me write this")).not.toBeNull();
});

test("a draft over the limit is not sent", async () => {
  await draw({ initial: "x".repeat(4001) });
  await press("Help me write this");
  expect(callsTo("office.helper.start.request")).toHaveLength(0);
  expect(text()).toContain("longer than 4,000 characters");
});

test("Use puts the edited proposal over an unchanged draft, archives the helper, and returns focus", async () => {
  await started();
  await at(proposal());
  await type("Proposal", "Goal: fix it.");
  await press("Use");
  expect(composer).toBe("Goal: fix it.");
  expect(callsTo("office.helper.close.request")[0]?.input).toEqual({
    helperId: "h1",
    action: "use",
  });
  expect(maybe("Prompt helper")).toBeNull();
  expect(focused).toBe(1);
});

test("a draft that changed is not replaced: the proposal is kept to copy, and the helper archived", async () => {
  await started();
  await at(proposal());
  await act(async () => setComposer("do BWLT-3525 and more"));
  expect(text()).toContain("Use will not replace it");
  await press("Use");
  expect(composer).toBe("do BWLT-3525 and more");
  expect(callsTo("office.helper.close.request")).toHaveLength(1);
  expect(text()).toContain("not put into the composer");
  expect(field("Proposal").value).toContain("Goal: fix BWLT-3525.");
  await press("Copy");
  expect(copied).toEqual(["Goal: fix BWLT-3525.\nVerify: run the tests."]);
});

test("the proposal for a changed draft is kept to copy even when the office's closed arrives before the call returns", async () => {
  await started();
  await at(proposal());
  await act(async () => setComposer("do BWLT-3525 and more"));
  answers["office.helper.close.request"] = () => {
    emit({ type: "helper", helper: proposal({ state: "closed" }) });
    return { ok: true, archived: true };
  };
  await press("Use");
  expect(text()).toContain("not put into the composer");
  expect(field("Proposal").value).toContain("Goal: fix BWLT-3525.");
});

test("the card follows the form only to its own workspace: elsewhere it offers Copy and Discard, not Use", async () => {
  await started();
  await at(proposal());
  await draw({ workspaceId: "w2" });
  expect(text()).toContain("started for another workspace");
  expect(maybe("Use")).toBeNull();
  await press("Copy");
  expect(copied).toEqual(["Goal: fix BWLT-3525.\nVerify: run the tests."]);
  await press("Discard");
  expect(callsTo("office.helper.close.request")[0]?.input).toEqual({
    helperId: "h1",
    action: "discard",
  });
  expect(text()).not.toContain("another workspace");
  // Back in the first workspace nothing is left of it.
  await draw({ workspaceId: "w1" });
  expect(maybe("Use")).toBeNull();
});

test("the card is whole again when the form returns to its workspace", async () => {
  await started();
  await at(proposal());
  await draw({ workspaceId: "w2" });
  await draw({ workspaceId: "w1" });
  expect(maybe("Use")).not.toBeNull();
});

test("Ask for changes sends a follow-up, keeps the old proposal in sight, and takes the new one", async () => {
  await started();
  await at(proposal());
  await press("Ask for changes");
  expect(callsTo("office.helper.followup.request")).toHaveLength(0);
  expect(text()).toContain("Write what to change first.");
  await type("What should change?", "shorter please");
  expect(text()).not.toContain("Write what to change first.");
  await press("Ask for changes");
  expect(callsTo("office.helper.followup.request")[0]?.input).toEqual({
    helperId: "h1",
    text: "shorter please",
    language: "en",
  });
  expect(text()).toContain("Writing the prompt...");
  expect(field("Proposal").value).toContain("Goal: fix BWLT-3525.");
  expect(field("Proposal").disabled || field("Proposal").readOnly).toBe(true);
  expect(maybe("Use")).toBeNull();

  await at(proposal({ turn: 2, proposal: "Goal: short." }));
  expect(field("Proposal").value).toBe("Goal: short.");
  expect(maybe("Use")).not.toBeNull();
});

test("Discard archives the helper, drops the card and returns focus", async () => {
  await started();
  await at(proposal());
  await press("Discard");
  expect(callsTo("office.helper.close.request")[0]?.input).toEqual({
    helperId: "h1",
    action: "discard",
  });
  expect(maybe("Prompt helper")).toBeNull();
  expect(focused).toBe(1);
  expect(composer).toBe("do BWLT-3525");
});

test("an event for a helper that was discarded draws nothing", async () => {
  await started();
  await at(proposal());
  await press("Discard");
  await at(proposal({ proposal: "late" }));
  expect(maybe("Prompt helper")).toBeNull();
  expect(text()).not.toContain("late");
  // A snapshot that holds it, too.
  await send({ type: "snapshot", helpers: [proposal()] });
  expect(maybe("Prompt helper")).toBeNull();
});

test("Cancel stops the helper and the card says it was stopped", async () => {
  await started();
  await press("Cancel");
  expect(callsTo("office.helper.cancel.request")).toHaveLength(1);
  expect(text()).toContain("The prompt helper was stopped.");
  expect(maybe("Dismiss")).not.toBeNull();
});

test("a refused helper shows its fixed text and no Use", async () => {
  await started();
  await at(
    view({
      state: "refused",
      problem: "The prompt helper used a tool it should not have, so it was stopped and closed.",
    }),
  );
  expect(text()).toContain("used a tool it should not have");
  expect(maybe("Use")).toBeNull();
  await press("Dismiss");
  expect(maybe("Prompt helper")).toBeNull();
});

test("a helper without a prompt shows its answer and offers changes or Discard", async () => {
  await started();
  await at(view({ state: "no_proposal", text: "Which ticket do you mean?" }));
  expect(text()).toContain("The helper did not write a prompt.");
  expect(text()).toContain("Which ticket do you mean?");
  expect(maybe("Use")).toBeNull();
  expect(maybe("Ask for changes")).not.toBeNull();
  expect(maybe("Discard")).not.toBeNull();
});

test("a request waiting is said, and the card does not answer it", async () => {
  await started();
  await at(view({ state: "needs_approval", pending: { tool: "Read", label: "~/.ssh/id_rsa" } }));
  expect(text()).toContain("waiting for your approval");
  expect(text()).toContain("Read: ~/.ssh/id_rsa");
  expect(maybe("Allow")).toBeNull();
  expect(maybe("Approve")).toBeNull();
  expect(maybe("Cancel")).not.toBeNull();
});

test("the file mentions the helper wrote are listed above Use, from the server's list", async () => {
  await started();
  await at(
    proposal({
      proposal: "Read (at)src/secret.ts first.",
      attachments: ["@src/secret.ts", "@~/.ssh/id_rsa"],
    }),
  );
  expect(text()).toContain("they were neutralised");
  expect(text()).toContain("@src/secret.ts, @~/.ssh/id_rsa");
  await at(proposal());
  expect(text()).not.toContain("they were neutralised");
});

test("a proposal that begins with a slash blocks Use until the one-press fix puts a line above it", async () => {
  await started();
  await at(proposal({ proposal: "/clear\nGoal: x", leading: "/" }));
  expect(text()).toContain("starts with /");
  expect(labelled("Use").getAttribute("aria-disabled")).toBe("true");
  await press("Add a line above it");
  expect(field("Proposal").value).toBe("Task:\n/clear\nGoal: x");
  expect(text()).not.toContain("starts with /");
  expect(labelled("Use").getAttribute("aria-disabled")).not.toBe("true");
  // Typing a slash in front blocks it again.
  await type("Proposal", "/x");
  expect(labelled("Use").getAttribute("aria-disabled")).toBe("true");
});

test("a heading or a bang at the start is not warned about", async () => {
  await started();
  await at(proposal({ proposal: "# Goal\n!x", leading: null }));
  expect(text()).not.toContain("starts with /");
});

test("a mention the owner's own edit adds is warned about, and one from the draft is not", async () => {
  await started();
  await at(proposal());
  await type("Proposal", "Goal: read @secrets/prod.env first");
  expect(text()).toContain("This will attach a file");
  expect(text()).toContain("@secrets/prod.env");
  expect(labelled("Use").getAttribute("aria-disabled")).not.toBe("true");
  await type("Proposal", "Goal: nothing to attach");
  expect(text()).not.toContain("This will attach a file");
});

test("a block that was not closed is said to be possibly incomplete", async () => {
  await started();
  await at(proposal({ truncated: true }));
  expect(text()).toContain("may be incomplete");
});

test("Streamer mode hides what the helper waits on, and the mentions it wrote, in the card too", async () => {
  settings = { helperProvider: "", streamerMode: true };
  await started();
  await at(
    view({
      state: "needs_approval",
      pending: { tool: "Read", label: "…/.ssh/id_rsa", query: true },
    }),
  );
  expect(text()).toContain("Read");
  expect(text()).not.toContain(".ssh/id_rsa");
  expect(text()).not.toContain("with a query");
  await at(proposal({ attachments: ["@src/secret.ts"] }));
  expect(text()).not.toContain("@src/secret.ts");
  expect(text()).toContain("file mentions");
  expect(text()).not.toContain("secret.ts");
});

test("a protected file the CLI refused is named on the card, and under Streamer mode only the note shows", async () => {
  await started();
  await at(view({ blocked: ["…/.ssh/id_rsa"] }));
  expect(text()).toContain("The helper tried to read a protected file");
  expect(text()).toContain(".ssh/id_rsa");
  settings = { helperProvider: "", streamerMode: true };
  await at(view({ blocked: ["…"] }));
  expect(text()).toContain("The helper tried to read a protected file");
  expect(text()).not.toContain(".ssh/id_rsa");
});

test("what is waited on shows its path and the query mark when names are shown", async () => {
  await started();
  await at(
    view({
      state: "needs_approval",
      pending: { tool: "WebFetch", label: "a.dev/x", query: true },
    }),
  );
  expect(text()).toContain("WebFetch: a.dev/x");
  expect(text()).toContain("sent with a query");
});

test("a fetched page with a query is marked, and the mark goes with the names under Streamer mode", async () => {
  await started();
  await at(proposal({ sources: [{ kind: "web", label: "a.dev/x", query: true }] }));
  expect(text()).toContain("a.dev/x");
  expect(text()).toContain("sent with a query");
});

test("a note says the stored provider could not run the helper", async () => {
  await started();
  await at(
    view({
      note: "The provider chosen for the prompt helper cannot run it, so the task's own was used.",
    }),
  );
  expect(text()).toContain("so the task's own was used");
});

test("nothing read is not said while the helper is still working", async () => {
  await started();
  expect(text()).toContain("Writing the prompt...");
  expect(text()).not.toContain("Nothing was read");
  expect(maybe("Sources")).toBeNull();

  // Also while a follow-up is out, with the old proposal in sight and nothing read.
  await at(proposal({ sources: [] }));
  expect(text()).toContain("Nothing was read");
  await at(view({ turn: 2 }));
  expect(text()).not.toContain("Nothing was read");

  await at(view({ state: "no_proposal", turn: 2, text: "Which branch?" }));
  expect(text()).toContain("Nothing was read");
});

test("a proposal with nothing read says so", async () => {
  await started();
  await at(proposal({ sources: [] }));
  expect(text()).toContain("Nothing was read");
});

test("Streamer mode shows the kinds of what was read and not their names", async () => {
  settings = { helperProvider: "", streamerMode: true };
  await started();
  await at(
    proposal({
      sources: [
        { kind: "file", label: "src/secret.ts" },
        { kind: "file", label: "src/other.ts" },
        { kind: "mcp", label: "jira: BWLT-3525" },
      ],
    }),
  );
  expect(text()).not.toContain("src/secret.ts");
  expect(text()).not.toContain("BWLT-3525 ");
  expect(container.textContent).not.toContain("jira: BWLT-3525");
  expect(text()).toContain("Tool server");
  expect(text()).toContain("File");
  expect(text()).toContain("Streamer mode is on");
  // The notes may name what was read, so they are hidden as well.
  expect(text()).not.toContain("Which branch?");
});

test("the card survives the composer closing and reopening", async () => {
  await started();
  await at(proposal());
  await act(async () => root.render(null));
  expect(maybe("Prompt helper")).toBeNull();
  await draw();
  expect(maybe("Prompt helper")).not.toBeNull();
  expect(field("Proposal").value).toContain("Goal: fix BWLT-3525.");
});

test("Open the helper's session closes the card first, and it can be shown again", async () => {
  await started();
  await at(proposal());
  await press("Open the helper's session");
  expect(opened).toEqual(["h1"]);
  expect(maybe("Prompt helper")).toBeNull();
  await press("Show the prompt helper's card");
  expect(maybe("Prompt helper")).not.toBeNull();
});

test("a helper the office no longer knows is said so when a snapshot lacks it", async () => {
  await started();
  await send({ type: "snapshot", helpers: [] });
  expect(text()).toContain("That prompt helper is not known.");
});

test("a helper closed elsewhere takes its card away", async () => {
  await started();
  await at(view({ state: "closed" }));
  expect(maybe("Prompt helper")).toBeNull();
});
