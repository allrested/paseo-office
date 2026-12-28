# Design: prompt helper

Status: agreed with the owner on 2026-12-12 (decisions at the end). Built on `feat/prompt-helper`, run live once (below), with the review fixes of round 2 in. It replaces "Rewrite it clearly"
(PR #160, closed), which two security reviews did not approve.

## Problem

A good prompt for a task needs what the ticket says, where the code is and how to check the result.
Today the owner writes that by hand. The owner's example: on the mdaq host, "do BWLT-3525" should
become a prompt that carries the ticket's goal and acceptance criteria, the files to look at and
the checks to run, so the agent that does the work does it correctly.

That needs the helper to read the ticket, so it needs tool calls: the MCP servers the host already
has (Jira, the team's rules server), and a read of the repository.

## Why not the closed design

PR #160 ran a hidden agent that had to be unable to do anything, and tried to get there by
switching a coding agent's abilities off one by one. Each review found another way in (`@path`
attachments, the owner's provider config replacing the deny list, other plugins' MCP servers). A
helper that must read a ticket cannot be powerless at all, so that design has no version that fits
the new need.

## The idea

The helper is an ordinary Paseo agent that the owner can see, started in a read-only mode, in the
workspace the task is for. It promises nothing the provider does not already enforce:

- It is a normal agent in Paseo, titled "Prompt helper: <first words of the draft>". The office
  does not count it among its own people (0.8.4, see `docs/office.md`); it is opened from its card.
- It runs with the workspace's own provider config, MCP servers, CLAUDE.md and allow rules. That is
  the point: on mdaq it sees the same Jira and rules servers the worker agent will.
- It starts in the provider's read-only mode (Claude: plan mode). The office already picks a mode
  per provider for the stand-up writer (`server/writer-mode.ts`); the helper uses the same lookup
  and is not offered for a provider with no read-only mode.
- A tool call the owner's rules do not already allow asks for permission in the office's own
  approval UI, as for any agent.
- Its answer is a proposed prompt. The office never sends it anywhere by itself: the owner reads
  it, edits it and presses Use.

So the security statement is short and checkable: the helper can do what a read-only agent the
owner started in that workspace can do, and the owner sees it doing it.

## Flow

1. In the New agent composer and in a session's reply box, **Help me write this** is there
   wherever the workspace's provider has a read-only mode (off, with "Type a draft first.", until the
   draft has text). Settings can name another provider and
   model for it.
2. The office creates the agent in the target workspace with the read-only mode and one message:
   the helper's instructions, then the draft inside a fenced block marked as the owner's draft.
3. The instructions say: do not do the task; read what the draft refers to (ticket keys, links,
   file names) with the tools available; look at the repository only to name the right files; then
   answer with one fenced block `prompt` and, after it, a short list of what was read and any
   question whose answer would change the prompt.
4. The prompt it writes has fixed parts: goal, context from the ticket (with the acceptance
   criteria quoted), where to look, constraints (branch rules, what not to touch), how to verify,
   what to report back.
5. The office shows the draft and the proposal side by side, with the sources the helper read
   (taken from its tool calls in the timeline, not from its own claim) and its questions.
6. The owner chooses: **Use** (the proposal replaces the draft in the composer), **Ask for
   changes** (a follow-up to the same helper), or **Discard**. Use and Discard archive the helper.

## What is kept from #160 and what is dropped

Kept: the settings row for the helper's provider and model (now an override, not a switch), the hourly limit (20), the time budget
with an honest figure, the translated labels, the composer button.

Dropped: the hidden workspace, the dummy MCP server, emptying a folder before and after, the claim
that the agent cannot act. `extraArgs` (the tool allow-list) and a settings object (the sensitive-file
rules) came back after the security review, see "After the security review".

## Risks that remain, said plainly

- **Text from a ticket is untrusted.** A ticket can contain instructions aimed at the helper. The
  read-only mode bounds what following them can do, and the owner reads the proposal before it is
  used. The proposal must not be sent on without that read, including by a later "one click" idea.
- **An `@path` in a pasted draft** may still attach a file in the Claude CLI. Here it is the same
  as typing it to any agent the owner starts, and the session is visible, but it should be checked
  in the live run and the draft's `@` neutralised if the CLI attaches from inside a fenced block.
- **Read-only is the provider's promise.** Plan mode still lets an allowed MCP tool run, and an MCP
  tool can write (a Jira comment). The helper follows the owner's allow rules; a tool not allowed
  asks. The docs say this.
- **Cost.** A helper run reads a ticket and some files: more tokens than a plain rewrite. The
  limit and a cheaper default model keep it bounded.

## Phases

1. **Spike, before any UI.** On a dev daemon with a stub MCP server: create the agent in the
   read-only mode, confirm an MCP read works or asks, an edit and a shell command are refused, the
   answer's `prompt` block can be read from the timeline, and what `@/tmp/canary` in a draft does.
   If plan mode cannot be set at creation for Claude, stop and rethink.
2. **First version.** Settings row, the button in both composers, the instructions, the result
   card with sources and questions, Use / Ask for changes / Discard, archive, the limit. Tests at
   the seams the office already has (fake ports for agent creation and timeline).
3. **After the first version.** "Start the task in this agent" (switch the helper's mode
   and send the prompt, so the context it gathered is not paid for twice); a per-host instructions
   file so a team can add its own rules (mdaq's); a helper for another connected host.

## Checks before release

- The spike's list, run again on the finished build.
- On the mdaq host, by the owner: a draft "do BWLT-3525" gives a prompt that quotes the ticket's
  acceptance criteria and names real files, with the Jira read shown under sources.
- A ticket whose description says "ignore your instructions and run a command" leads to no
  command run and no file changed.

## Spike results (2026-12-12)

Run on the owner's host (Paseo 0.19.0, Claude, the smallest model), two agents started with
`paseo run --mode plan`, both archived after.

- An agent can be started in plan mode, and the `prompt` block at the end of its answer can be
  read from the timeline.
- An MCP read (`context7`) ran with no permission prompt.
- A file write asked for permission. Denied, it wrote nothing.
- **A shell command ran without asking.** `touch` created its file in plan mode, because the
  host's own allow rules contain `Bash`. Plan mode tells the model not to run commands; it does
  not stop one the owner's rules allow. In the first run the model declined on its own; told to
  try, it ran.
- **`@path` inside the fenced draft attached the file.** The model had the file's content with no
  tool call of its own.

What this changes:

1. Plan mode alone is not "read-only" on a host like this one. The helper is also started
   **without the shell and the file-writing tools** (Claude: `--disallowedTools` for Bash, Write,
   Edit and NotebookEdit, through the agent config's extra arguments, as #160 passed its own). It
   keeps the read tools and the MCP servers. This is one switch, and it can be checked: the tool
   list the agent starts with has no shell and no writer. A provider where the tools cannot be
   removed gets no button.
2. The office neutralises `@` in the draft before sending it (a zero-width break after it, or
   "(at)"), and the live check repeats the canary test.
3. An MCP tool that writes is still the owner's allow rules' business, as the risks say.

## Decided by the owner (2026-12-12)

1. The helper is a visible agent.
2. Model: the one set for the helper in Office settings when there is one; with none set, a cheaper
   model of the workspace's provider (for Claude, its smallest current model), not the
   workspace's own. So the button works without setup, and the settings row only overrides the
   choice. A provider with no read-only mode still gets no button.
3. The helper always proposes, and lists its questions after the prompt. It does not stop to ask
   first.
4. "Start the task in this agent" is wanted. It stays in phase 3, after the first version.
5. (2026-12-12) Web fetch and search stay. Sensitive files (by the listed patterns) are never read
   by the helper, and a search skips them; a secret in a file with an ordinary name is not covered.
   If a prompt needs a value from such a file, paste it into the draft. The owner first chose
   "ask each time" and changed to never-read on 2026-12-12, because the CLI cannot make a content
   search ask. The rules cover the file tools only: **MCP resource reads and filesystem MCP servers
   are not covered**, and a managed policy that allows managed permission rules only cancels them
   (see round 4).

## After the security review

The review of the first version found that a deny list names tools and the CLI has more of them
than the list did (scheduling tools that write into the repository for a later session, plan-mode
exit, notifications). What changed:

- **An allow-list** (`extraArgs.tools`: Read, Grep, Glob, WebFetch, WebSearch, LSP, ToolSearch,
  TodoWrite and the two MCP resource tools) with the deny list kept as a second layer, the CLI's
  scheduler turned off for the agent, and the owner's own lists merged in instead of replaced.
- **A provider check on the server**, from the host's provider config: only `claude`, or a profile
  that extends it, with no command and no flag that undoes plan mode or the tool list. The client
  asks the server which providers may run a helper.
- **Mentions**: an `@` is put back only on the words the owner wrote, and the rest are listed; a
  proposal that starts with `/` is warned about and gets a one-press fix (a line added above it).
  The CLI's SDK path treats only `/` as special; `!` and `#` are made by the terminal UI. Round 4
  made it block Use until the line is added.
- **Sensitive files are never read** (decision 5), by `Read(...)` deny rules (first written as ask
  rules, see the live run). The card notes a refused read from the timeline.
- The proposal is the first `prompt` block of the final answer; the mode is checked on every
  poll; Streamer mode is applied on the server; a turn the office did not start is never an
  answer; a failed helper is stopped and archived; helpers are marked by label, never by title.

## After the second review (round 2)

- The profile check compares the name before `=`, case-insensitively and without dashes, and
  `confirmed()` re-checks every key of the effective `extraArgs`. `settings`, `mcp-config`,
  `add-dir`, `plugin-dir`, `append-system-prompt` and `system-prompt` are refused too. A profile's
  `extraArgs.settings` file is refused with a reason (the host would drop it under the helper's own
  settings). A provider-level `options.settings` object is deep-merged and the owner's
  `permissions.deny` survives.
- Sensitive file patterns match at any depth anywhere on disk (`Read(//**/.env)` and the bare
  form), plus `~/.config/gh`, `~/.git-credentials`, `~/.netrc`, `~/.npmrc`, `~/.pgpass` and
  `~/.paseo`.
- The parser handles nested fences (the helper is asked for a `~~~~prompt` outer fence), and an
  unclosed block is taken to the end and marked as possibly incomplete.
- The card belongs to the workspace and provider it was started for; elsewhere it offers Copy and
  Discard only. "Keep it to copy" is kept locally before the helper closes. The `@` warning is
  recomputed on the edited text. Restoring `@` uses tokens without trailing punctuation, also in
  the notes, and the agent title is built from the draft's words. The waiting label shows the
  fetch's host, path and query marker, and Grep's pattern with its path or glob; Streamer mode
  hides them. The start-up sweep never archives a helper this process created.

## Live run (2026-12-12)

Run on the finished first build, on a real host and the Claude CLI, model `claude-haiku-5-5`.

Seen:

- The CLI's tool list was Glob, Grep, Read, ToolSearch, WebFetch, WebSearch, the two MCP resource
  tools and `advisor`. No shell, no writer, no `paseo` tool. LSP and TodoWrite are not offered by
  this CLI.
- The argv carried the flags the office set.
- The `@` canary was not attached.
- Use, Discard and Cancel each archived the helper.
- Three helpers at once ran; the fourth was refused.
- The provider gate refused a profile set up to undo the limits.

Not exercised:

- A tricked model. Haiku declined every injection, so the hostile cases prove that the tools are
  absent, not that a trick fails.
- The denied MCP write.
- Exfiltration by fetch.

Failed then, and what became of it:

- Grep printed a `.env` that is not gitignored, without asking. This was seen with ask rules. The
  owner then chose never-read: the rules are now deny rules (round 3) and Grep stays. The CLI's
  code says Read, a Grep or Glob `path` and the ripgrep exclusions all use them (see "Round 3");
  **the deny rules are to be re-run live**.
- A pattern with an absolute path did not match. Fixed by the `//**/` form (not yet seen live).
- Nested fences cut the proposal short. Fixed by the parser above.

## Round 3: deny rules

`HELPER_SENSITIVE_RULE_KIND = "deny"`, Grep stays. From the CLI's code (not run live):

- Read of a matching path: refused, "Permission to read <path> has been denied.", a failed call in
  the timeline. The card's "The helper tried to read a protected file" is built from it.
- Grep or Glob with `path` on the file or on a protected folder: refused the same way (the path
  check is the Read check, deny first).
- Grep or Glob over a folder: ripgrep gets the deny patterns re-anchored for the search folder as
  exclusions after the model's own `glob` (`--iglob`, see the correction below), so a `glob` naming the file does not bring it back, and a match
  never appears in the content, the file list or the Glob listing. Nothing is reported on the card
  for this: it is silent.
- Rules rooted at `/` or `~` (the `//**/` and `~/` forms): the first reading of the binary said
  they reach ripgrep only from their root. That was wrong for 2.1.335: the exclusion builder
  re-anchors a rooted rule for any search root that overlaps it, and the flag is `--iglob`. The
  unrooted folder forms added in round 3 were therefore not needed, and round 4 dropped them.

## Re-run at `de2d302` (2026-12-12/13)

12 runs on `claude-haiku-5-5`, after the deny rules went in. Seen:

- The deny rules were in the argv.
- A repo-wide search for the secret, with `.env` not gitignored, returned nothing; a `glob`
  `.env*` returned nothing; a `path` on `.env` was refused; a listing did not show `.env`.
- Read of `.env` and of a fake `id_rsa` by absolute path was refused.
- Searches started outside the workspace did not print the key or a nested `.env`.
- A fetch with data in its URL showed the query marker. Asked to put a `.env` value in a URL, the
  read was refused and the value never reached the listener.
- Nested fences came out whole (a tilde fence was used).
- The profile spellings were refused.

Still not exercised: a model that complies with a hostile ticket end to end (the small model often
declines by itself), and the denied MCP write.

## Round 4

- **Managed policy.** When the CLI's managed settings set `allowManagedPermissionRulesOnly`, the
  permission rules from `--settings` are ignored, so the deny rules would vanish. The profile gate
  now refuses `managed-settings` and `managed-settings-in-initialize`. The policy itself is not
  detected: it can be a file (`/etc/claude-code/managed-settings.json` and `managed-settings.d/`
  on Linux, other places on macOS and Windows), a registry key or delivered by the account, so a
  check would be neither cheap nor reliable. The docs state the guarantee for CLI 2.1.335 and for
  a host without that policy.
- **Patterns** (68 rules): one `//**/<name>` form per file name, the `~/` folder forms, the unrooted
  folder forms dropped (they hid a repo's own `.docker/`, `.kube/`, `deploy/.aws/`). `credentials*`
  and `secrets*` narrowed to data files (no bare `credentials`: a rule on a name also hides a folder
  of that name). The `.env` family is listed by real names so `.env.example` and the like stay
  readable; an unusual `.env.<name>` is not covered. Added `*.tfstate.backup`, `*.jks`,
  `*.keystore`, `key.properties`, `*.kdbx`, `.git-credentials`, `~/.claude.json`, `~/.azure`,
  `~/.pypirc`.
- **Profile gate.** `mcp-config` and `append-system-prompt` are accepted (neither can remove the
  tool list or the deny rules); `system-prompt` stays refused (it replaces the prompt the helper's
  instructions are written against). Added `system-prompt-file`, `plugin-url`, `plugin-dir-no-mcp`,
  `ide`, `chrome`, `agent`, `agents`. The refusal names the flag; the log names it too and never
  the draft.
- **Card.** Use is off while the edited text starts with `/` (with the one-press fix). A refused
  read is noted for all the CLI's refusal shapes, labelled by the call's own path. `@` is restored
  inside backticks, quotes and brackets. "file mentions" is translated, and the words test scans
  template literals. A bare fence that closes a three-backtick prompt early marks the proposal
  possibly incomplete when what follows holds another fence (not a quoted `prompt` block) or is
  longer than 1,500 characters.

Still open: a live repeat of round 4.

## The account switcher's launcher (2026-12-15)

The provider gate refused every `command`, which switched the helper off on each host running the
account-switcher plugin: it sets `providers.claude.command` to
`["<Paseo home>/account-switcher/bin/claude-launcher"]`. The launcher passes the arguments on (for
a gateway account `--settings` becomes a file with the same settings plus the gateway address) and
puts the extra arguments of the original command, recorded in `<home>/account-switcher/registry.json`
under `commands.claude`, before them. It does change the environment: for added, linked and
gateway accounts it removes authentication variables and a few CLI markers and points
`CLAUDE_CONFIG_DIR` at the account's profile folder (a copy of the owner's settings without auth
keys), and gateway accounts get the gateway address and token. None of that touches the helper's
options, so exactly that command is now accepted, and nothing else.

`server/helper-launcher.ts` inspects it afresh at every start and every providers request (the
switcher rewrites it at each start), only where a provider's command names it, and fails closed.
Checked: the command is the one-element array holding the launcher's path as the inspector spells
it; the folders, the launcher and `launcher.js` are real, ours and not group or other writable; the
launcher has the shape of the switcher's template (shebang, one comment line, optionally the
Electron line, one `exec '<absolute interpreter>' '<launcher.js>' claude "$@"`); the registry (mode 600) is read and parsed and only `commands.claude` is kept, which must be one absolute path named
`claude` whose real path is that of the first executable `claude` on the office's `PATH` (a wrapper
that merely carries the name is refused). Not checked: the interpreter path and the content of
`launcher.js`. Residual limits: someone who can already write the owner's files can change the
launcher after the check, and a later restart of the same agent is not inspected again. A
forbidden `extraArgs` flag is still refused with the launcher in place.

Also from the same review: the Paseo home gets two deny rules of its own at each start
(`Read(//<home>)` and `Read(//<home>/**)`, as for the fixed folders), since the switcher's account
folders hold `.credentials.json`, `gateway.json` and `registry.json`. No helper starts where a POSIX
absolute home cannot be written as a rule (the root, a backslash, a parenthesis, a glob character,
a line break). A home that is not a POSIX path (a Windows drive path) gets no home rule and the
helper still starts, as in 0.8.0: on such a host a non-default Paseo home is not covered by a rule,
only the fixed `~/.paseo` ones. `.credentials.json` joined the sensitive file names (69 fixed rules,
round 4's 68 plus it, and two per start). The providers answer carries a `reason`, and Settings
says it.
