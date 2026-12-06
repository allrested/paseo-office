/**
 * @vitest-environment jsdom
 */
// The Notifications settings, mounted: the webhook's signing secret is typed, sent once and never
// shown again; the Hermes target saves as a host setting; each channel has its own test. The
// host's settings and the RPCs are stand-ins.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { NotifyState } from "../shared/contracts.js";
import { officeHostSettings } from "../shared/settings.js";
import type { HostValues } from "./host-switches.js";
import { NotifyFields, type NotifySetting } from "./notify-settings.js";
import { useOfficeStyles } from "./styles.js";
import { translate } from "./ui-language.js";

let sent: { name: string; input: unknown }[];
let answers: Record<string, unknown>;
let refusal: Error | null;
let saved: Partial<HostValues>[];

vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: (contract: { name: string }) => async (input: unknown) => {
    sent.push({ name: contract.name, input });
    if (refusal) throw refusal;
    return answers[contract.name];
  },
}));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { TextInput } = await import("react-native");
  return { TextInput, Icon: () => null };
});

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const VALUES: HostValues = officeHostSettings.schema.parse({});
const WITH_WEBHOOK: HostValues = { ...VALUES, notifyUrl: "https://hooks.test/in/KEY" };
const WITH_HERMES: HostValues = { ...VALUES, hermesTarget: "telegram" };
const SECRET_SAVE = "office.notify.secret.request";
const WEBHOOK_TEST = "office.notify.test.request";
const HERMES_TEST = "office.hermes.test.request";
const SECRET = "s3cret-of-the-route";
const SIGNED: NotifyState = { signed: true };
const UNSIGNED: NotifyState = { signed: false };

async function change(_setting: NotifySetting, patch: Partial<HostValues>): Promise<boolean> {
  saved.push(patch);
  return true;
}
const noProblem = () => null;

function Harness({ notify, values }: { notify: NotifyState | undefined; values: HostValues }) {
  const styles = useOfficeStyles(THEME, false, false);
  return (
    <NotifyFields
      values={values}
      notify={notify}
      change={change}
      saveProblem={noProblem}
      styles={styles}
    />
  );
}

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  sent = [];
  saved = [];
  refusal = null;
  answers = {
    [SECRET_SAVE]: SIGNED,
    [WEBHOOK_TEST]: { ok: true },
    [HERMES_TEST]: { ok: true },
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

/** `notify` null is a host that has not said yet whether it holds a secret. */
const mount = (values: HostValues = WITH_WEBHOOK, notify: NotifyState | null = UNSIGNED) =>
  act(async () => root.render(<Harness notify={notify ?? undefined} values={values} />));

const button = (name: string) =>
  container.querySelector<HTMLElement>(`[role="button"][aria-label="${name}"]`);
const secretField = () =>
  container.querySelector<HTMLInputElement>('input[aria-label="Signing secret"]');
const targetField = () =>
  container.querySelector<HTMLInputElement>('input[aria-label="Hermes target"]');
const alerts = () =>
  [...container.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent);
const signedLine = () => container.querySelector('[data-testid="notify-signed"]')?.textContent;

async function type(field: HTMLInputElement | null, text: string) {
  if (!field) throw new Error("No field");
  await act(async () => {
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function typeAndLeave(field: HTMLInputElement | null, text: string) {
  await type(field, text);
  await act(async () => field?.blur());
}

test("the signing secret is offered only once there is a webhook address to sign for", async () => {
  await mount(VALUES);
  expect(secretField()).toBeNull();
  expect(signedLine()).toBeUndefined();
  await mount(WITH_WEBHOOK);
  expect(secretField()?.getAttribute("type")).toBe("password");
  expect(secretField()?.value).toBe("");
});

test("the line under the secret says whether messages are signed, and nothing before the host has said", async () => {
  await mount(WITH_WEBHOOK, null);
  expect(signedLine()).toBeUndefined();
  await mount(WITH_WEBHOOK, UNSIGNED);
  expect(signedLine()).toBe("None saved. Messages are not signed.");
  await mount(WITH_WEBHOOK, SIGNED);
  expect(signedLine()).toBe("Saved. Messages are signed.");
  expect(secretField()?.value).toBe("");
});

test("Save sends the typed secret once, clears the field, and the secret is not in the output", async () => {
  await mount();
  await type(secretField(), SECRET);
  await act(async () => button("Save signing secret")?.click());
  expect(sent).toEqual([{ name: SECRET_SAVE, input: { secret: SECRET } }]);
  expect(secretField()?.value).toBe("");
  expect(container.innerHTML).not.toContain(SECRET);
});

test("Save is off while no secret is typed, so an empty field cannot remove the saved one", async () => {
  await mount(WITH_WEBHOOK, SIGNED);
  expect(button("Save signing secret")?.getAttribute("aria-disabled")).toBe("true");
  await act(async () => button("Save signing secret")?.click());
  expect(sent).toEqual([]);
});

test("a failed save shows the failure, clears the field, and the failure holds no secret", async () => {
  refusal = new Error("the host is busy");
  await mount();
  await type(secretField(), SECRET);
  await act(async () => button("Save signing secret")?.click());
  expect(alerts()).toEqual(["Unable to save: the host is busy"]);
  expect(secretField()?.value).toBe("");
  expect(container.innerHTML).not.toContain(SECRET);
});

test("Remove is there only for a saved secret, asks once, then sends an empty one", async () => {
  await mount(WITH_WEBHOOK, UNSIGNED);
  expect(button("Remove saved signing secret")).toBeNull();
  await mount(WITH_WEBHOOK, SIGNED);
  await act(async () => button("Remove saved signing secret")?.click());
  expect(sent).toEqual([]);
  expect(container.textContent).toContain(
    "Remove the saved secret? Messages will go out unsigned.",
  );
  await act(async () => button("Confirm remove the saved signing secret")?.click());
  expect(sent).toEqual([{ name: SECRET_SAVE, input: { secret: "" } }]);
  expect(container.textContent).not.toContain("Remove the saved secret?");
});

test("a saved secret can still be removed once the address is gone, with no test to send", async () => {
  await mount(VALUES, SIGNED);
  expect(signedLine()).toBe("Saved. Messages are signed.");
  expect(button("Send a test message to the webhook")).toBeNull();
  await act(async () => button("Remove saved signing secret")?.click());
  await act(async () => button("Confirm remove the saved signing secret")?.click());
  expect(sent).toEqual([{ name: SECRET_SAVE, input: { secret: "" } }]);
});

test("saving a new secret answers the removal question: it is not left asking", async () => {
  await mount(WITH_WEBHOOK, SIGNED);
  await act(async () => button("Remove saved signing secret")?.click());
  await type(secretField(), SECRET);
  await act(async () => button("Save signing secret")?.click());
  expect(sent).toEqual([{ name: SECRET_SAVE, input: { secret: SECRET } }]);
  expect(container.textContent).not.toContain("Remove the saved secret?");
  expect(button("Confirm remove the saved signing secret")).toBeNull();
  expect(button("Remove saved signing secret")).not.toBeNull();
});

test("Keep it drops the question without sending anything", async () => {
  await mount(WITH_WEBHOOK, SIGNED);
  await act(async () => button("Remove saved signing secret")?.click());
  await act(async () => button("Keep the saved signing secret")?.click());
  expect(sent).toEqual([]);
  expect(container.textContent).not.toContain("Remove the saved secret?");
});

test("the Hermes target is saved as typed, and one hermes send would not take is told and not sent", async () => {
  await mount(VALUES);
  expect(targetField()?.value).toBe("");
  await typeAndLeave(targetField(), " discord:#ops ");
  expect(saved).toEqual([{ hermesTarget: "discord:#ops" }]);
  await typeAndLeave(targetField(), "--list");
  expect(saved).toHaveLength(1);
  expect(alerts()).toEqual([
    "A target is a platform, such as telegram, or a platform and a chat, such as discord:#ops",
  ]);
  // Emptied, it turns Hermes off.
  await mount(WITH_HERMES);
  await typeAndLeave(targetField(), "");
  expect(saved.at(-1)).toEqual({ hermesTarget: "" });
});

test("each channel has its own test, there only once the channel is set", async () => {
  await mount(VALUES);
  expect(button("Send a test message to the webhook")).toBeNull();
  expect(button("Send a test message through Hermes")).toBeNull();
  await mount({ ...WITH_WEBHOOK, hermesTarget: "telegram" });
  await act(async () => button("Send a test message through Hermes")?.click());
  expect(sent).toEqual([{ name: HERMES_TEST, input: {} }]);
  expect(container.textContent).toContain("Hermes took the test message");
  expect(container.textContent).not.toContain("The webhook took the test message");
  await act(async () => button("Send a test message to the webhook")?.click());
  expect(sent.at(-1)).toEqual({ name: WEBHOOK_TEST, input: {} });
  expect(container.textContent).toContain("The webhook took the test message");
});

test("a Hermes test that fails shows what the host said", async () => {
  answers[HERMES_TEST] = {
    ok: false,
    problem: "The hermes command is not installed on this host",
  };
  await mount(WITH_HERMES);
  await act(async () => button("Send a test message through Hermes")?.click());
  expect(alerts()).toEqual([
    "Unable to send a test: The hermes command is not installed on this host",
  ]);
  expect(container.textContent).not.toContain("Hermes took the test message");
});

test("a refused target takes the last test's failure away: it was for the saved target", async () => {
  answers[HERMES_TEST] = { ok: false, problem: "Hermes: Platform 'telegram' is not configured." };
  await mount(WITH_HERMES);
  await act(async () => button("Send a test message through Hermes")?.click());
  expect(alerts()).toEqual([
    "Unable to send a test: Hermes: Platform 'telegram' is not configured.",
  ]);
  await typeAndLeave(targetField(), "--list");
  expect(alerts()).toEqual([
    "A target is a platform, such as telegram, or a platform and a chat, such as discord:#ops",
  ]);
  // The test is still there for the saved target.
  expect(button("Send a test message through Hermes")).not.toBeNull();
});

test("the level is said once, after both channels, since both follow it", async () => {
  await mount({ ...WITH_WEBHOOK, hermesTarget: "telegram" });
  const level = button("Danger only");
  const target = targetField();
  if (!level || !target) throw new Error("The level or the target is not there");
  const after = target.compareDocumentPosition(level);
  expect(after & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(level.getAttribute("aria-pressed")).toBe("true");
  await act(async () => button("Warning and danger")?.click());
  expect(saved).toEqual([{ notifyLevel: "warning" }]);
});

test("every new text has its Indonesian, Vietnamese and Thai", () => {
  const lines = [
    "Signing secret",
    "Optional. With one saved, each message carries a timestamp and an HMAC-SHA256 signature the receiver can check, as a Hermes webhook route does. Stored on the host for its user only; never shown again.",
    "Saved. Messages are signed.",
    "None saved. Messages are not signed.",
    "Remove the saved secret? Messages will go out unsigned.",
    "Save signing secret",
    "Remove saved signing secret",
    "Confirm remove the saved signing secret",
    "Keep the saved signing secret",
    "Hermes target",
    "Where the Hermes on this host sends the same messages: a platform it is set up for, such as telegram, or a platform and a chat, such as discord:#ops. Empty sends none.",
    "A target is a platform, such as telegram, or a platform and a chat, such as discord:#ops",
    "Send a test message through Hermes",
    "Hermes took the test message",
  ];
  for (const language of ["id", "vi", "th"] as const) {
    for (const line of lines)
      expect(translate(language, line), `${language}: ${line}`).not.toBe(line);
  }
});
