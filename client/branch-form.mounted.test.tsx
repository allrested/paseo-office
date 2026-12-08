/**
 * @vitest-environment jsdom
 */
// The Branch form, mounted. The host's dialog, input and icon are plain stand-ins; the office's
// answer to the branch is a mock the test reads and sets.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BranchResult } from "../shared/contracts.js";
import { BranchForm, type BranchFormProps } from "./branch-form.js";
import { useOfficeStyles } from "./styles.js";

/** What the host's dialog does when it is dismissed: Escape, its close button. */
let dismiss: () => void = () => undefined;

vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { ScrollView, TextInput } = await import("react-native");
  const Modal = (props: {
    title: string;
    open: boolean;
    onOpenChange(open: boolean): void;
    children: ReactNode;
  }) => {
    dismiss = () => props.onOpenChange(false);
    return props.open
      ? createElement("section", { "aria-label": props.title }, props.children)
      : null;
  };
  Modal.Content = (props: { children: ReactNode }) => createElement("div", null, props.children);
  return { Icon: () => null, Modal, ScrollView, TextInput };
});

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

let root: Root;
let host: HTMLElement;
const branch = vi.fn<BranchFormProps["branch"]>();
const onStarted = vi.fn();
const close = vi.fn();

function Form({ web }: { web: boolean }) {
  const styles = useOfficeStyles(THEME, false, false);
  return createElement(BranchForm, {
    agentId: "a1",
    branch,
    web,
    onStarted,
    close,
    styles,
  });
}
async function show(web: boolean) {
  await act(async () => root.render(createElement(Form, { web })));
}
async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
function typeTask(text: string) {
  const input = host.querySelector<HTMLTextAreaElement>("textarea,input");
  if (!input) throw new Error("no task field");
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set as (
    value: string,
  ) => void;
  return act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function button(label: string): HTMLElement | null {
  return host.querySelector(`[aria-label="${label}"]`);
}
async function press(label: string) {
  const target = button(label);
  if (!target) throw new Error(`no ${label}`);
  await act(async () => {
    target.click();
  });
  await flush();
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  branch.mockReset();
  onStarted.mockReset();
  close.mockReset();
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await act(async () => root.unmount());
  host.remove();
});

test("says before the press what is copied and where it goes", async () => {
  await show(true);
  const text = host.textContent ?? "";
  expect(text).toContain("This copies what was said, as text");
  expect(text).toContain("not tool calls, the newest part");
  expect(text).toContain("It is not the provider's own context.");
  expect(text).toContain("go to the new agent's provider");
});

test("sends the task, closes, and opens the new agent", async () => {
  branch.mockResolvedValue({ ok: true, agentId: "b1" });
  await show(false);
  await typeTask("  Fix the tests  ");
  await press("Start branch");
  expect(branch).toHaveBeenCalledWith("a1", "Fix the tests", []);
  expect(close).toHaveBeenCalled();
  expect(onStarted).toHaveBeenCalledWith("b1");
});

test("does not start without a task", async () => {
  await show(false);
  await press("Start branch");
  expect(branch).not.toHaveBeenCalled();
});

test("offers no image picker where uploads are not offered", async () => {
  await show(false);
  expect(button("Attach images")).toBeNull();
  await show(true);
  expect(button("Attach images")).not.toBeNull();
});

test("sends the chosen images with the task", async () => {
  branch.mockResolvedValue({ ok: true, agentId: "b1" });
  vi.stubGlobal("createImageBitmap", async () => ({
    width: 10,
    height: 10,
    close: () => undefined,
  }));
  const context = { fillStyle: "", fillRect: () => undefined, drawImage: () => undefined };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
    "data:image/jpeg;base64,/9j/AAAA",
  );
  await show(true);
  await typeTask("Look at this");
  const input = host.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("no file input");
  Object.defineProperty(input, "files", {
    value: [new File(["x"], "shot.png", { type: "image/png" })],
    configurable: true,
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();
  await press("Start branch");
  expect(branch).toHaveBeenCalledWith("a1", "Look at this", [
    { mimeType: "image/jpeg", data: "/9j/AAAA" },
  ]);
});

test.each<[string, BranchResult & { ok: false }]>([
  [
    "the limit",
    {
      ok: false,
      problem: "3 branches are already at work. Wait for one to finish its first turn.",
    },
  ],
  ["a lobby agent", { ok: false, problem: "A lobby agent has no workspace to branch in." }],
])("shows the refusal of %s where it was pressed, and stays open", async (_name, refusal) => {
  branch.mockResolvedValue(refusal);
  await show(false);
  await typeTask("Do it");
  await press("Start branch");
  const alert = host.querySelector('[role="alert"]');
  expect(alert?.textContent).toContain(refusal.problem);
  expect(close).not.toHaveBeenCalled();
  expect(onStarted).not.toHaveBeenCalled();
});

test("a double press sends one branch, and the dialog cannot be dismissed while it starts", async () => {
  let finish: (result: BranchResult) => void = () => undefined;
  branch.mockReturnValue(new Promise<BranchResult>((resolve) => (finish = resolve)));
  await show(false);
  await typeTask("Do it");
  const target = button("Start branch");
  if (!target) throw new Error("no button");
  await act(async () => {
    target.click();
    target.click();
  });
  expect(branch).toHaveBeenCalledTimes(1);
  await act(async () => dismiss());
  expect(close).not.toHaveBeenCalled();
  await act(async () => finish({ ok: true, agentId: "b1" }));
  await flush();
  expect(onStarted).toHaveBeenCalledWith("b1");
  expect(close).toHaveBeenCalledTimes(1);
});

test("the dialog can be dismissed when nothing is starting", async () => {
  await show(false);
  await act(async () => dismiss());
  expect(close).toHaveBeenCalledTimes(1);
});
