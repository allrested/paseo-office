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

function Harness({
  permission,
  keys = false,
  canAlways = true,
}: {
  permission: OfficePermission;
  keys?: boolean;
  canAlways?: boolean;
}) {
  const styles = useOfficeStyles(THEME, false, false);
  const actions = useMemo<AgentActions>(
    () => ({
      send: async () => undefined,
      respond,
      cancel: null,
      ...(canAlways ? { always } : {}),
    }),
    [canAlways],
  );
  return (
    <AnswerKeysContext.Provider value={keys}>
      <PermissionActions agentId="a1" permission={permission} actions={actions} styles={styles} />
    </AnswerKeysContext.Provider>
  );
}

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  respond = vi.fn<AgentActions["respond"]>(async () => undefined);
  always = vi.fn<NonNullable<AgentActions["always"]>>(async () => undefined);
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
