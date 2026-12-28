// Where the keyboard goes when a dialog closes. The opener cannot always be read off the page as
// the dialog appears: a button that runs an action is disabled while it does, and the browser
// drops the focus of a disabled button. A menu's button is gone by then too. So the office keeps
// the last few elements that had the focus, and a closed dialog returns to the newest still there.
import { useEffect, useRef } from "react";

const KEPT = 8;
const focused: HTMLElement[] = [];

function note(event: FocusEvent): void {
  const target = event.target;
  if (!(target instanceof HTMLElement) || target === document.body) return;
  const at = focused.indexOf(target);
  if (at >= 0) focused.splice(at, 1);
  focused.push(target);
  if (focused.length > KEPT) focused.shift();
}

/** Starts keeping the focused elements; nothing where there is no page (the native app). */
export function watchFocus(): void {
  // The same listener added twice is added once.
  if (typeof document !== "undefined") document.addEventListener("focusin", note, true);
}

/** What had the focus, newest first. Read it before the dialog takes the focus. */
export function recentFocus(): HTMLElement[] {
  if (typeof document === "undefined") return [];
  const now = document.activeElement;
  // By hand: the phone's engine has no toReversed.
  const newest: HTMLElement[] = [];
  for (const each of focused) newest.unshift(each);
  return now instanceof HTMLElement && now !== document.body ? [now, ...newest] : newest;
}

export function returnFocus(openers: readonly HTMLElement[]): void {
  for (const each of openers) {
    if (!each.isConnected || each.closest("dialog:not([open])")) continue;
    each.focus({ preventScroll: true });
    // One behind a modal dialog refuses the focus; the next is tried.
    if (document.activeElement === each) return;
  }
}

/** For a dialog the office does not draw itself: the app's, which may leave the focus on the page. */
export function useReturnFocus(open: boolean): void {
  const openers = useRef<HTMLElement[] | null>(null);
  // Read during the render that opens it, before anything in the dialog can take the focus.
  if (open && openers.current === null) openers.current = recentFocus();
  useEffect(watchFocus, []);
  useEffect(() => {
    if (!open) return undefined;
    return () => {
      const list = openers.current ?? [];
      openers.current = null;
      // After the app's dialog has had its own say: a focus it placed is left where it is.
      setTimeout(() => {
        const now = document.activeElement;
        if (now === null || now === document.body) returnFocus(list);
      }, 0);
    };
  }, [open]);
}
