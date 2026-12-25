/**
 * @vitest-environment jsdom
 */
// A label or a caption that carries a name is built from a translated word and the name: the whole
// line is never looked up, so no pattern can take what a person wrote for one of these.
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { expect, test, vi } from "vitest";
import type { OfficeRoom } from "../shared/model.js";
import { AgentModelsRow } from "./agent-models-row.js";
import { useOfficeStyles } from "./styles.js";
import { TeamName } from "./team-name.js";
import { UiLanguage } from "./ui-language.js";

vi.mock("./app-locale.js", () => ({ useAppLocale: () => "vi" }));
vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: () => async () => undefined,
  useSettings: () => ({ status: "ready", values: { choice: "vi" } }),
}));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  const { TextInput } = await import("react-native");
  return { TextInput, Icon: () => null };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;
const ROOM = {
  name: "Payments",
  workspace: { id: "w1", name: "Payments", workspaceName: "cleanup" },
} as unknown as OfficeRoom;
const PROVIDERS = [{ id: "claude", label: "Claude", models: [] }];
const save = async () => undefined;
const NONE = {};

function Both(): ReactNode {
  const styles = useOfficeStyles(THEME, false, false);
  return (
    <>
      <TeamName room={ROOM} styles={styles} />
      <AgentModelsRow
        value={NONE}
        providers={PROVIDERS}
        onSave={save}
        problem={null}
        styles={styles}
      />
    </>
  );
}

test("the names stay as written beside the translated words", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <UiLanguage>
        <Both />
      </UiLanguage>,
    ),
  );
  expect(container.querySelector('[aria-label="Đổi tên nhóm Payments"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="Đổi mô hình cho Claude"]')).not.toBeNull();
  expect(container.textContent).toContain("Không gian làm việc cleanup");
  act(() => root.unmount());
});
