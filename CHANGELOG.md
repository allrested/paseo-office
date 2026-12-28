# Changelog

Versions are the npm package `paseo-office`. Dates are the day the version was published.

## 0.8.4 (2026-12-28)

- **The SSH tab connects to no host until you ask.** Opening it connected to every host SSH-MCP
  knows and read each again every 30 seconds. It now lists them, with **Check** on each row and
  **Check all**, says which host it is checking and how many are done, and says when one did not
  answer in time.
- **Errors are sentences.** A code such as ENOTFOUND, or a setting's internal name, is no longer
  the message; the code goes to the server log, from the Test buttons too. A refused sign-in still
  names the environment variable the token came from.
- **Removing a team asks first**, naming the team. The first team's and first teammate's Move up, and
  the last one's Move down, are disabled.
- **The keyboard goes back where it was** when the Duty board, a room's board or History closes.
- **On a phone the agent card has Notes, Customize agent and Branch**, and a tab's sheet has one
  close button.
- **Bigger to tap on a phone and a touch screen.** The New agent form's rows, Reply and the prompt
  helper's heading are at least 44px.
- **Easier to read.** The chosen workspace's path is at least 4.5:1, and the timeline's states and
  the week's days are told apart without colour.
- **A missing Jira or Sentry sign-in is said once**, as information rather than an alert.
- **Empty Stand-up notes and History offer "Open settings"**, at the tab that has the setting.
- **The duty board's owed day is a short date**, not 2026-12-27.
- **Pressing the chosen header icon no longer hides the details sidebar.**
- **The accessory buttons in Customize agent use the office's icons**, and words for the cap and
  the beanie.
- **A refused duty time is announced**, and read with its field.
- **The settings tabs are announced in your language.** A screen reader was told Appearance, Teams,
  Automation, Privacy and safety and Services in English in every language.
- **Two teams of one name can be told apart.** In the lists, boards, stand-up and New agent form,
  the second part is the workspace's name, its branch or the end of its id.
- **The toolbar's plan warning is about plans in use.** A provider no agent here runs on no longer
  turns the Host button red. Its text leaves the account out, so it is not cut mid-address.
  OpenCode Go counts for agents on OpenCode.
- **Accounts of one source are counted.** "Out of" shows only when every account is used up;
  before that the button says "Account Switcher: 1 of 2 out". With Keep watching on, one used-up
  account no longer posts the same notice every five minutes.
- **No account in the plan limits under Streamer mode.** Plan names, plan labels with an address,
  and the account switcher's "rule · owner" limit names (now "rule · 1") are cleaned before they
  are shown or sent to the webhook.
- **Help me write this shows before you type.** Under the New agent task and a session's reply box
  it is off, with "Type a draft first.", until there is text. Where the provider cannot run the
  helper there is still no button.
- **A prompt helper is no longer a member of the team.** It takes no teammate or desk, the team
  chat does not announce or greet it, and it is left out of the session counts, the list, 2D and 3D
  floors, the feed, trophies, the history and the timeline. It still opens from its card, shows
  under Attention while it asks for a permission, stays a normal agent in Paseo, and still counts
  in "What eats your plan". It raises no loop, refused-call, port or clash alert.

## 0.8.3 (2026-12-25)

- **Count badges are readable in the dark theme.** The number on Attention, Chat and the other
  icons is drawn in the theme's own accent text colour instead of white (2.5:1 before).
- **Initials in team chat are readable.** A sender's disc is drawn in a darker shade of its shirt
  colour (white on it is now over 4.5:1, from 4.2:1), and the member strip's initials are 11px
  instead of 9px. The floor's shirts are unchanged.
- **"Rename team" is a button.** It has a pencil, an outline and the office's usual control height
  (44px on a phone or a touch screen) instead of a 16px line of caption text.
- **New agent in the office expanded in the page.** Opened beside the app's sidebar without full
  screen (a cold open, or a refused full screen request), the office had no Sessions column, so no
  New agent and no Help me write this. Its header now has a New agent button
  that opens the same form in a dialog. The incident card's Analyze, which opened a form nothing
  showed there, now shows it too.
- **Closing the New agent form while it creates no longer allows a second agent.** Create stays
  disabled until the first one answers, and its failure is shown.
- **A missing reading is a plain hyphen** on the Host card's meters and an SSH host's load averages.
- **The model list in settings is short.** "Model for agents the office starts" is one line per
  provider with the chosen model; **Change** opens that provider's models and a choice closes them.
  It drew a button for every model of every provider.
- **The prompt helper's card no longer says "Nothing was read" while it is still working.** The line
  appears only once the turn has ended without sources.
- **State is no longer written in 10px.** Counters, context and task meters, waiting times, branch
  and workspace chips, count badges, floor badges and the 2D floor's name tags are 12px or more.
  Initials in a fixed disc are 11px.
- **Group labels in Sessions are in sentence case.** "Needs your approval", "Resting" and the
  others are bold 12px, without capitals or extra letter spacing.
- **Activity cards have no coloured left stripe.** What a card says ("Working", the permission it
  needs, the error it stopped on) already tells its state.
- **Buttons that do something have 8px corners,** like cards and fields. A full pill is now only a
  chip, a filter, a view tab or a badge.
- **The phone's bottom bar names its tabs** under their icons.
- **Settings have a Privacy and safety tab,** after Automation, with Streamer mode, History vault,
  Keep watching, Stop repeated failing calls, Warn before a clash and Undo last turn. They were in
  Appearance; nothing else about them changes.
- **Disabled buttons can be read and say why.** They have a neutral surface, a border and muted words
  in place of half opacity, with a "not allowed" pointer on the web, and a line beside them says what
  is missing (message, token and secret boxes
  excepted: the empty box says it).

## 0.8.2 (2026-12-25)

- **The 3D scene script is no longer minified.** `server/world.generated.ts` now holds the bundle
  with every source file under a comment naming it, so it can be read beside `vendor/` without
  building it (`vendor/SOURCES.md` says how). The script grows from about 1.7 MB to 2.7 MB
  (about 590 KB to 710 KB gzipped) and took about a third longer to load in a desktop browser.
  Nothing in the scene changes.

## 0.8.1 (2026-12-25)

- **Help me write this works with the account switcher.** The account-switcher plugin points
  `providers.claude.command` at its `claude-launcher`, which switched the button off on every host
  using it. That one command is now accepted, but only when the office has just inspected the
  launcher: its folders and files are yours, real and not writable by others, it has the shape of
  the switcher's script (the interpreter and `launcher.js` are not verified), and the original
  command the switcher recorded is a single path that is the same file as the first `claude` on the
  office's `PATH`. Any other command, or any extra argument, still keeps the helper off. The
  launcher does change the agent's environment (authentication variables removed, the account's
  profile folder as `CLAUDE_CONFIG_DIR`, a gateway address and token for gateway accounts); someone
  who can already write your files can change it after the check, and a later restart of the same
  agent is not inspected again. The helper may not read the Paseo home (where it is a POSIX path) or any `.credentials.json`.
  Settings now say why the helper is off, beside "Prompt helper runs on".
- **"Prompt helper runs on" is easier to find.** The row now sits above "Model for agents the
  office starts" on the Automation tab, instead of below its long list of models.

## 0.8.0 (2026-12-13)

- **Prompt helper: Help me write this.** In the New agent form and a session's reply box, on a
  Claude workspace, the button starts a visible agent titled "Prompt helper: …" in the task's
  workspace. It reads what the draft refers to (tickets through the workspace's MCP servers, files,
  web pages), does not do the task, and proposes a prompt with the goal, the ticket's context,
  where to look, constraints, how to verify and what to report. A card shows your draft beside the
  proposal (plain text, editable), what was read (taken from the helper's tool calls), its
  questions, and **Use**, **Ask for changes**, **Discard** and **Cancel**. Nothing is sent on
  without Use; a draft changed meanwhile is never overwritten. Use and Discard archive the helper.
- **What the helper is limited to.** Plan mode and an allow-list of tools: Read, Grep, Glob,
  WebFetch, WebSearch and the MCP servers your Claude has in that workspace. It has no shell, no
  file writer, no sub-agents and no Paseo tools. Files such as `.env`, keys, keystores and the
  credential folders of the home folder are never read, and its searches skip them; the card says
  when it tried. An `@` in the draft is sent as `(at)` so nothing is attached, and only your own
  mentions are restored in the proposal. A proposal that begins with `/` cannot be used until a
  line is added above it. Only `claude`, or a profile that extends it with no command and no flag
  that could undo these limits, can run it; other providers get no button.
- **What it does not promise.** The helper has every MCP server your Claude has in that workspace,
  user-level ones included; a tool your rules allow runs, another asks. A hostile ticket could make
  it send what it read to a web address or an MCP tool. A secret in a file with an ordinary name,
  an unusual `.env.<name>`, MCP resource reads and filesystem MCP servers are not covered. A host
  whose managed Claude policy allows managed permission rules only loses the sensitive-file rules.
  The proposal can itself carry a hostile instruction: read it before Use. Checked for Claude CLI
  2.1.335.
- **Settings and limits.** A **Prompt helper runs on** row picks another provider and model; with
  none set the helper uses the workspace provider's smallest model. Twenty an hour, three at once.
  The draft and what the helper reads go to the provider and count against its plan. Under Streamer
  mode the card shows only the kinds of what was read.
- **Checked on a live host** (Paseo 0.19.0, the real Claude CLI): the tool list, the `@` canary,
  reads and searches of protected files inside and outside the workspace, a fetch unable to carry a
  protected value, proposal extraction, archiving, and the profile gate. Not exercised: a model
  that follows a hostile ticket end to end, and the button and card in a real browser or app.

## 0.7.2 (2026-12-12)

- **The package carries the 3D scene's readable source, and the bundle can be rebuilt from it.**
  `vendor/my-office/` and `scripts/build-world.mjs` are now in the npm package, and
  `node scripts/build-world.mjs --check` with esbuild 0.28.1 rebuilds `server/world.generated.ts`
  from them and fails if a byte differs (docs/office.md has the commands). The build no longer
  reads the repository's `tsconfig.json`, so it makes the same bytes from the unpacked package. The
  scene itself is unchanged: the bundle is byte-identical to 0.7.1's. The package grows from about
  6 MB to about 12 MB unpacked.
- The overview and the guide say the 3D floor was seen in the store phone app.

## 0.7.1 (2026-12-10)

- **Show the 3D floor in the Paseo phone app 0.20 and later.** The native view runs the scene in the
  app's `HtmlFrame`, which has no network and no storage, and keeps `ScriptFrame` for fork builds
  and the 2D floor for apps with neither. The page now says it is ready before the office sends it
  anything, and its start and state are sent again if the frame reloads. A page that is not ready
  in 15 seconds gives way to the 2D floor. Seen by the owner in the store app on a phone; the test
  device's graphics stack crashes (docs/verified.md).

## 0.7.0 (2026-12-09)

- **Clean up what a closed agent left running on a Mac, off until switched on.** The Host card's
  **Clean up** can work on a Mac by the rules Linux has, behind a new setting, **Clean up on a Mac**
  (host setting `macCleanup`, off, shown on a Mac host only): off, a Mac refuses clean-up and the
  card offers no button. On, what a closed agent left behind is asked to end (SIGTERM, never
  SIGKILL), an idle agent's runtime is closed only where the host's SDK can close one, and an agent
  at work, one with a request waiting, an unknown id, the daemon's own agent ids and the daemon's
  chain are refused. A Mac's processes come from `ps`, and an id counts only from a process's
  environment, never its arguments. On Linux too, the agent is read again before each signal, and a
  process that started after the press is not signalled; a signal refused with "not permitted" is
  now reported, not counted as done. A pid is signalled only if its identity, read again just before the
  signal, is what it was when it was listed: on Linux the start time from `/proc`, in clock ticks;
  on a Mac the start time and the command line. **Not run on a Mac**: written
  against the commands' documented output and tested with recorded `ps` output and a fake runner
  only, which is why it is off. A Mac's idle close reads as done with a note that the provider's exit was not seen; any signal error but "already gone" is now a failure.

- **Say why the host is slow.** The top of the **Host** card, on Linux and macOS, has one line when
  the host is under strain, with one suggestion: the first cause that applies wins, memory pressure
  (a Mac's own level, read with `sysctl -n kern.memorystatus_vm_pressure_level`; elsewhere memory at
  80% or more), then swap in use (over 1 GiB and over a quarter of its size), then a nearly full
  disk (under 10% or 5 GiB free), then a CPU over 90%. Against memory or swap it offers "3 idle
  sessions hold 4.1 GB: clean up" when idle agents hold memory and the host can close their
  runtimes and the agent can be resumed. A healthy host has no line. The host's details (swap and disk) are now read when the
  card opens, not when **System** is. **Not run on a Mac**: the pressure read is tested on recorded
  output only; a failed or unreadable one leaves the pressure out.

- **Record a replay as a video.** **Replay on the floor** has **Record** where the browser can
  (`MediaRecorder`, a canvas that streams, a mouse or trackpad; never in the phone app): the replay
  starts again from its beginning at the same speed, the floor's canvas is recorded at 30 frames a
  second (MP4 where the browser can, WebM otherwise) and, when the replay reaches its end, **Save**
  downloads it. A replay longer than three minutes at its speed is not recorded: pick a higher
  speed. A pause, seek, skip, speed change, **Stop recording**, **Back to now**, another floor or view, a hidden tab, or an error
  throws the recording away and says so; a partial video is never saved. The video is made in the
  browser and leaves it only through that download. Upstream's whole-tab capture is not taken: it
  needs the browser's screen-share question, which the frame cannot ask.

- **The week as a picture (the scene's card).** The 3D scene can draw the week as a 1080 × 1350
  picture card over the floor: the office as it stands, the hours at work, turns, edits, commands
  and cost (**Not reported** where none was reported), the busiest day and team and a bar for each
  day, with **Save**, **Copy** and **Post to team chat**. The picture is made in the browser and
  goes nowhere unless one of them is pressed; Streamer mode leaves the team's name off. **This
  week** in the Timeline card has the button, **Recap picture**, on a live 3D floor in a browser
  or the desktop app, and **Copy as text** (the figures as lines, without the busiest team under
  Streamer mode) elsewhere. A posted picture is stored in the team chat like a group photo, with
  the same limit and checks plus six photos a minute for the whole host; the chat service now also
  accepts its 288 × 360 JPEG. Under Streamer mode **This week** no longer shows the busiest team.

- **The plan, broken down.** The Timeline card has a **Plan** tab for the last seven days: **By
  agent**, **By provider** (with each provider's closest limit), **By team** and **By day**, by
  cost where it is reported and by time at work otherwise, and **By kind of call**, which counts
  reads, edits, commands, web, sub-agents and each MCP server and skill by name. The timeline now
  keeps the name of the MCP server or skill a call used (never its arguments, 50 characters at
  most, hidden under Streamer mode). Nothing reports a cost per server, skill or model, so none is
  shown. The agents list left This week.

- **A model for the agents the office starts.** The Host card's **Model for agents the office
  starts** sets one model per provider (the provider's default until set) for the stand-up writer,
  a branch whose source reports no model, an agent given forgotten work and the new-agent form's
  first choice; a model its provider no longer lists falls back to the default and is logged. A
  session's **Model** option is listed first. The model of a provider's own sub-agents cannot be
  set.

- **A session can be branched.** **Branch** in a session's menu takes a task and, on the web, up to
  four images, and starts a new agent in the same workspace, on the same provider and model, whose
  prompt is the task after the session's last turns as text (prompts and replies, not tool calls,
  the newest 12,000 characters). It is a copy of what was said, not the provider's own context, and
  the form says so. At most three at once and twelve an hour.

- **Forgotten work says where, and has something to do about it.** Each row of the Host card's
  list shows its folder and branch and has **Open**, **Give to an agent** (a prompt to a resting
  agent of the workspace, or a new one, to commit, push or report) and, for a linked worktree no
  Paseo workspace has, **Remove worktree**: after a second press it reads the folder again and
  runs `git worktree remove` without force, refusing anything uncommitted, unpushed, stashed,
  locked, holding another repository, holding a file git is told not to watch (skip-worktree or
  assume-unchanged), or with an agent in it. Files git ignores are deleted with
  the folder.

- **A conversation in the History vault can be picked up again.** Its page has **Open agent**
  while the agent exists, archived too, and **Copy resume command** (`paseo import <session id>
--provider <provider> --cwd <folder>`) for the providers whose import was checked, with Streamer
  mode off. The vault now keeps each conversation's provider, session id and folder, so a build
  older than this one cannot read the conversations saved by it.

- **A session has notes of its own.** Its panel gets a **Notes** tab: the host's pinned notes,
  read-only, and the session's own (500 characters, 12), each with **Say now**, **Edit** and
  **Delete**, and a field to add one. **Say now** to a resting agent starts a turn, so it takes a
  second press. After a compaction during a turn the office says the host's notes and the
  session's, once.

- **Warn before a clash**, a host setting, off by default: with it on, a permission request to
  edit a file another agent changed in the last 20 minutes, or to run a command naming a port
  another session holds, is refused once with a line naming the other agent, and the same request
  asked again goes through to you. Where the provider asks nothing, the warning stays the card
  after the fact.

- **A clash is noticed within twenty minutes, and a warned person's name tag turns red.** Two
  agents changing one file are caught if the second change comes within 20 minutes, not 10. On the
  3D floor a person's tag is red while the office has an open loop, clash or port alert for their
  agent, as it already was for an error. The board line still says what they are doing, a person at
  rest is never marked, and the 2D floor and the Sessions row are as they were.

## 0.6.3 (2026-12-08)

- **The overview says where the office's messages go.** It names the **Hermes target**: empty by
  default and, once set, the host's own `hermes send` delivers each message to that platform or
  chat with the credentials Hermes already has. It also says that with **Notify for** at
  **Warning and danger** the webhook and the Hermes target can receive the command or file shown
  in a pending permission request, and the request's title only with Streamer mode on. Text
  only: nothing the office does has changed (#145).

## 0.6.2 (2026-12-06)

- **Switching a roster on no longer marks every agent as just changed.** Storing a teammate on an
  agent moves its last change in Paseo, so a resting agent read "now" and a wait the office had not
  heard asked started again. An agent at rest, or one waiting on such a request, keeps its teammate
  in the office's own `roster-held.json`, is named from there at once, and is marked when it next
  works (#143).
- **The floor picker, its note, the page of every host and the session pane are in the
  interface's language**: the tabs, "3 tool steps", the heading's state and a plan's title, and
  the filter tabs as a screen reader names them. A host's or an agent's own name is left as it is
  (#143).
- A **Sessions row keeps its time whole** on a narrow rail ("Waiting 8m" at 1280 with Details
  open); a long name and its workspace keep a few letters each (#143).
- A **refused Hermes target clears the last test's answer**, which was for the saved target (#143).
- **The office's messages reach Hermes, two ways.** With a **Hermes target** set (Settings >
  Services > Notifications: `telegram`, `discord:#ops`), the office hands each message to the
  host's own `hermes send`, which passes it on to a chat on any platform that Hermes is set up
  for, with no webhook, relay or token in the office. For a Hermes on another machine, the
  webhook can now be signed: with a **Signing secret** saved, each message carries a timestamp,
  an HMAC-SHA256 signature of both and an id of its own, which is what a Hermes webhook route
  checks (`signature: generic`) and what any other receiver can check too. The secret is kept in
  a file on the host and never shown again. Both follow **Notify for**, and each has its own
  **Send a test**. A message's text cannot attach a file of the host: the office takes the colon
  out of the `MEDIA:` tag Hermes would act on. Written from Hermes' source and checked against a
  stand-in; not yet run against a real Hermes.
- **Another host's floor shows roster names and the exact wait.** An agent there went by its own
  title and its "Waiting 12m" counted from its last change, because the roster and the moment a
  request was asked are known only to that host's office. Each office now stores both on the
  agent itself (`office.facts` and `office.asked` in its metadata), and a floor of another host
  reads them: the roster's name and team, and the wait from the request. A request's time is
  stored the moment it is asked, with no office open on that host too. It needs the office on
  that host, at this version or newer. A side effect on every host: the exact wait now survives
  a restart of the plugin.
- **Another host's floor says what its running agents are at.** A running agent there showed no
  line, because "Running Bash" or "Writing a reply" comes from each host's own office, which the
  app cannot ask. While such a floor is shown the app now reads its running agents' newest
  timeline items from that host itself, every five seconds, and draws the same lines. A floor
  that is not shown is not read, and none is while the page is hidden. The steps the 3D floor
  acts out, checklists and sub-agents still belong to each host's own office.
- **Stop works on stock Paseo.** Paseo's plugin SDK has no call that stops a turn, so the Stop
  button was never drawn there. The office's server now runs the host's own
  `paseo agent stop <id>` for it: the `paseo` installed beside the daemon, else the first on its
  PATH. With Stop repeated failing calls on, the office stops a looping turn the same way. On a
  host with no `paseo` command, and on another host's floor, there is still no Stop. In a
  session the button sits beside Options, over the reply row, where it takes nothing from the
  reply field; a running session's field now reads "Add to this turn", which fits a phone in
  every language.
- **The List's four filters fit a phone in every language.** In Indonesian the last one,
  Istirahat, and its count sat past the screen's edge until the row was swiped. On a phone the
  filters now share the row's width; a row too narrow for them still scrolls sideways.
- **The Sessions column says where a person away from the desk is**, as my-office's session
  list does. While the 3D view is open, a row that would name only its branch or model reads
  "Gone home", "Fetching the lunch" or "Popping out to" a shop, in the scene's own words and
  language. A request, a step, a task and a session at home keep their own line.
- **A session that waits for your answer is posted to the webhook.** An agent that asks for a
  permission, a question or a plan and gets no answer for a minute is told of once, as a
  `waiting` warning: "Checkout waits for your answer", with what it asks (the command too with
  streamer mode off). It is sent with Notify for on **Warning and danger**, and needs no office
  open and no Keep watching. Until now the webhook heard of a waiting session only in the last
  minutes of its prompt cache.
- A row's **"Waiting 12m" counts from the request itself.** Paseo gives a request no time, so the
  wait was counted from the agent's last change on the host: a title or a label changed while
  it waited made the row read shorter, and moved the going-cold notice later. The office now
  keeps the moment its permission hook hears each request. A request from before the plugin
  last started keeps the count from the agent's last change.
- A List row's **state and age are in the interface's language**: Running, Starting, Error and
  now, and the short ages ("16m ago", "Waiting 4m"), stayed English in Indonesian, Vietnamese
  and Thai. So did three of the lines that say what an agent is at ("Reading the prompt",
  "Running Bash", "Ran Bash") and a plan's own answers, Implement and Reject, beside a
  translated Dismiss.
- **The stand-up writer no longer stops on a question nobody answers.** A Claude writer in its
  mode that accepts edits went looking for instruction files in the folders above the notes with
  a shell loop, and waited on that command's permission: at 8:00 no note was written. It is now
  told that nobody watches the run, to read only files in the notes folder with its file tools
  where it has them, and not to look for `AGENTS.md` or `CLAUDE.md` files, since the
  instructions it follows are the ones already loaded for it. The office names the two files
  worth reading: the month's own, and the nearest earlier month's for the shape of an entry
  when the month has none yet.
- **A session that waits for you says when it is about to go cold**, as my-office tells a phone.
  An agent that holds a request open is told of once, in the last minutes its prompt cache is
  taken to be warm (five of an hour, one of five minutes, by Cache clock): "Checkout goes cold in
  about 5 min", with what the next message re-reads once it is cold. The webhook gets it as a
  `cold` warning, so with Notify for on **Warning and danger**; Telegram gets it with the new
  switch **A waiting session about to go cold**, off until you turn it on. It needs the office
  open on some device or Keep watching on, and nothing is told with Cache clock off. Host settings
  are version 19: an earlier version of the plugin refuses a document this one saved.
- A row that **waits on you says for how long** ("Waiting 12m"), and its prompt cache's words
  follow that time. Paseo flags no time for a request, so since 0.6.0 the row had none, and the
  cache line of a waiting session never showed. The office now counts from the agent's last
  change on the host, which is the request or the step just before it.
- **Host settings that were wiped can be brought back.** Paseo deletes a plugin's settings when
  the plugin is removed, and a document it cannot read is saved over only after a reset: the notes
  folder, the schedules and the connections were gone at once and nothing said so, so the
  stand-up notes just stopped. The office now keeps the host settings as they last were in
  `office/settings-kept.json`, and when the stored ones read as wiped or cannot be read, a notice
  over the office and in the settings says since when and how many are gone. Bring them back
  saves the lost ones again and keeps what was set since; Keep these keeps the settings as they
  are. A host gets its first copy when this version first reads its settings.
- The **director's trophy cabinet fills up**, as in my-office: a trophy for 100 prompts, 1,000
  file edits, commands or code reads, the first deploy, 10 sessions and 7 working days, each in
  bronze, silver and gold as the totals grow. A press on the cabinet lists what was reached and
  how far the next is, and a trophy reached while the office is open gets a toast, confetti and a
  party. The host counts from this version on, while an office is open or Keep watching is on, in
  `office/trophies.json`; old transcripts are not read, and quick tool calls between two reads
  count as one. The cabinet stood empty before.
- The **List view shows the sessions at home**, in an At home card after the rooms, and counts
  them under All and Resting as the Sessions panel does. It left them out, so one screen said
  "All 6" over the list and "All sessions · 10" in the panel. A press on one opens its session,
  where a reply brings it back. The Sessions panel's rows at home now say how long ago their
  last turn ended.
- In the List view on a phone an **empty lobby goes below the teams**: a lobby with no agent and
  no unfinished to-do was the first card, and the agents that wait on you began half a screen
  down.
- **A session says how long a reply stays cheap**, as my-office's drawer does: "Prompt cache
  still warm for about 42 min (estimated)" over its composer, then "Prompt cache gone cold: the
  next message re-reads about 120k tokens (estimated)". In the List, a session that waits on you
  says "Prompt cache cold in about 4 min (estimated)" in the cache's last minutes. It is the
  estimate the 3D floor's cup already draws, and follows the same setting; Paseo reports no
  cache. Nothing is sent while the office is closed.
- **A plan is answered where it is listed.** A row of the List and the agent's card show a
  plan's first five lines with the request's own answers, Implement and Dismiss for Claude Code,
  where they had only the way to the session. The session still has the whole plan and the line
  for what to change, and a row keeps "Open session" beside the answers. A question is answered
  in the session as before.
- **A scheduled run no longer waits for the office to be opened.** After a daemon or plugin
  restart the stand-up notes, the incidents check, Keep watching and the lobby's pickup waited
  until the office was opened or an agent's turn moved, since Paseo hands a plugin its API only
  then. Paseo open on any screen, on any device, is now enough. With no client connected and no
  agent at work a run still waits.
- **New agent starts in the last workspace**: the form opens with the workspace of the last
  agent started from this device chosen, as the provider and model already were, and a host's
  only workspace is chosen too. It asked for the workspace each time the office was opened. Once
  nothing is missing, the line over Create says where the agent starts ("Starts in Shop /
  checkout.").
- On a phone the **settings tabs show their whole names**: each tab is its icon over its name
  and as wide as the name needs. The icon stood beside the name in four equal tabs, which left
  room for "Appear…" and "Autom…" only.
- On a phone or a tablet a **room's card stays open** until it is closed. It faded five seconds
  after the last touch, as it does once a mouse leaves it, and a long card went while it was
  being read: a finger cannot hover to keep it.
- In the List view on a phone the lobby's **Open board and Duty board go under "To-do"**. Beside
  it they left the label so little room that "To-do" and "No to-dos" broke at their hyphens.
- A **desk gets messy** as its checkout's uncommitted files pile up, as in my-office, and is tidy
  again once the work is committed: a little from the first file, more from 6, 16 and 41. The
  host counts them with `git status` about once a minute while agents work there; only the count
  reaches the floor. The scene had the mess all along and was never told the count.
- A request for a **command that looks dangerous** says so in red, with the reason, and Approve
  takes two presses: `rm -rf`, a forced push, `git reset --hard`, `terraform apply`,
  `kubectl delete`, `npm publish`, a script piped from the internet, `sudo`, anything that
  mentions "prod" and a few more. The patterns and their words are my-office's
  (`shared/upstream/danger.js`). They read the command's text only, so they prompt a second
  look and guard nothing.
- **Always allow** on a request approves it and the same from now on, where the provider offers
  that. For Claude Code the office sends the provider's own suggested rule back, and the line
  under the buttons names every rule and where it is saved before the press: "Always allow saves:
  Bash(npm config \*) for this project (your machine)". OpenCode and ACP agents answer with their
  own lasting choice. It is not offered for a risky command, nor for a command that reaches
  outside the project's folders, where the rule alone would not stop the asking.
- **Y, N and A answer a request** in a browser and the desktop app: approve, deny, always allow.
  They answer one request, the one in an open agent card or session before a row of the List,
  and that one shows the letters on its buttons. Nothing is answered while a field has the focus
  or in the first 0.8 seconds a request shows its letters. **Answer keys (Y, N, A)** in Office
  settings turns them off for the device; a phone's browser starts with them off.
- A request in a session **keeps the reply box's side margins**. Its title, its command and its
  buttons stood against the edge of the column, and of the screen on a phone.
- The 3D camera **goes back to the fitted floor** when an agent's card or a room's card closes.
  An agent opened while the camera glided to its request left the camera at that agent's desk,
  and a room's card left it at the room; on a phone that put half the office out of sight until
  Overview was pressed. A tap that only chooses a person no longer unmarks Overview for good, and
  the fitted view reads 100%.
- An **image sent from the office shows in every chat** on Paseo 0.18.2 and later: the session's
  reply box and the team chat keep it in the host's uploads folder first and send it as that
  upload, as Paseo's own composer does, so the message's row names it. Sent as bytes it reached
  the agent and was drawn nowhere (getpaseo/paseo#4556). It still goes as bytes on an older
  host, on another host's floor and when it cannot be kept.
- On another host's floor **Attention** counts and lists that floor's agents that wait on you, so
  a permission there is answered from the tab as on the office's own floor. It said "Nothing
  needs you" before. The stand-up, janitor, review, QA and library cards work on this host's
  boards and are not offered there.
- A floor's button shows **how many of its agents wait on you**, before the floor is opened. For
  that the app reads every online host's agents while the office is open, not only the floor
  shown; a change of floor finds its people already known, so the glass opens without waiting
  for the host.
- The **floor looked at last** is kept on the device and shown when the office opens again; the
  office's own floor if that host is offline.
- **All**, the first button of the floor row, shows every host's agents on one page: a group per
  floor, who waits on you first, with how many agents a host has and how many wait, or that a
  host is offline. A row opens that agent on its own floor.
- Under a finger the note about another host's floor is one line that a tap opens, where it took
  three lines above a phone's floor.
- Opening **All** no longer takes the 3D scene down, so leaving it does not build the floor again.

## 0.6.1 (2026-12-03)

- A session's chat draws the **images sent with a message on Paseo 0.18.2 and later**. Those hosts
  keep a sent image as an upload in the Paseo home and name it in the message's `images`; Office
  read only the older `imageUrls`, so the pictures were missing there. Both are read now, so an
  older host keeps its pictures too. An image sent from the Office chat itself, or with
  `paseo send --image`, is not kept by such a host and shows nowhere (getpaseo/paseo#4556) (#109).

## 0.6.0 (2026-12-03)

- **Floors**: with more than one host in the app, the office has a floor per host. The office's
  own host is floor 1; a button per other connected host opens that host's floor, with its
  agents at the desks. An agent there is opened, answered and replied to on the host that owns
  it. Boards, team chat, activity lines, roster names and host readings stay with each host's own
  office, so another host's floor has none of them: no Activity or Chat tab, no Team chat or RAM
  button. On the 3D floor a change of floor is a ride between storeys: the floor left slides away
  under frosted glass and the floor chosen slides in, its people seated (#106).

## 0.5.0 (2026-11-30)

- The lobby's **kanban** reads more easily. On a desktop sheet its lanes share the width, so four
  fit without a sideways scroll; with more, the row scrolls and fades at its edge. **Notes** are no
  longer a lane: they sit under the board. Headings read "To do 3" in sentence case, an empty To do
  or In progress says so, a card's text is cut with More (shorter once done), a done task is muted
  instead of struck through, Done shows its 5 newest first with Show all, and a card's buttons sit
  in one row with the bin at its end. A Needs you card opens its Answer field at once. On a phone
  the lanes stack, with Done and Backlog folded.
- The traffic police on the 3D street enforce the **law of the office's language**. In Indonesian:
  UU No. 22 Tahun 2009 (LLAJ) with the fine's ceiling, the SIM taken as evidence, the deposit of
  the fine and a Surat Tilang, by Polantas in brown with plates like "B 4821 SKT". In English: the
  article of the Vienna Convention on Road Traffic (1968) for each stop and no fine, since the
  conventions leave penalties to each country. Vietnamese and Thai keep Vietnam's law.
- The toolbar's **plan note** is shorter: it names a provider once ("Claude 94% · out by 17:51"),
  leaves out the weekday for a time later today, and stays on one line.
- The **stand-up notes** no longer keep saying the writer could not start after the notes folder
  was corrected: a failed start's reason is checked again when the folder or the writer mode
  changes, and when the office loads.
- The new texts are in the Indonesian, Vietnamese and Thai tables, written by a machine and not
  read by a native speaker.

## 0.4.0 (2026-11-29)

- The lobby's board is a **kanban**: Backlog, Waiting, To do, In progress, Needs you, Done and
  Notes. A room's board stays a list, and a device setting under **Boards** picks either layout
  for each. The board's dialog opens wide for a kanban; on a phone the columns are stacked. A
  room's board keeps its finished tasks in a folded Done section.
- A done task keeps its **result**: `office_update` with `done` takes `note`. A task takes
  **replies**: `office_post` with `replyTo` puts a note under it, which wakes the agent holding
  it. An assignment asks for a result and carries the newest replies under its task.
- **Needs you.** An agent blocks its task with what it needs from you (`office_update`, action
  `block`). A **Tasks** card in the Attention tab lists the blocked tasks with a field to answer,
  the claims nobody works on (Nudge, Reopen, Hand over) and the tasks whose pull request is merged
  (Mark done). An archived agent's claims reopen by themselves. A closed session keeps its claims
  and is listed as at home.
- A lobby task can go to a **roster team** (`team`), and can **wait** for other tasks (`after`):
  it is handed out when they are done, with their results in its prompt. **Follow-up** on a task
  posts one that waits for it.
- A done task says what it took, "took 23 min · $0.42". The cost is settled when the agent's turn
  ends, and is left out where it cannot be known.
- Each **duty** has a time of day, from 08:00, where every duty was posted at 08:00.
- A **backlog**: a lobby task can be held (`backlog`, or **Add to backlog**) until you press
  Start. **Start backlog tasks**, an Automation setting off by default, starts them by itself
  under a gate: every plan limit under 70%, at most 3 tasks in progress or to do, at most 10 a
  day. It needs Keep watching, and the Backlog says why it waits. The plan pill warns "at this
  pace out by Thu 14:00" before a limit is nearly used.
- **Intake**, in Services: Jira tickets by a JQL of your own, and GitHub issues through the host's
  `gh` CLI, become lobby tasks, each once, held in the Backlog unless you choose To do. The gate
  leaves them alone unless told to start them. With a switch, a finished task's result is
  commented on its ticket.
- **Telegram**, in Services: a bot sends what needs you, stalled claims, finished tasks, incidents
  and plan warnings to a chat. A reply there answers the task, `/task` posts one and `/board`
  lists the lobby. Only the Telegram user ids you list are heard.
- **Checkpoints**: Undo last turn keeps the last ten turns of an agent and shows what each
  changed, shell commands too. Undo steps back turn by turn, puts back everything that changed in
  the folder during the turn, and leaves alone a file changed since.
- **Hand over** gives a claimed task to an agent of another provider, with a note of where the
  first one left it. **Hand over when a plan runs out**, off by default, does it by itself. While
  a provider's limit reads Out, its agents are given no new unnamed work.
- The Reviews card has **Explain**, which asks an agent for the changed files in the order to
  read them, and keeps stacked pull requests together in merge order.
- For agents: `office_post` gains `replyTo`, `team`, `after` and `backlog`, and `office_update`
  gains `block` and `note`; a call that worked before works unchanged. `office_read` lists
  results, needs, replies, teams, waits and the ticket a task came from. In an assignment, a
  task's further lines are indented deeper than the office's own notes, so a task's text cannot
  pose as them; an assignment sent by an earlier version is still read.
- The new texts are in the Indonesian, Vietnamese and Thai tables, written by a machine and not
  read by a native speaker.

## 0.3.0 (2026-11-27)

- On a **Mac**, the Host card lists memory, process count and listening ports by agent, and marks
  an idle agent as left running, read from `ps -E` (the environment of the user's own processes)
  and `lsof`. Only processes that descend from the agent's own, or that the daemon started or
  launchd holds, count. Clean-up is still not offered there until the readings have been seen on a
  Mac. A Mac where `ps -E` shows no environment keeps the card without a breakdown.
- On the web, a session's reply box has an **Attach text files** button beside the image one: a
  log, a CSV, a source file. Paseo's prompt call takes images but no file, and a plugin cannot upload
  one, so the file's text is added to the message under a header naming it. Up to four files and
  100 KB together; a file that is not UTF-8 text (a PDF, an archive) is refused. A chip shows the
  name and size with a Remove, and the files are kept and cleared as the images are.
- **Gen-UI cards** draw a complete `ui` block live in a session's chat, with the Generative UI
  plugin's own parser and components, vendored (Apache-2.0, pinned commit) with a script that
  reports when upstream moves. Before, it showed only the block's title. Buttons that send a reply
  send it to that agent; components that need the plugin's daemon (`Changes`, `Commits`, `Map`,
  `Load` and others) show a note instead; a block still being written or one that does not parse
  keeps the title card, with the first error. The renderer is about 400 KB (120 KB gzipped) and
  the host's build puts it in the plugin's one file, so installs grow by that much. The spec
  language has no way to run code.
- On a phone, **Office settings** opened from the 3D view scrolls: the four section tabs stay at
  the top and the chosen section scrolls under them, so Branding and every field below it can be
  reached. Before, the sheet did not scroll and what did not fit was cut off. The tabs show
  their icon over their name on a narrow screen.
- A session's **Options** button is as tall as itself. Before, it kept 240 pixels of the panel
  for itself and the conversation above was left a sliver, worst on a phone. Opened, the options
  are a card over the reply box that scrolls inside itself. Before, each option kept 240 pixels
  too, and the ones that did not fit were drawn under the reply box.
- Settings: **Writer mode** has a row of its own and its modes wrap. Before, the modes past the
  third were cut off at the edge. The floor plan, Team chat and cup pills wrap too.
- The office's own interface speaks Vietnamese and Thai when that is the 3D office language, or
  the app's language for Automatic, as it already does Indonesian: buttons, fields with their
  hints and placeholders, switches, dialogs, cards, the settings page, and the lines built from
  data. The words were written by a machine and have not been read by a native speaker. A test
  fails when a text is in one language's table and not in another's.
- **Keep watching** now covers the plan limits and the host's memory for the webhook. The plan
  limits are read every 5 minutes with no office open, and a provider's closest limit sends one
  message as it reaches 80%, 95% and 100%, once until it resets; a provider switched off in the Host
  card stays out. The host is read every minute with no office open (Linux), so the Host card's
  30-minute RAM and CPU history has no gap, and memory at 90%, the Host card's red, sends one
  message until it is back under 80%. **Notify for** keeps its two choices: a plan limit used up and
  memory nearly full are danger, the 80% and 95% messages are warnings. The weather and the
  street's checks still run only while an office is open.
- A session's reply box can attach images on the web, with the team chat's own button and limit of
  four. They go with the reply, a running turn included, and are kept with the typed text until it
  is sent or the tab is closed. Other files still go through **Open in workspace**.
- With **Gen-UI cards** on, an `app` block of the Generative UI plugin is drawn live in a
  session's chat in a browser or the desktop app: the agent's HTML page runs in a frame that can
  run script and nothing else, with no network, under the block's title. A `ui` block, an `app`
  block still being written, and any block on a phone stay a title card.
- The Host card works on **macOS**: memory, CPU, swap, disk, load and the largest process groups
  are read from the Mac's own commands. Linux is unchanged, and Windows still has no local reading.
- Stand-up notes: a daemon that restarts after 08:00 on a stand-up day, with no entry for the day
  in the notes yet, now writes it when the office starts, as soon as the Paseo API is there. A
  run due on one day that could only start on the next is still dropped. Before, the day's entry
  was never written.
- **Undo last turn**, a host setting, off by default: with it on, a session whose last turn
  edited or wrote files has **Undo last turn**, which puts those files back as they were when the
  turn began (a file the turn made is deleted) after asking, and says how many it restored and
  why it left any. It uses git and Paseo's turn hooks, so it works for every provider. A file
  changed since the turn, a path git ignores or one outside the repository is left alone; a
  change a shell command made is not undone. One turn is kept, in memory. The office writes git
  objects into the repositories agents work in while it is on.
- The team chat has **Jump to latest**: scroll up and a button in the corner of the list goes to
  the newest message, with the count of what arrived since. Sending a message also goes to the
  newest one, wherever you were reading.
- **Clear chat**, under the team chat's More actions, removes every message and the pin for
  everyone, after asking. It cannot be undone.
- The History vault is a folder, `office/vault/`, with a file per conversation, and the timeline
  is `office/timeline.jsonl`, a line per mark. A change writes one conversation, or adds lines to
  the timeline, where 0.2.14 wrote the whole file again. The `vault.json` and `timeline.json` of
  an earlier version are taken over when the office first starts, and then removed.
- **Keep watching**, a host setting, off by default: the office goes on reading the agents with
  no office open, every 15 seconds, so the Timeline, This week, the History vault and what the
  office notices have no gaps for the hours nobody looked.
- **Webhook address**, a host setting under Services: the office posts a JSON message there
  when it raises an alert (a loop, a refused call, two agents in one file, a taken port, failing
  checks) or opens an incident, so the owner hears of it with no office open. **Send a test**
  tries the address. By default only a loop and an incident are sent; **Notify for** adds the
  warnings.
- A room's board opened from the lobby's board has **Back to Lobby board**, so the lobby's is one
  press away and the dialog need not be closed first.
- Incidents: each one on the card has **Analyze**, which opens the New agent form with the
  incident as its first prompt, and **Add to lobby**, which posts it as a lobby task for an idle
  agent to pick up.
- Incidents: one resolved in Jira or Sentry closes at the next check. **Jira issue types** names
  the types that ring (Bug when empty). A Jira project key that does not exist, or that the token
  cannot see, is now a problem on the card and no longer silent.
- A session whose runtime Paseo closed, and that is not archived, stays in the office as an agent
  **At home**: the Sessions list keeps it, a reply brings it back, and a lobby task or a duty
  goes to it when no idle agent is free. Before, such sessions were not shown at all, and a task
  waited for a working agent to finish.
- A plan and a question are answered in the office's session panel: the plan's text with its
  actions and a line of what to change, the question as its form. Before, both sent you to the
  workspace.
- The 2D floor: an open incident shows as a banner over the floor that opens the Incidents card,
  roster teams sit together as on the 3D floor, and a desk says when its agent has the
  provider's own sub-agents at work.
- The office's own interface speaks Indonesian when the 3D office language is Bahasa Indonesia,
  and English when it is English: buttons, fields with their hints and placeholders, switches,
  dialogs, cards, the settings page, and the lines built from data (ages, counts, an agent's
  activity, a failure up to the host's own reason).
- Timeline: **Replay on the floor** replays the chosen range on the 3D floor. Its bar says the
  day and the time shown and who is on the floor, and has a track to jump along, ten minutes
  back or on, the speed (10× to 600×), Pause and Back to now. Before, a replay moved only inside
  the card.
- **Stop repeated failing calls**, a host setting, off by default: a request for the very call
  that just failed three times running is refused, and the agent is told why. Only where the
  provider asks permission for the call. Where it asks nothing, the office sends the agent a hint
  into its turn, and stops the turn if the same call fails again, on a host that can stop a turn;
  the webhook says when it did. A loop is seen within 5 seconds (15 with Keep watching and no
  office open).
- The session panel: open session tabs come back after a reload; typing `/` lists the session's
  slash commands; and **Options** shows what the session's provider lets a client change (a
  model or a mode, where it offers one) and changes it.

## 0.2.14 (2026-11-26)

- Team roster: a team is its teammates, whatever workspace each agent works in. Agents fill the
  first team, then the next, and the 3D floor shows one desk area per roster team: with GO-DEV
  (four teammates) and QA-GO (two), the first four agents sit as Team GO-DEV and the next two as
  Team QA-GO. An agent the roster has nobody left for keeps its own name and its workspace's
  team. Workspaces are no longer renamed, and a team no longer repeats across workspaces as in
  0.2.13. A closed agent is handed no teammate.
- A person on the 3D floor whose team changes while the office is open moves to that team's
  desks; before, the area kept its old name until the page was loaded again.

## 0.2.13 (2026-11-25)

- Team roster: once every team is held, the teams are shared. A workspace takes the team the
  fewest workspaces hold, so with two teams and ten workspaces every workspace shows a team name
  and none keeps Paseo's. Workspaces that 0.2.12 passed over take a team when the office is next
  open. Agents are named as before, per workspace.
- **Gen-UI cards**, a host setting, off by default: where a reply holds a `ui` or `app` block
  of the Generative UI plugin, a session's chat in the office shows a card with the block's
  title, not the block's source. The live card is drawn in Paseo's workspace chat.

## 0.2.12 (2026-11-24)

- The plugin overview says what the History vault keeps on the host and for how long, and which
  AWS CLI profile the CloudWatch alerts use and what they read. No change in behaviour.

## 0.2.11 (2026-11-24)

- Team roster: a **Teams** section in the settings holds teams and their teammates, and the
  office names workspaces and agents from it by itself: a workspace takes the first free team,
  and each agent in it one of the team's free teammates by chance. Paseo's own names are not
  changed (#44).

## 0.2.10 (2026-11-23)

- A room's board lists the room's agents under its form, each with what it is at and the
  unfinished steps of its checklist, so a room at work with nothing posted is no empty board. The
  lobby's board lists the same for every room under Agent tasks. A press on an agent opens it,
  and a room's name on the lobby's board opens that room's board (#40).
- Team chat, a host setting, picks whose words the team chat's people write: International, the
  default, is English worded for any office; Indonesia is Indonesian, with Indonesia's food,
  prices and places; Vietnam is upstream's lines as before. Lines already in the chat stay (#41).
- 0.2.9 was tagged and never published to npm: this version carries its changes too.

## 0.2.9 (2026-11-23)

- CloudWatch incidents: with an AWS profile and region in the settings, alarms in ALARM and error
  lines in chosen log groups ring the incident alarm, read through the host's own `aws` CLI.
- The Host card is wider and in four sections (Overview, Plan, Agents, System); Plan has a switch
  for each provider, so a plan nobody pays for no longer reads as "Out of".
- "Rename team" is at the top of a room's board in every view, not only the List view.
- The Attention count leaves out cards that only inform. In the full screen layout Attention and
  Activity are header icons, and Janitor, Stand-up, Reviews, QA and Library are toolbar icons.

## 0.2.8 (2026-11-23)

- What eats your plan: under This week, the five agents that used the most, by cost where
  reported and by time at work otherwise (#36).
- Forgotten work: the Host card checks each workspace's folder and its repository's other
  worktrees for files not committed, commits no remote has, and stashes (#36).
- Models: the Host card lists each agent that has sub-agents with the models they run on (#36).
- The cache clock: a resting desk's cup steams while the session's prompt cache is taken to be
  warm, estimated from the end of its last turn. An hour by default; five minutes or no cup in
  the settings (#36).

## 0.2.7 (2026-11-23)

- The office notices, as cards in the Attention strip: the same call failing three times running
  (Stop, Send a hint), a call auto mode refused, two agents changing one file (Tell both), a
  command whose port is taken (Tell the agent), and failing checks (Fix it) (#35).
- Pinned notes, a setting, are said again to an agent whose conversation is compacted during a
  turn (#35).
- These are noticed a few seconds after the fact and only while an office is open. Blocking a
  call before it runs and undoing a turn's edits are not in this version: both need real Claude
  Code hooks on the host.

## 0.2.6 (2026-11-23)

- History vault, off by default: turned on, the office keeps the prompts and the replies of each
  conversation in `office/vault.json` on the host, read through Paseo for every provider (#34).
- History searches what was said and opens a conversation, also after its agent is archived
  (#34).
- Prompt report: the last seven days' prompts against the prompt helper's rules, worked out on
  the host with no model (#34).

## 0.2.5 (2026-11-23)

- Timeline: a lane per agent over the last hour, 6 hours or 24 hours, replayed at 30, 60 or 120
  times the clock. Each lane says what its agent was at then. The replay is in the card; the 3D
  floor keeps showing the present (#33).
- This week: the last seven days added up, with time at work, turns, edits, commands, cost and
  the busiest team (#33).
- The office keeps the log itself, in `office/timeline.json`, for eight days. It holds what was
  seen while an office was open; the time between is a gap.

## 0.2.4 (2026-11-23)

- Plan limits: the Host card lists each provider's limits with how much is used and when each
  resets. From 80% used the toolbar's Host button names the closest limit, from 95% in the
  danger colour, and at 100% it reads "Out of" the provider (#31).
- Out of Claude: on the 3D floor a plan at 100% puts up the countdown board and sends that
  plan's resting people on a break until it resets (#31).
- Streamer mode is a setting, on by default as before. Off, the bubble over a person names the
  file, command or site they are at (#32).
- Graphics is a per-device choice of Auto, Low, Medium or High (#32).
- Sticky notes: up to four notes of the owner's on the 3D whiteboard, typed in the settings
  (#32).

## 0.2.3 (2026-11-23)

- The stand-up writer's mode is a setting: the modes its provider offers, Codex's Full Access
  among them. A mode that asks leaves the note unwritten, since nobody answers at 8:00 (#28).
- A team can go by a name of the office's own, set under its room's title. The workspace keeps
  its name in Paseo (#29).
- A provider's own sub-agents (Claude's Agent tool) come in through the door on the 3D floor and
  leave when their call ends (#30).

## 0.2.2 (2026-11-23)

- Jira and Sentry connections are set in the office's settings, under Services: Jira address,
  email and API token, and a Sentry auth token, each with Test connection, Save connection and
  Remove (#26).
- Saved connections live in `office/trackers.json` in Paseo's home on the host, readable by the
  daemon's user only. A token is never sent back to the app.
- A host with nothing saved still reads `ATLASSIAN_BASE_URL`, `ATLASSIAN_EMAIL`,
  `ATLASSIAN_API_TOKEN` and `SENTRY_AUTH_TOKEN` from the daemon's environment.
- A saved connection holds from the next incidents check, with no daemon restart.

## 0.2.1 (2026-11-22)

- Fixed: Office 3D failed to load on Android with "undefined cannot be used as a constructor".
  The app's side no longer needs `Intl.PluralRules`, which Android's engine lacks (#21).
- Phones: session chat and team chat open in native dialogs (#24), Activity, Sessions and
  Attention use the native Office sheet (#25), the team chat composer stays above the keyboard
  (#23), and the conversation sheet gives messages more room (#20).
- Fullscreen Office 3D is a workspace, and idle agents pick up lobby tasks (#3).
- An idle person takes an open duty at once, at any hour (#15).
- Host details show live diagnostics (#19), and configured SSH hosts show memory, load and disk
  use (#12).
- Team chat sits beside the Details sidebar (#18), and Sessions is on the left of the fullscreen
  header (#17).
- A resting session collects manually brewed coffee (#16). Elevator crossings are recorded, and
  coffee and lobby branding are back (#13).
- Changed: archiving an idle session when its worker goes home is now opt-in, under Automation
  (#22).

## 0.2.0 (2026-11-20)

- The fullscreen office has collapsible sidebars (#2).
- Staff and daily-life scenes on the floor, fed with agent cost, repository ages, team tenure and
  the lift's servicing. The staff scenes speak in the team chat (#1).
- Floor plans: company floor or cozy room, a host setting the camera bar follows.
- Camera extras: photo mode's Auto, Day and Night, a first-visit tour, a 15-second clip, and a
  glide to a person who asks for a permission.
- Sound: a device setting, off by default, with a button on the floor's toolbar.
- Fixed: a team already in the directory is no longer seated as an intern when the tenure list is
  first seeded.

## 0.1.0 (2026-11-19, Git tag only)

- First release: a community port of my-office for Paseo, with agents at their desks in 3D.
- The stand-up notes' days are a setting.
- Fixed: the app's side uses no array method a phone's engine lacks.
