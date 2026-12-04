/**
 * @vitest-environment jsdom
 */
// A request's answers, mounted: the risk's second press, "Always allow" and the answer keys.
import { act, useMemo } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { OfficePermission } from "../shared/contracts.js";
import { READY_MS } from "./answer-keys.js";
import { ARMED_MS, AnswerKeysContext, PermissionActions } from "./permission-actions.js";
import { useOfficeStyles } from "./styles.js";
import type { AgentActions } from "./use-agent-actions.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const REQUEST: OfficePermission = { id: "r1", kind: "tool", title: "Bash", detail: "npm test" };

let respond: ReturnType<typeof vi.fn<AgentActions["respond"]>>;
let always: ReturnType<typeof vi.fn<NonNullable<AgentActions["always"]>>>;
let answer: ReturnType<typeof vi.fn<NonNullable<AgentActions["answer"]>>>;
let openSession: ReturnType<typeof vi.fn<() => void>>;

function Harness({
  permission,
  keys = false,
  canAlways = true,
  pending,
  row = false,
}: {
  permission: OfficePermission;
  keys?: boolean;
  canAlways?: boolean;
  /** The provider's own request, as a host that can read requests gives it. */
  pending?: AgentActions["pending"];
  /** In a list's row, which has a way to the session beside the request. */
  row?: boolean;
}) {
  const styles = useOfficeStyles(THEME, false, false);
  const actions = useMemo<AgentActions>(
    () => ({
      send: async () => undefined,
      respond,
      cancel: null,
      ...(canAlways ? { always } : {}),
      ...(pending ? { pending, answer } : {}),
    }),
    [canAlways, pending],
  );
  return (
    <AnswerKeysContext.Provider value={keys}>
      <PermissionActions
        agentId="a1"
        permission={permission}
        actions={actions}
        styles={styles}
        {...(row ? { onOpenSession: openSession } : {})}
      />
    </AnswerKeysContext.Provider>
  );
}

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  respond = vi.fn<AgentActions["respond"]>(async () => undefined);
  always = vi.fn<NonNullable<AgentActions["always"]>>(async () => undefined);
  answer = vi.fn<NonNullable<AgentActions["answer"]>>(async () => undefined);
  openSession = vi.fn<() => void>();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const mount = (props: Parameters<typeof Harness>[0]) =>
  act(() => root.render(<Harness {...props} />));

/** The buttons' words, as they read: a button also holds its other state's words, unseen, for its width. */
function buttons(): string[] {
  return [...container.querySelectorAll<HTMLElement>('[role="button"]')].map(
    (one) => one.firstElementChild?.nextElementSibling?.textContent ?? one.textContent ?? "",
  );
}

function button(words: string): HTMLElement {
  const found = [...container.querySelectorAll<HTMLElement>('[role="button"]')].find((one) =>
    (one.textContent ?? "").startsWith(words),
  );
  if (found === undefined) throw new Error(`No button "${words}" among: ${buttons().join(" | ")}`);
  return found;
}

const press = (words: string) =>
  act(async () => {
    button(words).click();
    await vi.advanceTimersByTimeAsync(0);
  });

test("an everyday request has Approve and Deny, and no more", async () => {
  mount({ permission: REQUEST });
  expect(container.textContent).not.toContain("Possibly dangerous");
  expect(container.textContent).not.toContain("Always allow");

  await press("Approve");
  expect(respond).toHaveBeenCalledWith("a1", "r1", true);
});

test("a risky command says why in words, and Approve takes two presses", async () => {
  mount({ permission: { ...REQUEST, detail: "sudo reboot", risk: "sudo" } });
  expect(container.textContent).toContain(
    "Possibly dangerous: runs as administrator. Approve takes two presses.",
  );

  await press("Approve");
  expect(respond).not.toHaveBeenCalled();
  await press("Press again to approve");
  expect(respond).toHaveBeenCalledTimes(1);
  expect(respond).toHaveBeenCalledWith("a1", "r1", true);
});

test("the first press is forgotten after a few seconds, and by Deny", async () => {
  mount({ permission: { ...REQUEST, risk: "rmRf" } });
  await press("Approve");
  expect(() => button("Press again to approve")).not.toThrow();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ARMED_MS);
  });
  expect(() => button("Press again to approve")).toThrow();
  expect(respond).not.toHaveBeenCalled();

  await press("Approve");
  await press("Deny");
  expect(respond).toHaveBeenCalledTimes(1);
  expect(respond).toHaveBeenCalledWith("a1", "r1", false);
});

test("a risky command is never offered Always allow, whatever the request carries", () => {
  mount({
    permission: {
      ...REQUEST,
      risk: "sudo",
      always: { rule: "Bash(sudo:*)", where: "in this session" },
    },
  });
  expect(container.textContent).not.toContain("Always allow");
});

test("Always allow says what it saves and answers with the provider's own rule", async () => {
  mount({
    permission: { ...REQUEST, always: { rule: "Bash(npm test:*)", where: "for this project" } },
  });
  expect(container.textContent).toContain("Always allow saves: Bash(npm test:*) for this project");

  await press("Always allow");
  expect(always).toHaveBeenCalledWith("a1", "r1");
  expect(respond).not.toHaveBeenCalled();
});

test("a provider's own choice that lasts says the provider decides what it covers", async () => {
  mount({ permission: { ...REQUEST, always: {} } });
  expect(container.textContent).toContain("The provider decides what Always allow covers.");
  expect(container.textContent).not.toContain("Always allow saves");

  await press("Always allow");
  expect(always).toHaveBeenCalledWith("a1", "r1");
});

test("an Always allow that the request no longer offers says so under the buttons", async () => {
  always.mockRejectedValueOnce(new Error("the request no longer offers it"));
  mount({ permission: { ...REQUEST, always: { rule: "Bash(npm test:*)" } } });
  await press("Always allow");
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Unable to always allow: the request no longer offers it",
  );
});

test("a host that cannot read requests offers no Always allow", () => {
  mount({ permission: { ...REQUEST, always: { rule: "Bash(npm test:*)" } }, canAlways: false });
  expect(container.textContent).not.toContain("Always allow");
});

test("a plan is answered in the session: no keys, no Approve", () => {
  mount({ permission: { id: "p1", kind: "plan", title: "Plan" }, keys: true });
  expect(container.textContent).toContain("Answer in the session");
  expect(container.textContent).not.toContain("(Y)");
});

const PLAN: OfficePermission = {
  id: "p1",
  kind: "plan",
  title: "Plan",
  detail: "Review the proposed plan before implementation starts.",
};
/** The request as Paseo holds it: the plan's text and the provider's own two answers. */
const PLAN_REQUEST = {
  id: "p1",
  kind: "plan",
  input: {
    plan: "# Fix the cart\n- Read the reducer\n- Add the guard\n- Run the tests\n- Open a PR\n- Tell the team\n- Close the ticket",
  },
  actions: [
    { id: "implement", label: "Implement", behavior: "allow" },
    { id: "dismiss", label: "Dismiss", behavior: "deny" },
  ],
};
const read = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));

test("a plan in a row shows its first lines with the request's own answers, and a press answers it", async () => {
  mount({ permission: PLAN, row: true, pending: async () => PLAN_REQUEST });
  // While the plan is read the row has only the way to the session.
  expect(buttons()).toEqual(["Open session"]);
  await read();
  const text = container.textContent ?? "";
  for (const line of [
    "Fix the cart",
    "Read the reducer",
    "Add the guard",
    "Run the tests",
    "Open a PR",
  ]) {
    expect(text).toContain(line);
  }
  expect(text).not.toContain("Tell the team");
  expect(text).toContain("2 more lines in the session");
  // The plan's own lines stand where the request's general line stood.
  expect(text).not.toContain("Review the proposed plan");
  expect(buttons()).toEqual(["Implement", "Dismiss", "Open session"]);
  await press("Implement");
  expect(answer.mock.calls).toEqual([
    ["a1", "p1", { behavior: "allow", selectedActionId: "implement" }],
  ]);
  expect(respond).not.toHaveBeenCalled();
});

test("Dismiss in a row refuses the plan without words, and the session is still a press away", async () => {
  mount({ permission: PLAN, row: true, pending: async () => PLAN_REQUEST });
  await read();
  await press("Dismiss");
  expect(answer.mock.calls).toEqual([
    ["a1", "p1", { behavior: "deny", selectedActionId: "dismiss" }],
  ]);
  await press("Open session");
  expect(openSession).toHaveBeenCalledTimes(1);
});

test("a short plan says nothing of more lines", async () => {
  const short = { ...PLAN_REQUEST, input: { plan: "Rename the flag" } };
  mount({ permission: PLAN, row: true, pending: async () => short });
  await read();
  expect(container.textContent).toContain("Rename the flag");
  expect(container.textContent).not.toContain("in the session");
});

test("a plan that cannot be read keeps its line and the way to the session", async () => {
  mount({ permission: PLAN, row: true, pending: async () => null });
  await read();
  expect(container.textContent).toContain("Review the proposed plan");
  expect(buttons()).toEqual(["Open session"]);
});

test("in an agent's card a plan has its answers too, and no second way to the session", async () => {
  mount({ permission: PLAN, pending: async () => PLAN_REQUEST });
  await read();
  expect(buttons()).toEqual(["Implement", "Dismiss"]);
  expect(container.textContent).not.toContain("Answer in the session");
});

test("a question is not read for a row: its form is the session's", async () => {
  const pending = vi.fn<NonNullable<AgentActions["pending"]>>(async () => null);
  mount({ permission: { id: "q1", kind: "question", title: "Question" }, row: true, pending });
  await read();
  expect(pending).not.toHaveBeenCalled();
  expect(buttons()).toEqual(["Open session"]);
});

/** jsdom lays nothing out: every element then counts as on screen. */
const onScreen = () =>
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);

const key = (value: string) =>
  act(async () => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true }));
    await vi.advanceTimersByTimeAsync(0);
  });

/** Long enough on screen for the keys to answer it (client/answer-keys.ts). */
const shown = () => act(async () => void (await vi.advanceTimersByTimeAsync(READY_MS)));

test("with the answer keys on, the request shows the letters and Y, A and N press its buttons", async () => {
  onScreen();
  mount({ permission: { ...REQUEST, always: { rule: "Bash(npm test:*)" } }, keys: true });
  expect(() => button("Approve (Y)")).not.toThrow();
  expect(() => button("Always allow (A)")).not.toThrow();
  expect(() => button("Deny (N)")).not.toThrow();

  await shown();
  await key("a");
  expect(always).toHaveBeenCalledWith("a1", "r1");
});

test("Y on a risky command arms it, and a second Y approves", async () => {
  onScreen();
  mount({ permission: { ...REQUEST, risk: "sudo" }, keys: true });
  await shown();
  await key("y");
  expect(respond).not.toHaveBeenCalled();
  expect(() => button("Press again to approve (Y)")).not.toThrow();
  await key("y");
  expect(respond).toHaveBeenCalledWith("a1", "r1", true);
});

test("with the answer keys off, no letter shows and a key answers nothing", async () => {
  onScreen();
  mount({ permission: REQUEST });
  expect(container.textContent).not.toContain("(Y)");
  await shown();
  await key("y");
  expect(respond).not.toHaveBeenCalled();
});
