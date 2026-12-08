/** @vitest-environment jsdom */
import { act, useCallback, useMemo, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PromptCoach } from "./prompt-coach.js";
import { useOfficeStyles } from "./styles.js";
import { UiLanguage } from "./ui-language.js";
import type { ChatDraft } from "./office-link.js";

// The host's settings and the rewrite call are the host's: stand-ins hold what they answer.
let hostValues: { rewriteProvider: string; rewriteModel: string; choice: string };
let hostStatus: "ready" | "loading";
let locale: string;
let rewriteAnswer: (input: RewriteInput) => Promise<unknown>;
interface RewriteInput {
  text: string;
  language: string;
  photos: number;
  maxChars?: number;
}
const sent: RewriteInput[] = [];
vi.mock("@getpaseo/plugin/client", () => ({
  useSettings: () => ({ status: hostStatus, values: hostValues }),
  useRpc: () => async (input: RewriteInput) => {
    sent.push(input);
    return rewriteAnswer(input);
  },
}));
vi.mock("./app-locale.js", () => ({ useAppLocale: () => locale }));

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const theme = { colors: new Proxy({}, { get: () => "#888888" }) } as unknown as PluginTheme;
const image = { id: 1, name: "screen.png", data: "eA==", mimeType: "image/jpeg" as const };
let root: Root;
let container: HTMLDivElement;
let setDraft: ChatDraft["setText"];
/** Every call the helper made to the draft's setter. */
const setterCalls = vi.fn();
function Harness({ recipient, photo }: { recipient: string | null; photo: boolean }) {
  const styles = useOfficeStyles(theme, false, false);
  const [text, setText] = useState("");
  setDraft = setText;
  const spy = useCallback<ChatDraft["setText"]>((next) => {
    setterCalls(next);
    setText(next);
  }, []);
  const draft = useMemo(
    () => ({ text, setText: spy, recipient, images: photo ? [image] : [], replyTo: null }),
    [text, spy, recipient, photo],
  );
  return (
    <UiLanguage>
      <output>{text}</output>
      <PromptCoach draft={draft} styles={styles} />
    </UiLanguage>
  );
}
const render = (recipient: string | null, photo = false) =>
  act(async () => root.render(<Harness recipient={recipient} photo={photo} />));
const type = (text: string) => act(async () => setDraft(text));
const pause = () => act(async () => vi.advanceTimersByTime(450));
const button = (label: string) => container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const press = (label: string) =>
  act(async () => {
    const match = button(label);
    expect(match).toBeTruthy();
    match?.click();
  });
const value = () => container.querySelector("output")?.textContent;
beforeEach(() => {
  hostValues = { rewriteProvider: "", rewriteModel: "", choice: "auto" };
  hostStatus = "ready";
  locale = "en";
  sent.length = 0;
  setterCalls.mockClear();
  rewriteAnswer = async () => ({ ok: true, text: "Goal: x" });
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

test("only a directed draft gets a hint after a pause, and edits can be undone until more text is entered", async () => {
  await render(null);
  await type("make it better");
  await pause();
  expect(button("Add criteria")).toBeNull();
  await render("a");
  expect(button("Add criteria")).toBeNull();
  await pause();
  await press("Add criteria");
  expect(value()).toBe("make it better\nDone when: ");
  await press("Undo suggestion");
  expect(value()).toBe("make it better");
  await type("");
  await type("make it better");
  await pause();
  await press("Add criteria");
  await type("make it better\nDone when: buttons have labels.");
  expect(button("Undo suggestion")).toBeNull();
});

test("dismissal lasts for one draft and short approvals go through without suggestions", async () => {
  await render("a");
  await type("khác đi");
  await pause();
  await press("Dismiss tip");
  await type("khác đi nhé");
  await pause();
  expect(button("Add criteria")).toBeNull();
  await type("");
  await type("lgtm");
  await pause();
  expect(button("Dismiss tip")).toBeNull();
  await type("khác đi");
  await pause();
  expect(button("Add criteria")).toBeTruthy();
});

test("uses the selected session’s attachment count and never changes the text until asked", async () => {
  await render("a", true);
  await type("this");
  await pause();
  expect(button("Describe the goal")).toBeTruthy();
  expect(value()).toBe("this");
  await type(
    "Fix the sidebar spacing in the attached screenshot so all four filters fit in one row.",
  );
  await pause();
  expect(button("Describe the goal")).toBeNull();
  expect(button("Dismiss tip")).toBeNull();
});

test("numbers separate tasks in order and restores the original wording on Undo", async () => {
  const prompt = "Update the mobile menu then commit the change and deploy the site";
  await render("a");
  await type(prompt);
  await pause();
  await press("Number the tasks");
  expect(value()).toBe("1. Update the mobile menu\n2. Commit the change\n3. Deploy the site");
  await press("Undo suggestion");
  expect(value()).toBe(prompt);
});

const REWRITE = "Rewrite it clearly";
const WELL_WRITTEN = "Goal: fix the menu.\nContext: mobile.\nDone when: it opens.";
const rewriteOn = () => {
  hostValues = { ...hostValues, rewriteProvider: "claude", rewriteModel: "sonnet" };
};
/** An answer that waits until the test lets it through. */
function held() {
  let release: (value: unknown) => void = () => undefined;
  rewriteAnswer = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  return (answer: unknown) => act(async () => release(answer));
}

test("with Rewrite with empty, or not read yet, there is no button and no call", async () => {
  await render("a");
  await type("make it better");
  await pause();
  expect(button(REWRITE)).toBeNull();
  rewriteOn();
  hostStatus = "loading";
  await render("a");
  expect(button(REWRITE)).toBeNull();
  expect(sent).toEqual([]);
});

test("the button shows for a directed draft with text only, and the press replaces the text and Undo restores it", async () => {
  rewriteOn();
  await render(null);
  await type("make the menu better");
  expect(button(REWRITE)).toBeNull();
  await render("a");
  expect(button(REWRITE)).toBeTruthy();
  await type("   ");
  expect(button(REWRITE)).toBeNull();
  await type("make the menu better");
  rewriteAnswer = async () => ({ ok: true, text: WELL_WRITTEN });
  await press(REWRITE);
  expect(sent).toEqual([
    { text: "make the menu better", language: "en", photos: 0, maxChars: 600 },
  ]);
  expect(value()).toBe(WELL_WRITTEN);
  await press("Undo suggestion");
  expect(value()).toBe("make the menu better");
});

test("Undo does nothing once the box no longer holds the rewrite", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  rewriteAnswer = async () => ({ ok: true, text: WELL_WRITTEN });
  await press(REWRITE);
  await type(`${WELL_WRITTEN} Also dark mode.`);
  expect(button("Undo suggestion")).toBeNull();
  expect(value()).toBe(`${WELL_WRITTEN} Also dark mode.`);
});

test("while a rewrite is at work the button is disabled and busy, and a second press sends nothing", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  const release = held();
  await press(REWRITE);
  const busy = button("Rewriting…")!;
  expect(busy.hasAttribute("disabled") || busy.getAttribute("aria-disabled") === "true").toBe(true);
  expect(busy.getAttribute("aria-busy")).toBe("true");
  await act(async () => busy.click());
  expect(sent).toHaveLength(1);
  await release({ ok: true, text: WELL_WRITTEN });
});

test("a late answer does not overwrite a draft that was changed meanwhile", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  const release = held();
  await press(REWRITE);
  await type("make the menu better, please");
  await release({ ok: true, text: WELL_WRITTEN });
  expect(value()).toBe("make the menu better, please");
  expect(button("Undo suggestion")).toBeNull();
  expect(container.textContent).not.toContain("Goal");
});

test("a late answer is dropped when the recipient changed, the draft was sent, or the composer closed", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  let release = held();
  await press(REWRITE);
  await render("b");
  await release({ ok: true, text: WELL_WRITTEN });
  expect(value()).toBe("make the menu better");
  expect(button("Undo suggestion")).toBeNull();

  release = held();
  await press(REWRITE);
  await type("");
  await release({ ok: true, text: WELL_WRITTEN });
  expect(value()).toBe("");

  await type("make the menu better");
  release = held();
  await press(REWRITE);
  setterCalls.mockClear();
  await act(async () => root.unmount());
  await release({ ok: true, text: WELL_WRITTEN });
  expect(setterCalls).not.toHaveBeenCalled();
  root = createRoot(container);
});

test("the answer is plain text and is never sent", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  rewriteAnswer = async () => ({ ok: true, text: "<b>Goal</b> **bold**" });
  await press(REWRITE);
  expect(value()).toBe("<b>Goal</b> **bold**");
  expect(container.querySelector("b")).toBeNull();
  expect(sent).toHaveLength(1);
});

test("a refusal shows its problem under the helper, through the interface language", async () => {
  rewriteOn();
  locale = "id";
  await render("a");
  await type("make the menu better");
  rewriteAnswer = async () => ({
    ok: false,
    code: "usedTool",
    problem: "The rewrite tried to use a tool, so its answer was thrown away.",
  });
  await press("Tulis ulang dengan jelas");
  expect(container.textContent).toContain(
    "Penulisan ulang mencoba memakai alat, sehingga jawabannya dibuang.",
  );
  expect(value()).toBe("make the menu better");
});

test("a too-many refusal shows, and the next edit clears it", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  rewriteAnswer = async () => ({
    ok: false,
    code: "tooMany",
    problem: "20 rewrites were made in the last hour. Try again later.",
  });
  await press(REWRITE);
  expect(container.textContent).toContain("20 rewrites were made in the last hour.");
  await type("make the menu much better");
  expect(container.textContent).not.toContain("20 rewrites");
});

test("a call that throws shows the generic failure text", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  rewriteAnswer = async () => {
    throw new Error("socket closed");
  };
  await press(REWRITE);
  expect(container.textContent).toContain("Unable to rewrite it clearly: socket closed");
  expect(value()).toBe("make the menu better");
});

test("the language sent follows the interface language, and photos are counted", async () => {
  rewriteOn();
  locale = "th";
  await render("a", true);
  await type("make the menu better");
  await press("เขียนใหม่ให้ชัดเจน");
  expect(sent).toEqual([
    { text: "make the menu better", language: "th", photos: 1, maxChars: 600 },
  ]);
});

test("an answer longer than a message can hold is not put in the box", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  rewriteAnswer = async () => ({ ok: true, text: "x".repeat(601) });
  await press(REWRITE);
  expect(value()).toBe("make the menu better");
  expect(container.textContent).toContain(
    "The rewrite is longer than a message can hold, so it was not used.",
  );
});

test("the request carries the composer's own length as the most the answer may be", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  await press(REWRITE);
  expect(sent[0]?.maxChars).toBe(600);
});

test("only a provider that can rewrite gets the button", async () => {
  hostValues = { ...hostValues, rewriteProvider: "codex" };
  await render("a");
  await type("make the menu better");
  expect(button(REWRITE)).toBeNull();
  expect(sent).toEqual([]);
});

test("an answer from before the chat was switched away and back is dropped", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  const release = held();
  await press(REWRITE);
  await render("b");
  await render("a");
  await release({ ok: true, text: WELL_WRITTEN });
  expect(value()).toBe("make the menu better");
  expect(button("Undo suggestion")).toBeNull();
});

test("a second rewrite after an edit undoes back to the edited text", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  rewriteAnswer = async () => ({ ok: true, text: "Goal: one" });
  await press(REWRITE);
  await type("Goal: one, and dark mode");
  rewriteAnswer = async () => ({ ok: true, text: "Goal: two" });
  await press(REWRITE);
  expect(value()).toBe("Goal: two");
  await press("Undo suggestion");
  expect(value()).toBe("Goal: one, and dark mode");
});

test("on success focus moves to Undo suggestion and a polite status says so, in the interface language", async () => {
  rewriteOn();
  locale = "id";
  await render("a");
  await type("make the menu better");
  await press("Tulis ulang dengan jelas");
  const undo = button("Urungkan saran");
  expect(undo).toBeTruthy();
  expect(document.activeElement).toBe(undo);
  const status = container.querySelector('[role="status"]');
  expect(status?.getAttribute("aria-live")).toBe("polite");
  expect(status?.textContent).toBe("Ditulis ulang. Urungkan tersedia.");
});

test("the busy state is only written while a rewrite is at work", async () => {
  rewriteOn();
  await render("a");
  await type("make the menu better");
  expect(button(REWRITE)?.hasAttribute("aria-busy")).toBe(false);
});
