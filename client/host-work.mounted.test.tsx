/**
 * @vitest-environment jsdom
 */
// The forgotten-work list, mounted. The server holds the folder and branch back while Streamer
// mode is on (forgottenSent); the list shows what it is sent, so a held row has only its name.
import { act } from "react";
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

vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: () => async () => ({ items: forgottenSent(items, named) }),
}));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

function Harness() {
  return <ForgottenWork styles={useOfficeStyles(THEME, false, false)} />;
}

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  items = [MAIN, LINKED];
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
