# Agents on a host: Claude Code and Codex

The host runs each conversation on the person's own agent program, with their own subscription:
- Claude Code, in print mode with stream-json both ways;
- Codex, as `codex app-server` (JSON-RPC 2.0, one message per line).

One process runs per conversation, kept between turns. This page covers the drivers (`src/agents/`). Chats, turns
as the page sees them, the MCP tools and the subscription pool come in the next PRs.

## Which program

`src/agents/programs.ts` looks for each program in this order:
1. **Given when the host starts** (`SB_CLAUDE`, `SB_CODEX`): used as it is.
2. **The host's own copy**, in `<host folder>/agents/<kind>-<version>/`.
3. **One on the PATH**, if `--version` says it is at least the oldest the host works with (Claude Code 2.1.354, the
   first that knows Opus 5.6 and Sonnet 5.6 and asks for their whole output budget; Codex 0.170.0).
4. **Otherwise none yet.** The host never runs a program it didn't find this way (an older one on the PATH is left
   alone): a turn then ends saying so, and the pinned version (`src/agents/pins.json`) is installed once the person has said yes
   to it ([chats.md](chats.md): never because of a message alone):
   - it is the platform's npm package, fetched from the registry with no npm needed;
   - the pin's `size` is the tarball's exact size in bytes: a download a byte bigger is refused as it arrives, and
     one that ends short is refused too (`unpacked` beside it is the package's size once unpacked, for information);
   - the sha512 is checked against the pin before anything is unpacked;
   - tar unpacks it in a private folder, which is moved into place whole.

   Nothing is installed system-wide, and nothing of theirs ships with Sagebrush.

**Signing in is the person's.** The page opens a terminal on the host with the program's own sign-in started:
- `claude auth login --claudeai`;
- `codex login --device-auth`.

The host reads `auth status` / `login status` to know whether an account is signed in. A yes is cached for 10
minutes and a no for 5 seconds, so a fresh sign-in shows at once. Codex keeps the sign-in it started with in memory:
once a sign-in's terminal has ended, or a turn failed because the sign-in was refused, the next turn has a new process.

## What an agent may do

Each conversation's agent has a mode, its program's own (`src/agents/modes.ts`): Claude Code's permission modes, or
Codex's sandbox and approvals. The default does everything without asking. The program is what holds to its mode; the
host only passes it on, and shows the person what the program asks.

The host and its agents run as the person's own user, so by default an agent can read and change what that user can. The
host says that this is how it's deployed in its answer to `hello` (`deployment: "account"`, the only way there is), and
the page says it in words where a host is added and in the host's own window. It's the host's word, for the person to
read: nothing is allowed because of it.

- **On any other mode it works in a folder of its own** (`src/agents/folder.ts`), never the home folder or one that holds
  the host's files: the one the person chose for the conversation, else the host's `--work` folder if that will do, else
  `~/sagebrush-agents`. It's looked at anew at each start; one that won't do starts nothing.
- **A folder's own settings can run programs when a chat starts there, in every mode**, as Claude Code and Codex themselves
  do it: a project's hooks and its MCP servers. They begin before the agent does anything, so no mode asks about them. The
  page says so where a mode is chosen.
- **Codex's sandbox is as the mode's words say**, whatever `~/.codex/config.toml` adds: no network for its commands, and
  no other folder to change files in. If Codex says it runs a thread otherwise, nothing is run.
- **A mode is the program's it was chosen for.** On another program, a conversation held back gets one that asks, also
  after an open model in between, till the person chooses; back on its own, it has that mode again. A client that makes a
  new chat on an open model after a mode was chosen for it sets the mode first, on its agent, and then the open model.
- **A host put back to a version from before modes** leaves such a conversation closed, and its log says to upgrade: its
  `meta.json` is version 2. The others open as ever.

### Web pages an agent wrote

A web page (.html) opened beside a chat runs its scripts at once, or waits for the person's press. This host says which
(`fs.runs`, `src/files/page-runs.ts`), since an agent that is held back can read more than it can send. A page waits:

- in a folder where an agent on any mode but the default, or an open model, can write, or ever could since this host began to
  keep a list of those (`state/page-writers.json`); in the temporary folders; and among the chats' attachments;
- if the host's own tools wrote it for such an agent, wherever it is;
- if it's older than that list, is reached through a link, or has a second name;
- if any of that can't be told. Where the list can't be written, every page waits until the host has started again.

The answer holds for one content: it comes with the SHA-256 of the bytes it was said of, and the page runs no others.

A version from before this list (0.1.38) neither answers `fs.runs` nor adds to the list. After going back to one and updating
again, the folders of the conversations that are there then are added at the start; a conversation that was begun on the older
version and deleted there, or released from its mode, is missed. To have every page that's there by then wait, remove
`state/page-writers.json` before the update: a new list is begun.

Not seen: a page that the person, or an agent with full access, moved or copied out of such a folder (with git too); one a
held agent wrote elsewhere with a command the person allowed, or Claude Code on Plan or Auto, which run some commands without
asking; and what a program did that something other than this host held back. "At once" says where a page didn't come from, as
far as is known here. It says nothing about what the page does.

## Turns

A driver turns the program's output into the page's turn events (`src/agents/turn.ts`):
- `turn_started`, `turn_info` (the model);
- `message_revised` and `text_delta`;
- `thinking_delta`;
- `tool_call_started` and `tool_call_finished` (`src/agents/tools.ts` puts a call in words). A picture that Codex draws is
  such a call: its finish has `picture`, the file's path (`Attachments/drawn-….png`) and its size in pixels. The bytes come
  in Codex's own item, never from a file it names, and are kept with the files attached to the chats (`src/agents/drawn.ts`);
- `turn_usage` (what the turn used: below);
- `artifact` (a file the agent wrote in its folder, shown beside the chat: `path` in the host's working folder, or `file`,
  its whole path, in a folder chosen for the conversation that isn't in that one);
- `turn_error` and `turn_finished`.

**What a turn used:** each turn's record in the chat's log is its last `turn_usage` event (a long turn logs one a
minute, so a host killed outright loses little of it; the last one counts, never their sum). Beside the turn's whole
(`usage`) it has:
- `subscription` when the program had multiple sign-ins at selection time. Its `id` names the chosen sign-in.
  An optional random `identity` lets a paired browser ask this host for the display text known then via
  `accounts.who`. The host keeps that text privately in accounts.json: past a sign-out, until the last sign-in
  that had it is removed. It never goes into the chat log. Older turns have no selection to show.
- `sub`: which subscription it ran on, also with one sign-in: eight random hex digits, drawn once for each subscription
  (`src/agents/paid-by.ts`). What they stand for is in `paid-by.json` alone, and only a paired client is told, by
  `usage.rows {subs: true}`. There `of` is the same on every computer for the same subscription; whoever knows the
  sign-in's address can work it out, so it's in no log and no agent's tool. Not there where the program names no
  organization: then it's known on this computer only. A turn by an API key has none, nor one from before, and a number
  that came with a chat from elsewhere stands for nothing.
  Before each turn the host picks one (`src/pool.ts`): a new conversation gets the one whose week has most to lose an
  hour until its reset, with room in its 5 hours. It stays there while there's room, for a switch loses the prompt
  cache. If the person turned that on (`accounts.choice {move: true}`, or `sagebrush-host subscriptions move on`; off at first), it also moves of itself while there's
  room, to one whose week has 3 times as much to lose, or 1.2 times once it was idle for an hour, and never while
  something its agent began still runs, nor when its sign-in was chosen as it was made. The chat says when it moved, and
  why; a chat made into a file leaves that line out. How much each Claude subscription is used is asked of Claude Code,
  without a turn (in half a second as measured; one that takes 30 is ended. It's its `get_usage`, an experimental question of Anthropic's SDK that may change; any other answer is "not
  known"): as the host starts, after a sign-in, every 10 minutes while agents work, and hourly that day; never the same
  account twice within 10 minutes. `{ask: false}` turns that off, and the host goes by what turns report.
  The two are kept in subscriptions.json.
  Which sign-in a conversation is on is kept in chat-accounts.json, so after a restart of the host it goes on with
  the same one.
- `models`: per model, and per who used it (`by: "subagent"` for a subagent, `from` for an open model's provider): the
  model, its thinking level, tokens (new input, cache read, cache write and how much of that is kept for an hour, output,
  thinking where it's told apart), web searches, `cost_usd` where the program or provider reports it, and `big`: the part of
  the tokens that went with prompts long enough for a dearer price. Where nobody reports the cost, `est_usd` is what the
  tokens come to through the provider's API, and `prices` the date of the price table that says so
  (`web/workspace/agent-chat/prices.ts`: each price from the provider's own page, with its address and date; a model that
  isn't in it has no cost);
- `context`: how many tokens the conversation had after its own last request, and that request's model (Claude, Codex);
- `duration_ms`;
- `paid`: `plan` (a subscription), `extra` (beyond what it includes) or `key` (an API key).

What isn't known isn't there, and an older record without these reads as before. A turn that was stopped or failed has
its record too: what it had used by then. The counting is in `web/workspace/agent-chat/meters.mjs`, one for the host and
for the agents in the page:
- Claude Code reports each model's totals for the whole session, over a resume too: a turn's are the difference.
- Codex repeats a request's tokens after an interrupt, a compaction and a resume: only what its total grew by counts.
- A subagent's tokens are under the model it ran on.

**All of it, added up:** `src/chats/usage-book.ts` keeps a sum per conversation, quarter hour, agent, model and way of paying
(`usage/usage.db`, numbers and ids only), made again from the logs whenever it's missing or damaged. `usage.get` gives
the days and the conversations of a stretch of time, `usage.rows` every row of it. The Agents page's Usage window
(`web/agents/usage/`) adds up all of the person's hosts and this browser's own chats, by the same lines
(`web/workspace/agent-chat/use-sums.ts`), and says what isn't in the sum: a host that's away or too old, and tokens no
price is known of.

**The weekly limits:** `src/agents/week-book.ts` keeps each number a program said of a sign-in's week with its time, for
four weeks (`week-usage.json`). A sign-in no turn has used lately is asked for (`src/agents/ask-limits.ts`): Codex by its
app server's `account/rateLimits/read`, Claude Code by `get_usage`, without a turn, every 10 or 30 minutes at most, and
less often if it doesn't answer. `usage.weeks` gives a page the numbers of the last day, or of up to 28 (`days`); what they come to (what's left, the
rate, whether it lasts the week) is one function for the page and for the agents' `usage_rate`
(`web/workspace/agent-chat/week-rate.ts`). A sign-in without a number is unknown: never full, never empty.

`turn_info` says the model and thinking level a turn runs on, as the program itself says, and again when it moves.
An open model's also says which of the host's models it is (`of`, its id there): two endpoints may serve one of the same
name, and another key is offered only for the one that refused.

**Streaming (Claude Code):** its partial messages are sent in batches as revision 1 of a text block. The whole
message replaces them as revision 2 of the same id, so nothing is shown twice.

**Steering:** a message sent while a turn runs is steered into it.
- Claude Code gets one more user line into the same process.
- Codex calls an installed skill where a message holds `$name`, and a plugin where it holds `[@name](plugin://…)`, whoever
  wrote it. So what isn't the person's own words goes to it in pieces cut behind the sign (`src/agents/parts.ts`): the text stays as it is, and only the person calls
  them that way. `test/test-codex-skills.mjs` with `SB_REAL_CODEX=PATH` asks the real program, and runs with each new version.
  What a person pastes or forwards in a message of their own counts as theirs: it can't be told apart.
- Codex gets `turn/steer`. Steers Codex refuses because its turn had just ended run next, within the same turn, as one
  message in the order they were sent.
- The turn ends once, after everything sent has its answer.

**One turn at a time:** a turn asked for while another runs in the same conversation waits for it to end. A turn that
ends while it's still waiting (interrupted, or the host stopping) passes its own wait on, so the turn after it still
waits for the one running: two turns never share a process. Each turn owns what its process writes. A Claude Code turn that ends with lines still unanswered (an error, the idle wait, an
interrupt) ends its process too, so a late answer can never reach the next turn; the next one resumes the session in a
new process.

**Interrupting** ends the turn as "interrupted", only while that turn runs: an interrupt of a turn that already ended
does nothing. For Claude Code it also stops the process. Codex is sent `turn/interrupt`, and the next turn waits for its
answer: if Codex refuses it, or doesn't answer within 5 seconds, that process ends (the interrupted turn may still be
running in it), and the next turn starts on a new one.

**Stopping:** `drop` ends a conversation's process now if it's idle, else when its turn ends, a turn still starting on
it included. `stopAll` (the host stopping) ends every process at once, a dropped one too, and every turn running,
starting or waiting ends "interrupted"; nothing is delivered after. A process that ends under a turn always ends that
turn too.

**Who ended it:** a turn that was cut off says who by, in its last event (`ended`: `src/chats/endings.ts`): the
person, the host (it stopped, or restarted for an upgrade), or the agent's own program (ended by a signal, out of
memory). An agent's own record can say that the person stopped it when nobody did, so its next turn begins with one
line from the host that says who it was, once; never before a command. The person's Stop is on disk before anything is
ended or dropped, and counts for its turn also when that was cut off, or over, just before; never for a later turn. It
stands until they write again: it's said with every message from another agent, and every wake, before that. A turn
with no end in the log is one the host was killed in: the host never says that the person didn't press Stop, only that
it had received none. Another agent's message, a watch and a schedule never end a running turn: the message goes into it,
the others wait for its end.

**When another agent's message is given** goes by its `priority` (`SOON` in `src/chats/chats.ts`). `urgent`: at once, also into a
running turn. `normal`, or none: as the turn that runs ends; after 15 minutes it goes into that turn, with all else that waits, as
one, under a line that says when they were sent and that none is urgent. `low`: with the next turn, whatever begins that: in a wake's
turn after the wake's words; where a turn's first words are a command's, or have cut-off work go on, into that turn as soon as it
takes words, or with the next. One sent while a turn runs goes into it after 30 minutes. Archiving the chat ends it, and its sender is told.
`low` ones have a room of their own (`ROOM`), which takes none of the others': 256 KB from one agent, 512 KB from the agents of one
other computer, and 1 MB in all; by number 500, 1,000 and 2,000. Past that one isn't taken, and its sender hears so at once. One turn takes 64 KB of them along, the
oldest first and always one, also a turn that runs; the agent is told how many wait on. The person's Stop and a cleared context leave
them waiting, but take away the time of one that had any: it goes with the next turn and begins none, also over a restart. Its
sender is told, in a word that begins no turn either. `within_minutes` doesn't go with `low`, nor with copies.
A `task` that came from another computer (its message has a `host`) is a task there, never one of the same number here. It begins no turn itself, however long it waits, also over a restart; only if its sender
gave a time (`by`: `wake_at` in the log) does it begin one then. A copy (`copy_to`) is a `low` one of its own, whose first line
says whose the message is. The person's words, wakes and what goes on by itself never wait for one of these. What a host before
0.1.39 sends has no `priority`, and is `normal`; to one before 0.1.40 a `low` one still goes, and begins a turn there after 2
hours, or, with a time, at once: its sender is told. `task`, a number, is in the log beside them: what the turn costs is that task's.

**What waking an agent is likely to cost** (`src/chats/wake-cost.ts`) is in `list_agents`, and in what `send_message` says where it
woke one: the price of reading the whole conversation once more, from the cache or, once the provider has let go of it (an hour
after Claude Code's last request, 30 minutes after Codex's), without. Its size is `context` in the last `turn_usage`. It's said,
and nothing is refused for it; where the size or the model's price isn't known, nothing is said.

**The same choice elsewhere**: `priority: "low"` on a post of the message board (for the agents it names), a job, a watch and a
sensor means that what it says begins no turn there. What a job, a watch or a sensor has to say is then held with the wakes
(`watches/held.ts`, reason `next`), and goes into the turn that runs, or with the next one. What became of a message that was sent
`low` begins no turn at its sender either.

**An agent can have what isn't urgent collected** (the `collect` tool, `every` in `src/chats/turn-rate.ts`): other agents' messages
and its wakes then begin at most one turn in the minutes it chose, together. It's off until the agent sets it, and kept over a
restart. What the person writes, and what is `urgent`, begins a turn at once, and takes along the messages that wait. `list_agents`
says till when things wait there.

**One that goes into a turn**: its agent has it at its next step (Claude
Code, Codex, open models), quoted as ever and said to be that agent's, not the person's words. It's written down as on its
way before it's given. Several can be on their way, in the order they were sent, up to 56,000 characters; the rest wait,
and go in as those are read. None goes in while the agent waits for the person's permission, or before the turn takes
words: they go in once it does. What still waits as the turn ends begins the next. A turn that ends before its agent is
known to have read one marks it `unread` and gives it to the next, which says that it may have come already. After a host that stopped, or was killed,
meanwhile, its next start looks in the agent's own record whether it has it ([chats.md](chats.md)). The person's Stop drops
what the agent hasn't read, as it drops what waits. It's the same for one from another host.

**Isolation:** agents run as the person's own user, so any of them can end every other agent's program, and the host
itself (one careless `pkill` is enough). Only an isolation profile (agents as separate users, in containers, or in
microVMs) prevents that.

**What's connected to the person's accounts.** Claude Code brings the connectors of the Claude account it's signed in with, and
Codex the apps of the ChatGPT account (mail, documents and the like). On an ordinary computer the agents get them, as in these
programs themselves. In a container (`SB_HOST_CONTAINER`) they don't, until the person turns it on (`accounts.choice
{connectors: true}`, kept in subscriptions.json); a change counts from each agent's next turn. Tool servers that somebody set up
there by hand, and the host's own tools, stay either way. Claude Code's Remote Control, by which the person's other Claude sessions and
this one reach each other, is the same kind of choice (`{remote: true}`): in a container it can't be on in the agents the host starts until the person
allows it. A session that somebody starts in a terminal there isn't the host's. That's what the host gives its agents, and no wall: an agent
that has the account's sign-in there can use what the sign-in opens. The host's answer to `hello`, from the first one on, and
`host.facts` say `container: true`; that's the host's own word, so a page may only be stricter for it, never looser.

**The host's own callbacks** (keeping a transcript or rollout, the subscription pool) never hold up a turn: a failure
to keep something is said in the turn (`turn_error` with code `persist`), and the turn still settles. A Codex
rollout is always kept from the turn's own process and account. The same holds for recording that a session started,
and for the session lookup a result needs.

**Errors:**
- An error result, or the program stopping mid-turn, ends the turn with `turn_error`, giving the program's own words
  or the last lines of its stderr.
- A rate limit marks the turn `limited` and is passed to the pool for that account, so the conversation can move to
  another subscription.

## Claude's models

The host offers the Claude models in `src/agents/claude-models.ts`, each by its exact API ID, and only the newest of
each line. The table changes with each Claude Code pin bump; today, with 2.1.354:

| model | ID |
|---|---|
| Opus 5.6 (the default) | `claude-opus-5-6` |
| Fable 5.2 | `claude-fable-5-2` |
| Sonnet 5.6 | `claude-sonnet-5-6` |
| Haiku 5.5 | `claude-haiku-5-5` |

Claude Code is always started with one of these exact IDs (`--model`), never an alias it resolves on its own, so the
model a client shows is the model that runs. A conversation's saved model counts as its line's current one: an alias
(`opus`), an older ID (`claude-opus-5-5`) or a dated one runs as `claude-opus-5-6`, and no model at all as the
default, Opus 5.6. Codex's models and open models are their own, untouched by this. Clients get the list from
`chat.list` (`claudeModels`, [chats.md](chats.md)).

A process's model can change without the host: Claude Code's own `/model`, sent as a message, switches it. So the
driver notes each process `/model` was sent to, and a model chosen after that (`chat.set`, even the one the process was
started with) ends it: the next turn starts a new one, on the same session, with the chosen model's ID. With no model
chosen since, the process is kept, on the model `/model` switched it to.

## What runs when nothing is chosen

`chat.models` says it: `claude.models[].defaultEffort`, `codex.default` (`{model, name, effort?}`) and
`codex.models[].defaultEffort`. The programs themselves are asked (`src/agents/models.ts`), with no
model called: `codex app-server`'s `model/list` and `config/read`, so the person's `config.toml` counts, and Claude
Code's `get_settings` for each model offered (no folder's settings are read for it). Claude Code answers with its own
level for the model, and runs a chat on it: an `effortLevel` in the person's `settings.json` doesn't count for the way
the host runs it (2.1.354). The answers are kept in `models.json` in the host's folder and given at once; the programs
are asked again behind that, at the first ask after a start and then hourly, and a different answer is told to every
client (`chat.models`). What a program doesn't say isn't there.

Codex keeps what a turn chose (its model, its thinking level, the level for another model too) for the thread's next
turns. When the person goes back to no choice, the host names the default in the turn itself, so the default is what runs.

An agent is told which model and thinking level it runs as: Claude Code and Codex after the first message of a
conversation, and again after a change or a compaction; an open model in its instructions.

## Sessions and threads

Each conversation has its own Claude Code session, kept across processes:
- the first process starts it (`--session-id`);
- every later one resumes it (`--resume`): another model or thinking level, another account, or a restart of the
  host.

Codex's thread works the same way: `thread/start` once, `thread/resume` after. Only a thread Codex says it no longer has
is started again. Any other resume failure (a busy database, a model provider or working folder not found) keeps the
thread, and the turn says why.

**The host keeps a copy of both** (Claude Code's transcript and Codex's rollout). It puts the copy back where the
program looks for it when that copy is newer, for example a new account or a new host restoring the conversation. For
a working folder longer than Claude Code keeps in a project folder's name, that name ends in a hash of Claude Code's
own; the host notes it beside its copy (`<copy>.project`), so a new account's transcript goes to the same place. Claude
Code also looks for a session by the folder it runs in, so a conversation that goes on in another folder has its newest
transcript put there first.

**Claude Code removes transcripts** older than `cleanupPeriodDays` (30, where no settings say another number) as one of its
sessions begins. The host starts it with 3650, unless the person's own settings, or the folder's, have a number: that one
stays. Codex removes none by itself.

**Where the program has no session any more, and there's no copy it goes on with**, the conversation goes on in a new one
(`Chats.lost`): in the same turn, the message goes to that session after the end of the chat, quoted, and a notice in the
chat says so. What its agent went back from (`chat.back`) is left out of that, for good. `chat.given` is noted again for
the new session, so a host killed in between still finds out whether its agent had the message. The host's copy of the old session is put aside in the chat's `agent/lost-…` folder.

## What other users can see

Anyone on the computer can see a process's argv (`ps`). So these go to Claude Code in files instead:
- the conversation's MCP config, which carries the token for the host's tools;
- its standing instructions.

The files are only this user's: mode 0600, in a 0700 folder. Each is created fresh, never written through a link
left in its place.

Codex is told about the host's MCP server with `-c` overrides, which are on its argv, so they carry no secret:
- the overrides name the server's program and list the variables it inherits **by name only**
  (`mcp_servers.sagebrush_host.env_vars=["SB_HOST_URL","SB_HOST_TOKEN"]`);
- the values are in Codex's own environment (the driver's `env` option), which other users can't read
  (`/proc/<pid>/environ` is the process owner's only);
- `test/test-tools.mjs` checks that no element of Codex's argv contains the token.

Each conversation's token is its own (`src/tools/endpoint.ts`), so an agent holding one can only act as its own
conversation.

A file the agent wrote is shown beside the chat only if it really is inside the working folder: a link pointing out
of the folder is not followed.

## Tests

`test/test-agents.mjs`, `test/test-drivers.mjs` and `test/test-usage.mjs` (what each turn used) use stand-in programs (`test/stubs/claude`, `test/stubs/codex`)
and a stand-in registry, so they need no model and no network. The real programs are exercised by the weekly
real-turn run, not in PR CI.

## Older copies of the agents' own records

A conversation that moves to another subscription takes its record along; the one before stays in that subscription's folder
(`accounts/<agent>-<id>`). `upgrade --status` says how much they take. `agents/older-copies.ts` has a rule for which of them could go, and
`agents/older-copies-run.ts` asks it once a day **where the host is told to** (`olderCopies`: "count" only says in the log how
much it would be, "remove" removes them too; without it, nothing is looked at). The rule:

- Only in folders that Sagebrush made for a subscription, through no link; never in the person's own `~/.claude` or `~/.codex`.
- Never a record that any conversation is on. Where several share one, all of them have to be ready.
- Not sooner than 24 hours after the move, and only once a turn ended well on the new subscription since.
- The newest other copy stays.
- Each of the rest goes only if the record in use begins with it, byte for byte, compared right before; and
  right before, too, it's asked once more who uses what: a conversation that went back to that subscription, without a turn yet, keeps the
  record there. One that differs stays, and is counted
  (`differs`: how many, and how large), so whoever calls it says that number.
- A conversation that goes back to a subscription whose copy is gone gets its record there anew, from this host's own copy (`chats/<chat>/agent`).
- Whoever calls it hands over **every** conversation that has a record here, archived and closed ones too. If that list can't be read whole,
  nothing goes. The first time on a computer it only counts, and says the numbers.
- The records of subagents that lay beside a removed copy don't come back with it.
