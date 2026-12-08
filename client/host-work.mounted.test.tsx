/**
 * @vitest-environment jsdom
 */
// The forgotten-work list, mounted. The server holds the folder and branch back while Streamer
// mode is on (forgottenSent); the list shows what it is sent, so a held row has only its name.
import { act, useCallback } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Forgotten } from "../shared/forgotten.js";
import { forgottenSent } from "../server/forgotten-work.js";
import { ForgottenWork } from "./host-work.js";
import { useOfficeStyles } from "./styles.js";

let named: boolean;
let items: Forgotten[];
const MAIN: Forgotten = {
  id: "r1",
  unread: false,
  name: "shop-api",
  workspaceId: "w1",
  folder: "/home/me/secret-client/api",
  branch: "fix/acme-login",
  kind: "main",
  locked: false,
  workspaceKind: "other",
  changed: 2,
  unpushed: 0,
  stashes: 0,
};
const LINKED: Forgotten = {
  ...MAIN,
  id: "r2",
  name: "api-old",
  workspaceId: null,
  folder: "/home/me/secret-client/api-old",
  branch: null,
  kind: "linked",
  locked: true,
  workspaceKind: null,
  changed: 0,
  unpushed: 1,
};

const acted: { op: string; id: string; confirm?: boolean }[] = [];
let answer: { ok: true } | { ok: false; problem: string } = { ok: true };
let checks = 0;
const actRpc = async (input: { op: string; id: string; confirm?: boolean }) => {
  acted.push(input);
  return answer;
};
const list = async () => {
  checks += 1;
  return { items: forgottenSent(items, named) };
};
vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: (rpc: { name: string }) => (rpc.name === "office.forgotten.act" ? actRpc : list),
}));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

function Harness() {
  const onOpenWorkspace = useCallback((workspaceId: string) => opened.push(workspaceId), []);
  return (
    <ForgottenWork
      styles={useOfficeStyles(THEME, false, false)}
      onOpenWorkspace={onOpenWorkspace}
    />
  );
}

let container: HTMLElement;
let root: Root;
let opened: string[];

beforeEach(() => {
  items = [MAIN, LINKED];
  acted.length = 0;
  opened = [];
  answer = { ok: true };
  checks = 0;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function check(): Promise<string> {
  await act(async () => root.render(<Harness />));
  const button = container.querySelector<HTMLElement>('[aria-label="Check for forgotten work"]');
  await act(async () => button?.click());
  return container.textContent ?? "";
}

test("each place is listed with its folder, its branch and its counts", async () => {
  named = true;
  const text = await check();
  expect(text).toContain("/home/me/secret-client/api");
  expect(text).toContain("Branch: fix/acme-login");
  expect(text).toContain("2 changed files");
  expect(text).toContain("/home/me/secret-client/api-old");
  expect(text).toContain("no branch checked out · linked worktree · locked");
});

test("a place that could not be read says so instead of counts", async () => {
  named = true;
  items = [{ ...MAIN, unread: true, changed: 0, kind: "main", branch: null }];
  const text = await check();
  expect(text).toContain("could not be read");
  expect(text).not.toContain("changed file");
  expect(text).not.toContain("no branch checked out");
});

test("with Streamer mode on a row names its workspace and shows no folder or branch", async () => {
  named = false;
  const text = await check();
  expect(text).toContain("shop-api");
  expect(text).toContain("2 changed files");
  expect(text).not.toContain("secret-client");
  expect(text).not.toContain("acme");
  expect(text).not.toContain("Branch");
  expect(text).not.toContain("no branch checked out");
});

function buttonOf(label: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
}

async function press(label: string) {
  await act(async () => buttonOf(label)?.click());
}

test("Open is offered for a workspace only, and opens it", async () => {
  named = true;
  await check();
  expect(buttonOf("Open: shop-api")).not.toBeNull();
  expect(buttonOf("Open: api-old")).toBeNull();
  await press("Open: shop-api");
  expect(opened).toEqual(["w1"]);
});

test("Give to an agent is sent by the row's id alone, with no folder", async () => {
  named = false;
  await check();
  expect(buttonOf("Give to an agent: api-old")).toBeNull();
  await press("Give to an agent: shop-api");
  expect(acted).toEqual([{ op: "give", id: "r1" }]);
});

test("Remove worktree takes a second press, sends the id with confirm, and checks again", async () => {
  named = true;
  await check();
  expect(buttonOf("Remove worktree: shop-api")).toBeNull();
  await press("Remove worktree: api-old");
  expect(acted).toEqual([]);
  expect(container.textContent).toContain("Press again within 5 s");
  expect(container.textContent).toContain("Files git ignores, such as .env");
  expect(container.textContent).not.toContain("misjudged");
  const before = checks;
  await press("Remove worktree: api-old");
  expect(acted).toEqual([{ op: "remove", id: "r2", confirm: true }]);
  expect(checks).toBe(before + 1);
});

test("a refusal from the server is shown in place and the list is not read again", async () => {
  named = true;
  await check();
  answer = { ok: false, problem: "1 file is not committed. Commit or discard them first." };
  await press("Remove worktree: api-old");
  await press("Remove worktree: api-old");
  expect(container.textContent).toContain("Unable to remove worktree: 1 file is not committed");
  expect(checks).toBe(1);
});

test("a place that could not be read offers no Remove and no Give", async () => {
  named = true;
  items = [{ ...LINKED, unread: true, workspaceId: "w9" }];
  await check();
  expect(buttonOf("Remove worktree: api-old")).toBeNull();
  expect(buttonOf("Give to an agent: api-old")).toBeNull();
});

test("a linked worktree a workspace has offers no Remove and says to archive the workspace", async () => {
  named = true;
  items = [{ ...LINKED, workspaceId: "w7", workspaceKind: "worktree" }];
  const text = await check();
  expect(buttonOf("Remove worktree: api-old")).toBeNull();
  expect(text).toContain("Archive the workspace in Paseo to remove its worktree.");
});

test("a clean worktree no workspace has says nothing is unfinished and offers Remove", async () => {
  named = true;
  items = [{ ...LINKED, locked: false, unpushed: 0 }];
  const text = await check();
  expect(text).toContain("Nothing is unfinished here. The worktree can be removed.");
  expect(buttonOf("Remove worktree: api-old")).not.toBeNull();
});

test("a clean locked worktree says it is locked, not that it can be removed", async () => {
  named = true;
  items = [{ ...LINKED, locked: true, unpushed: 0 }];
  const text = await check();
  expect(text).not.toContain("The worktree can be removed");
  expect(text).toContain("Nothing is unfinished here. The worktree is locked.");
});
