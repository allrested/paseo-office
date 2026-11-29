# Design: work that comes in by itself

Eight changes after the board's tasks (`docs/design-board-tasks.md`), from a second look at Multica
and a look at T3 Code. The board now carries a task from To do to Done with its result. What is
missing is the way in and the brake: issues do not reach the board by themselves, nothing asks
before spending a plan on them, and the owner hears about a blocked task only with the office
open. Each change is its own branch and pull request against `main`, in this order.

Three facts about the plugin shape every change here (checked in the code, 2026-11-28):

- **A plugin takes no web request.** The SDK gives RPCs from Paseo's own clients, hooks and
  settings. So everything from outside is fetched: a poll, never a webhook.
- **Handing work to an agent needs the Paseo API**, which reaches a plugin only on a handler or a
  hook. After a daemon restart the pickup, and any run that prompts an agent, wait until an office
  is opened or an agent opens or ends a turn (`docs/office.md`, "Schedules"). What only reads from
  outside and posts as the owner does not wait: the intake and the Telegram poll run on their own
  timers with no office open. The plan's limits are read on the server only with **Keep
  watching** on (`server/plan-watch.ts`, every 5 minutes), and that read needs the API too.
- **A secret is not a setting.** Settings are readable by clients. A token is kept as the Jira and
  Sentry tokens are: a file only the host's user reads, or the host's environment, written through
  an RPC that never sends it back (`server/tracker-credentials.ts`).

## 1. A backlog

**Problem.** Every open lobby task is handed to the next idle agent at once. There is no place for
work that is known and not yet wanted.

**Change.** A lobby task can be held back: `office_post` takes `backlog: true`, and the form has
**Add to backlog**. A held task is `open` with `backlog` on the post; the pickup passes over it and
an agent cannot claim it ("in the backlog"); the owner can. The kanban gets a **Backlog** column,
first on the left; the list a folded Backlog section. **Start** on a card clears the mark, and the
task is handed out by the rules it already has (its agent, its team, what it waits on). A reopened
task does not go back to the backlog.

## 2. A gate for starting by itself

**Problem.** Starting backlog work by hand does not scale, and starting all of it spends the plan.

**Change.** Host settings under Automation, all off or empty at first:

- **Start backlog tasks** (off). On, the office starts the oldest held task that is ready (one that
  still waits on other tasks is passed over) when the pickup could hand it out (Agent tools on and
  wakes not paused) and all of these hold; the lobby says which one stopped it when one does not:
  - every limit of every provider in use is under **Start under** (70%);
  - fewer than **At once** (3) lobby tasks are in progress or to do (claimed, or open and not
    held);
  - fewer than **Per day** (10) were started by the office today, in the notes' zone.
- A limit that cannot be read counts as over: with Keep watching off, or before the first read,
  nothing starts by itself. The setting says so beside its switch. If the day's count cannot be
  read or written, nothing starts either.
- A held task that came from a ticket is passed over unless **Let the gate start imported tasks**
  is on (off): its text is other people's, and the gate would start it unread.
- **Why it waits.** The lobby shows a line over the Backlog while the switch is on: "Starting by
  itself", or the reason in the order the gate looks: not picking up work (`no-pickup`), nothing
  ready (`empty`), no reading (`no-reading`), a limit (`limit`), too many in progress or to do
  (`at-once`), the day's count reached (`per-day`), the count unreadable (`no-count`).
- **Pace.** The plan pill says "Claude 5 hours: at this pace out by Thu 14:00" when two readings at
  least 5 minutes apart put a limit at 100% before its reset, at any level of use: alone while no
  limit is near, else after the usual note. It names its provider and window. It is a line, not a
  rule of the gate.

The gate only ever starts backlog tasks. A task posted to To do is handed out as today, with one
brake that no switch turns off: while a provider reads Out, the pickup gives its agents no new
unnamed work, and a task named for one of them still goes to it. A provider reads Out when any
one of its counted limits is at 99.5% or more in a reading no older than 15 minutes, so this
needs Keep watching too.

## 3. Jira issues on the board

**Problem.** The Jira connection only rings the incident alarm for new bugs. A ticket becomes a
lobby task by hand.

**Change.** A setting **Jira intake**: a JQL of the owner's own, and Backlog (the default) or To
do as where a ticket lands. Every 10 minutes, with the connection the office already has, the
office reads the tickets the JQL matches and posts each one it has not seen as a lobby task: `KEY
summary`, the link, the description's first 1,000 characters. A run posts at most 20. Tickets it
has seen do not use the run up: it reads past them, 20 a page, until it has 20 new ones or has
read 100 matches, and when all 100 were seen it says to narrow the JQL. The post carries
`source: { kind: "jira", key, url }`, shown as a chip that opens the ticket.

- A ticket is posted once, and is known by its site as well as its key, since `PROJ-1` is one
  ticket only on its own site. The tickets seen are kept in `<PASEO_HOME>/office/intake.json` as
  `jira:<host>:<KEY>`, and the board is checked by the key and the host of the link. A task the
  owner deletes does not come back; after the connection moves to another site, that site's
  ticket of the same key is imported as its own task.
- With 50 imported tasks open or in the backlog, the intake waits.
- The ticket's text is the task's text and is cut like any post. It is other people's words
  reaching an agent's prompt, so it is kept in its place: in the prompt its lines sit deeper than
  the office's own blocks, the board read names the ticket and not the owner as where it is from,
  and shows an agent only the first line of a held one. The setting says so, and Backlog is the
  default so that the owner reads a ticket before an agent does. **To do** hands each ticket to
  the next idle agent unread and past the gate, and the setting warns of it where it is chosen.
- **Write back** (off): when the task is done, a comment on the ticket with the result, and only
  on the site the task came from. It is tried when the task is done and once more at the next
  run, and never again after a timeout, since Jira may have taken it. A task reopened and done
  again comments again. It needs a token that may comment; nothing else is written and no ticket
  is moved.

## 4. GitHub issues on the board

**Change.** GitHub issues come in beside Jira's, through the host's `gh` CLI as CloudWatch goes
through `aws`: the office holds no GitHub token, and only github.com is read. A setting names the
repositories and a search (`label:agent is:open`); `gh issue list --json` is run for each
repository with a timeout and an output limit, no shell. The post carries `source: { kind:
"github", key: "owner/repo#12", url }`, the key in lower case, so a setting edited only in its
case brings no issue twice. The seen file, the 20 a run and the 50 open are shared with Jira.
The rest is not as for Jira:

- **No paging.** A run reads the first 20 matches of each repository. Once those are all
  imported nothing newer is reached, and the state says to narrow the search.
- **Whose issue it is.** The search may not name a repository, since the list does that. Each
  issue's own address is still checked against its repository's, because a search can bring in
  another's; one that does not fit is skipped and counted.
- **Write back** (off) is a comment through `gh issue comment`, tried as Jira's is. GitHub draws a
  comment as markdown under `gh`'s account, where a result naming a team or an issue would notify
  and link, so the result goes inside a fenced code block. A repository no longer in the settings
  is not commented on.

## 5. The office in Telegram

**Problem.** A blocked task waits until the owner opens the office. The webhook the office has
(`notifyUrl`) only sends, and nothing can answer through it.

**Change.** A Telegram bot the owner makes: its token kept as a tracker's is (or
`TELEGRAM_BOT_TOKEN`), a chat, and the Telegram user ids that may speak to it. The office calls
Telegram; Telegram never calls the office (`getUpdates`, a long poll).

- **Out**, each its own switch: a task needs you (with the question), a task done (with its
  result), an incident and a plan warning, all on at first, and a claim stalled, off at first. Of
  the notices the webhook gets, only the incident and the plan warning go here; its alerts (a
  loop, a refused call, two agents in one file, a taken port, failing checks) and the host's
  memory do not. A duty done is not announced, since the pretend ones are acted out every day.
- **In**, from the listed user ids only, written in the configured chat or in the sender's own
  private chat with the bot. A listed user in another group is not heard.
  - A reply to any of the bot's messages about a task is posted under that task as the owner's
    reply, which unblocks a blocked task and wakes its agent. It is matched in the chat it was
    written in, the private chat too.
  - `/task <text>` posts a lobby task, to the backlog unless the setting says To do; at most 20
    an hour, from everyone together.
  - `/board` lists the lobby's tasks not done: in progress, needing you, waiting, to do and in
    the backlog.
  - A forwarded message is never acted on: its words are someone else's.
- Anything from another user id is dropped and counted, its text never logged. The list is the
  security line: a message that reaches an agent can make it run commands with its permissions.
  It decides who is heard, not who reads: everyone in a group chat reads what the office sends.
- The team chat is not mirrored in this change. Slack, by Socket Mode, would be a second bridge
  of the same shape and is left for later.

## 6. Checkpoints

**Problem.** Undo last turn (`server/undo-turn.ts`) keeps one turn, in memory, and puts back only
files an edit or write tool touched: what a shell command changed stays. Nothing shows what a turn
changed.

**Change.** The snapshots it already takes before and after a turn (tree objects made through a
copy of the index: no ref, the real index untouched) are kept for the last 10 turns of each agent.

- **What this turn changed**: in the session's panel, the files between a turn's two trees, with
  added and removed lines (`git diff-tree`). It includes what a shell command changed.
- **Undo** steps back turn by turn, newest first. It puts back everything that changed in the
  folder during the turn, by a tool, by a shell command or by anyone else working there, not only
  the files an edit tool touched; a file changed since the turn is skipped and said. It undoes
  the turn the panel showed, and is refused when that is no longer the newest.
- It is refused while the agent is at work, and while another agent is in a turn in the same
  work tree. It stops, touching nothing more, when a turn begins there.
- A turn that could not be snapshotted drops the turns kept before it, since they would no longer
  be one step back each, and the panel says so.
- Still off by default, in a git work tree only, and in memory: a daemon restart forgets the
  checkpoints.

## 7. Hand a task over

**Problem.** When a provider's plan is used up, the tasks its agents hold wait for the reset. The
agent cannot even be asked for a note: it has no turn left.

**Change.** **Hand over** on a claimed task, in the board and the Tasks card, which offers it on
its stalled rows. The office reads the holder's last answer from its timeline (up to 1,200
characters, as the chat does; only an answer from after the claim counts, since an older one is
about other work) and posts it under the task as "Where <agent> left it", with what a blocked
task needed first ("It needed: …"). It reopens the task marked `notProvider`, so the pickup gives
it to an agent of another provider. An assignment's prompt gains a **So far** block: the replies
under the task, labelled as reports, not instructions, each cut at 600 characters like the
results it waited on and the newest at 1,600, so a hand-over's note comes whole. The task's own
text sits deeper in the prompt than these blocks, so no task can pose as one.

- A task named for an agent loses the name when the owner hands it over, or it would wait for the
  agent it was taken from.
- The former provider's agents are kept off the task until it is done: one that is not its holder
  is refused its claim, done, block and reopen. The owner gives it back by reopening it while it
  is open, which takes the mark off.
- **Hand over when a plan runs out** (off): the office does it by itself for the lobby tasks held
  by a provider that reads Out, each one whose holder is not in a turn and that an agent on a
  provider not out could take (of the task's team, when it has one). It skips a task named for
  an agent: the owner named it, and only the owner's own Hand over moves it.
- With no agent of another provider idle, a task the owner handed over waits in To do like any
  other.

## 8. A tour of a pull request

**Change.** **Explain** in the Reviews card posts a note to an idle agent of the team, as "Ask for
a review" does: its first line starts with `Tour request:`. The agent answers with the files in
the order to read them and why each changed, and the card shows that answer as the tour. The
office reads the pull request's head branch from the descriptor (it drops it today), and the card
draws pull requests whose base is another's head as one stack, in merge order.

## Left out

- **Slack**, and mirroring the team chat: after Telegram has been used for a while.
- **A door for outside assistants** (an MCP endpoint with sign-in, events, webhooks) and **pointing
  at a page** for an agent: both are Paseo's, not a plugin's.
- **Moving tickets** in Jira or closing GitHub issues: a comment is the only write.
- **Rebase the stack** and **Merge the stack** as buttons: the card shows the order, and an agent
  can be asked.

## The owner's choices

These are set as written above unless said otherwise:

1. The gate's starting values: under 70%, 3 at once, 10 a day.
2. Imported tickets land in the Backlog, and write back is off.
3. Telegram first, Slack later; the team chat is not mirrored.
4. Checkpoints stay in memory and off by default.
5. Handing over by itself when a plan runs out is off.
