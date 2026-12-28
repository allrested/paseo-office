/**
 * @vitest-environment jsdom
 */
// The Timeline card, mounted: it asks the host for the chosen range, draws a lane per agent, and
// a replay moves its head from the start of the range at the chosen speed.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Timeline } from "../shared/timeline.js";
import { TimelineCard } from "./timeline-card.js";
import { useOfficeStyles } from "./styles.js";

const MIN = 60_000;
const NOW = Date.parse("2026-11-23T12:00:00.000Z");

const rpc = vi.hoisted(() => ({ timeline: vi.fn() }));
const ui = vi.hoisted(() => ({ copyText: vi.fn(), toast: vi.fn() }));
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => rpc.timeline }));
vi.mock("@getpaseo/plugin/client/ui", () => {
  const Modal = (props: { title: string; open: boolean; children: ReactNode }) =>
    props.open ? createElement("section", { "aria-label": props.title }, props.children) : null;
  Modal.Content = (props: { children: ReactNode }) => createElement("div", null, props.children);
  return {
    Modal,
    Icon: () => null,
    copyText: ui.copyText,
    useToast: () => ({ show: ui.toast }),
  };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

function timelineOf(from: number, to: number): Timeline {
  return {
    from,
    to,
    lanes: [
      {
        id: "a",
        name: "Builder",
        team: "shop-api",
        provider: "claude",
        spans: [
          { from, to: from + 30 * MIN, state: "work" },
          { from: from + 30 * MIN, to, state: "rest" },
        ],
        steps: [{ at: from + 10 * MIN, kind: "edit" }],
        edits: 3,
        commands: 2,
        costUsd: 0.75,
      },
    ],
  };
}

let container: HTMLElement;
let root: Root;
const onClose = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  onClose.mockClear();
  ui.copyText.mockReset().mockResolvedValue(undefined);
  ui.toast.mockReset();
  rpc.timeline
    .mockReset()
    .mockImplementation(async ({ from, to }: { from: number; to: number }) => ({
      ok: true,
      timeline: timelineOf(from, to),
    }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

type OnFloor = NonNullable<Parameters<typeof TimelineCard>[0]["onFloorReplay"]>;
type OnRecap = NonNullable<Parameters<typeof TimelineCard>[0]["onRecapPicture"]>;
function Card({
  open = true,
  onFloor,
  onRecap,
  streamer = false,
}: {
  open?: boolean;
  onFloor?: OnFloor;
  onRecap?: OnRecap;
  streamer?: boolean;
}) {
  const styles = useOfficeStyles(THEME, false, false);
  return (
    <TimelineCard
      open={open}
      styles={styles}
      streamer={streamer}
      onFloorReplay={onFloor}
      onRecapPicture={onRecap}
      onClose={onClose}
    />
  );
}
const show = () => act(async () => root.render(<Card />));
const press = (label: string) =>
  act(async () => {
    container.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!.click();
  });
// The name without the totals that follow it.
const lane = () =>
  container.querySelector('[aria-label^="Builder"]')!.getAttribute("aria-label")!.split(". ")[0];

test("the last hour is asked for and drawn as a lane that says what its agent is at now", async () => {
  await show();
  expect(rpc.timeline).toHaveBeenCalledWith({ from: NOW - 60 * MIN, to: NOW });
  expect(lane()).toBe("Builder, shop-api: resting");
  // Closed, it asks for nothing.
  rpc.timeline.mockClear();
  await act(async () => root.render(<Card open={false} />));
  expect(container.textContent).toBe("");
  expect(rpc.timeline).not.toHaveBeenCalled();
});

test("a replay starts at the range's start and moves at the chosen speed to its end", async () => {
  await show();
  await press("Replay");
  expect(lane()).toBe("Builder, shop-api: at work");
  // 10 s at 60 times the clock is 10 minutes: at the edit.
  await act(async () => vi.advanceTimersByTime(10_000));
  expect(lane()).toBe("Builder, shop-api: editing");
  await press("Pause");
  await act(async () => vi.advanceTimersByTime(60_000));
  expect(lane()).toBe("Builder, shop-api: editing");
  await press("120 times the clock");
  await press("Resume");
  // The 50 minutes left take 25 s at 120 times; then it stops at the end.
  await act(async () => vi.advanceTimersByTime(30_000));
  expect(container.querySelector('button[aria-label="Replay"]')).not.toBeNull();
  await press("Now");
  expect(lane()).toBe("Builder, shop-api: resting");
});

test("This week asks for seven days and shows the figures", async () => {
  await show();
  await press("This week");
  expect(rpc.timeline).toHaveBeenLastCalledWith({ from: NOW - 7 * 24 * 60 * MIN, to: NOW });
  const figures = [...container.querySelectorAll("[aria-label]")].map((node) =>
    node.getAttribute("aria-label"),
  );
  expect(figures).toEqual(
    expect.arrayContaining([
      "At work: 30 min",
      "Turns: 1",
      "Edits: 3",
      "Commands: 2",
      "Cost: $0.75",
      "Busiest team: shop-api",
    ]),
  );
});

test("Plan asks for seven days and breaks them down; This week no longer lists the agents", async () => {
  await show();
  await press("This week");
  expect(container.textContent).not.toContain("What eats your plan");
  await press("Plan breakdown");
  expect(rpc.timeline).toHaveBeenLastCalledWith({ from: NOW - 7 * 24 * 60 * MIN, to: NOW });
  expect(container.textContent).toContain("What eats your plan");
  expect(container.querySelector('[aria-label="Builder: $0.75, 30 min at work"]')).not.toBeNull();
  expect(container.querySelector('button[aria-label="By kind of call"]')).not.toBeNull();
});

test("a host that cannot read the timeline says why", async () => {
  rpc.timeline.mockResolvedValue({ ok: false, problem: "The timeline cannot be read" });
  await show();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "The timeline cannot be read",
  );
});

test("Replay on the floor hands the range and the speed over and closes the card; with no 3D floor it is not offered", async () => {
  await show();
  expect(container.querySelector('button[aria-label="Replay on the floor"]')).toBeNull();

  const onFloor = vi.fn();
  await act(async () => root.render(<Card onFloor={onFloor} />));
  await press("120 times the clock");
  await press("Replay on the floor");
  expect(onFloor).toHaveBeenCalledWith(timelineOf(NOW - 60 * MIN, NOW), 120);
  expect(onClose).toHaveBeenCalledTimes(1);
});

const button = (label: string) => container.querySelector(`button[aria-label="${label}"]`);

test("Recap picture is offered in This week only with a handler, hands the week over and closes the card", async () => {
  await show();
  await press("This week");
  expect(button("Recap picture")).toBeNull();
  await press("1 hour");
  const onRecap = vi.fn();
  await act(async () => root.render(<Card onRecap={onRecap} />));
  expect(button("Recap picture")).toBeNull();
  await press("This week");
  await press("Recap picture");
  expect(onRecap).toHaveBeenCalledWith(timelineOf(NOW - 7 * 24 * 60 * MIN, NOW));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("without a 3D floor This week gains Copy as text: the figures as lines, with the team", async () => {
  await show();
  await press("This week");
  await press("Copy as text");
  expect(ui.copyText).toHaveBeenCalledWith(
    [
      "At work: 30 min",
      "Turns: 1",
      "Edits: 3",
      "Commands: 2",
      "Cost: $0.75",
      "Busiest team: shop-api",
    ].join("\n"),
  );
  expect(ui.toast).toHaveBeenCalledWith("Copied");
  // Where the picture is offered, the text is not: one way out each.
  await act(async () => root.render(<Card onRecap={vi.fn()} />));
  expect(button("Copy as text")).toBeNull();
});

test("Copy as text leaves the busiest team out in Streamer mode", async () => {
  await act(async () => root.render(<Card streamer />));
  await press("This week");
  await press("Copy as text");
  const text = String(ui.copyText.mock.calls[0]?.[0]);
  expect(text).toContain("Cost: $0.75");
  expect(text).not.toContain("shop-api");
  expect(text).not.toContain("Busiest team");
});

test("a copy the clipboard refuses says so on the button", async () => {
  ui.copyText.mockRejectedValue(new Error("denied"));
  await show();
  await press("This week");
  await press("Copy as text");
  expect(container.textContent).toContain("Unable to copy as text: denied");
});

test("This week leaves the busiest team off the screen in Streamer mode", async () => {
  await show();
  await press("This week");
  expect(container.querySelector('[aria-label="Busiest team: shop-api"]')).not.toBeNull();
  await act(async () => root.render(<Card streamer />));
  expect(container.textContent).toContain("Cost");
  expect(container.textContent).not.toContain("Busiest team");
  expect(container.textContent).not.toContain("shop-api");
});

test("each state has a shape of its own, a legend that names it and its time in words", async () => {
  rpc.timeline.mockImplementation(async ({ from, to }: { from: number; to: number }) => {
    const timeline = timelineOf(from, to);
    const at = (minutes: number) => from + minutes * MIN;
    timeline.lanes[0]!.spans = [
      { from, to: at(20), state: "work" },
      { from: at(20), to: at(30), state: "wait" },
      { from: at(30), to: at(35), state: "fail" },
      { from: at(35), to, state: "rest" },
    ];
    return { ok: true, timeline };
  });
  await show();
  const totals =
    "At work 20 min · Waiting for you 10 min · Stopped on an error 5 min · Resting 25 min";
  expect(container.querySelector('[aria-label^="Builder"]')!.getAttribute("aria-label")).toBe(
    `Builder, shop-api: resting. ${totals}`,
  );
  expect(container.textContent).toContain(totals);
  // Without its colour a piece is still told apart: by where it starts, ends and whether it is hollow.
  const shape = (node: Element) => {
    const { top, bottom, borderTopWidth } = getComputedStyle(node);
    return `${top} ${bottom} ${borderTopWidth}`;
  };
  const legend = ["work", "wait", "fail", "rest"].map(
    (state) => container.querySelector(`[data-testid="legend-${state}"]`)!,
  );
  expect(new Set(legend.map(shape)).size).toBe(4);
  const drawn = [...container.querySelectorAll('[data-testid^="span-"]')];
  expect(drawn.map(shape)).toEqual(legend.map(shape));
  expect(container.querySelector('[aria-label="Timeline legend"]')!.textContent).toBe(
    "At workWaiting for youStopped on an errorResting",
  );
});

test("each day of the week has its time written on it and is named as a picture", async () => {
  await show();
  await press("This week");
  const days = [...container.querySelectorAll('[role="img"]')];
  expect(days).toHaveLength(7);
  for (const day of days) expect(day.getAttribute("aria-label")).toMatch(/^\w{3}: .+ at work$/);
  expect(container.textContent).toContain("30 min");
  expect(days.some((day) => day.textContent!.startsWith("30 min"))).toBe(true);
});
