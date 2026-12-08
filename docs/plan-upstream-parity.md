# Upstream Parity Implementation Plan

> **Status (0.7.0):** Changes 1 to 11 shipped in 0.7.0. "Close idle sessions after" (Task 11.3) was
> built and then removed, because the Paseo host already collects idle sessions after an hour by
> default. Change 12 (Rewrite it clearly) is held on branch `feat/rewrite` (draft PR #160) until it
> passes a security review and a live run. Clean-up on a Mac ships off by default and has not been
> run on a Mac. The text below is the plan as it was written.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The office gains what my-office has and it lacked, by the SDK alone: a longer clash window
and a red tag for a warning, a warning before the call, notes of a session, a vault conversation
that can be picked up, forgotten work with something to do about it, branching a conversation,
models, a plan breakdown, the week and a replay as picture and video, a host verdict and a Mac's
clean-up, and a prompt rewritten clearly.

**Architecture:** Every change is additive. A host setting joins `HostValuesSchema`
(`shared/settings.ts`); a call joins `shared/contracts.ts` as a `defineRpc` and is handled in
`index.server.ts` through a port in `server/live-ports.ts`; pure rules live in `shared/` so client
and server run one copy; the scene gets new `vendor/my-office/src/office/paseo-*.js` files, bundled
by `npm run build:world`. Background agents follow the notes writer (`liveNotesPorts.startAgent`,
`server/live-ports.ts:415`).

**Tech Stack:** TypeScript, zod 4, vitest (jsdom for `*.mounted.test.tsx`), react-native-web,
`@getpaseo/plugin` 0.17.5, oxlint, oxfmt.

**Spec:** `docs/design-upstream-parity.md` (read it first; this plan argues from it).

## Global Constraints

- Work in a git worktree made for this plan: `git worktree add
/workspace/QFlavours/.worktrees/office-parity -b feat/warning-window-tag main`, then `npm ci`.
  One branch per change, each from `main` after the previous one merged (`git switch -c <branch>
main`): `feat/warning-window-tag`, `feat/warn-before-clash`, `feat/session-notes`,
  `feat/vault-resume`, `feat/forgotten-actions`, `feat/branch-work`, `feat/agent-model`,
  `feat/plan-eaters`, `feat/recap-picture`, `feat/replay-record`, `feat/host-verdict-mac`,
  `feat/rewrite`.
- Never push and never open a pull request: the controller does both. Commits are plain sentences
  in the repo's style ("Stop a hermes that ignores TERM, and keep a saved secret removable"), **no**
  `Co-authored-by`, no "Generated with".
- Each task's steps: write the failing tests and see them fail, implement, see them pass, add the
  words, the manual and the changelog line, then commit with the message the task gives. After
  each task: `npx vitest run <the task's test files>`, then `npm run typecheck && npm run lint`.
  Before a task is reported done: the whole `npx vitest run` passes and `npx oxfmt <touched
files>` was run (never the whole tree). When `vendor/` is touched: `npm run build:world`, then
  `npm run check:world` and `npm run test:scripts` pass, and the regenerated
  `server/world.generated.ts` and `server/words.generated.ts` are committed with the change.
- **Provider-neutral, verbatim from the spec:** the office writes no Claude Code hook into
  `~/.claude/settings.json`, reads none of a provider's own session files or telemetry, and uses
  only what the Paseo plugin SDK gives. Where upstream's way needs one of those, the change is the
  nearest thing the SDK allows and says what it does not do. No `claude --resume` line anywhere.
- No new dependencies. No shell: `execFile` with an argument array (`git()` in
  `server/forgotten-work.ts`, `runCommand` in `server/machine/macos.ts`), a timeout, an output
  limit. Nothing from outside is trusted: parse with zod and cut to a limit before it is stored.
- **Streamer mode** (`stepsNamed`, `index.server.ts:352`, is its inverse): a file, command, folder,
  MCP server or skill name never reaches the floor, a card, the webhook or a recap picture while
  it is on. A line sent to an agent may name the other agent, never a command.
- Every new interface text is English in the component and has an entry in
  `shared/ui-words-{id,vi,th}.ts` (text with a value in it: a rule in `shared/ui-patterns-*.ts`, the
  three files' rules one for one); `shared/ui-languages.test.ts` fails until all three have it.
  Accessibility labels are translated like visible text. Scene text goes in the vendored locales
  (Change 9).
- A new host setting goes in `HostValuesSchema` with a `.default()`, is described in the
  `officeHostSettings` comment, and the document `version` (20 now) is raised once per change that
  adds settings, with the migrate comment: 21 (Change 2), 22 (7), 23 (11), 24 (12). A new field of
  a stored file is optional and the file's `version` stays, unless a task says otherwise.
- `OVERVIEW.md` "Data access" is updated in the same change for Changes 4, 5, 6, 8 and 12 (the
  public listing, which the registry reviews). `docs/office.md` describes each change where its
  subject already is. `CHANGELOG.md` gets one bold-led bullet per change under `## Unreleased`; it
  has no such heading now (0.6.2 is released), so Change 1 adds it. The version bump (0.7.0) is
  the controller's `chore:` commit after the last merge.
- Limits, verbatim: 20 minutes (the clash window and a warned request's life); a session note 500
  characters, 12 notes; a branch's text 12,000 characters, 3 at once, 12 an hour, 4 images; recap
  1080 × 1350; a recording 30 frames a second, three minutes; close idle after 2, 4 or 8 hours;
  rewrite 2,000 characters, one at a time, 20 an hour, 45 seconds.
- Touch targets as the house `controlHeight`; no drag and drop; match each file's comment voice.

## Review Focus

The five inputs most likely to bite a user, each pinned to the test that must exist:

1. **A warning left on a resting agent.** A `clash` or `port` alert lives 30 minutes; if it set
   `stuck` as an error does, a person who finished stays at the desk, loses the walk home and the
   board says "Stopped on an error". Test: `a warning reddens the tag of a person at work and
never of one at rest` (Task 1.1).
2. **Warn before a clash blocking twice.** The refusal is once; the second ask of the same request
   must reach the owner, and one agent's refusal must not spend another's. Test: `the same request
asked again is left to the owner, and another agent's ask is warned afresh` (Task 2.1).
3. **Remove worktree removing work.** The press must read the folder again and git must run
   without `--force`. Test: `Remove refuses each unsafe worktree by its reason and reads the folder
again at the press` (Task 5.2).
4. **A resume command that breaks or runs something.** A folder with spaces or a quote, or an id
   with shell characters, is pasted into a shell. Test: `the resume command quotes a folder and is
not offered for an id with shell characters` (Task 4.2).
5. **The rewrite agent using a tool.** The SDK cannot take its tools away. Test: `a rewrite whose
turn called a tool is thrown away, and every permission the agent asks is refused` (Task 12.1).

---

## Change 1: a longer window and a red tag for a warning (branch `feat/warning-window-tag`)

### Task 1.1: twenty minutes, and the tag

**Files:** `server/watchers.ts` (`CLASH_WINDOW_MS`, `:57`), `client/use-alerts.ts`,
`client/world/adapter.ts`, `client/world/use-world-feed.ts`, `client/world/world-view.tsx`,
`client/world/world-view-native.tsx`, `client/office-surface.tsx` (`useAlerts`, `:2098`),
`client/world/world-api.ts`, their tests.

**Interfaces:** Consumes: `Alert.kind/agentId/otherAgentId`. Produces:

- `CLASH_WINDOW_MS = 20 * 60_000`, exported; Task 2.1 reads it.
- `AlertsState.warned: ReadonlySet<string>` in `use-alerts.ts`: agent ids with an open `loop`,
  `clash` (both agents) or `port` alert. Rebuilt on the 10 s poll it already makes; no new RPC.
- `worldPeople(..., dirty, warned = NO_WARNED)` (`adapter.ts:181`) and `toSession`'s same last
  parameter; `WorldFeedInput.warned?`; `WorldSession.warned?: true` (`world-api.ts`).

**Rules:** the clash detail already prints `CLASH_WINDOW_MS / 60_000`; `ALERT_TTL_MS` stays 30
minutes. In `toSession` (`adapter.ts:143`) keep `error = attentionReason(agent) === "error"`;
`warned = !error && status !== "rest" && warned.has(agent.id)`; `stuck = error || warned`.
Everything else that reads `error` (`doneAt`, the cache cup) keeps reading it; `boardText` says
"Stopped on an error" for `stuck && !warned`. The scene needs no change: `net/live.js:123` already
calls `setStuck(s.stuck)`. The 2D floor's caller (`pixel/pixel-office.tsx:1148`) passes nothing, so
it and the Sessions row are as they are.

**Tests:** `watchers.test.ts` (extend line 142, renamed "twenty"): 19 minutes is a clash and the
detail says "within 20 minutes", 21 is not. `adapter.test.ts`: `a warning reddens the tag of a
person at work and never of one at rest` (loop, clash, port; an idle agent keeps `doneAt`; an error
sets `stuck` and not `warned`), `a warned person keeps its board line`. New
`use-alerts.mounted.test.tsx`: both agents of a clash are `warned`; a dismissal empties it.

- [ ] Commit `Notice a clash within twenty minutes and redden a warned person's tag`.

---

## Change 2: a warning before the call (branch `feat/warn-before-clash`)

### Task 2.1: the refusal and its switch

**Files:** `server/watchers.ts`, `server/machine/watch.ts`, `index.server.ts`, `shared/settings.ts`,
`shared/alerts.ts`, `client/host-switches.tsx`, tests.

**Interfaces:** Consumes: `callOf`'s edit rule (`watchers.ts:121`), `askOf`, the `edits` map,
`Machine.agents[].ports`. Produces:

- `warnBeforeClash: z.boolean().default(false)` (version 21); `index.server.ts` keeps `let warnFirst`
  beside `loopGuard` (`:961`), set in `followSettings`, cleared in `settingsUnreadable`.
- `Watchers.warns(agentId, request: { name?: unknown; detail?: unknown }): string | null`;
  `WatcherPorts.portHolder(port): { agentId: string; name: string } | null`;
  `MachineWatch.latest(): Machine | null`; `warnNote(other, what: "file" | "port", port?)` in
  `shared/alerts.ts`.

**Rules:** the hook (`index.server.ts:1601`) asks `repeats` first, then, with `warnFirst`, `warns`;
either answer is refused by the same 0 ms `respondToPermission` deny and skips
`hub.permissionAsked`. `warns` answers for an edit or write request with a `filePath` that another
agent changed within `CLASH_WINDOW_MS`, or a `detail.command` naming a port (`--port N`, `-p N`,
`PORT=N`, `localhost:N`, `:N`) that another agent's process holds by `portHolder` (the asker's own
never counts). The text names the other agent and ends "Asking again goes through."; it never
names a command, nor a file while `named()` is false. The warning is remembered by `agentId +
askOf(tool, detail)` for `CLASH_WINDOW_MS`: the same request asked again returns null and goes to
the owner as any other. A request naming neither returns null. Forgotten with the agent and when it
rests. A Mac without `perAgent` has no holders: the file rule alone. The switch **Warn before a
clash** follows "Stop repeated failing calls" (`host-switches.tsx:859`); its hint says the refusal is
once and that where the agent asks nothing the warning stays a card after the fact.

**Tests:** `watchers.test.ts`: `a request to edit a file another agent changed is warned, once`,
`the same request asked again is left to the owner, and another agent's ask is warned afresh`, no
warning for its own file, a 21-minute-old edit, a port its own session holds, a request naming
neither, or the setting off. `index.server.test.ts` (as lines 2647-2773): the refused ask never
reaches `hub.permissionAsked`, the second does. `watch.test.ts`: `latest`. `host-switches.mounted
.test.tsx`: the switch saves `warnBeforeClash: true`; label and hint in id, vi, th.

- [ ] Commit `Warn once before an edit or a port another agent holds, where the provider asks`.

---

## Change 3: notes of a session (branch `feat/session-notes`)

### Task 3.1: the list, its storage and its RPC

**Files:** `shared/session-notes.ts` (new), `shared/contracts.ts`, `shared/alerts.ts`,
`server/live-ports.ts`, `server/watchers.ts`, `index.server.ts`, tests.

**Interfaces:** Consumes: the `FACTS_KEY` pattern (`shared/agent-facts.ts`), `agents.ref(id)
.setMetadata`, `liveChatPorts.send`. Produces:

- `NOTES_KEY = "office.notes"`, `SESSION_NOTE_MAX = 500`, `SESSION_NOTES_MAX = 12`,
  `SessionNote = { id: string; text: string; said?: number }`; `storedNotes(metadata)` (drops what
  is no note, tidies and cuts text, unique ids, at most 12); `addNote`, `editNote`, `deleteNote`,
  `markSaid`, each returning the new list or `{ problem }`.
- `sessionNotesRpc` (`office.session.notes`): input a `z.discriminatedUnion("op", [list, add, edit,
delete, say])`, every op with `agentId`, `say` with `id` and `confirm: boolean`; output `{ ok:
  true; notes; host: string; can: boolean } | { ok: false; problem }`.
- `pinnedNote(host: string, session: readonly string[])` replaces `pinnedNote(notes)`.

**Rules:** stored as `{ v: 1, notes: [...] }` under `office.notes` on the agent, so they go with it
and another host's floor can read them. `say` steers a running turn (`activeTurnBehavior:
"steer"`); to an agent not in a turn it is a prompt, refused unless `confirm` is true (`problem:
"Needs a second press"`); `said` is set after a good send. `remind` (`index.server.ts:414`) composes
the host's `pinnedNotes` and the agent's own (`refresh()`) and sends once; `watchers.tail` calls it
on every compaction during a turn (its `notes !== ""` gate goes: the caller skips when both are
empty). A resting agent's compaction sends nothing. `can` is false on a host without
`entityMetadata`, which offers the host's notes only.

**Tests:** `session-notes.test.ts` (each rule and refusal: empty, 501 characters, a 13th note,
unknown id); `watchers.test.ts` (`a compaction during a turn reminds with host and session notes,
once`; none when both are empty); `index.server.test.ts` (`say` steers a running agent, is refused
for a resting one without `confirm` and sent with it; `can` false without metadata).

- [ ] Commit `Keep a session's notes on the agent, and say them again after a compaction`.

### Task 3.2: the Notes tab

**Files:** `client/session-notes.tsx` (new), `client/session-panel-detail.tsx` (`SessionDetailTab`
and `detailTabs` gain `notes`), `client/session-panel.tsx`, tests.

**Rules:** the tab shows the host's notes read-only with a link to Settings, then the session's
notes each with **Say now**, **Edit**, **Delete**, and a field with an "n of 12" counter and
**Add**. A resting agent's **Say now** reads **Say now (starts a turn)** and takes a second press
(`confirm: true`). A note shows "Said 12m ago" once `said` is set. With `can` false: the host's
notes and "This host cannot keep notes on a session."

**Tests:** `session-notes.mounted.test.tsx`: add, edit, delete; a 13th and a 501-character note show
the server's problem; the second press; the "Said" age; no fields without `can`.

- [ ] Commit `Add a Notes tab to a session's panel`.

---

## Change 4: a vault conversation can be picked up (branch `feat/vault-resume`)

### Task 4.1: the vault keeps the session

**Files:** `server/vault.ts` (`TalkSchema`, `:24`), `server/vault-store.ts`, `shared/vault.ts`,
`server/live-ports.ts`, `index.server.ts`, `OVERVIEW.md`, tests.

**Interfaces:** Produces: `TalkSchema.session?: { provider; sessionId; nativeHandle?; cwd }`;
`VaultPorts.session(agentId): Promise<{ provider; sessionId; nativeHandle?; cwd } | null>`, live
from `agents.ref(id).refresh()` (`persistence`, `cwd`: `OfficeAgent` carries neither);
`VaultTalkSchema.resume?` (the same four fields) and `VaultTalkSchema.agentOpen?: boolean` (the
agent still exists, archived too).

**Rules:** `read()` asks `ports.session` on every read, also when no message was added (it returns
early on `!added` today), and saves when `session` changed. The store writes conversation files at
`version: 2` and reads 1 and 2 (`TalkFileSchema` becomes a union; version 1 has no `session`).
`Vault.talk` returns `resume` only where `session` exists. `OVERVIEW.md`: the vault also keeps each
conversation's provider, the provider's session id and folder, in the file only the host's user
reads.

**Tests:** `vault.test.ts`: kept after a read with no new message, replaced when the provider
reports another, absent for a provider with no session. `vault-store.test.ts`: version 1 loads,
version 2 round-trips.

- [ ] Commit `Keep a conversation's provider, session id and folder in the vault`.

### Task 4.2: Open agent and Copy resume command

**Files:** `shared/vault.ts`, `shared/vault.test.ts` (new), `client/vault-card.tsx` (`Talk`, `:87`),
`client/vault-card.mounted.test.tsx`.

**Interfaces:** Produces: `RESUME_PROVIDERS` and `resumeCommand(resume): string | null` (`shared/vault.ts`).

**Rules:** the command is exactly `paseo import <session id> --provider <provider> --cwd <folder>`.
`resumeCommand` is null for a provider outside `RESUME_PROVIDERS`, an id not matching
`^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`, or a provider not matching `^[a-z0-9_-]+$`; the folder is
single-quoted with `'` written `'\''`. The SDK does not say whether a provider's import takes
`sessionId` or `nativeHandle`: before filling `RESUME_PROVIDERS` the builder runs a real `paseo
import` for each provider this host has, with each, and records what worked in `docs/verified.md`.
**Open agent** shows while `agentOpen`; **Copy resume command** uses `copyText`. A conversation
without `resume` has Open agent only. The manual names the providers.

**Tests:** `shared/vault.test.ts`: `the resume command quotes a folder and is not offered for an id
with shell characters` (folder with a space, `'`, `$(x)`; id with `;`, a space, a backtick, 129
characters; a provider off the list). `vault-card.mounted.test.tsx`: Open agent only for an old
conversation, both for a new one, Copy puts exactly the command on the clipboard.

- [ ] Commit `Offer Open agent and a resume command on a kept conversation`.

---

## Change 5: forgotten work, with something to do about it (branch `feat/forgotten-actions`)

### Task 5.1: the list names places

**Files:** `shared/forgotten.ts`, `server/forgotten-work.ts`, `server/directory.ts` (the folders
map), `index.server.ts` (`checkouts`, `:495`), `client/host-work.tsx` (`ForgottenWork`, `:19`; the
spec's `machine-card.tsx` only mounts it), `OVERVIEW.md`, tests.

**Interfaces:** Produces: `ForgottenSchema` gains `folder`, `branch: string | null`, `kind: "main" |
"linked"`, `locked: boolean`, `workspaceKind: "worktree" | "other" | null`; `Checkout` gains
`workspaceKind` (the descriptor's, kept beside `view.folders`).

**Rules:** per checkout also run `git rev-parse --abbrev-ref HEAD` (null on `HEAD`), `--git-dir`
against `--git-common-dir` (linked when they differ) and read `locked` from `git worktree list
--porcelain`. With streamer mode on a row shows the workspace name (`item.name`), not folder or
branch. `OVERVIEW.md`: Check now reads and shows each place's folder and branch, not only counts.

**Tests:** `forgotten-work.test.ts` with a fake `Exec`: folder, branch, linked, locked; a detached
HEAD is null; counts unchanged. `host-work` mounted test: streamer mode hides folder and branch.

- [ ] Commit `List each place of forgotten work with its folder and branch`.

### Task 5.2: Open, Give to an agent, Remove worktree

**Files:** `shared/forgotten.ts`, `shared/contracts.ts`, `server/forgotten-work.ts`,
`server/live-ports.ts`, `index.server.ts`, `client/host-work.tsx`, tests.

**Interfaces:** Produces: `forgottenActRpc` (`office.forgotten.act`): `op: "give" | "remove"`, both
with `folder`, `remove` with `confirm`; output `{ ok: true } | { ok: false; problem }`;
`forgottenPrompt(item): string` and `removalRefusal(item, agentsIn: number): string | null`
(`shared/forgotten.ts`); `removeWorktree(folder, ports)` (`server/forgotten-work.ts`).

**Rules:**

- **Open**: where `workspaceId !== null`, by the call `office-surface.tsx:1935` uses
  (`navigation.openWorkspace({ workspaceId, serverId })`).
- **Give to an agent**: `forgottenPrompt` ("Office notice: this checkout has unfinished work:
  <counts>. Commit it, push it, or report why not. Change nothing else.", the branch named unless
  streamer mode) goes to a resting agent of that workspace, else a new agent there
  (`workspace.agents.create`, config as `defaultAgentConfig` gives, Change 7's model).
- **Remove worktree** takes a second press. `removalRefusal` refuses, in order: the main checkout;
  locked; uncommitted files; commits no remote has; a stash; an agent of any state in the folder.
  At the press the server reads the folder, `worktree list` and the agents again, refuses on any
  reason now true, then runs `git worktree remove -- <folder>` in the main checkout, never
  `--force`; git's refusal is shown as the problem. A Paseo-owned worktree (`workspaceKind`
  `worktree` with a `workspaceId`) is archived with `workspaces.ref(id).archive()` instead, its
  `error` shown. A row with no folder the directory knows cannot be removed.

**Tests:** `forgotten-work.test.ts`, `forgotten.test.ts`: `Remove refuses each unsafe worktree by
its reason and reads the folder again at the press` (each reason alone; a file added between list
and press; args exactly `["worktree", "remove", "--", folder]`; git's refusal text returned);
`a Paseo-owned worktree is archived, not removed by git`; the prompt's words, branch only when
named. `host-work` mounted: the second press, Open only for a workspace.

- [ ] Commit `Give forgotten work to an agent, open it, or remove a clean worktree`.

---

## Change 6: give work from a conversation (branch `feat/branch-work`)

### Task 6.1: the branch on the server

**Files:** `shared/branch-text.ts` (new), `server/branch.ts` (new), `server/live-ports.ts`,
`shared/contracts.ts`, `index.server.ts`, `OVERVIEW.md`, tests.

**Interfaces:** Consumes: `workspace.agents.create({ config, title, prompt, images, attachments,
labels })`, `timeline.refetch({ direction: "tail", wholeTurns: true })`, the item reading of
`lastAssistantText` (`server/chat-service.ts:119`), `storeSentImages` (`server/sent-upload.ts`).
Produces:

- `branchPrompt(task, turns: { role: "user" | "assistant"; text: string }[]): string` and
  `BRANCH_TEXT_MAX = 12_000` (`shared/branch-text.ts`).
- `branchRpc` (`office.branch.request`): `{ agentId, task: string (1 to POST_TEXT_MAX), images?:
ChatImage[] (CHAT_IMAGE_LIMIT) }` to `{ ok: true; agentId } | { ok: false; problem }`.
- `createBranch(ports, input)` in `server/branch.ts`; `sentWith` is lifted out of `liveChatPorts`
  (`live-ports.ts:223`) to a module-level `sentWith(images, uploads)` both use.

**Rules:** the new agent starts in the source's workspace on the source's `${provider}/${model}`
(Change 7's `agentModels` only where the source reports none), titled `"<name> (branch)"`, with
`labels: { "office.branch": sourceId }`. Its prompt is the task, then "Context: the last turns of
<name>, as text, not tool calls:" and the newest 12,000 characters of prompts and replies (whole
messages from the newest back, the oldest cut from its start with `…`), indented two spaces a line
so it cannot forge the task. The source is untouched and may be running. In memory, with the
injected clock: three at once (a branch counts until its first turn ends or it is archived or
closed: `agent.turn.after`, `agent.close.after`, `agent.archive.after`) and twelve an hour; a
refusal says which. A lobby agent has no workspace: refused. `OVERVIEW.md`: a branch copies up to
12,000 characters of a conversation into a new agent's prompt.

**Tests:** `branch-text.test.ts` (the cut, newest kept, no tool calls, indentation, empty);
`branch.test.ts` (config, title, labels, same model, 3 at once and its release on a turn end, 12
an hour on the fake clock, images through `sentWith`, a failed create frees its slot).

- [ ] Commit `Start a branch agent in the same workspace with the last turns as text`.

### Task 6.2: Branch in the session menu

**Files:** `client/branch-form.tsx` (new), `client/session-panel.tsx` (a `SessionButton` beside
**Customize agent**, `:150`, `:178`), `client/use-agent-actions.ts`, tests.

**Rules:** **Branch** opens a form: a task, the images (`ImagePicker`/`ImageDrafts` of
`chat-compose-tools.tsx`, up to four, where the composer offers uploads), the note "This copies
what was said, as text. It is not the provider's own context.", **Start branch**. On success the
form closes and the new agent opens in the panel.

**Tests:** `branch-form.mounted.test.tsx`: sends task and images; the note; limit and no-workspace
problems; no picker where uploads are not offered.

- [ ] Commit `Add Branch to a session`.

---

## Change 7: a model for an agent (branch `feat/agent-model`)

### Task 7.1: the setting and where it is used

**Files:** `shared/settings.ts`, `server/live-ports.ts`, `client/new-agent-model.ts`,
`client/use-new-agent.ts`, `client/host-switches.tsx`, `client/session-extras.ts`, tests.

**Interfaces:** Produces: `agentModels: z.record(z.string(), z.string()).default({})` (provider id
to model id; version 22); `defaultAgentConfig(paseo, cwd, wanted, models)` and a `models` getter on
`liveNotesPorts` (`live-ports.ts`); `startingAgent(providers, last, starting, preferred = {})`
(`new-agent-model.ts:110`); `readProviders` of `use-new-agent.ts` exported as a hook.

**Rules:** the notes writer uses the provider's configured model while it is selectable, else its
default as today. The new-agent form's first choice uses it when no last choice is still offered.
The host card section **Model for agents the office starts** lists each ready provider with a
picker (the models `providerOptions` gives) and "Provider's default" first. The session panel needs
no new picker: `SessionOptions` (`session-extras-view.tsx`) already draws any select control a
provider offers and sends it by `setOptions({ [key]: value })` (`use-agent-actions.ts:46`);
`sessionOptions` only lists a `model` control first. The manual says what is not done: the model of a
provider's own sub-agents. A hand-over starts no agent here, so the setting does not reach it.

**Tests:** `new-agent-model.test.ts` (preferred used only without a valid last choice; a model no
longer offered falls back); `session-extras.test.ts` (a `model` select first); `live-ports.test.ts`
(the writer's `config.provider` is `<provider>/<model>` when set, default otherwise);
`host-switches.mounted.test.tsx` (the picker saves the record).

- [ ] Commit `Choose the model of the agents the office starts`.

---

## Change 8: what eats your plan, in more ways (branch `feat/plan-eaters`)

### Task 8.1: names and counts in the timeline

**Files:** `shared/names.ts` (`ActivityStep`), `server/activity.ts`, `server/timeline.ts`,
`shared/timeline.ts`, `index.server.ts` (the `timelineRpc` handler, `:1340`), `OVERVIEW.md`, tests.

**Interfaces:** Consumes: `toolKind`, `namedKind`, `ownName` (`activity.ts:111-146`),
`MarkSchema` (`server/timeline.ts:30`). Produces: `ActivityStep.use?: { server?: string; skill?:
string }`; `MarkSchema.n: z.string().max(60).optional()` (`mcp:<server>` or `skill:<name>`) and the
same on the lane's step; `callCounts(timeline, named): { kind: string; count: number }[]` and
`groupLanes(timeline, by: "agent" | "provider" | "team")` in `shared/timeline.ts`.

**Rules:** `activity.ts` reads the MCP server from `item.name` (`mcp__<server>__<tool>`) and the
skill from the `Skill` call's input or the `SKILL.md` folder; the floor still gets no name. The log
stores `n` always (the file is the host's); the `timelineRpc` handler replaces every `n` with `mcp:a
server` or `skill:a skill` while `stepsNamed` is false. `TimelineFileSchema` stays `version: 1`.
Counts are what the 5-second reads saw, as edits and commands are; the manual says so. `OVERVIEW.md`:
the timeline keeps MCP server and skill names, hidden by streamer mode.

**Tests:** `activity.test.ts` (server and skill from recorded items, none for a plain tool);
`timeline.test.ts` (`streamer mode names no server or skill`, with `n` kept in the log);
`shared/timeline.test.ts` (`callCounts` over reads, edits, commands, web, sub-agents and names;
`groupLanes` per provider and team).

- [ ] Commit `Keep the name of an MCP server and a skill in the timeline, hidden by streamer mode`.

### Task 8.2: the card and its tab

**Files:** `client/plan-eaters-card.tsx` (new), `client/timeline-card.tsx` (`Week`, `:157`, loses
its section; the card gets a tab), `shared/plan-usage.ts` (`closestLimit`), tests.

**Rules:** a **Plan** tab for the last seven days with `SegmentPill`s **By agent**, **By provider**,
**By team**, **By day**, **By kind of call**. The first four are by cost where reported, by time at
work otherwise (`planEaters`' rule, `shared/timeline.ts:137`, generalised through `groupLanes`;
`planEaters` stays for the week's text). A provider row carries its closest limit from
`usePlanUsageValue()`. A note says what is not shown since nothing reports it: cost per MCP server,
skill or model, and a share of the weekly limit in money.

**Tests:** `plan-eaters-card.mounted.test.tsx`: the five choices from a fixture timeline; a provider's
limit; cost-less lanes fall to time; streamer mode shows "a server".

- [ ] Commit `Break the plan down by agent, provider, team, day and kind of call`.

---

## Change 9: the week as a picture (branch `feat/recap-picture`)

### Task 9.1: the card in the scene

**Files:** `vendor/my-office/src/office/paseo-recap.js` (new, after upstream's `ui/wrapped.js`),
`paseo-entry.js`, `vendor/my-office/src/i18n/index.js` (`OURS`), `locales/{id,vi,th}/ours.js` (vi and
th gain one; `scripts/locale-words.mjs` reads any language's, its comment says Indonesian only: fix
it), `client/world/world-api.ts`, `world-bridge.ts`, `world-bridge-page.ts`, `vendor/SOURCES.md`, the
two generated files, tests.

**Interfaces:** Consumes: upstream's `wrapped.*` words, already vendored in each `ui.js`;
`renderer` and `drawFrame` (`scene/quality.js`); `GroupPhotoSchema`. Produces:

- `WorldRecap = { name; logo: string | null; from; to; workMs; turns; edits; commands; costUsd:
number | null; busiestDay: number | null; busiestTeam: string | null; days: { from; workMs }[];
streamer: boolean }`.
- `WorldApi.openRecap?(recap): boolean` (a `sender` in `world-bridge.ts`; false where the scene
  cannot draw) and `WorldStartOptions.onRecapPost?(photo: string): void` (a callback the page posts
  back, as `onCaptured` is).

**Rules:** the scene draws the overlay with its own **Save**, **Copy**, **Post to team chat** and
**Close**: a download and a clipboard write need a press inside the frame, as the clip's do
(`ui/timelapse.js`). The canvas is 1080 × 1350: the office as it stands on top (`drawFrame()` then
the renderer's canvas, cropped, as `wrapped.js`'s `officeShot`), the hours, tiles for turns, edits,
commands and cost ("Not reported" without), the busiest day and team, daily bars, the office's name
and logo; with `recap.streamer` the team name is left off. **Save** downloads
`office-week-YYYY-MM-DD.png`; **Copy** uses `ClipboardItem` and on refusal says to save; **Post**
sends a JPEG at 288 × 360 through `onRecapPost`, lowering quality until the data URL fits
`GROUP_PHOTO_MAX` (96,000) and `GroupPhotoSchema`; hidden without `onRecapPost`. New lines are
`paseo.recap.*` in `OURS` and all three `ours.js`; `wrapped.*` where they fit. `SOURCES.md` lists
the file as it does `paseo-group-photo.js`.

**Tests:** `client/world/recap.test.ts` (new; the pure drawing function takes a canvas stand-in, as
`duty-plan.test.ts` runs `paseo-duty-plan.js`): 1080 × 1350; no team with `streamer`; "Not
reported"; the Post copy under 96,000 characters. `world-bridge.test.ts`: `openRecap` forwarded,
`onRecapPost` returns. `world-script.test.ts` and `npm run test:scripts` pass with the new keys.

- [ ] Commit `Draw the week as a picture card in the scene`.

### Task 9.2: Recap picture in This week

**Files:** `client/timeline-card.tsx` (`Week`), `client/use-recap.ts` (new), `client/office-surface.tsx`
(reaches the scene's `api` as `meet?.()` does, `use-world-feed.ts:230`), `shared/timeline.ts`, tests.

**Interfaces:** Produces: `recapOf(timeline, brand, streamer): WorldRecap` and
`TimelineCardProps.onRecapPicture?(timeline)`.

**Rules:** **Recap picture** is offered only on a live 3D floor in a browser or the desktop app
(`openRecap` exists, `photo` is not false: never `world-view-native.tsx`); it closes the card, as
Replay on the floor does, and opens the overlay. Elsewhere This week keeps its text and gains **Copy
as text** (`copyText`): the figures as lines, the team left out in streamer mode.

**Tests:** `timeline-card.mounted.test.tsx`: the button only with a handler; Copy as text without
one, hiding the team in streamer mode; `recapOf` from a fixture.

- [ ] Commit `Add Recap picture and Copy as text to This week`.

---

## Change 10: a replay as a video (branch `feat/replay-record`)

### Task 10.1: recording the replay

**Files:** `vendor/my-office/src/office/paseo-replay-record.js` (new), `paseo-entry.js`,
`ui/timelapse.js` (exports its recorder chooser, marked `// PASEO:`, listed in `vendor/SOURCES.md`),
`client/world/world-api.ts`, `world-bridge.ts`, `client/floor-replay.ts`, `client/use-floor-replay.tsx`
(`FloorReplayBar`, `:221`), the generated files, tests.

**Interfaces:** Consumes: the clip's recorder (`ui/timelapse.js:45-50`, MP4 first, then WebM),
`FloorReplay` (`use-floor-replay.tsx:26`). Produces: `WorldApi.recordStart?(): boolean`,
`recordStop?(save: boolean): void`, `WorldStartOptions.onRecord?(state: "recording" | "saved" |
"failed" | "unsupported")`; `REPLAY_RECORD_MAX_MS = 180_000` and `recordProblem(replay: { from; to;
speed }): string | null` in `client/floor-replay.ts` (null when `(to - from) / speed` is within three
minutes, else "Pick a higher speed to record: a recording is at most three minutes.");
`FloorReplay.recording` and `FloorReplay.record()`.

**Rules:** **Record** shows in the replay bar where clips are offered (the scene reports it at
start: `MediaRecorder`, `captureStream`, a fine pointer, `host.photo !== false`; never in
`world-view-native`). It restarts the replay from its beginning at the same speed
(`start(timeline, speed)`), calls `recordStart`, records the canvas at 30 fps with the clip's
recorder until the replay ends by itself, then `recordStop(true)` downloads
`office-replay-<date>.mp4` or `.webm`. A pause, seek, skip, speed change, **Now**, a change of view
or floor, or a recorder error calls `recordStop(false)` and says it was not saved: a partial video
is never downloaded. Upstream's whole-tab capture is not taken; the manual says why (its
screen-share question cannot be asked from the frame).

**Tests:** `floor-replay.test.ts` (`recordProblem` at each of `FLOOR_SPEEDS`; exactly 180 s passes); `floor-replay-bar.mounted.test.tsx` (Record only when
offered; a pause discards; the end saves; the problem text); `world-bridge.test.ts`
(`recordStart`/`recordStop` forwarded, `onRecord` returns); `client/world/replay-record.test.ts`
(the pure stop-and-save rule).

- [ ] Commit `Record a replay on the floor as a video`.

---

## Change 11: why the host is slow, and a Mac's clean-up (branch `feat/host-verdict-mac`)

### Task 11.1: the verdict

**Files:** `shared/host-verdict.ts` (new), `shared/contracts.ts` (`MachineSchema`),
`server/machine/macos.ts`, `client/machine-card.tsx`, `client/host-details.tsx`, tests.

**Interfaces:** Produces: `MachineSchema.pressure?: "normal" | "warning" | "critical"`;
`hostVerdict(machine, details: HostDetails | null): { tone: HostTone; text: string; suggestion:
string | null } | null`; `parsePressure(text)` for `sysctl -n kern.memorystatus_vm_pressure_level`
(1, 2, 4).

**Rules:** upstream's order, the first that applies wins: memory pressure (a Mac's `pressure` not
normal; elsewhere `memoryPercent` at the warning tone of `memoryTone`), then swap in use (over 1 GiB
and over 25% of its size), then disk (under 10% or 5 GiB free), then CPU (`cpuPercent` over 90),
each with one suggestion; where idle agents hold memory, "3 idle sessions hold 4.1 GB: clean up"
(`rssBytes` summed). At the top of the Host card on Linux and
macOS only. `macos.ts` adds the `sysctl` read (a failed read leaves `pressure` absent).

**Tests:** `host-verdict.test.ts` (each cause alone; the order when several; the idle-session
suggestion; none when healthy or on Windows); `macos.test.ts` (`parsePressure` on recorded "1\n",
"2\n", "4\n" and garbage); `machine-card.mounted.test.tsx` (the line on top).

- [ ] Commit `Say at the top of the Host card why the host is slow`.

### Task 11.2: clean up on a Mac

**Files:** `server/machine/proc.ts`, `server/machine/cleanup.ts` (`cleanUpAgent`, `:74`),
`server/machine/macos.ts`, `server/machine/fake-proc.ts`, `index.server.ts` (`cleanupRpc`, `:1146`),
`client/machine-card.tsx`, tests.

**Interfaces:** Produces: `ProcReader` in `proc.ts`: `{ agentProcesses(): Promise<AgentProcess[]>;
ancestors(pid): Promise<Set<number>>; startOf(pid): Promise<string | null> }` (`startTime` becomes
a string: `/proc`'s ticks as text, a Mac's `lstart`); `linuxProcReader(procRoot)`;
`macProcReader(run, daemonPid)` in `macos.ts`; `CleanupPorts` swaps `procRoot` for `proc`.

**Rules:** `cleanUpAgent` keeps every Linux rule and reads processes only through `ProcReader`: the
daemon's own chain and its agent ids are refused; an unknown id and an agent at work are refused; an
idle agent's runtime is closed only where `extra(ref, "closeRuntime")` exists; SIGTERM only for a pid
whose start identity still equals the one read. A Mac's parents come from `ps -axEww -o
pid=,ppid=,rss=,command=` as `macAgentProcesses` parses it, the start from `ps -o lstart= -p <pid>`,
checked before each signal. `MAC_CLEANUP_REFUSAL` and the darwin branch of `cleanupRpc` go; with
`perAgent` false clean-up stays refused, with its own reason. **Not run on a Mac:** the changelog
and `docs/verified.md` say so until someone has.

**Tests:** `cleanup.test.ts` (its cases through `linuxProcReader`); `macos.test.ts` with recorded
`ps` output: `a Mac clean-up never signals the daemon's chain, an agent at work, an unknown id, or a
pid whose start time changed`; a closed agent's leftovers are asked to end; no `closeRuntime`: an
idle agent is refused.

- [ ] Commit `Clean up what a closed agent left running on a Mac, by the Linux rules`.

### Task 11.3: Close idle sessions after

**Files:** `shared/settings.ts`, `server/machine/idle-close.ts` (new), `index.server.ts`,
`client/host-switches.tsx`, tests.

**Interfaces:** Produces: `closeIdleAfter: z.enum(["off", "2", "4", "8"]).default("off")` (hours;
version 23); `createIdleCloser({ now, closeRuntime, claimed, log }): { view(view: DirectoryView |
null): void }`.

**Rules:** offered only where `machine.canCloseRuntime !== false`. Each directory view closes, once,
through `cleanUpAgent`'s idle path, an agent idle (`idleSince`) for the set hours with no pending
request, no claimed lobby task, and not the office's own background agent; an agent at work is never
touched. It runs only while the directory runs (an office open or Keep watching): the hint says so.

**Tests:** `idle-close.test.ts` on the fake clock: closes at 2 h, not at 1 h 59; not with a request
pending, a claimed task or while running; once per idle spell; off does nothing.
`host-switches.mounted.test.tsx`: the picker is absent without `closeRuntime`.

- [ ] Commit `Close sessions left idle for 2, 4 or 8 hours, where the host can`.

---

## Change 12: rewrite it clearly (branch `feat/rewrite`)

### Task 12.1: the rewrite agent

**Files:** `shared/rewrite-text.ts` (new), `server/rewrite.ts` (new), `server/live-ports.ts`,
`shared/contracts.ts`, `shared/settings.ts`, `index.server.ts`, `OVERVIEW.md`, tests.

**Interfaces:** Consumes: `workspace.agents.create({ agentId, config: { provider, systemPrompt },
background: true, prompt })`, `waitForFinish(45_000)`, `timeline.refetch`, `respondToPermission`,
`archive()`. Produces:

- `rewriteProvider: z.string().default("")`, `rewriteModel: z.string().default("")` (version 24).
- `rewriteSystem(language: "en" | "vi" | "th" | "id")`, `wrapDraft(text, photos)`,
  `cleanRewrite(text)`, `REWRITE_TEXT_MAX = 2_000`, `REWRITE_OUT_MAX = 4_000`
  (`shared/rewrite-text.ts`, after `/tmp/myo/server/rewrite.mjs`: read, never run).
- `rewriteRpc` (`office.rewrite.request`): `{ text (max 2,000), language, photos: 0..4 }` to `{ ok:
true; text } | { ok: false; code: "off" | "empty" | "busy" | "tooMany" | "timeout" | "failed" |
"usedTool"; problem }`.
- `createRewriter(ports).rewrite(input)` and `isRewriteAgent(agentId)` in `server/rewrite.ts`.

**Rules:** with `rewriteProvider` empty the call answers `off` and the client offers nothing. The
instruction is upstream's (Goal, Context, Done when, the labels translated for en, vi, th, id;
invent nothing; a question in square brackets for what is missing; use no tool). The agent starts
with an `agentId` chosen first (so the hook can recognise it), `background: true`, in a folder of
the office's own (`PASEO_HOME/office/rewrite/`, 0700) opened with `workspaces.open`, on
`${provider}/${model}`, the instruction as `systemPrompt`. The `agent.permission.before` hook
(`index.server.ts:1601`) refuses every request of `isRewriteAgent(id)` by the 0 ms deny. After
`waitForFinish` the office reads the turn: any `tool_call` throws the answer away (`usedTool`);
else the text is `lastAssistantText` through `cleanRewrite`. The agent is archived in every outcome
(cancelled first on a timeout). One at a time, twenty an hour (injected clock), 45 seconds; the
draft cut at 2,000 characters; photos counted, never sent. `OVERVIEW.md`: with **Rewrite with** set,
the draft goes to that provider and counts against its plan.

**Tests:** `rewrite-text.test.ts` (labels per language, fence and quote stripping, the 4,000 cut,
the draft between markers); `rewrite.test.ts` with fake ports: `a rewrite whose turn called a tool
is thrown away, and every permission the agent asks is refused`; busy; the 21st in an hour; 45 s
timeout cancels and archives; archived after success, failure and `usedTool`; empty and `off`.
`index.server.test.ts`: the hook denies the rewrite agent's request and not another's.

- [ ] Commit `Rewrite a draft clearly on a model the owner chose, with no tool`.

### Task 12.2: Rewrite it clearly in the helper

**Files:** `client/prompt-coach.tsx` (`DraftCoach`, `:63`), `client/host-switches.tsx`, tests.

**Rules:** the setting **Rewrite with**: a provider picker and its models (the hook of Task 7.1),
empty by default, hint "The draft goes to that provider and counts against its plan." With it empty
`PromptCoach` offers nothing new. Set, the helper gets **Rewrite it clearly** when a directed draft
has text; the answer replaces the draft and the existing **Undo suggestion** (`edit` state) puts it
back, only while the text is still the rewrite. A failure shows its `problem` under the helper.

**Tests:** `prompt-coach.mounted.test.tsx`: no button with the setting empty; the press replaces the
text and Undo restores it; a draft changed meanwhile is not overwritten by a late answer; `usedTool`
and `tooMany` problems shown. `host-switches.mounted.test.tsx`: the setting saves both fields.

- [ ] Commit `Offer Rewrite it clearly in the prompt helper`.

---

## Deviations from the spec

- **The rewrite agent is hidden with `background: true`, not `internal`.** The SDK's
  `PaseoWorkspaceAgentCreateOptions` has `background` (hidden from lists, tabs and notifications);
  `internal` is only a field of an agent's snapshot.
- **Forgotten work lives in `client/host-work.tsx`** (`ForgottenWork`), not `machine-card.tsx`, which
  only mounts it.
- **The Model picker already exists:** `SessionOptions` draws any select control a provider offers.
  Change 7 lists a `model` control first and adds the setting. A hand-over starts no agent here, so
  the setting covers the notes writer and the new-agent form; a branch keeps its source's model
  (Change 6 says "the same model") and uses the setting only where the source reports none.
- **The Mac already has a reader** (`macos.ts`, `perAgent`); new are the start identity (`lstart`)
  and the shared `ProcReader`.
- **The recap's buttons are in the scene,** not the plugin: a download and a clipboard write need a
  press inside the frame. The plugin's **Recap picture** opens the overlay.
- **Notes go through an RPC,** not the client, so the limits are the server's. **Counts by kind of
  call** are what the 5-second reads saw, as edits and commands are today.
- **`CHANGELOG.md` has no `## Unreleased` heading** (0.6.2 is released); Change 1 adds it.
