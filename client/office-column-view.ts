// What the office's column shows on the floor shown: the fullscreen layout and another host's
// floor each replace some of its tabs.
import { useMemo } from "react";
import { homeOnly, type ColumnView } from "./column-model.js";
import { useColumn, type ColumnState } from "./use-column.js";

/**
 * The phone's sheet. Whether it is open is its own: the column's view says what it shows, so
 * dismissing the sheet leaves an open session open. A row press must not leave the agent's card
 * under the sheet, so the sheet closes first; a session opens in the sheet.
 */
export function useOfficeColumn(
  compact: boolean,
  integrated: boolean,
  openChat: () => void,
  away: boolean,
): ColumnState {
  const column = useColumn(compact);
  const { show, view } = column;
  return useMemo(
    () => ({
      ...column,
      view: columnViewOn(view, integrated, away),
      show(tab) {
        // Another host's floor has no feed and no chat of its own: its sessions instead.
        if (away && homeOnly(tab)) show("sessions");
        else if (integrated && tab === "chat") openChat();
        else show(tab);
      },
    }),
    [column, view, show, integrated, openChat, away],
  );
}

/**
 * The view the column draws. The fullscreen layout has the chat in its own window, so its column
 * shows the feed for it. On another host's floor the feed and the chat, both this host's, give
 * way to that floor's sessions (docked, where Sessions has its own rail, to Attention: useFullscreenPanels).
 */
function columnViewOn(view: ColumnView, integrated: boolean, away: boolean): ColumnView {
  if (view.kind !== "tab") return view;
  if (away && homeOnly(view.tab)) return { kind: "tab", tab: "sessions" };
  if (integrated && view.tab === "chat") return { kind: "tab", tab: "activity" };
  return view;
}
