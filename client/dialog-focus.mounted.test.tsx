/**
 * @vitest-environment jsdom
 */
// Closing a dialog gives the keyboard back to what opened it. A button that runs an action is
// disabled while it does, and a browser drops the focus of a disabled button, so the opener is
// already gone from document.activeElement when its dialog appears. jsdom does not drop it, so
// the test's buttons blur themselves, as the browser does.
import { act, createElement, useState, type ReactNode, useCallback } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { OfficeDialogs, OfficeModal } from "./office-modal.js";
import type { OfficeStyles } from "./styles.js";

vi.mock("@getpaseo/plugin/client/ui", () => {
  // The app's own dialog: it does not give the focus back here either.
  const Modal = (props: {
    open: boolean;
    children: ReactNode;
    onOpenChange(open: boolean): void;
  }) =>
    props.open
      ? createElement(
          "section",
          null,
          createElement(
            "button",
            { type: "button", onClick: () => props.onOpenChange(false) },
            "Close dialog",
          ),
          props.children,
        )
      : null;
  Modal.Content = (props: { children: ReactNode }) => createElement("div", null, props.children);
  return { Modal, Icon: () => null, ScrollView: Modal.Content };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const proto = HTMLDialogElement.prototype;
beforeAll(() => {
  Object.assign(proto, {
    showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
    close(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
});
afterAll(() => {
  Reflect.deleteProperty(proto, "showModal");
  Reflect.deleteProperty(proto, "close");
});

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

const STYLES = {} as OfficeStyles;

function Page({ fullscreen, menu }: { fullscreen: boolean; menu: boolean }) {
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const openBoard = useCallback((event: { currentTarget: HTMLButtonElement }) => {
    event.currentTarget.blur();
    setMenuOpen(false);
    setOpen(true);
  }, []);
  const openMenu = useCallback(() => setMenuOpen(true), []);
  return (
    <OfficeDialogs fullscreen={fullscreen} theme={THEME} styles={STYLES}>
      {menu ? (
        <>
          <button type="button" onClick={openMenu}>
            More
          </button>
          {menuOpen ? (
            <button type="button" onClick={openBoard}>
              Duty board
            </button>
          ) : null}
        </>
      ) : (
        <button type="button" onClick={openBoard}>
          Duty board
        </button>
      )}
      <OfficeModal title="Duty board" open={open} onOpenChange={setOpen}>
        <span>duties</span>
      </OfficeModal>
    </OfficeDialogs>
  );
}

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const button = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name,
  )!;
function press(name: string) {
  const target = button(name);
  act(() => {
    target.focus();
    target.click();
  });
  // The return waits a tick, after the commit that closed the dialog.
  act(() => vi.runAllTimers());
}
function escape(fullscreen: boolean) {
  if (!fullscreen) return press("Close dialog");
  // The browser's Escape on a modal dialog is its cancel event.
  act(() => {
    container.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  act(() => vi.runAllTimers());
}

test.each([true, false])("the opener gets the focus back (fullscreen: %s)", (fullscreen) => {
  act(() => root.render(<Page fullscreen={fullscreen} menu={false} />));
  press("Duty board");
  escape(fullscreen);
  expect(document.activeElement).toBe(button("Duty board"));
});

test.each([true, false])(
  "an opener that left with its menu passes the focus to what opened the menu (fullscreen: %s)",
  (fullscreen) => {
    act(() => root.render(<Page fullscreen={fullscreen} menu />));
    press("More");
    press("Duty board");
    escape(fullscreen);
    expect(document.activeElement).toBe(button("More"));
  },
);

test("Escape on a dialog inside another closes that one only", () => {
  function Nested() {
    const [inner, setInner] = useState(true);
    const [outer, setOuter] = useState(true);
    return (
      <OfficeDialogs fullscreen theme={THEME} styles={STYLES}>
        <OfficeModal title="Settings" open={outer} onOpenChange={setOuter}>
          <OfficeModal title="Remove team?" open={inner} onOpenChange={setInner}>
            <span>sure</span>
          </OfficeModal>
        </OfficeModal>
      </OfficeDialogs>
    );
  }
  act(() => root.render(<Nested />));
  const inner = container.querySelector('dialog[aria-label="Remove team?"]')!;
  act(() => {
    inner.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  expect(container.querySelector('dialog[aria-label="Remove team?"]')).toBeNull();
  expect(container.querySelector('dialog[aria-label="Settings"]')).not.toBeNull();
});
