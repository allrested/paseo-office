import { expect, test } from "vitest";
import {
  WorkspacePullRequestSchema,
  type OfficeAgent,
  type OfficeWorkspace,
} from "../shared/contracts.js";
import { ASKED_KEY, FACTS_KEY } from "../shared/agent-facts.js";
import { ROSTER_MEMBER_KEY, ROSTER_TEAM_KEY } from "../shared/roster.js";
import {
  agentsFromSnapshot,
  applyAgentUpdate,
  applyWorkspaceUpdate,
  foldersOf,
  projectAgent,
  projectWorkspace,
  settleResets,
  sortAgents,
  sortWorkspaces,
  workspacesFromSnapshot,
  type DirectoryAgentInput,
  type DirectoryPermissionInput,
  type DirectoryWorkspaceInput,
} from "./directory.js";

function agentInput(overrides: Partial<DirectoryAgentInput>): DirectoryAgentInput {
  return {
    id: "a1",
    title: "Builder",
    provider: "claude",
    model: "opus",
    status: "idle",
    workspaceId: "w1",
    createdAt: "2026-11-11T08:00:00.000Z",
    labels: {},
    pendingPermissions: [],
    ...overrides,
  };
}

function officeAgent(overrides: Partial<OfficeAgent>): OfficeAgent {
  return {
    id: "a1",
    title: "Builder",
    provider: "claude",
    model: "opus",
    status: "idle",
    workspaceId: "w1",
    parentAgentId: null,
    permissions: [],
    createdAt: "2026-11-11T08:00:00.000Z",
    ...overrides,
  };
}

function workspaceInput(overrides: Partial<DirectoryWorkspaceInput>): DirectoryWorkspaceInput {
  return { id: "w1", name: "main", projectDisplayName: "paseo", archivingAt: null, ...overrides };
}

test("projects an agent with its parent and pending permissions", () => {
  const projected = projectAgent(
    agentInput({
      status: "running",
      labels: { "paseo.parent-agent-id": " p0 " },
      pendingPermissions: [
        { id: "r1", name: "Bash", kind: "tool", title: "Run npm test" },
        { id: "r2", name: "ExitPlanMode", kind: "plan" },
        { id: "r3", name: "Odd", kind: "something-new" },
      ],
    }),
  );
  expect(projected).toEqual(
    officeAgent({
      status: "running",
      parentAgentId: "p0",
      permissions: [
        { id: "r1", kind: "tool", title: "Run npm test" },
        { id: "r2", kind: "plan", title: "ExitPlanMode" },
        { id: "r3", kind: "other", title: "Odd" },
      ],
    }),
  );
});

test("an agent's stored sub-agent number and next are read when they are positive integers", () => {
  expect(
    projectAgent(
      agentInput({ metadata: { "office.subagent.number": 2, "office.subagent.next": 5 } }),
    ),
  ).toEqual(officeAgent({ number: 2, next: 5 }));
  for (const bad of ["2", 0, 1.5, -1, null]) {
    expect(projectAgent(agentInput({ metadata: { "office.subagent.number": bad } }))).toEqual(
      officeAgent({}),
    );
  }
});

test("a permission says what is asked: the command, the file, the address or the description", () => {
  const asked = (request: Partial<DirectoryPermissionInput>) =>
    projectAgent(
      agentInput({ pendingPermissions: [{ id: "r", name: "Bash", kind: "tool", ...request }] }),
    )?.permissions[0];

  expect(asked({ detail: { type: "shell", command: "npm run\n  build" } })).toEqual({
    id: "r",
    kind: "tool",
    title: "Bash",
    detail: "npm run build",
  });
  expect(asked({ name: "Edit", detail: { type: "edit", filePath: "/work/a.ts" } })?.detail).toBe(
    "/work/a.ts",
  );
  expect(
    asked({ name: "Fetch", detail: { type: "fetch", url: "https://example.com/x" } })?.detail,
  ).toBe("https://example.com/x");
  expect(asked({ description: "Reads the board" })?.detail).toBe("Reads the board");
  // Nothing more to say than the title already does.
  expect(asked({ title: "npm test", detail: { type: "shell", command: "npm test" } })).toEqual({
    id: "r",
    kind: "tool",
    title: "npm test",
  });
  expect(asked({ detail: { type: "unknown" }, description: "  " })).toEqual({
    id: "r",
    kind: "tool",
    title: "Bash",
  });
  const long = asked({ detail: { type: "shell", command: "x".repeat(400) } })?.detail;
  expect(long).toBe(`${"x".repeat(299)}…`);
});

test("a risky command says why, and a request that can be allowed from now on says what that saves", () => {
  const asked = (request: Partial<DirectoryPermissionInput>) =>
    projectAgent(
      agentInput({ pendingPermissions: [{ id: "r", name: "Bash", kind: "tool", ...request }] }),
    )?.permissions[0];
  const suggestions = [
    {
      type: "addRules",
      behavior: "allow",
      destination: "localSettings",
      rules: [{ toolName: "Bash", ruleContent: "npm run test:*" }],
    },
  ];

  expect(asked({ detail: { type: "shell", command: "npm run test:unit" }, suggestions })).toEqual({
    id: "r",
    kind: "tool",
    title: "Bash",
    detail: "npm run test:unit",
    always: { rule: "Bash(npm run test:*)", where: "for this project (your machine)" },
  });
  // The whole command is read for the risk, not the 300 characters the card shows.
  const risky = asked({
    detail: { type: "shell", command: `${"x".repeat(400)} && sudo reboot` },
    suggestions,
  });
  expect(risky?.risk).toBe("sudo");
  // A risky command is never allowed from now on.
  expect(risky).not.toHaveProperty("always");
  // A plan or a question is answered in its own words, and has neither.
  const plan = asked({ kind: "plan", detail: { type: "shell", command: "sudo ls" }, suggestions });
  expect(plan).not.toHaveProperty("risk");
  expect(plan).not.toHaveProperty("always");
  // A provider's own choice that lasts.
  expect(
    asked({
      actions: [
        { id: "once", label: "Allow once", behavior: "allow" },
        { id: "always", label: "Always allow", behavior: "allow" },
      ],
    })?.always,
  ).toEqual({});
});

test("an idle agent carries when the host last changed it, and a busy one carries nothing", () => {
  const at = "2026-11-17T18:00:00.000Z";
  expect(projectAgent(agentInput({ updatedAt: at }))?.idleSince).toBe(at);
  // A running agent's time moves with each step of its turn: every step would be an update.
  expect(projectAgent(agentInput({ status: "running", updatedAt: at }))).not.toHaveProperty(
    "idleSince",
  );
  expect(projectAgent(agentInput({ status: "error", updatedAt: at }))).not.toHaveProperty(
    "idleSince",
  );
});

test("an agent without a workspace sits in the lobby", () => {
  expect(projectAgent(agentInput({ workspaceId: undefined }))).toEqual(
    officeAgent({ workspaceId: null }),
  );
});

test("archived, internal, background and unknown agents are not shown; a closed one is at home", () => {
  expect(projectAgent(agentInput({ status: "closed" }))).toEqual(officeAgent({ status: "closed" }));
  // A sub-agent that closed has done its work.
  const child = { labels: { "paseo.parent-agent-id": "a0" } };
  expect(projectAgent(agentInput({ ...child, status: "idle" }))).not.toBe(null);
  expect(projectAgent(agentInput({ ...child, status: "closed" }))).toBe(null);
  expect(projectAgent(agentInput({ archivedAt: "2026-11-11T09:00:00.000Z" }))).toBe(null);
  expect(projectAgent(agentInput({ internal: true }))).toBe(null);
  expect(projectAgent(agentInput({ background: true }))).toBe(null);
  expect(projectAgent(agentInput({ status: "sleeping" }))).toBe(null);
});

test("updates replace and remove; an agent that closed stays, at home, until it is archived", () => {
  const start = agentsFromSnapshot([
    agentInput({}),
    agentInput({ id: "a2", status: "closed", archivedAt: "2026-11-11T09:00:00.000Z" }),
  ]);
  expect([...start.values()]).toEqual([officeAgent({})]);

  const running = applyAgentUpdate(start, {
    kind: "upsert",
    agent: agentInput({ status: "running" }),
  });
  expect([...running.values()]).toEqual([officeAgent({ status: "running" })]);
  expect([...start.values()]).toEqual([officeAgent({})]);

  const closed = applyAgentUpdate(running, {
    kind: "upsert",
    agent: agentInput({ status: "closed" }),
  });
  expect([...closed.values()]).toEqual([officeAgent({ status: "closed" })]);
  const archived = applyAgentUpdate(closed, {
    kind: "upsert",
    agent: agentInput({ status: "closed", archivedAt: "2026-11-11T09:00:00.000Z" }),
  });
  expect(archived.size).toBe(0);

  const removed = applyAgentUpdate(running, { kind: "remove", agentId: "a1" });
  expect(removed.size).toBe(0);
});

test("workspaces project, drop while archiving, and update", () => {
  expect(projectWorkspace(workspaceInput({}))).toEqual({
    id: "w1",
    name: "main",
    projectName: "paseo",
  });
  expect(projectWorkspace(workspaceInput({ archivingAt: "2026-11-11T09:00:00.000Z" }))).toBe(null);
  // A team name of the office's own is the name shown, and the workspace's own is kept beside it.
  expect(
    projectWorkspace(workspaceInput({ metadata: { "office.team.name": " Payments " } })),
  ).toEqual({ id: "w1", name: "Payments", workspaceName: "main", projectName: "paseo" });
  expect(projectWorkspace(workspaceInput({ metadata: { "office.team.name": " " } }))?.name).toBe(
    "main",
  );

  const start = workspacesFromSnapshot([
    workspaceInput({}),
    workspaceInput({ id: "w2", name: "docs" }),
  ]);
  const renamed = applyWorkspaceUpdate(start, {
    kind: "upsert",
    workspace: workspaceInput({ id: "w2", name: "guides" }),
  });
  expect(sortWorkspaces(renamed.values())).toEqual([
    { id: "w2", name: "guides", projectName: "paseo" },
    { id: "w1", name: "main", projectName: "paseo" },
  ]);
  expect([...applyWorkspaceUpdate(renamed, { kind: "remove", id: "w1" }).keys()]).toEqual(["w2"]);
});

test("agents sort by creation time, then id; workspaces by name, project, then id", () => {
  const later = officeAgent({ id: "a0", createdAt: "2026-11-11T09:00:00.000Z" });
  const first = officeAgent({ id: "b", createdAt: "2026-11-11T08:00:00.000Z" });
  const tie = officeAgent({ id: "a", createdAt: "2026-11-11T08:00:00.000Z" });
  expect(sortAgents([later, first, tie]).map((agent) => agent.id)).toEqual(["a", "b", "a0"]);

  const workspaces: OfficeWorkspace[] = [
    { id: "w3", name: "main", projectName: "web" },
    { id: "w2", name: "main", projectName: "api" },
    { id: "w1", name: "docs", projectName: "web" },
  ];
  expect(sortWorkspaces(workspaces).map((workspace) => workspace.id)).toEqual(["w1", "w2", "w3"]);
});

test("an agent carries how full its context is when its provider says both numbers", () => {
  const context = (lastUsage: DirectoryAgentInput["lastUsage"]) =>
    projectAgent(agentInput({ lastUsage }))?.context;
  expect(context({ contextWindowUsedTokens: 164_000, contextWindowMaxTokens: 200_000 })).toEqual({
    usedTokens: 164_000,
    maxTokens: 200_000,
  });
  expect(context({ contextWindowUsedTokens: 0, contextWindowMaxTokens: 200_000 })).toEqual({
    usedTokens: 0,
    maxTokens: 200_000,
  });
  expect(context(undefined)).toBeUndefined();
  expect(context({ contextWindowUsedTokens: 9000 })).toBeUndefined();
  expect(context({ contextWindowMaxTokens: 200_000 })).toBeUndefined();
  expect(context({ contextWindowUsedTokens: 9000, contextWindowMaxTokens: 0 })).toBeUndefined();
  expect(context({ contextWindowUsedTokens: -1, contextWindowMaxTokens: 200_000 })).toBeUndefined();
});

test("an agent carries the cost its provider reports", () => {
  expect(projectAgent(agentInput({ lastUsage: { totalCostUsd: 1.5 } }))?.costUsd).toBe(1.5);
  expect(projectAgent(agentInput({ lastUsage: { totalCostUsd: 0 } }))?.costUsd).toBe(0);
  expect(projectAgent(agentInput({ lastUsage: { totalCostUsd: -1 } }))).not.toHaveProperty(
    "costUsd",
  );
  expect(projectAgent(agentInput({ lastUsage: { totalCostUsd: Number.NaN } }))).not.toHaveProperty(
    "costUsd",
  );
  expect(projectAgent(agentInput({}))).not.toHaveProperty("costUsd");
});

test("an update without a cost keeps the agent's last cost, and a new cost replaces it", () => {
  // Mid-turn the host's usage carries the context alone; the cost comes back when the turn ends.
  const start = agentsFromSnapshot([agentInput({ lastUsage: { totalCostUsd: 0.42 } })]);

  const midTurn = applyAgentUpdate(start, {
    kind: "upsert",
    agent: agentInput({ status: "running", lastUsage: { contextWindowUsedTokens: 9000 } }),
  });
  expect(midTurn.get("a1")?.costUsd).toBe(0.42);

  const ended = applyAgentUpdate(midTurn, {
    kind: "upsert",
    agent: agentInput({ lastUsage: { totalCostUsd: 0.9 } }),
  });
  expect(ended.get("a1")?.costUsd).toBe(0.9);

  const newcomer = applyAgentUpdate(start, { kind: "upsert", agent: agentInput({ id: "a2" }) });
  expect(newcomer.get("a2")).not.toHaveProperty("costUsd");
});

test("a running agent carries when it was last prompted, an idle one does not", () => {
  const at = "2026-11-17T09:00:00.000Z";
  expect(projectAgent(agentInput({ status: "running", lastUserMessageAt: at }))?.promptedAt).toBe(
    at,
  );
  expect(
    projectAgent(agentInput({ status: "initializing", lastUserMessageAt: at }))?.promptedAt,
  ).toBe(at);
  expect(projectAgent(agentInput({ status: "idle", lastUserMessageAt: at }))).not.toHaveProperty(
    "promptedAt",
  );
  expect(
    projectAgent(agentInput({ status: "running", lastUserMessageAt: null })),
  ).not.toHaveProperty("promptedAt");
});

test("a reset agent's context reads empty until its provider says another number", () => {
  const full = { usedTokens: 164_000, maxTokens: 200_000 };
  const agents = [
    officeAgent({ id: "a1", context: full }),
    officeAgent({ id: "a2", context: full }),
  ];
  const resets = new Map([["a1", 164_000]]);

  const stale = settleResets(agents, resets);
  expect(stale.agents).toEqual([
    officeAgent({ id: "a1", context: { usedTokens: 0, maxTokens: 200_000 } }),
    officeAgent({ id: "a2", context: full }),
  ]);
  expect([...stale.resets]).toEqual([["a1", 164_000]]);

  const next = settleResets(
    [officeAgent({ id: "a1", context: { usedTokens: 2100, maxTokens: 200_000 } })],
    stale.resets,
  );
  expect(next.agents).toEqual([
    officeAgent({ id: "a1", context: { usedTokens: 2100, maxTokens: 200_000 } }),
  ]);
  expect(next.resets.size).toBe(0);
});

test("a reset is forgotten with its agent, and with a context nobody reports any more", () => {
  const resets = new Map([
    ["gone", 5000],
    ["silent", 7000],
  ]);
  const settled = settleResets([officeAgent({ id: "silent" })], resets);
  expect(settled.agents).toEqual([officeAgent({ id: "silent" })]);
  expect(settled.resets.size).toBe(0);
});

test("a workspace carries its branch, the ticket it was started on and its pull request", () => {
  const projected = projectWorkspace(
    workspaceInput({
      metadata: { "tasks.key": "SHOP-41", "tasks.url": "https://jira.example/browse/SHOP-41" },
      gitRuntime: { currentBranch: "feat/checkout" },
      diffStat: { additions: 120, deletions: 30 },
      githubRuntime: {
        pullRequest: {
          number: 12,
          url: "https://github.example/shop/pull/12",
          title: "Fix checkout",
          state: "OPEN",
          baseRefName: "main",
          isMerged: false,
          isDraft: true,
          mergeable: "CONFLICTING",
          checks: [
            { name: "lint", status: "success", url: "https://ci.example/1", duration: "41s" },
            { name: "unit", status: "failure", url: "https://ci.example/2", workflow: "CI" },
            { name: "e2e", status: "pending", url: null },
          ],
          checksStatus: "failure",
          reviewDecision: "changes_requested",
        },
      },
      scripts: [
        {
          scriptName: "dev",
          lifecycle: "running",
          health: "healthy",
          port: 5173,
          terminalId: "t1",
        },
        {
          scriptName: "test",
          type: "script",
          lifecycle: "stopped",
          health: null,
          exitCode: 1,
          port: null,
        },
      ],
    }),
  );
  expect(projected).toEqual({
    id: "w1",
    name: "main",
    projectName: "paseo",
    branch: "feat/checkout",
    ticket: { key: "SHOP-41", url: "https://jira.example/browse/SHOP-41" },
    changes: { additions: 120, deletions: 30 },
    pullRequest: {
      number: 12,
      url: "https://github.example/shop/pull/12",
      title: "Fix checkout",
      base: "main",
      state: "draft",
      checks: "failure",
      runs: [
        { name: "unit", status: "failure", url: "https://ci.example/2", workflow: "CI" },
        { name: "e2e", status: "pending", url: null },
        { name: "lint", status: "success", url: "https://ci.example/1", duration: "41s" },
      ],
      review: "changes_requested",
      conflicts: true,
    },
    scripts: [
      {
        name: "dev",
        kind: "service",
        running: true,
        health: "healthy",
        exitCode: null,
        port: 5173,
        terminalId: "t1",
      },
      {
        name: "test",
        kind: "script",
        running: false,
        health: null,
        exitCode: 1,
        port: null,
        terminalId: null,
      },
    ],
  });
});

test("a pull request is merged, closed, a draft or open, whatever its forge calls the state", () => {
  const state = (pullRequest: object) =>
    projectWorkspace(
      workspaceInput({
        githubRuntime: {
          pullRequest: { url: "u", title: "t", state: "OPEN", isMerged: false, ...pullRequest },
        },
      }),
    )?.pullRequest;
  expect(state({})).toEqual({
    number: null,
    url: "u",
    title: "t",
    base: null,
    state: "open",
    checks: "none",
    runs: [],
    review: null,
    conflicts: false,
  });
  expect(state({ isMerged: true })?.state).toBe("merged");
  expect(state({ state: "merged" })?.state).toBe("merged");
  expect(state({ state: "CLOSED", isDraft: true })?.state).toBe("closed");
  expect(state({ state: "opened", isDraft: true })?.state).toBe("draft");
});

test("a pull request carries the branch it comes from when the daemon says it", () => {
  const head = (pullRequest: object) =>
    projectWorkspace(
      workspaceInput({
        githubRuntime: {
          pullRequest: { url: "u", title: "t", state: "OPEN", isMerged: false, ...pullRequest },
        },
      }),
    )?.pullRequest;
  expect(head({ headRefName: "feat/cart" })?.head).toBe("feat/cart");
  expect(head({ headRefName: null })?.head).toBeNull();
  expect(head({ headRefName: "" })?.head).toBeNull();
  expect(head({})).not.toHaveProperty("head");
});

test("a branch name that is no text from the daemon is none, so the snapshot's schema still takes the pull request", () => {
  const request = (pullRequest: object) =>
    projectWorkspace(
      workspaceInput({
        githubRuntime: {
          pullRequest: { url: "u", title: "t", state: "OPEN", isMerged: false, ...pullRequest },
        },
      }),
    )?.pullRequest;
  // A daemon of another version may send anything here: an object, a number, a list.
  for (const odd of [{ name: "main" }, 7, ["main"], true]) {
    const projected = request({ baseRefName: odd, headRefName: odd });
    expect(projected).toMatchObject({ base: null, head: null });
    expect(WorkspacePullRequestSchema.safeParse(projected).success).toBe(true);
  }
  expect(request({ baseRefName: "main", headRefName: "feat/cart" })).toMatchObject({
    base: "main",
    head: "feat/cart",
  });
  expect(request({ baseRefName: 7 })).not.toHaveProperty("head");
});

test("a workspace without a branch, a ticket or a pull request carries none", () => {
  const plain = { id: "w1", name: "main", projectName: "paseo" };
  expect(
    projectWorkspace(
      workspaceInput({
        metadata: { "tasks.key": "", "other.key": "x" },
        gitRuntime: { currentBranch: null },
        diffStat: null,
        scripts: [],
        githubRuntime: { pullRequest: null },
      }),
    ),
  ).toEqual(plain);
  // A checkout that changes nothing has no size to show.
  expect(projectWorkspace(workspaceInput({ diffStat: { additions: 0, deletions: 0 } }))).toEqual(
    plain,
  );
  expect(projectWorkspace(workspaceInput({ gitRuntime: null, githubRuntime: null }))).toEqual(
    plain,
  );
  // A ticket whose address was not kept still has its key.
  expect(projectWorkspace(workspaceInput({ metadata: { "tasks.key": "#9" } }))?.ticket).toEqual({
    key: "#9",
    url: null,
  });
});

test("a long list of checks keeps what fails and what runs", () => {
  const passing = Array.from({ length: 60 }, (_, index) => ({
    name: `pass ${index}`,
    status: "success" as const,
    url: null,
  }));
  const runs = projectWorkspace(
    workspaceInput({
      githubRuntime: {
        pullRequest: {
          url: "u",
          title: "t",
          state: "OPEN",
          isMerged: false,
          checks: [
            ...passing,
            { name: "slow", status: "pending", url: null },
            { name: "broken", status: "failure", url: null },
          ],
        },
      },
    }),
  )?.pullRequest?.runs;
  expect(runs).toHaveLength(40);
  expect(runs?.slice(0, 3).map((run) => run.name)).toEqual(["broken", "slow", "pass 0"]);
});

test("folder selection prefers the workspace, falls back to its root and skips archiving entries", () => {
  expect(
    foldersOf([
      workspaceInput({ workspaceDirectory: "/tree", projectRootPath: "/root" }),
      workspaceInput({ id: "w2", projectRootPath: "/project" }),
      workspaceInput({ id: "w3", projectRootPath: "/gone", archivingAt: "today" }),
    ]),
  ).toEqual({ w1: "/tree", w2: "/project" });
});

test("the first complete directory view includes the workspace folder", async () => {
  const { openPaseoDirectory } = await import("./paseo-directory.js");
  const list = (entries: unknown[]) => async () => ({
    subscription: {
      subscribe(observer: { snapshot(value: { entries: unknown[] }): void }) {
        observer.snapshot({ entries });
        return () => {};
      },
      release: async () => {},
    },
  });
  const views: import("./hub.js").DirectoryView[] = [];
  const stop = await openPaseoDirectory(
    {
      agents: { list: list([{ agent: agentInput({}) }]) },
      workspaces: { list: list([workspaceInput({ workspaceDirectory: "/work" })]) },
    } as unknown as import("./paseo-holder.js").Paseo,
    (v) => views.push(v),
    () => {},
  );
  expect(views).toHaveLength(1);
  expect(views[0]?.folders).toEqual({ w1: "/work" });
  await stop();
});

test("a host that flags a permission wait is taken at its word for when it began", () => {
  const input = agentInput({
    pendingPermissions: [{ id: "p", name: "Bash", kind: "tool" }],
    attentionReason: "permission",
    attentionTimestamp: "2026-11-19T14:00:00Z",
    updatedAt: "2026-11-19T14:00:05Z",
  });
  expect(projectAgent(input)?.permissionSince).toBe(input.attentionTimestamp);
  expect(projectAgent({ ...input, pendingPermissions: [] })?.permissionSince).toBeUndefined();
});

test("a permission wait Paseo does not flag is timed from the host's last word of the agent", () => {
  // Paseo 0.16 to 0.19 broadcast a request and flag no attention for it; the agent's last
  // change is then the request itself, or the step just before it.
  const input = agentInput({
    status: "running",
    pendingPermissions: [{ id: "p", name: "Bash", kind: "tool" }],
    updatedAt: "2026-11-19T14:00:05Z",
  });
  expect(projectAgent(input)?.permissionSince).toBe("2026-11-19T14:00:05Z");
  // An attention of another kind is of before the request: its time is not the wait's.
  const finished = {
    ...input,
    attentionReason: "finished",
    attentionTimestamp: "2026-11-19T13:00:00Z",
  };
  expect(projectAgent(finished)?.permissionSince).toBe("2026-11-19T14:00:05Z");
  // No request, no wait; and no time from the host, none here.
  expect(projectAgent({ ...input, pendingPermissions: [] })?.permissionSince).toBeUndefined();
  expect(projectAgent({ ...input, updatedAt: undefined })?.permissionSince).toBeUndefined();
});

test("reads a saved Office appearance, ignoring cleared and invalid profiles", () => {
  const appearance = { name: "Orchid", avatar: "glasses", color: "Violet" };
  const project = (value: unknown) =>
    projectAgent(agentInput({ metadata: { "office.appearance": value } }));
  expect(project(appearance)?.appearance).toEqual(appearance);
  expect(project(null)?.appearance).toBeUndefined();
  expect(project({ color: "broken" })?.appearance).toBeUndefined();
});

test("an agent carries its roster mark, an id or the edition it was passed over at", () => {
  const marked = (mark: unknown) =>
    projectAgent(agentInput({ metadata: { [ROSTER_MEMBER_KEY]: mark } }));
  expect(marked("rb")?.roster).toBe("rb");
  expect(marked(2)?.roster).toBe(2);
  expect(marked(false)).not.toHaveProperty("roster");
  expect(projectAgent(agentInput({}))).not.toHaveProperty("roster");
});

test("a workspace carries when it was made, and no team mark of 0.2.13", () => {
  const made = projectWorkspace(
    workspaceInput({
      createdAt: "2026-11-23T08:00:00.000Z",
      metadata: { [ROSTER_TEAM_KEY]: "dev" },
    }),
  );
  expect(made).not.toHaveProperty("roster");
  expect(made?.createdAt).toBe("2026-11-23T08:00:00.000Z");
  expect(made?.name).toBe("main");
  expect(made).not.toHaveProperty("workspaceName");
  expect(projectWorkspace(workspaceInput({ createdAt: null }))).not.toHaveProperty("createdAt");
});

test("the facts a host's office stored on an agent are read with it, and time its wait", () => {
  const asked = Date.parse("2026-11-19T13:58:00Z");
  const input = agentInput({
    status: "running",
    pendingPermissions: [{ id: "p", name: "Bash", kind: "tool" }],
    updatedAt: "2026-11-19T14:00:05Z",
    metadata: { [FACTS_KEY]: { name: "Ada", team: "Platform" }, [ASKED_KEY]: { p: asked } },
  });
  const agent = projectAgent(input);
  expect(agent?.facts).toEqual({ name: "Ada", team: "Platform", asked: { p: asked } });
  // The request's own moment, not the agent's last change; and before the host's flag, as the
  // office's own count is on its own floor.
  expect(agent?.permissionSince).toBe("2026-11-19T13:58:00.000Z");
  const flagged = {
    ...input,
    attentionReason: "permission",
    attentionTimestamp: "2026-11-19T14:00:00Z",
  };
  expect(projectAgent(flagged)?.permissionSince).toBe("2026-11-19T13:58:00.000Z");
  // A time for a request that waits no more says nothing of this one: the host's word stands.
  const other = { ...input, metadata: { [ASKED_KEY]: { answered: asked } } };
  expect(projectAgent(other)?.permissionSince).toBe("2026-11-19T14:00:05Z");
  // No request, no wait, whatever is stored.
  expect(projectAgent({ ...input, pendingPermissions: [] })?.permissionSince).toBeUndefined();
});

test("what is stored under the facts' keys and is no fact is not read", () => {
  const read = (metadata: Record<string, unknown>) => projectAgent(agentInput({ metadata }))?.facts;
  expect(read({ [FACTS_KEY]: "Ada" })).toBeUndefined();
  expect(read({ [FACTS_KEY]: { name: 7 } })).toBeUndefined();
  expect(read({ [ASKED_KEY]: { r1: "soon" } })).toBeUndefined();
  expect("facts" in (projectAgent(agentInput({})) ?? {})).toBe(false);
});

test("an agent with the helper's label is marked as a helper, and one with only its title is not", () => {
  expect(projectAgent(agentInput({ labels: { "office.helper": "1" } }))).toMatchObject({
    helper: true,
  });
  const titled = projectAgent(agentInput({ title: "Prompt helper: x" }));
  expect(titled).not.toBeNull();
  expect(titled).not.toHaveProperty("helper");
});
