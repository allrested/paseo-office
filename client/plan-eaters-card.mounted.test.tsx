/**
 * @vitest-environment jsdom
 */
// The Plan tab's card, mounted: the week broken down five ways from one timeline. Cost ranks where
// a lane reports one, time at work otherwise; a provider row carries its closest limit; kinds of
// call are counts only.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PlanUsage } from "../shared/plan-usage.js";
import { DAY_MS, type Timeline, type TimelineLane } from "../shared/timeline.js";
import { PlanEatersCard } from "./plan-eaters-card.js";
import { useOfficeStyles } from "./styles.js";
import { PlanUsageContext } from "./use-plan-usage.js";

vi.mock("@getpaseo/plugin/client/ui", () => ({ Icon: () => null }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const MIN = 60_000;
const TO = Date.parse("2026-11-23T12:00:00.000Z");
const FROM = TO - 7 * DAY_MS;
const THEME = { colors: new Proxy({}, { get: () => "#808080" }) } as unknown as PluginTheme;

function lane(over: Partial<TimelineLane> & Pick<TimelineLane, "id" | "name">): TimelineLane {
  return {
    team: "shop-api",
    provider: "claude",
    spans: [],
    steps: [],
    edits: 0,
    commands: 0,
    costUsd: null,
    ...over,
  };
}

const work = (from: number, minutes: number) => ({
  from,
  to: from + minutes * MIN,
  state: "work" as const,
});

function fixture(): Timeline {
  return {
    from: FROM,
    to: TO,
    lanes: [
      lane({
        id: "a",
        name: "Builder",
        costUsd: 0.75,
        spans: [work(TO - 2 * 60 * MIN, 30)],
        steps: [
          { at: TO - 100 * MIN, kind: "edit" },
          { at: TO - 99 * MIN, kind: "read" },
          { at: TO - 98 * MIN, kind: "read" },
          { at: TO - 97 * MIN, kind: "tool", n: "mcp:github" },
          { at: TO - 96 * MIN, kind: "tool", n: "skill:review" },
        ],
      }),
      lane({
        id: "b",
        name: "Writer",
        team: "docs",
        provider: "codex",
        spans: [work(TO - 3 * DAY_MS, 60)],
      }),
      lane({
        id: "c",
        name: "Helper",
        spans: [work(TO - 90 * MIN, 10)],
      }),
    ],
  };
}

const USAGE: PlanUsage[] = [
  {
    provider: "codex",
    name: "Codex",
    plan: null,
    windows: [
      { id: "5h", label: "5 hours", usedPct: 20, resetsAt: null },
      { id: "wk", label: "Week", usedPct: 82.6, resetsAt: null },
    ],
  },
];

let container: HTMLElement;
let root: Root;
let usage: PlanUsage[];
let timeline: Timeline;

function Card() {
  const styles = useOfficeStyles(THEME, false, false);
  return createElement(
    PlanUsageContext.Provider,
    { value: usage },
    createElement(PlanEatersCard, { timeline, styles }),
  );
}
const show = () => act(async () => root.render(createElement(Card)));
const press = (label: string) =>
  act(async () => {
    container.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!.click();
  });
// A row's label is "name: figures"; the pills and the group have none with a colon.
const rows = () =>
  [...container.querySelectorAll("[aria-label]")]
    .map((node) => node.getAttribute("aria-label")!)
    .filter((label) => label.includes(": "));

beforeEach(() => {
  usage = USAGE;
  timeline = fixture();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

test("By agent ranks by cost where reported, then by time at work", async () => {
  await show();
  expect(rows()).toEqual([
    "Builder: $0.75, 30 min at work",
    "Writer: 1 h at work",
    "Helper: 10 min at work",
  ]);
});

test("lanes that report no cost fall to time at work", async () => {
  timeline = { ...timeline, lanes: timeline.lanes.map((one) => ({ ...one, costUsd: null })) };
  await show();
  expect(rows()).toEqual([
    "Writer: 1 h at work",
    "Builder: 30 min at work",
    "Helper: 10 min at work",
  ]);
});

const bars = () =>
  [...container.querySelectorAll("[aria-label]")]
    .filter((node) => node.getAttribute("aria-label")!.includes(": "))
    .map((node) => (node.lastElementChild as HTMLElement).style.width);

test("costed rows and cost-less rows are measured each in their own unit, with a line between", async () => {
  timeline = {
    ...timeline,
    lanes: [
      ...timeline.lanes,
      lane({ id: "d", name: "Long", team: "ops", spans: [work(TO - 5 * DAY_MS, 40 * 60)] }),
    ],
  };
  await show();
  // Builder is the only costed row: it fills its bar. Long has the most time of the cost-less
  // ones, and fills its own; Writer's hour is a fraction of Long's 40 hours.
  expect(rows()).toEqual([
    "Builder: $0.75, 30 min at work",
    "Long: 40 h at work",
    "Writer: 1 h at work",
    "Helper: 10 min at work",
  ]);
  expect(container.textContent).toContain("No cost reported: by time at work");
  expect(bars()[0]).toBe("100%");
  expect(bars()[1]).toBe("100%");
  expect(Number.parseFloat(bars()[2]!)).toBeCloseTo((1 / 40) * 100, 1);
});

test("a view with no costed row has no dividing line", async () => {
  timeline = { ...timeline, lanes: timeline.lanes.map((one) => ({ ...one, costUsd: null })) };
  await show();
  expect(container.textContent).not.toContain("No cost reported");
});

test("a group whose cost covers only some of its lanes says so", async () => {
  await show();
  await press("By team");
  expect(rows()[0]).toBe("shop-api: $0.75, 40 min at work, part of it reports no cost");
});

test("a lane with no provider is labelled Unknown provider", async () => {
  timeline = {
    ...timeline,
    lanes: [lane({ id: "z", name: "Z", provider: "", spans: [work(TO - 60 * MIN, 60)] })],
  };
  await show();
  await press("By provider");
  expect(rows()).toEqual(["Unknown provider: 1 h at work"]);
});

test("a server named like one of the office's words is not translated", async () => {
  timeline = {
    ...timeline,
    lanes: [
      lane({
        id: "z",
        name: "Z",
        spans: [work(TO - 60 * MIN, 60)],
        steps: [{ at: TO - 30 * MIN, kind: "tool", n: "mcp:Chat" }],
      }),
    ],
  };
  await show();
  await press("By kind of call");
  expect(rows()).toEqual(["MCP server: Chat: 1 call"]);
});

test("calls are shown from the lane's own counts, which cover steps not sent", async () => {
  timeline = {
    ...timeline,
    lanes: [
      lane({
        id: "z",
        name: "Z",
        spans: [work(TO - 60 * MIN, 60)],
        calls: { read: 900, "mcp:x": 3 },
      }),
    ],
  };
  await show();
  await press("By kind of call");
  expect(rows()).toEqual(["Reads: 900 calls", "MCP server: x: 3 calls"]);
});

test("By provider adds up its lanes and carries the provider's closest limit", async () => {
  await show();
  await press("By provider");
  expect(rows()).toEqual([
    "claude: $0.75, 40 min at work, part of it reports no cost",
    "Codex: 1 h at work, Week 82%",
  ]);
});

test("a provider that reports no limit shows none", async () => {
  usage = [];
  await show();
  await press("By provider");
  expect(rows()).toEqual([
    "claude: $0.75, 40 min at work, part of it reports no cost",
    "codex: 1 h at work",
  ]);
});

test("By team adds up the lanes of a team", async () => {
  await show();
  await press("By team");
  expect(rows()).toEqual([
    "shop-api: $0.75, 40 min at work, part of it reports no cost",
    "docs: 1 h at work",
  ]);
});

test("By day lists each of the seven days by time at work, today first", async () => {
  await show();
  await press("By day");
  const days = rows();
  expect(days).toHaveLength(7);
  expect(days[0]).toMatch(/: 40 min at work$/);
  expect(days.filter((day) => day!.endsWith(": 1 h at work"))).toHaveLength(1);
  expect(days.filter((day) => day!.endsWith(": under a minute at work"))).toHaveLength(5);
});

test("By day says its days are the 24 hours before now, and a span over an edge is split", async () => {
  timeline = {
    ...timeline,
    // Starts 30 minutes before the edge between today's window and yesterday's.
    lanes: [lane({ id: "z", name: "Z", spans: [work(TO - DAY_MS - 30 * MIN, 60)] })],
  };
  await show();
  await press("By day");
  expect(rows().slice(0, 2)).toEqual(["Mon: 30 min at work", "Sun: 30 min at work"]);
  expect(container.textContent).toContain(
    "Counted from what the office saw while it was open, in the 24 hours each bar ends.",
  );
});

test("lanes with nobody at work in the week show the empty text, not a header", async () => {
  timeline = { ...timeline, lanes: [lane({ id: "z", name: "Z" })] };
  await show();
  expect(container.textContent).toContain("Nobody was seen at work in the last seven days.");
  expect(container.textContent).not.toContain("What eats your plan");
});

test("By kind of call counts calls and says what is not costed", async () => {
  await show();
  await press("By kind of call");
  expect(rows()).toEqual([
    "Reads: 2 calls",
    "Edits: 1 call",
    "MCP server: github: 1 call",
    "Skill: review: 1 call",
  ]);
  expect(container.textContent).toContain(
    "Calls are counted, not costed: nothing reports a cost for an MCP server, a skill or a model, and a share of the weekly limit in money is not shown either.",
  );
});

test("the card prints the names it is sent: under Streamer mode the server has already made them a server and a skill", async () => {
  timeline = {
    ...timeline,
    lanes: timeline.lanes.map((one) => ({
      ...one,
      steps: one.steps.map((step) =>
        step.n === undefined
          ? step
          : { ...step, n: step.n.startsWith("mcp:") ? "mcp:a server" : "skill:a skill" },
      ),
    })),
  };
  await show();
  await press("By kind of call");
  expect(rows()).toContain("MCP server: a server: 1 call");
  expect(rows()).toContain("Skill: a skill: 1 call");
  expect(container.textContent).not.toContain("github");
});

test("a week with nobody in it says so", async () => {
  timeline = { ...timeline, lanes: [] };
  await show();
  expect(container.textContent).toContain("Nobody was seen at work in the last seven days.");
});
