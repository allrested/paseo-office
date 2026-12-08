# Design: what my-office has and the office lacks

> **Status (0.7.0):** Changes 1 to 11 shipped in 0.7.0. "Close idle sessions after" (Task 11.3) was
> built and then removed, because the Paseo host already collects idle sessions after an hour by
> default. Change 12 (Rewrite it clearly) is held on branch `feat/rewrite` (draft PR #160) until it
> passes a security review and a live run. Clean-up on a Mac ships off by default and has not been
> run on a Mac. The text below is the plan as it was written.

Twelve changes, for the owner's eleven asks, that close the gaps found when my-office's own feature list (its README at
`b682288`, v0.6.0) was read against the office at 0.6.2. The scene is whole; what is missing is in
the tools around it. Each change is its own branch and pull request against `main`, in the order
below, smallest first: a branch starts from `main` after the one before it has merged, since six of
them touch the same settings, contracts and words. The version bump, tag and npm publish come after the last merges.

## The rule for all eleven

The owner's choice (2026-12-07): every change is **provider-neutral**. The office writes no Claude
Code hook into `~/.claude/settings.json`, reads none of a provider's own session files or
telemetry, and uses only what the Paseo plugin SDK gives. Where upstream's way needs one of those,
the change below is the nearest thing the SDK allows, and says what it does not do.

Three facts shape them (checked in the code and the SDK's types, 2026-12-07):

- **A plugin saves no file on the device.** The SDK's one way out of the client is `copyText`. A
  picture or a video is saved by a browser download inside the scene's frame, so on the web and the
  desktop only, as the 15-second clip is. The store mobile app runs no scene.
- **Nothing is refused before it runs unless the provider asks.** `agent.permission.before` hears
  a request and cannot answer it; the office answers afterwards with `respondToPermission`
  (`behavior: "deny"` and a message), as **Stop repeated failing calls** does today. In an auto or bypass mode there
  is no request, and the office hears of a call after it.
- **A provider's own sub-agents are not Paseo agents.** Claude's Agent tool runs them inside the
  session: the office can count them, and can neither set nor read their model.

## Approaches

1. **Upstream's own way**: hooks in Claude Code's settings and its telemetry. Closest to
   my-office, for Claude only, and the office would change a file it has never touched. Ruled out
   by the owner.
2. **Provider-neutral, through the SDK** (chosen): works for every provider, and three changes
   (7, 8, 10) stop short of upstream's.
3. **Only the seven that lose nothing**, leaving the plan breakdown, the warnings and the models as
   they are. Dropped: each of the three still has a useful part.

## 1. A longer window and a red tag for a warning

**Problem.** Two agents in one file are noticed within ten minutes, upstream within twenty. A
person whose agent is in a loop looks like any other on the floor: the scene has upstream's red
name tag (`WorldSession.stuck`), and it is set for a provider error only.

**Change.** `CLASH_WINDOW_MS` is 20 minutes. A person's tag is red while the office has an open
alert of kind `loop`, `clash` or `port` for its agent, and for an error as today. The 2D floor and
the Sessions row are as they are.

**Files.** `server/watchers.ts`, `client/world/adapter.ts`, `client/use-alerts.ts`,
`docs/office.md`.

## 2. A warning before the call, where the provider asks

**Problem.** A clash or a taken port is told of after the edit or the command ran.

**Change.** A host setting under Automation, **Warn before a clash**, off by default, beside
**Stop repeated failing calls** and on the same hook. With it on, when an agent asks permission

- to edit a file another agent changed in the last 20 minutes, or
- to run a command that names a port the Host readings say another session holds,

the office refuses that request once, with a line naming the other agent or session and saying
that asking again goes through. The same request asked again is left to the owner as any other.
A request that names neither a file nor a port is left alone. Where the provider asks nothing, the
warning stays the card after the fact; the manual keeps saying so.

**Files.** `server/watchers.ts` (what it already knows, asked by path and by port),
`index.server.ts` (the hook), `shared/settings.ts`, the settings page, the `shared/ui-words-*.ts`,
`docs/office.md`.

**Tests.** A refused first request and a passed second; no refusal for the agent's own file, an
older edit, a port its own session holds, or the setting off.

## 3. Notes of a session

**Problem.** Pinned notes are one text field in Settings. Nothing shows them at a session, and
nothing can be done with one.

**Change.** A session's panel gets a **Notes** section: the host's notes, read-only with a link
to Settings, and that session's own notes, each with **Say now**, **Edit** and **Delete**, and a
field to add one (500 characters, 12 notes). **Say now** sends the note into a running turn; to a
resting agent it is a prompt and takes a second press, since it starts a turn. A note shows when
it was last said. After a compaction during a turn the office says the host's notes and the
session's, once, as it says the host's today; a resting agent's compaction still sends nothing.

A session's notes are kept on the agent (`office.notes` in its metadata, as `office.facts` is), so
they go with it and a floor of another host can show them. A host without `entityMetadata` offers
the host's notes only.

**Files.** `shared/session-notes.ts` (the list's rules), `client/session-notes.tsx`,
`client/session-panel-detail.tsx`, `server/watchers.ts` (`remind`), `server/live-ports.ts`,
`shared/contracts.ts`, the `shared/ui-words-*.ts`, `docs/office.md`.

## 4. A conversation in the vault can be picked up again

**Problem.** A conversation in the History vault is read and no more. Upstream copies
`claude --resume`.

**Change.** The vault keeps, for each conversation, its provider, the provider's session id as
Paseo reports it (`persistence.sessionId`) and its folder. A conversation's page offers **Open
agent** while the agent exists, archived too, and **Copy resume command**, which copies
`paseo import <session id> --provider <provider> --cwd <folder>`: Paseo's own command, for every
provider. The vault keeps `persistence.nativeHandle` beside the session id. Which of the two a
provider's import takes is not in the SDK's types, so the builder runs a real import for each
provider this host has and the copy is offered for those providers only; the manual names them. A conversation kept before this change, or one whose provider reports no session, has
Open agent only. The office builds no `claude --resume` line.

**Files.** `server/vault.ts`, `server/vault-store.ts` (a new version of a conversation's file; an
older one is read as it is), `client/vault-card.tsx`, `OVERVIEW.md` (Data access: the vault keeps
a session id), `docs/office.md`.

## 5. Forgotten work, with something to do about it

**Problem.** **Check** answers with counts. It does not say where, and offers nothing.

**Change.** The answer lists each place: its folder, its branch, and its counts of uncommitted
files, commits no remote has, and stashes. A row offers

- **Open**, where the folder is a Paseo workspace;
- **Give to an agent**: a prompt, to a resting agent of that workspace or else a new one there,
  that says what was found and asks it to commit, push or report, changing nothing else;
- **Remove worktree**, after a second press, only for a linked worktree that is clean: nothing
  uncommitted, nothing unpushed, no stash, not locked, not the main checkout, no other repository
  inside it, no file git is told not to watch, and no agent of any state in it. The office reads
  the folder again at the press and runs `git worktree remove` without `--force`. It is offered
  only for a worktree no Paseo workspace has: archiving a workspace does more (its agents,
  terminals and teardown commands), so a row whose workspace is known says to archive it in
  Paseo. Files git ignores go with the folder, and the second press says so.

With streamer mode on a row names the workspace and not the folder.

**Files.** `server/forgotten-work.ts`, `shared/forgotten.ts`, `shared/contracts.ts`
(`office.forgotten.act`), `client/machine-card.tsx`, `OVERVIEW.md`, `docs/office.md`.

**Tests.** Every refusal of Remove, each by its reason; the second read; the prompt's words.

## 6. Give work from a conversation

**Problem.** Work that follows from a conversation can go into that conversation or into a new
agent that knows nothing of it. Upstream branches the conversation by resuming Claude's session.

**Change.** A session's menu gets **Branch**: a form with the task and, where the composer
offers uploads (the web), up to four images, sent to the new agent with its prompt. The office starts a new agent in the same workspace, on the same provider and model, named
"<agent> (branch)", whose prompt is the task after the source's last turns as text: prompts and
replies, not tool calls, the newest 12,000 characters. The source agent is not touched, and may be
at work. This is a copy of what was said and not the provider's own context; the form says so.
At most three branches at once and twelve an hour, as upstream.

**Files.** `shared/branch-text.ts` (the prompt, pure), `server/branch.ts`,
`server/live-ports.ts`, `shared/contracts.ts`, `client/branch-form.tsx`, the session menu, the
`shared/ui-words-*.ts`, `OVERVIEW.md` (Data access: a branch copies a conversation's text into a
prompt), `docs/office.md`.

## 7. A model for an agent

**Problem.** The Host card lists models and sets none.

**Change.** Where an agent's provider offers a model as one of its controls, the session's panel
has a **Model** picker, sent with `setOptions`; it takes effect as the provider says. A host
setting, **Model for agents the office starts**, per provider and empty by default, is used for
the notes writer, a branch, a hand-over and the new-agent form's first choice. Not done, and said
in the manual: the model of a provider's own sub-agents.

**Files.** `client/session-extras-view.tsx`, `client/host-work.tsx`, `shared/settings.ts`,
`server/live-ports.ts`, `docs/office.md`.

## 8. What eats your plan, in more ways

**Problem.** The five agents that used the most, and no more.

**Change.** The section becomes a card of its own tab in the Timeline, for the last seven days,
with a choice of **By agent**, **By provider**, **By team**, **By day** and **By kind of call**.
The first four are by cost where reported and by time at work otherwise. The last counts calls:
reads, edits, commands, web, sub-agents, and each MCP server and skill by name, for which the
timeline's steps keep the server's or skill's name from now on. A provider's row carries its
closest limit as Paseo reports it. Not shown, since nothing reports it: cost per MCP server, skill
or model, and a share of the weekly limit in money. With streamer mode on, server and skill names
are "a server" and "a skill".

**Files.** `shared/timeline.ts`, `server/timeline.ts`, `server/activity.ts`,
`client/plan-eaters-card.tsx`, `client/timeline-card.tsx`, `OVERVIEW.md` (Data access),
`docs/office.md`.

## 9. The week as a picture

**Problem.** "This week" is text, and cannot be shown to anyone.

**Change.** On a live 3D floor in a browser or the desktop app, This week has **Recap picture**.
The scene's frame draws a 1080 × 1350 card as upstream's does: the office as it stands on top, then
the week's hours, turns, edits, commands and cost, the busiest day and team, and the daily bars,
with the office's name and logo. **Save** downloads a PNG; **Copy** puts it on the clipboard where
the browser allows, and says to save where it does not; **Post to team chat** sends a smaller copy
to the group, which is how a phone sees it. With streamer mode on, team names are left off.
Elsewhere the section keeps its text and gains **Copy as text**.

**Files.** `vendor/my-office/src/office/paseo-recap.js` (ours, after upstream's `ui/wrapped.js`),
`client/world/world-api.ts`, `world-bridge.ts`, `world-bridge-page.ts`, `client/timeline-card.tsx`,
`vendor/SOURCES.md`, `docs/office.md`.

## 10. A replay as a video

**Problem.** A replay on the floor can be watched and not kept.

**Change.** Where clips are offered, Replay on the floor has **Record**: the replay starts again
from its beginning and the scene's canvas is recorded until its end, at 30 frames a second, MP4
where the browser can and WebM otherwise, then downloaded. The recorder is the clip's. A replay
longer than three minutes at its speed is not recorded, and the button says to pick a higher
speed. Upstream's whole-tab capture is not taken: it asks the browser's screen-share question, and
the scene's frame cannot ask it.

**Files.** `vendor/my-office/src/office/paseo-replay-record.js`, `client/floor-replay.ts`,
`client/use-floor-replay.tsx`, the world bridge, `vendor/SOURCES.md`, `docs/office.md`.

## 11. Why the host is slow, and a Mac's clean-up

**Problem.** The Host card gives readings and leaves the conclusion to the owner. A Mac offers no
clean-up, since the clean-up reads `/proc`.

**Change.**

- A **verdict** line at the top of the Host card on Linux and macOS, upstream's order: memory
  pressure, then swap, then disk, then CPU, each with one suggestion ("3 idle sessions hold 4.1
  GB: clean up"). A Mac's pressure is `sysctl kern.memorystatus_vm_pressure_level`.
- **Clean up on a Mac**, by the Linux rules and no others: what a closed or archived agent left
  running gets SIGTERM; an idle agent's runtime is closed only where the host's SDK has
  `closeRuntime()`; an agent at work, the daemon's own chain and any id this daemon does not know
  are never signalled. Parents and start times come from `ps` there.
- **Close idle sessions after** (off; 2, 4 or 8 hours), a host setting offered only where
  `closeRuntime()` exists.

Written against macOS's documented commands and tested with recorded `ps` and `sysctl` output.
**Not run on a Mac**: the changelog says so until someone has.

**Files.** `server/machine/proc.ts` (a Linux and a macOS reader behind one port),
`server/machine/cleanup.ts`, `server/machine/macos.ts`, `shared/host-verdict.ts`,
`client/machine-card.tsx`, `shared/settings.ts`, `docs/office.md`.

## 12. Rewrite it clearly

**Problem.** The prompt helper says what a prompt lacks and does not write it better.

**Change.** A host setting, **Rewrite with**, a provider and model, empty by default; with it
empty nothing is offered. Set, the helper under a composer has **Rewrite it clearly**. The office
starts a background agent on that model, hidden and without notifications (`internal`), with
upstream's instruction as its system prompt (Goal, Context, Done when; invent nothing; a question
in brackets for what is missing; use no tool). The SDK cannot take an agent's tools away, so the
office refuses every permission request that agent makes, and the answer is taken only from a
turn that made no tool call: one that did is thrown away and said to have failed. The office gives it the draft, at most 2,000 characters, puts its answer in the composer with **Undo**, and archives the agent. One
at a time, 20 an hour, 45 seconds. The setting says that the draft goes to that provider and
counts against its plan.

**Files.** `server/rewrite.ts`, `shared/rewrite-text.ts`, `server/live-ports.ts`,
`shared/contracts.ts`, `shared/settings.ts`, `client/prompt-coach.tsx`, `OVERVIEW.md` (Data
access), `docs/office.md`.

## Left out

- Blocking a call before it runs where no permission is asked, and notes said after a resting
  agent's compaction: both need a provider's own hooks.
- Cost per MCP server, skill or model, and the model of a provider's own sub-agents.
- A true fork of a provider's context for a branch.
- A picture or a video on the store mobile app.
- Several accounts, the Remote Control QR code, the refused call's retry: not asked for.

## The owner's choices

Made by the writer, for the owner to change before the first branch:

1. **Remove worktree** is offered, for a clean worktree only and by git without force.
2. **Warn before a clash** refuses once and lets the second ask through; it is off by default.
3. The vault keeps the provider's session id (a file only the host's user reads).
4. The timeline keeps MCP server and skill names, hidden by streamer mode.
5. The recap picture can be posted to the team chat.
6. The Mac's clean-up ships untested on a Mac, and says so.
7. **Rewrite with** is empty until a model is chosen.
8. 0.6.3, the overview's text the registry asked for, is published first and by itself; these
   changes are 0.7.0.
