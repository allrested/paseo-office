import { expect, test } from "vitest";
import {
  FLOOR_PLANS,
  JIRA_KEY,
  officeDeviceSettings,
  officeHostSettings,
  officeBoardsSettings,
  officeLanguageSettings,
  parseKeys,
  SENTRY_SLUG,
  stickyNotesOf,
} from "./settings.js";

const TELEGRAM_DEFAULTS = {
  telegramChat: "",
  telegramUsers: [],
  telegramNeeds: true,
  telegramStalled: false,
  telegramDone: true,
  telegramIncidents: true,
  telegramPlan: true,
  telegramCold: false,
  telegramLands: "backlog",
};
const WEATHER_DEFAULTS = { weatherMode: "off", weatherManual: "season", weatherUrl: "" };
const INCIDENT_DEFAULTS = {
  jiraProjects: "",
  jiraTypes: "Bug",
  sentryOrg: "",
  sentryProjects: "",
  sentryUrl: "https://sentry.io",
  awsProfile: "",
  awsRegion: "",
  awsLogGroups: "",
  awsLogPattern: "ERROR",
};

function hostIssues(values: Record<string, unknown>): string[] {
  const parsed = officeHostSettings.schema.safeParse(values);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
}

/** As the daemon reads a stored document of an older version: migrate, then parse. */
async function upgraded(stored: Record<string, unknown>, fromVersion: number): Promise<unknown> {
  const migrated = await officeHostSettings.migrate?.(stored, fromVersion);
  return officeHostSettings.schema.parseAsync(migrated);
}

const SUNDAY_TO_THURSDAY = [0, 1, 2, 3, 4];

/** A document from before the floor plan was a setting draws the company floor, as its scene always did. */
const COMPANY = {
  archiveOnDeparture: false,
  floorPlan: "pro",
  streamerMode: true,
  historyVault: false,
  pinnedNotes: "",
  cacheClock: "1h",
  chatCulture: "international",
  planHidden: [],
  awsProfile: "",
  awsRegion: "",
  awsLogGroups: "",
  awsLogPattern: "ERROR",
  stickyNotes: "",
  rosterOn: false,
  rosterEdition: 0,
  uiCards: false,
  keepWatching: false,
  loopGuard: false,
  warnBeforeClash: false,
  agentModels: {},
  undoTurn: false,
  notifyUrl: "",
  notifyLevel: "danger",
  hermesTarget: "",
  teams: [],
  autoStart: false,
  autoStartUnderPct: 70,
  autoStartAtOnce: 3,
  autoStartPerDay: 10,
  jiraIntakeJql: "",
  intakeLands: "backlog",
  intakeWriteBack: false,
  intakeAutoStart: false,
  githubIntakeRepos: [],
  githubIntakeSearch: "label:agent is:open",
  ...TELEGRAM_DEFAULTS,
  ...WEATHER_DEFAULTS,
  handOverWhenOut: false,
  macCleanup: false,
  helperProvider: "",
  helperModel: "",
};

test("version 1 settings keep their Agent tools choice and have no notes folder", async () => {
  expect(await upgraded({ agentTools: false }, 1)).toEqual({
    agentTools: false,
    notesFolder: "",
    notesTimeZone: "",
    notesMode: "",
    notesDays: SUNDAY_TO_THURSDAY,
    ...INCIDENT_DEFAULTS,
    ...COMPANY,
  });
});

test("host settings: version 2 values stay and the incident fields take their defaults", async () => {
  const stored = { agentTools: false, notesFolder: "/n", notesTimeZone: "" };
  expect(await upgraded(stored, 2)).toEqual({
    ...stored,
    // The writer's mode came later: a document without it has none set.
    notesMode: "",
    notesDays: SUNDAY_TO_THURSDAY,
    ...INCIDENT_DEFAULTS,
    ...COMPANY,
  });
});

test("a version 3 document keeps its values and its Sunday to Thursday notes", async () => {
  const stored = {
    agentTools: false,
    notesFolder: "/n",
    notesTimeZone: "Asia/Riyadh",
    notesMode: "",
    jiraProjects: "SHOP",
    jiraTypes: "Bug",
    sentryOrg: "acme",
    sentryProjects: "web",
    sentryUrl: "https://sentry.acme.dev",
  };
  expect(officeHostSettings.version).toBe(24);
  expect(await upgraded(stored, 3)).toEqual({
    ...stored,
    notesDays: SUNDAY_TO_THURSDAY,
    ...COMPANY,
  });
});

test("a version 4 document without a floor plan keeps its values and draws the company floor", async () => {
  const stored = {
    agentTools: false,
    notesFolder: "/n",
    notesTimeZone: "Asia/Riyadh",
    notesMode: "",
    notesDays: [1, 3],
    jiraProjects: "SHOP",
    jiraTypes: "Bug",
    sentryOrg: "acme",
    sentryProjects: "web",
    sentryUrl: "https://sentry.acme.dev",
  };
  expect(officeHostSettings.version).toBe(24);
  expect(await upgraded(stored, 4)).toEqual({ ...stored, ...COMPANY });
});

test("automatic archiving requires opt-in on new and existing hosts", async () => {
  expect(officeHostSettings.schema.parse({}).archiveOnDeparture).toBe(false);
  expect(await upgraded({ agentTools: true }, 6)).toMatchObject({ archiveOnDeparture: false });
  expect(officeHostSettings.schema.parse({ archiveOnDeparture: true }).archiveOnDeparture).toBe(
    true,
  );
});

test("a host with no settings draws the company floor", () => {
  expect(officeHostSettings.schema.parse({})).toMatchObject({ floorPlan: "pro" });
});

test("the cozy room is kept, and only these plans are offered yet", async () => {
  expect(hostIssues({ floorPlan: "cozy" })).toEqual([]);
  expect(await upgraded({ floorPlan: "cozy" }, 4)).toMatchObject({ floorPlan: "cozy" });
  expect(FLOOR_PLANS).toEqual(["pro", "cozy", "hq"]);
});

test("a plan this build does not know reads as the company floor and the rest is kept", async () => {
  const stored = {
    agentTools: false,
    notesFolder: "/n",
    notesTimeZone: "Asia/Riyadh",
    notesMode: "",
    notesDays: [1, 3],
    jiraProjects: "SHOP",
    jiraTypes: "Bug",
    sentryOrg: "acme",
    sentryProjects: "web",
    sentryUrl: "https://sentry.acme.dev",
  };
  for (const floorPlan of ["future-plan", "", 3, null]) {
    expect(await upgraded({ ...stored, floorPlan }, 4)).toEqual({ ...stored, ...COMPANY });
  }
});

test("a document with its own days keeps them", async () => {
  const stored = { notesFolder: "/n", notesDays: [1, 3] };
  expect(await upgraded(stored, 3)).toMatchObject({ notesDays: [1, 3] });
  expect(officeHostSettings.schema.parse({ notesDays: [] })).toMatchObject({ notesDays: [] });
});

test("a host with no settings writes its notes Monday to Friday", () => {
  expect(officeHostSettings.schema.parse({})).toMatchObject({ notesDays: [1, 2, 3, 4, 5] });
});

test("the notes days are stored in order", () => {
  expect(officeHostSettings.schema.parse({ notesDays: [5, 0, 3] })).toMatchObject({
    notesDays: [0, 3, 5],
  });
});

test("a day that is not 0 to 6, or is there twice, is refused", () => {
  const notWeekday = (day: number) => [`${day} is not a day from 0 (Sunday) to 6 (Saturday)`];
  expect(hostIssues({ notesDays: [1, 7] })).toEqual(notWeekday(7));
  expect(hostIssues({ notesDays: [-1] })).toEqual(notWeekday(-1));
  expect(hostIssues({ notesDays: [1.5] })).toEqual(notWeekday(1.5));
  expect(hostIssues({ notesDays: [3, 1, 3] })).toEqual(["3 is there twice"]);
  expect(hostIssues({ notesDays: [0, 6] })).toEqual([]);
});

test("a Jira list with a bad key is refused", () => {
  expect(hostIssues({ jiraProjects: "SHOP, shop" })).toEqual(['"shop" is not a Jira project key']);
  expect(hostIssues({ jiraProjects: "SHOP, QA_2" })).toEqual([]);
});

test("a Sentry list with a bad slug is refused", () => {
  expect(hostIssues({ sentryProjects: "web, Bad Slug" })).toEqual([
    '"Bad Slug" is not a Sentry project slug',
  ]);
  expect(hostIssues({ sentryProjects: "web, api_2, back-end" })).toEqual([]);
});

test("a Sentry organisation that is not one slug is refused", () => {
  expect(hostIssues({ sentryOrg: "acme, other" })).toEqual([
    '"acme, other" is not a Sentry organisation slug',
  ]);
  expect(hostIssues({ sentryOrg: "acme" })).toEqual([]);
});

test("the Sentry address must be https off loopback", () => {
  const refused = (_address: string) => [
    "That is not an https address (plain http only on this machine)",
  ];
  expect(hostIssues({ sentryUrl: "http://sentry.example.com" })).toEqual(
    refused("http://sentry.example.com"),
  );
  expect(hostIssues({ sentryUrl: "sentry.example.com" })).toEqual(refused("sentry.example.com"));
  expect(hostIssues({ sentryUrl: "" })).toEqual(refused(""));
  expect(hostIssues({ sentryUrl: "ftp://127.0.0.1" })).toEqual(refused("ftp://127.0.0.1"));
  expect(hostIssues({ sentryUrl: "https://sentry.example.com" })).toEqual([]);
  expect(hostIssues({ sentryUrl: "http://127.0.0.1:9000" })).toEqual([]);
  expect(hostIssues({ sentryUrl: "http://127.1.2.3:9000" })).toEqual([]);
  expect(hostIssues({ sentryUrl: "http://localhost:9000" })).toEqual([]);
  expect(hostIssues({ sentryUrl: "http://[::1]:9000" })).toEqual([]);
});

test("parseKeys trims and drops empty entries", () => {
  expect(parseKeys(" SHOP , ,QA ", JIRA_KEY)).toEqual(["SHOP", "QA"]);
  expect(parseKeys("", SENTRY_SLUG)).toEqual([]);
});

test("device settings: version 1 values stay and rungIncidents is {}", async () => {
  const stored = { threeD: false, view: "2d" };
  const migrated = await officeDeviceSettings.migrate?.(stored, 1);
  expect(officeDeviceSettings.version).toBe(2);
  expect(await officeDeviceSettings.schema.parseAsync(migrated)).toEqual({
    ...stored,
    rungIncidents: {},
    sound: false,
  });
});

test("device settings: a version 2 document is valid as it is and has no last agent", async () => {
  const stored = { threeD: true, view: "list", rungIncidents: { "SHOP-1": 5 } };
  const migrated = await officeDeviceSettings.migrate?.(stored, 2);
  expect(officeDeviceSettings.version).toBe(2);
  expect(await officeDeviceSettings.schema.parseAsync(migrated)).toEqual({
    ...stored,
    sound: false,
  });
});

test("device settings keep the last agent's provider and model", async () => {
  const stored = {
    threeD: true,
    rungIncidents: {},
    lastAgent: { provider: "claude", model: "opus" },
  };
  expect(await officeDeviceSettings.schema.parseAsync(stored)).toEqual({ ...stored, sound: false });
  expect(officeDeviceSettings.schema.safeParse({ lastAgent: { provider: "claude" } }).success).toBe(
    false,
  );
});

test("a device document without sound has it off, and one with it keeps it", async () => {
  expect(officeDeviceSettings.version).toBe(2);
  expect(officeDeviceSettings.schema.parse({ threeD: true })).toMatchObject({ sound: false });
  expect(officeDeviceSettings.schema.parse({ sound: true })).toMatchObject({ sound: true });
});

test("a host that never set the weather has it off, following the season, with no address", async () => {
  expect(officeHostSettings.schema.parse({})).toMatchObject(WEATHER_DEFAULTS);
  // A document of the version before this one (read its number in settings.ts) parses to the same.
  expect(await upgraded({ agentTools: true }, officeHostSettings.version - 1)).toMatchObject(
    WEATHER_DEFAULTS,
  );
});

test("the weather mode and the hand-picked choice are from their lists", () => {
  expect(hostIssues({ weatherMode: "radar" })).not.toEqual([]);
  expect(hostIssues({ weatherManual: "snow" })).not.toEqual([]);
  expect(hostIssues({ weatherMode: "service", weatherManual: "storm" })).toEqual([]);
});

test("the weather address is empty, https, or http on this machine", () => {
  const refused = ["That is not an https address (plain http only on this machine)"];
  expect(hostIssues({ weatherUrl: "" })).toEqual([]);
  expect(hostIssues({ weatherUrl: "https://weather.example.test/v1/forecast?x=1" })).toEqual([]);
  expect(hostIssues({ weatherUrl: "http://127.0.0.1:9000/weather.json" })).toEqual([]);
  expect(hostIssues({ weatherUrl: "http://localhost:9000/weather.json" })).toEqual([]);
  expect(hostIssues({ weatherUrl: "http://[::1]:9000/weather.json" })).toEqual([]);
  expect(hostIssues({ weatherUrl: "http://weather.example.test/x" })).toEqual(refused);
  expect(hostIssues({ weatherUrl: "weather.example.test" })).toEqual(refused);
  expect(hostIssues({ weatherUrl: "ftp://127.0.0.1/x" })).toEqual(refused);
});

test("the weather address is checked in every mode, and its refusal does not hold it", () => {
  const secret = "http://weather.example.test/x?apikey=SECRET";
  for (const weatherMode of ["off", "manual", "service"]) {
    const issues = hostIssues({ weatherMode, weatherUrl: secret });
    expect(issues).toHaveLength(1);
    expect(issues[0]).not.toContain("SECRET");
    expect(issues[0]).not.toContain("weather.example.test");
  }
});

test("the language choice is a separate device document with Automatic as its default", () => {
  const setting = officeLanguageSettings;
  expect(setting.id).toBe("office-language");
  expect(setting.scope).toBe("device");
  expect(setting.schema.parse({})).toEqual({ choice: "auto" });
  for (const choice of ["auto", "en", "vi", "th", "id"])
    expect(setting.schema.parse({ choice })).toEqual({ choice });
  for (const choice of ["fr", 1]) expect(setting.schema.safeParse({ choice }).success).toBe(false);
});

test("the boards' layouts are a separate device document: the lobby a kanban, the rooms a list", () => {
  const setting = officeBoardsSettings;
  expect(setting.id).toBe("office-boards");
  expect(setting.scope).toBe("device");
  expect(setting.schema.parse({})).toEqual({ lobby: "kanban", rooms: "list" });
  expect(setting.schema.parse({ lobby: "list", rooms: "kanban" })).toEqual({
    lobby: "list",
    rooms: "kanban",
  });
  expect(setting.schema.safeParse({ lobby: "grid" }).success).toBe(false);
});

test("the street is optional and preserves either explicit device choice", () => {
  expect(officeDeviceSettings.schema.parse({})).not.toHaveProperty("street");
  for (const street of [false, true])
    expect(officeDeviceSettings.schema.parse({ street }).street).toBe(street);
});

test("sticky notes are the setting's text split at ; and cut to what the board holds", () => {
  expect(stickyNotesOf("")).toEqual([]);
  expect(stickyNotesOf(" Ship 0.3.0 ; ;Call the bank\nthree;four;five")).toEqual([
    "Ship 0.3.0",
    "Call the bank",
    "three",
    "four",
  ]);
  expect(stickyNotesOf("x".repeat(90))[0]).toHaveLength(60);
  expect(officeHostSettings.schema.parse({})).toMatchObject({
    streamerMode: true,
    stickyNotes: "",
  });
});

test("the team chat writes for any office until a host chooses, and an unknown choice does too", () => {
  expect(officeHostSettings.schema.parse({}).chatCulture).toBe("international");
  expect(officeHostSettings.schema.parse({ chatCulture: "indonesian" }).chatCulture).toBe(
    "indonesian",
  );
  expect(officeHostSettings.schema.parse({ chatCulture: "martian" }).chatCulture).toBe(
    "international",
  );
});

test("AWS values that could not be CLI arguments are refused", () => {
  const { schema } = officeHostSettings;
  const good = {
    awsProfile: "nprd",
    awsRegion: "ap-southeast-1",
    awsLogGroups: "/aws/lambda/pay, app.errors#1",
  };
  expect(schema.safeParse(good).success).toBe(true);
  expect(schema.safeParse({ awsProfile: "--debug" }).success).toBe(false);
  expect(schema.safeParse({ awsRegion: "singapore" }).success).toBe(false);
  expect(schema.safeParse({ awsLogGroups: "ok, -bad" }).success).toBe(false);
  const many = Array.from({ length: 11 }, (_, index) => `g${index}`).join(",");
  expect(schema.safeParse({ awsLogGroups: many }).success).toBe(false);
});

test("the roster is off and empty until the owner writes it, and a bad team is refused", () => {
  const defaults = officeHostSettings.schema.parse({});
  expect(defaults.rosterOn).toBe(false);
  expect(defaults.rosterEdition).toBe(0);
  expect(defaults.teams).toEqual([]);
  const twice = officeHostSettings.schema.safeParse({
    teams: [
      { id: "t1", name: "GO-DEV", members: [] },
      { id: "t2", name: "GO-DEV", members: [] },
    ],
  });
  expect(twice.success).toBe(false);
  expect(officeHostSettings.version).toBe(24);
});

test("starting by itself is off, with its three numbers, and a number out of range is refused", async () => {
  const defaults = officeHostSettings.schema.parse({});
  expect(defaults).toMatchObject({
    autoStart: false,
    autoStartUnderPct: 70,
    autoStartAtOnce: 3,
    autoStartPerDay: 10,
  });
  // A version 13 document starts with it off.
  expect(await upgraded({ agentTools: true, undoTurn: true }, 13)).toMatchObject({
    undoTurn: true,
    autoStart: false,
    autoStartUnderPct: 70,
  });
  const schema = officeHostSettings.schema;
  expect(
    schema.safeParse({ autoStartUnderPct: 10, autoStartAtOnce: 1, autoStartPerDay: 1 }).success,
  ).toBe(true);
  expect(
    schema.safeParse({ autoStartUnderPct: 100, autoStartAtOnce: 20, autoStartPerDay: 200 }).success,
  ).toBe(true);
  for (const bad of [
    { autoStartUnderPct: 9 },
    { autoStartUnderPct: 101 },
    { autoStartUnderPct: 70.5 },
    { autoStartAtOnce: 0 },
    { autoStartAtOnce: 21 },
    { autoStartPerDay: 0 },
    { autoStartPerDay: 201 },
  ]) {
    expect(schema.safeParse(bad).success).toBe(false);
  }
});

test("the Jira intake is off with no JQL, lands in the backlog, writes nothing back, and a JQL over 1,000 characters is refused", async () => {
  const defaults = officeHostSettings.schema.parse({});
  expect(defaults).toMatchObject({
    jiraIntakeJql: "",
    intakeLands: "backlog",
    intakeWriteBack: false,
    intakeAutoStart: false,
  });
  // A version 14 document starts with it off.
  expect(await upgraded({ agentTools: true, autoStart: true }, 14)).toMatchObject({
    autoStart: true,
    jiraIntakeJql: "",
    intakeLands: "backlog",
    intakeWriteBack: false,
  });
  const schema = officeHostSettings.schema;
  expect(
    schema.safeParse({
      jiraIntakeJql: "j".repeat(1_000),
      intakeLands: "todo",
      intakeWriteBack: true,
    }).success,
  ).toBe(true);
  expect(schema.safeParse({ jiraIntakeJql: "j".repeat(1_001) }).success).toBe(false);
  expect(schema.safeParse({ intakeLands: "done" }).success).toBe(false);
  expect(officeHostSettings.version).toBe(24);
});

test("the GitHub intake has no repository, searches label:agent is:open, and a version 15 document starts so", async () => {
  expect(officeHostSettings.schema.parse({})).toMatchObject({
    githubIntakeRepos: [],
    githubIntakeSearch: "label:agent is:open",
  });
  expect(await upgraded({ agentTools: true, intakeAutoStart: true }, 15)).toMatchObject({
    intakeAutoStart: true,
    githubIntakeRepos: [],
    githubIntakeSearch: "label:agent is:open",
  });
});

test("GitHub repositories are owner/repo with no leading dash, at most 10, none twice; the search is one line of 200 that does not start with a dash", () => {
  expect(hostIssues({ githubIntakeRepos: ["acme/web", "Acme-Co/web.app_2"] })).toEqual([]);
  for (const bad of ["-evil/x", "acme", "acme/web extra", "a/b/c", "/x", "acme/", "--web/x"]) {
    expect(hostIssues({ githubIntakeRepos: [bad] })).toEqual([
      `"${bad}" is not a GitHub repository as owner/repo`,
    ]);
  }
  expect(hostIssues({ githubIntakeRepos: ["acme/web", "ACME/Web"] })).toEqual([
    '"ACME/Web" is there twice',
  ]);
  const eleven = Array.from({ length: 11 }, (_, index) => `acme/repo${index}`);
  expect(hostIssues({ githubIntakeRepos: eleven })).toEqual(["At most 10 repositories"]);
  expect(hostIssues({ githubIntakeRepos: eleven.slice(0, 10) })).toEqual([]);
  expect(hostIssues({ githubIntakeSearch: "-label:in-office" })).toEqual([
    "The search must not start with a dash",
  ]);
  expect(hostIssues({ githubIntakeSearch: "  --web" })).toEqual([
    "The search must not start with a dash",
  ]);
  expect(hostIssues({ githubIntakeSearch: "label:agent -label:in-office" })).toEqual([]);
  expect(officeHostSettings.schema.safeParse({ githubIntakeSearch: "x".repeat(201) }).success).toBe(
    false,
  );
  expect(officeHostSettings.schema.safeParse({ githubIntakeSearch: "x".repeat(200) }).success).toBe(
    true,
  );
});

test("a GitHub search that names a repository, organisation or user is refused", () => {
  const refused = ["The search cannot name a repository: list it above"];
  for (const search of [
    "label:agent repo:acme/api",
    "REPO:acme/api label:x",
    "label:x org:acme",
    "user:me is:open",
    "label:x -repo:acme/api",
    "(repo:acme/api OR label:x)",
  ]) {
    expect(hostIssues({ githubIntakeSearch: search }), search).toEqual(refused);
  }
  for (const search of [
    "label:agent is:open",
    "label:repo:x",
    "title:myrepo:thing",
    "in:title user",
  ]) {
    expect(hostIssues({ githubIntakeSearch: search }), search).toEqual([]);
  }
});

test("Telegram has no chat and no user, tells what needs you, is done, incidents and plans, and a version 16 document starts so", async () => {
  expect(officeHostSettings.version).toBe(24);
  expect(officeHostSettings.schema.parse({})).toMatchObject(TELEGRAM_DEFAULTS);
  expect(await upgraded({ agentTools: true, githubIntakeRepos: ["acme/web"] }, 16)).toMatchObject({
    githubIntakeRepos: ["acme/web"],
    ...TELEGRAM_DEFAULTS,
  });
  expect(hostIssues({ telegramLands: "todo" })).toEqual([]);
  expect(officeHostSettings.schema.safeParse({ telegramLands: "done" }).success).toBe(false);
});

test("the Telegram chat is digits with an optional leading minus, and each user id is digits, at most 20", () => {
  for (const chat of ["", "123456789", "-1001234567890"]) {
    expect(hostIssues({ telegramChat: chat }), chat).toEqual([]);
  }
  for (const chat of ["@office", "12 34", "--1", "1-2", "-", "x".repeat(10)]) {
    expect(hostIssues({ telegramChat: chat }), chat).toEqual([
      `"${chat}" is not a Telegram chat id`,
    ]);
  }
  expect(hostIssues({ telegramChat: "1".repeat(33) })).toEqual([
    `"${"1".repeat(33)}" is not a Telegram chat id`,
  ]);
  expect(hostIssues({ telegramUsers: ["123", "4567890123", "9".repeat(20)] })).toEqual([]);
  for (const user of ["-123", "@me", "", "12a", "0", "0123", "1".repeat(21)]) {
    expect(hostIssues({ telegramUsers: [user] }), user).toEqual([
      `"${user}" is not a Telegram user id`,
    ]);
  }
  const ids = Array.from({ length: 21 }, (_, index) => String(1000 + index));
  expect(hostIssues({ telegramUsers: ids })).toEqual(["At most 20 user ids"]);
  expect(hostIssues({ telegramUsers: ids.slice(0, 20) })).toEqual([]);
});

test("handing over when a plan runs out is off, and a version 17 document starts so", async () => {
  expect(officeHostSettings.version).toBe(24);
  expect(officeHostSettings.schema.parse({}).handOverWhenOut).toBe(false);
  expect(await upgraded({ agentTools: true, telegramChat: "123" }, 17)).toMatchObject({
    telegramChat: "123",
    handOverWhenOut: false,
  });
  expect(officeHostSettings.schema.safeParse({ handOverWhenOut: true }).success).toBe(true);
  expect(officeHostSettings.schema.safeParse({ handOverWhenOut: "yes" }).success).toBe(false);
});

test("telling Telegram of a session about to go cold is off, and a version 18 document starts so", async () => {
  expect(officeHostSettings.version).toBe(24);
  expect(officeHostSettings.schema.parse({}).telegramCold).toBe(false);
  expect(await upgraded({ agentTools: true, telegramPlan: false }, 18)).toMatchObject({
    telegramPlan: false,
    telegramCold: false,
  });
  expect(officeHostSettings.schema.safeParse({ telegramCold: true }).success).toBe(true);
  expect(officeHostSettings.schema.safeParse({ telegramCold: "yes" }).success).toBe(false);
});

test("the Hermes target is empty, a version 19 document starts so, and only what hermes send takes is saved", async () => {
  expect(officeHostSettings.version).toBe(24);
  expect(officeHostSettings.schema.parse({}).hermesTarget).toBe("");
  expect(await upgraded({ agentTools: true, notifyLevel: "warning" }, 19)).toMatchObject({
    notifyLevel: "warning",
    hermesTarget: "",
  });
  // A platform, or a platform and a chat, a channel by its name, or a chat and its thread.
  for (const target of [
    "telegram",
    "telegram:-1001234567890:17585",
    "discord:#ops",
    "slack:C0123ABCD",
    "signal:+15551234567",
    "whatsapp:GROUP@g.us",
    "matrix:!room:example.org",
    "telegram:Team chat",
  ]) {
    expect(hostIssues({ hermesTarget: target }), target).toEqual([]);
  }
  // It goes onto a command line: a letter first, so it is never read as an option of hermes send.
  for (const target of [
    "-t",
    "--list",
    ":x",
    "telegram:",
    "tele gram",
    " telegram",
    "telegram:a\nb",
    "telegram:\u0000",
    "telegram:a\u2028b",
    "x".repeat(41),
    `telegram:${"x".repeat(161)}`,
  ]) {
    expect(hostIssues({ hermesTarget: target }), JSON.stringify(target)).toEqual([
      "Not a platform, or a platform and a chat, as hermes send takes it",
    ]);
  }
});

test("Warn before a clash is off, and a version 20 document starts so", async () => {
  expect(officeHostSettings.schema.parse({}).warnBeforeClash).toBe(false);
  expect(await upgraded({ agentTools: true, loopGuard: true }, 20)).toMatchObject({
    loopGuard: true,
    warnBeforeClash: false,
  });
  expect(officeHostSettings.schema.safeParse({ warnBeforeClash: true }).success).toBe(true);
  expect(officeHostSettings.schema.safeParse({ warnBeforeClash: "yes" }).success).toBe(false);
});

test("the model for agents the office starts is empty, and a version 21 document starts so", async () => {
  expect(officeHostSettings.version).toBe(24);
  expect(officeHostSettings.schema.parse({}).agentModels).toEqual({});
  expect(await upgraded({ warnBeforeClash: true }, 21)).toMatchObject({
    warnBeforeClash: true,
    agentModels: {},
  });
  const set = { agentModels: { claude: "opus" } };
  expect(officeHostSettings.schema.parse(set).agentModels).toEqual({ claude: "opus" });
  expect(officeHostSettings.schema.safeParse({ agentModels: { claude: 3 } }).success).toBe(false);
});

test("agentModels bounds a provider id, a model id and the number of entries at 50", () => {
  const parse = (agentModels: Record<string, string>) =>
    officeHostSettings.schema.safeParse({ agentModels }).success;
  expect(parse({ ["k".repeat(100)]: "m".repeat(200) })).toBe(true);
  expect(parse({ ["k".repeat(101)]: "m" })).toBe(false);
  expect(parse({ claude: "m".repeat(201) })).toBe(false);
  const entries = (count: number) =>
    Object.fromEntries(Array.from({ length: count }, (_, index) => [`p${index}`, "m"]));
  expect(parse(entries(50))).toBe(true);
  expect(parse(entries(51))).toBe(false);
});

test("a Mac's clean-up is off by default, a version 22 document starts so, and the value must be a boolean", async () => {
  expect(officeHostSettings.version).toBe(24);
  expect(officeHostSettings.schema.parse({}).macCleanup).toBe(false);
  expect(await upgraded({ agentTools: true }, 22)).toMatchObject({ macCleanup: false });
  expect(officeHostSettings.schema.safeParse({ macCleanup: true }).success).toBe(true);
  expect(officeHostSettings.schema.safeParse({ macCleanup: "yes" }).success).toBe(false);
});

test("the prompt helper's provider and model are empty by default, a version 23 document starts so, and they must be bounded text", async () => {
  expect(officeHostSettings.schema.parse({})).toMatchObject({
    helperProvider: "",
    helperModel: "",
  });
  expect(await upgraded({ agentTools: true, macCleanup: true }, 23)).toMatchObject({
    macCleanup: true,
    helperProvider: "",
    helperModel: "",
  });
  expect(
    officeHostSettings.schema.safeParse({ helperProvider: "claude", helperModel: "haiku" }).success,
  ).toBe(true);
  expect(officeHostSettings.schema.safeParse({ helperProvider: 3 }).success).toBe(false);
  expect(officeHostSettings.schema.safeParse({ helperProvider: "p".repeat(101) }).success).toBe(
    false,
  );
  expect(officeHostSettings.schema.safeParse({ helperModel: "m".repeat(201) }).success).toBe(false);
});

test("a refusal never starts with a setting's key, and never repeats a typed address", () => {
  const issues = hostIssues({
    notifyUrl: "http://user:secret@example.test/x",
    hermesTarget: "???",
    weatherUrl: "nope",
    sentryUrl: "http://user:secret@example.test",
    githubIntakeSearch: "-x repo:a/b",
    jiraProjects: "shop",
    awsRegion: "???",
    notesDays: [9],
    telegramChat: "x",
  });
  expect(issues.length).toBeGreaterThan(8);
  for (const issue of issues) {
    expect(issue).not.toMatch(/^[a-z]+[A-Z][A-Za-z]*:/);
    expect(issue).not.toContain("secret");
  }
});
