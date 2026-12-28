import { describe, expect, test } from "vitest";
import {
  nextPace,
  paceText,
  planNote,
  plansInUse,
  providersOut,
  withoutAccounts,
  shortProviderName,
  planPace,
  soonestPace,
  type PaceTrack,
  type PlanUsage,
} from "./plan-usage.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 10, 26, 9, 0);

describe("planPace", () => {
  const earlier = { usedPct: 20, readAt: T0 };
  const resetsAt = T0 + 5 * HOUR;

  test("is the instant the window reaches 100% at the rate between the readings", () => {
    // 10 points in 30 minutes: the 70 left take 3.5 hours more.
    const later = { usedPct: 30, readAt: T0 + 30 * MIN, resetsAt };
    expect(planPace(earlier, later)).toBe(T0 + 30 * MIN + 3.5 * HOUR);
  });

  test("needs the readings at least 5 minutes apart", () => {
    const at = (minutes: number) => ({ usedPct: 30, readAt: T0 + minutes * MIN, resetsAt });
    expect(planPace(earlier, at(4))).toBeNull();
    expect(planPace(earlier, at(5))).not.toBeNull();
  });

  test("is nothing while the usage does not rise", () => {
    expect(planPace(earlier, { usedPct: 20, readAt: T0 + HOUR, resetsAt })).toBeNull();
    expect(planPace(earlier, { usedPct: 10, readAt: T0 + HOUR, resetsAt })).toBeNull();
  });

  test("is nothing for a pair whose usage fell", () => {
    expect(
      planPace({ usedPct: 50, readAt: T0 }, { usedPct: 40, readAt: T0 + HOUR, resetsAt }),
    ).toBeNull();
  });

  test("is nothing when the reset is not known", () => {
    expect(planPace(earlier, { usedPct: 30, readAt: T0 + HOUR, resetsAt: null })).toBeNull();
  });

  test("is nothing when the window resets first", () => {
    const soon = T0 + 2 * HOUR;
    // 10 points an hour: 100% is 7 hours after the later reading.
    expect(planPace(earlier, { usedPct: 30, readAt: T0 + HOUR, resetsAt: soon })).toBeNull();
    expect(planPace(earlier, { usedPct: 30, readAt: T0 + HOUR, resetsAt: T0 + 9 * HOUR })).toBe(
      T0 + 8 * HOUR,
    );
  });

  test("is nothing for a window already out, which the pill says in its own words", () => {
    const out = { usedPct: 100, readAt: T0 + HOUR, resetsAt };
    expect(planPace(earlier, out)).toBeNull();
    expect(planPace(earlier, { ...out, usedPct: 120 })).toBeNull();
  });
});

describe("the pace across readings", () => {
  const usage = (usedPct: number): PlanUsage[] => [
    {
      provider: "claude",
      name: "Claude",
      plan: null,
      windows: [{ id: "five", label: "5 hours", usedPct, resetsAt: T0 + 10 * HOUR }],
    },
  ];

  test("the first reading is kept as the earlier one and gives no pace", () => {
    const track = nextPace(new Map(), usage(20), T0);
    expect(soonestPace(track, usage(20))).toBeNull();
  });

  test("a reading under 5 minutes after the earlier one does not replace it", () => {
    let track: PaceTrack = nextPace(new Map(), usage(20), T0);
    track = nextPace(track, usage(22), T0 + 2 * MIN);
    track = nextPace(track, usage(30), T0 + 30 * MIN);
    // Against the reading at T0, not the one 2 minutes in: 10 points in 30 minutes.
    expect(soonestPace(track, usage(30))?.at).toBe(T0 + 30 * MIN + 3.5 * HOUR);
  });

  test("the pace lasts until the next reading that is 5 minutes later", () => {
    let track: PaceTrack = nextPace(new Map(), usage(20), T0);
    track = nextPace(track, usage(30), T0 + 30 * MIN);
    track = nextPace(track, usage(31), T0 + 32 * MIN);
    expect(soonestPace(track, usage(31))?.at).toBe(T0 + 30 * MIN + 3.5 * HOUR);
    track = nextPace(track, usage(31), T0 + 40 * MIN);
    expect(soonestPace(track, usage(31))).toBeNull();
  });

  test("the soonest across the providers that are given", () => {
    const two: PlanUsage[] = [
      ...usage(30),
      {
        provider: "codex",
        name: "Codex",
        plan: null,
        windows: [{ id: "week", label: "week", usedPct: 60, resetsAt: T0 + 10 * HOUR }],
      },
    ];
    const before = [
      usage(20)[0]!,
      { ...two[1]!, windows: [{ ...two[1]!.windows[0]!, usedPct: 40 }] },
    ];
    let track: PaceTrack = nextPace(new Map(), before, T0);
    track = nextPace(track, two, T0 + 30 * MIN);
    expect(soonestPace(track, two)).toEqual({
      at: T0 + 30 * MIN + HOUR,
      provider: "Codex",
      window: "week",
    });
    expect(soonestPace(track, [two[0]!])?.at).toBe(T0 + 30 * MIN + 3.5 * HOUR);
  });

  test("a window that left the readings is forgotten", () => {
    let track: PaceTrack = nextPace(new Map(), usage(20), T0);
    track = nextPace(track, [], T0 + HOUR);
    expect(track.size).toBe(0);
  });
});

describe("planNote with a pace", () => {
  const usage = (usedPct: number, name = "Claude"): PlanUsage[] => [
    {
      provider: "claude",
      name,
      plan: null,
      windows: [{ id: "five", label: "5 hours", usedPct, resetsAt: null }],
    },
  ];
  // Midday on the day before, so the pace's day is never the reading's.
  const now = new Date(2026, 10, 25, 12, 0).getTime();
  const out = new Date(2026, 10, 26, 14, 0).getTime();
  const codex = { at: out, provider: "Codex", window: "week" };

  test("is as before without a pace", () => {
    expect(planNote(usage(85))).toEqual({ text: "Claude 85%", tone: "warning" });
    expect(planNote(usage(85), null)).toEqual({ text: "Claude 85%", tone: "warning" });
    expect(planNote(usage(40))).toBeNull();
  });

  test("follows the closest limit, naming the provider and window it is about", () => {
    expect(planNote(usage(85), codex, now)).toEqual({
      text: `Claude 85% · Codex week: out by ${paceText(out)}`,
      tone: "warning",
    });
    expect(planNote(usage(96), codex, now)?.tone).toBe("danger");
  });

  test("names a provider once: the pace of the closest limit's own window is only its time", () => {
    const own = { at: out, provider: "Account Switcher (Taufik)", window: "5 hours" };
    expect(planNote(usage(94, "Account Switcher (Taufik)"), own, now)?.text).toBe(
      `Account Switcher 94% · out by ${paceText(out)}`,
    );
  });

  test("the pace of another window of the closest limit's provider names the window alone", () => {
    const weekly = { at: out, provider: "Claude", window: "Weekly · Fable" };
    expect(planNote(usage(85), weekly, now)?.text).toBe(
      `Claude 85% · Weekly · Fable: out by ${paceText(out)}`,
    );
  });

  test("a time later the same day is the time alone", () => {
    const today = new Date(2026, 10, 25, 17, 51).getTime();
    const own = { at: today, provider: "Claude", window: "5 hours" };
    expect(planNote(usage(94), own, now)?.text).toBe("Claude 94% · out by 17:51");
    expect(paceText(today, now)).toBe("17:51");
    expect(paceText(out, now)).toBe(paceText(out));
  });

  test("is the whole note, in the warning tone, when no limit is near yet", () => {
    expect(planNote(usage(40), codex, now)).toEqual({
      text: `Codex week: out by ${paceText(out)}`,
      tone: "warning",
    });
    expect(planNote([], codex, now)?.tone).toBe("warning");
  });

  test("a limit that is out says so, and the pace of another follows", () => {
    expect(planNote(usage(100))).toEqual({ text: "Out of Claude", tone: "danger" });
    expect(planNote(usage(100), codex, now)?.text).toBe(
      `Out of Claude · Codex week: out by ${paceText(out)}`,
    );
  });
});

describe("paceText", () => {
  test("is the weekday and the 24-hour time in the device's zone", () => {
    const at = Date.UTC(2026, 10, 26, 14, 0);
    const text = paceText(at);
    const date = new Date(at);
    expect(text).toContain(date.toLocaleDateString(undefined, { weekday: "short" }));
    expect(text).toMatch(/\d{1,2}:\d{2}$/);
  });
});

test("the time at 00:05 reads 00:05, not 24:05", () => {
  const at = new Date(2026, 10, 27, 0, 5).getTime();
  expect(paceText(at)).toMatch(/00:05$/);
});

describe("the pill's plans", () => {
  const plan = (provider: string, name: string, usedPct: number): PlanUsage => ({
    provider,
    name,
    plan: null,
    windows: [{ id: "five", label: "5 hours", usedPct, resetsAt: null }],
  });
  const claude = plan("claude", "Claude", 40);
  const codex = plan("codex", "Codex", 100);

  test("a provider nobody here uses is left out", () => {
    expect(plansInUse([claude, codex], ["claude"])).toEqual([claude]);
    expect(plansInUse([codex], [])).toEqual([]);
    expect(planNote(plansInUse([claude, codex], ["claude"]))).toBeNull();
  });

  test("a profile of a provider uses its plan", () => {
    expect(plansInUse([claude, codex], ["claude-work"])).toEqual([claude]);
  });

  test("of a source's accounts the one with the most room speaks: out only when all are", () => {
    const spare = plan("account-switcher", "Account Switcher (a@b.co)", 100);
    const room = plan("account-switcher", "Account Switcher (c@d.co)", 85);
    expect(plansInUse([spare, room], ["claude"])).toEqual([
      { ...room, accountsOut: { out: 1, of: 2 } },
    ]);
    expect(plansInUse([spare, room], ["opencode"])).toEqual([]);
    expect(planNote(plansInUse([spare, spare], ["codex"]))?.text).toBe("Out of Account Switcher");
    expect(planNote(plansInUse([spare], ["codex"]))?.text).toBe("Out of Account Switcher");
  });

  test("OpenCode Go pays for OpenCode, and a plan no provider here matches is not spoken of", () => {
    const go = plan("opencode-go", "OpenCode Go", 100);
    expect(planNote(plansInUse([go], ["opencode"]))?.text).toBe("Out of OpenCode Go");
    expect(plansInUse([go], ["claude"])).toEqual([]);
    expect(plansInUse([plan("bddevlab", "BDDevLab", 100)], ["claude", "opencode"])).toEqual([]);
  });

  test("some accounts out is a warning that counts them, whatever room the others have", () => {
    const account = (name: string, pct: number) =>
      plan("account-switcher", `Account Switcher (${name})`, pct);
    const note = { text: "Account Switcher: 2 of 3 out", tone: "warning" };
    for (const left of [10, 85, 97]) {
      const usage = [account("a", 100), account("b", 100), account("c", left)];
      expect(planNote(plansInUse(usage, ["claude"]))).toEqual(note);
      // The note stands alone: a pace is not added to it.
      const pace = { at: 0, provider: "Account Switcher", window: "5 hours" };
      expect(planNote(plansInUse(usage, ["claude"]), pace, 0)).toEqual(note);
    }
  });

  test("another plan that is out or nearly gone is said before the count", () => {
    const usage = [
      plan("account-switcher", "Account Switcher (a)", 100),
      plan("account-switcher", "Account Switcher (b)", 10),
    ];
    const inUse = ["claude", "codex"];
    expect(planNote(plansInUse([...usage, codex], inUse))?.text).toBe("Out of Codex");
    expect(planNote(plansInUse([...usage, plan("codex", "Codex", 85)], inUse))?.text).toBe(
      "Account Switcher: 1 of 2 out",
    );
  });

  test("on the floor a source is out only when every one of its accounts is", () => {
    const out = plan("account-switcher", "Account Switcher", 100);
    const room = plan("account-switcher", "Account Switcher", 10);
    expect([...providersOut([out, room], 0).keys()]).toEqual([]);
    expect([...providersOut([room, out], 0).keys()]).toEqual([]);
    expect([...providersOut([out, out, codex], 0).keys()]).toEqual(["account-switcher", "codex"]);
  });

  test("the pill has the short name, and the account only in the full one", () => {
    const own = plan("claude", "Claude (someone@example.com)", 100);
    expect(planNote([own])).toEqual({
      text: "Out of Claude",
      tone: "danger",
      account: "someone@example.com",
    });
    expect(shortProviderName("Claude (someone@example.com)")).toBe("Claude");
    expect(shortProviderName("Claude")).toBe("Claude");
  });
});

/** The account switcher's limits as Paseo lists them: a dashboard names each account's own. */
const SWITCHED: PlanUsage = {
  provider: "account-switcher",
  name: "Account Switcher (Acme gateway)",
  plan: null,
  windows: [
    { id: "weekly-ana-acme.test", label: "Weekly · ana@acme.test", usedPct: 90, resetsAt: null },
    { id: "weekly-ben-putra", label: "Weekly · Ben Putra", usedPct: 10, resetsAt: null },
    { id: "weekly-ben-putra:2", label: "Weekly · Ben Putra", usedPct: 10, resetsAt: null },
    {
      id: "team-5-hours-ana-acme.test",
      label: "Team · 5 hours · ana@acme.test",
      usedPct: 1,
      resetsAt: null,
    },
    // Not accounts: a model's window (its id carries the period), a quota name, a response slot.
    { id: "weekly-sonnet:weekly", label: "Weekly · sonnet", usedPct: 2, resetsAt: null },
    { id: "weekly-fable:window:2", label: "Weekly · Fable", usedPct: 2, resetsAt: null },
    { id: "codex-monthly-credits", label: "codex · monthly credits", usedPct: 3, resetsAt: null },
    { id: "codex", label: "codex · primary", usedPct: 4, resetsAt: null },
    { id: "five_hour", label: "5-hour", usedPct: 5, resetsAt: null },
  ],
};

describe("no account in the account switcher's limit names", () => {
  test("the owner part of a label and its id becomes a number", () => {
    const [one] = withoutAccounts([SWITCHED]);
    expect(one?.windows.map((window) => [window.id, window.label])).toEqual([
      ["weekly-1", "Weekly · 1"],
      ["weekly-2", "Weekly · 2"],
      ["weekly-3", "Weekly · 3"],
      ["team-5-hours-1", "Team · 5 hours · 1"],
      ["weekly-sonnet:weekly", "Weekly · sonnet"],
      ["weekly-fable:window:2", "Weekly · Fable"],
      ["codex-monthly-credits", "codex · monthly credits"],
      ["codex", "codex · primary"],
      ["five_hour", "5-hour"],
    ]);
    // The client cleans what the server already cleaned: the numbers stay.
    expect(withoutAccounts(withoutAccounts([SWITCHED]))).toEqual(withoutAccounts([SWITCHED]));
  });

  test("another source's limits keep their names", () => {
    const other: PlanUsage = {
      ...SWITCHED,
      provider: "minimax",
      name: "MiniMax",
      windows: [{ id: "m1", label: "MiniMax-M2 · Interval", usedPct: 1, resetsAt: null }],
    };
    expect(withoutAccounts([other])).toEqual([other]);
  });

  test("neither the pill nor its pace note names one", () => {
    const usage = withoutAccounts([SWITCHED]);
    const pace = { at: 0, provider: "Account Switcher", window: usage[0]?.windows[1]?.label ?? "" };
    expect(planNote(usage, pace, 0)?.text).toContain("Weekly · 2");
    expect(JSON.stringify([usage, planNote(usage, pace, 0)])).not.toMatch(/acme|Ben|Putra/);
  });
});
