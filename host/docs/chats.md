# Conversations on a host

A conversation is a folder in the host's chats folder, named by its id (16 base32 characters). Its agent is Claude
Code or Codex (see `agents.md`). The person's clients reach it through the chat verbs (`src/verbs/chat.ts`); the
model is in `src/chats/`.

## The log

The host is the only writer of a conversation's log, and numbers every event: `seq`, from 1, never reused. A client
keeps its own copy and asks for everything after the last seq it has. Nothing is edited in place, so catching up
costs only what's new.

**On disk:**
- `meta.json`: what the conversation is. It is a versioned state file holding:
  - its title and agent;
  - Claude Code's session and whether it started;
  - Codex's thread;
  - the person's model and thinking level;
  - the log's line format.
- `live.jsonl`: the events since the last closed chunk, appended one per line. A line cut short by a crash is cut
  off the file when the log is opened, and everything before it stands. An append that fails leaves no part of its
  line behind. The next event's number follows the last whole line, so numbers are never reused.
- `chunks/<a>-<b>.jsonl`: closed chunks, never changed again. A chunk closes at each turn's end, and every 500 events
  in a long turn. Once a chunk is in place its events are closed, even if `live.jsonl` couldn't then be emptied:
  opening the log skips the lines a chunk already holds and keeps every whole event after them. An event that fills
  a chunk which can't close still stands (the caller goes on), and the chunk closes later.

The list's order follows each conversation's last event, also after a restart.

A log whose format is newer than this host reads is not opened, and this is said in the host's log. The other
conversations open as usual.

**Events:**
- `chat.message`: a message, the person's or an agent's. One that starts a turn of its own names it (`turn_id`).
- `chat.receipt`: what became of a message sent while a turn ran: `dispatching` (a steer, recorded before the agent
  is given it), `delivered` into it, `queued` for the next turn (`reason` `update`: the host is about to update, and it
  begins once that's done), `started` (a queued message, when its turn begins),
  `possibly_delivered` (after a restart nobody can say whether its agent got it: never replayed; `say`: the person is told), or `dropped`, with a `reason`
  when it wasn't an interrupt (`stopped`, `restart`, `storage`, `not_started`, `withdrawn`, `said_again`: the same words were
  sent again after an install failed; `late`: it waited for a sign-in and was sent over a day ago). A dropped message never ran. Then,
  of a steer, `read`, once its agent is known to have it; and of an answer (or a message that carried a dismissal's
  note) whose turn a restart ended before its agent had it, `unread`: its question is open again. What a watch saw
  that went into a running turn (`author` `host`, `steer`) has the same receipts; `unread` when that turn ended without
  its agent known to have it: it's given again, in a turn of its own (sensors.md).
- `chat.given`: just before a turn's agent is given something: the turn (`turn_id`), a sum of the words (`sum`), and where
  the agent's own record of the session ended then (`mark`). `settled`: the host stopped in order, after the agent's
  program had ended and its record was on the disk. `found`: a start has looked, and never looks again (`had`: its agent had it).
- `chat.stop`: the person pressed Stop, for the turn `turn_id` of `agent`; before what follows from it, and also when that
  turn had ended by itself just before.
- `turn.event`: a turn's event, as the drivers emit it, with its `turn_id` and the `agent` that ran it (`claude` or
  `codex`), so a turn read back after the conversation switched agents keeps its own. The last event of a turn that was
  cut off says who by: `ended`, `{by: "person" | "host" | "program", why}` ([agents.md](agents.md)); `"nobody"`, written at the next start, of one the host
  was killed in.

Every event carries its conversation's id.

## A message that was held up, and one taken back

A connection can freeze with a message in it (a laptop asleep, a network gone) and deliver it much later, when the
person has long been told that it got no answer and has done something else. Two things keep that from doing harm:
- **Too late is not done.** The host gives its own time with `hello` and `ping` (`beat`), and a client's call says until
  when, in that time, it may be begun (`by`). One that comes later is refused (`-32005`, `data.reason: "late"`) and
  nothing of it is done. The two computers' clocks are never compared, and a sleep of the host or a clock set by hand
  makes a call late, never early (`src/beat.ts`). A client that sends no `by` is served as before. A client whose `beat`
  is over ten minutes old asks for a new one first: the two clocks drift apart. One limit: a virtual machine that is
  paused from outside stops both of the host's clocks, so the host can't tell, and a call that lay in its connection
  meanwhile is taken as if no time had passed.
- **`chat.cancel {conversation, id}`** takes a message back: `withdrawn`, and it never runs, whether it was waiting or
  hasn't come yet; or `started`, when it has begun already. A withdrawn message that comes after all, however much
  later, is answered `withdrawn`, also after the host was started again: a `dropped` receipt with the reason `withdrawn`
  is in the log for each, whether or not its message ever came, and tells the person's other pages not to send it again.

## Messages and turns

Each message has the client's own id, so sending it again is harmless (`duplicate`). Messages and receipts are synced
to disk as they're written. A message is accepted (`started`, `delivered`, `queued`) only once what a restart needs
to find it is on disk: the message line naming its own turn, or its `dispatching` (a steer) or `queued` receipt. If
that can't be written, the send fails with an error, the message isn't taken, and sending it again (the same id) is
no duplicate; a `dropped` receipt (`storage`) follows when the log takes writes again. Once a message is accepted,
nothing after can lose it: it runs, or waits, or is dropped with its receipt, and a receipt that can't be written
yet is written before the conversation's next event (a send that finds them still unwritable fails, and can be
retried). A dropped message isn't a duplicate: sending it again (the same id) runs it. A message:
- starts a turn, if none is running (`started`);
- or, while one runs, is steered into it, if the client asked to steer and the agent takes it (`delivered`). A
  steer the turn can take now is recorded (`dispatching`) before the agent is given it (one it can't take is queued
  like any message, never recorded as on its way): if that can't be written the agent never gets it and the send
  fails (sending it again runs it once); once it is, it's sent (sending it again is a duplicate), and a restart that
  finds no outcome after it finds out whether the agent has it (below). A steer may name the turn it's for
  (`turn`): if that one isn't running, it's refused (`NOT_ALLOWED`), and nothing of it is logged;
- or else is queued (`queued`). Queued messages run together as the next turn when this one ends (one of Claude
  Code's own commands, `/compact`, in a turn of its own: its line has `command`), before anything sent later, even if the turn's chunk couldn't be closed (it stays in `live.jsonl` and closes later).

If a turn's events can't be written (the disk is full, or the folder isn't writable), the turn ends rather than run
on where no client can see it, and what was queued behind it is dropped (`storage`), so it can be sent again.

**Interrupting** ends the running turn and drops what was queued. The commands the turn began are ended too (`SIGKILL`),
with what they started. What goes on: a command an earlier turn left running; what a command started in a session of its
own (`setsid`, a service), with all under that; and, when the list of processes couldn't be read as the turn began, every
command. Dropped too is what a host that dies just then had not dropped yet.

**Whether an agent got what it was being given** as the host ended, the next start finds out (`src/agents/given.ts`), once,
for the turn that was cut short. Claude Code and Codex keep a record of each session on this computer; the host reads only what
came into that one after `chat.given`'s mark, and looks for the same words:
- They're there: the agent had it (`read`), and it's never given again.
- They surely aren't: it's given now, once, in its place, before anything sent later.
- Nobody can say (the record can't be read or has been cut, the computer itself went down without stopping the host, or the agent's program
  still runs): it isn't given again by itself. The person is told, the message in the page says so and has **Send again**, an agent
  that sent it is told, here or on another host or outside, and the same words sent again go at once.

An open model keeps nothing before it has begun to answer: until then it's asked again, once. When the host stops in order, it waits
up to a second for the agent's program to end and its record to be on the disk (`settled`), so that leaves nothing nobody can say.

**When the host stops, or is killed,** the turn that ran is ended in its log with an error, `host_stopped` (as the host
stops, or at its next start), and never runs again by itself. What never ran does, at the next start, in its order and
once: what was queued, a message whose own turn hadn't begun, and a steer that turn's agent isn't known to have had
(`delivered`, no `read`). Sent again meanwhile, it's a duplicate. A turn's `turn_started` event names the messages it has
(`messages`, their ids); from there on they are never automatically repeated, unless its agent surely never got them. A queued message from another
agent on this host survives even a long outage; one from another host's agent is dropped after a day or its sender's
`within_minutes` (`late`: that host is told). Its heading includes the original send time. If nobody
can say whether the agent got it, the chat shows a warning.
The sending agent on this host gets a note on its next turn when the sender can be identified. The person's Stop
and explicit drops still stand. Personal messages older than a day are dropped at restart (except behind a turn
that goes on, below), as is a message that was never accepted (neither a
receipt nor a turn). An update that can't wait for the turns (`now`) does the same: it cuts them off, and starts none.
If it's then given up, or fails, and the host goes on, so does what waited. While an update waits for the turns, no other
begins: a message is `queued` (`update`), whether a turn ran or not (another agent's, sent to a turn that still runs, only
once that has ended without it), and its day counts from the last thing the host wrote,
so a long wait drops none. A turn that such an update cut off goes on at the next start, once, with a message of the
host's (`on-` and the turn's id), unless the person stopped it or a message that waits starts the next one anyway. It's
noted in `waiting.json` (`on`) before the turn is ended, so a host killed on the way does the same. If its agent had done
nothing yet, it's given what the turn was for again, as it was sent: with what was open beside the chat, and, where it
was an answer, for its question (`answering`: closed again, unless the person closed it since). A Stop for the turn before
that one doesn't hold it back: the agent is told of it.

**A turn whose agent's program isn't on the host yet** waits while it's installed (`model_prep` events say how far it
is), and so does what's queued behind it. When the host stops or crashes meanwhile, the next start goes on with it: the
same messages, in their order, each with what was open beside the chat when it was sent, on the model and thinking
level the turn started with. What was open, for a queued message too, and that choice are said by no event: they're in the
conversation's `waiting.json` (readable by the host's user only) for as long as something waits; never in the log. If the install
fails, the messages wait: `chat.retry` tries the turn again (an answer too, while its question is still open), and the
person's next message takes them along, a command or a wake in a turn of its own as ever. A wake doesn't: it's held.
**Interrupting** a turn that waits fails if that can't be written: it's stopped, and written as soon as it can be, but
a host that starts again before then would go on with it.

**The person's choices** (a model, a thinking level, the agent itself) take effect at the next turn, never in a turn
already under way. A change is all or nothing: one bad choice refuses the whole change. The agent's process restarts
on the same session or thread. Another agent can't be chosen while a turn runs. A model and a thinking level belong to
one agent: a conversation switched to another has that one's own as they were last there, or its defaults.

**Removing** a conversation moves its folder into `.removed/` first, then stops its agent. It is never deleted
outright. If the move fails, the conversation stays as it was and removing can be tried again.

## Searching

`chat.search` finds text in every conversation, however long, through an index (`src/chats/search-index.ts`) in
`search/index.db`, a SQLite file beside the chats folder.

- **The logs are the only truth.** The index can be deleted at any time: the host makes it again from the logs. It does
  so by itself when the file is damaged or is another version's.
- **The index only finds.** It says which messages and tool calls may match. Each of those is then read from the log as
  the page reads it (or as an agent's `chat_read` does, for its `chat_search`), and that text decides: what matches, how
  often, and the snippet. So a message said anew, a call tried again or one still running is found as it is now, and a
  message that was taken back isn't found.
  `host/test/test-chat-search-same.mjs` compares the two on random conversations.
- **What's in it:** all of what the page shows as text: the messages, the person's and the agents', and each tool call's
  line and body, however long. The index holds the redacted text: anything shaped like a credential is in it as `[key]`.
  Messages and tool calls are searched apart, so a long run of commands doesn't crowd out what was said.
- **Any part of a word, a path or an identifier is found,** in any case and any script. The index is by three letters
  (FTS5's trigrams). A query is never read as a search language. One of one or two characters reads the texts
  themselves, the newest first. A search takes at most 1.5 s, and one that ends before it has seen everything says so
  (`more`).
- **It's kept as events are logged,** and after a start it catches up from where it was, the latest conversations first,
  in slices of about 10 ms, so the host goes on meanwhile. A search then says how far it is (`reading`).
- **A conversation whose log is damaged** is left out from the damage on, and named (`unread`); the others are searched.
- **A removed conversation** is found no more from that moment, and its texts are deleted from the file after.
- **On a disk with less than 256 MB free** the index doesn't grow: searching says why it can't, and the logs go on.

One conversation of 47,000 events and 200 others (68 MB of logs): the index is made in 8 s and is 109 MB; a search takes
1 to 25 ms, one with 2,000 hits in the long conversation 0.15 s, and one of two letters that are nowhere 0.3 s
(`bun host/test/bench-search.mjs`).

The agents' `chat_search` ([memory.md](memory.md)) goes through the same index, one search at a time for each
conversation. While the index is still being made it reads the conversations instead, in short steps.

## The verbs

```
chat.create {agent: "claude"|"codex", title?, key?}         -> {conversation}   (the same key again: the one it made)
chat.list {changes?: true}                                  -> {n?, chats: [meta + handle?, tags?, last, running, turn?, queued, cut?, stopped?], claudeModels}
chat.send {conversation, id, text, steer?, turn?}           -> {state: started|delivered|queued|duplicate}
chat.events {conversation, after, max?, bytes?, end?, before?, waiting?, brief?} -> {events, last, waiting?, brief?}   (the first page after `after`; end: true, the last one; before: …of those before that one)
chat.body {conversation, seq}                              -> {event}   (one whole event from the same log)
chat.follow {conversations, brief?}                         -> {brief?}   (the chats whose events this connection is told from now on)
chat.files {conversation}                                   -> {files}   (the latest event of each of its agent's files, the latest 100)
chat.search {query, matchCase?, wholeWord?, conversation?, max?} -> {hits, more, cut, reading?, unread?}
chat.place {conversation, entry, part?}                     -> {seq, gone?}   (the event a message began with: a link to one; null: not found; gone: it isn't in it)
chat.questions {conversation}                               -> {questions}   (its agent's open questions: docs/tools.md)
chat.answer {conversation, question, id, text}              -> {state: as chat.send, or closed}
chat.dismiss {conversation, question}                       -> {dismissed}
chat.interrupt {conversation, turn?}                        -> {interrupted}   (turn: the one the person saw; a later one goes on)
chat.retry {conversation, turn}                             -> {retried}         the last turn, whose agent's program couldn't be installed
chat.folder {folder}                                         -> {folder}
chat.set {conversation, title?, model?, effort?, mode?, from?, folder?, goBack?, agent?} -> {conversation}
chat.clear {conversation, stop?}                            -> {cleared}
chat.afresh {conversation, turn, again?}                    -> {cleared}
chat.back {conversation, turn}                              -> {back}
chat.remove {conversation}                                  -> {removed}
```

`chat.clear` starts the conversation's agent afresh: its next turn begins a new session (Claude Code), a new thread
(Codex) or an empty history (an open model), and what memory and the host told it before is told again. The log keeps
everything, with a `chat.cleared` event where it happened; the choices, sensors and watches stay. While a turn runs it's
refused, or with `stop: true` that turn is stopped first, and what waits behind it dropped, as by `chat.interrupt`. A message that
waits for a sign-in, or for an install that failed, is dropped too. The
agent's own look back at its conversation (`find_message`, `chat_read`, `chat_search`) finds nothing from before; an
address of a message there still opens.

`stopped`, in the list, is how the last turn ended, if not well nor by the person's Stop, until another turn begins (while one is to go on by itself, that one, also after a command):
`{turn, kind, at, says?, twice?, stuck?, again?, back?}`. `kind` is one of `web/workspace/agent-chat/turn-end.ts`, `says` the provider's
own sentence. `twice`: the provider's filter stopped its last two turns, so the person is asked to look. `stuck`: it was
refused at once both times (or couldn't even be compacted), so something earlier in its context sets the filter off and
every message will be refused; what would wake the agent waits. The host never retries such a turn, changes its words or
gives it to another provider. `chat.afresh` is the person's way out, after a turn the filter stopped (once is enough) or
one that says `full`: the chat is too long for its model, and couldn't be made shorter. `turn` is the one they saw; the
context is cleared as `chat.clear` does, so the agent's next session has its instructions and standing notes as a first one
has, and the agent is told by the host why, its name, its projects and to go on from its notes; and that commands
of its last turn may have run; with `again: true` also, quoted and whole, what that turn had, and its last steps (`work: {turn, from}` in
that message: the turn, and where in the text that begins). What the person or other agents wrote and still waits there isn't
dropped: it runs after that.

**Going back to before a refusal** (`goBack` in `src/chats/chats.ts`). A refused message can stay in what an agent's program
sends its provider, and then every later one is refused too. As each turn ends well the host notes where the agent's own
record stands (`places` in the chat's meta, the last eight). After a turn the filter stopped, `back` in `stopped` says which
of them the agent can go back to: `{turn, at, further?}`. `chat.back` does that; after two refused turns in a row it's done by
itself, unless that is turned off for the chat (`goBack: false` in `chat.set`; `chat.list` says which).

- The agent goes on in a new session of its program with what the old one had at the end of that turn: Codex's
  `thread/fork` with `lastTurnId` (checked: the new thread ends at that turn), Claude Code's `--resume … --resume-session-at …
  --fork-session`, an open model's session as it was kept then. The program's old session stays as it was.
- The log keeps everything, with a `chat.back` event: `{to, at, refused, auto?, times?}` (the turn it went back to, when that
  ended, the first turn refused, and whether it was done by itself, after how many). Files the agent changed since aren't undone.
- Nothing that was refused is sent again. What waits goes on. Before the next message the agent is told that a message (the
  person's, if so) was refused, that this and what came after isn't in its context, and that it may be sent again in other
  words: nothing of its text, which could set the filter off once more.
- By itself it's done once: refused twice more with no turn that ended well between, it's stuck as above, and `back` is then
  the turn before the one it went back to (`further`), for the person.
- Never to before a Clear, nor to a place of another agent of the chat, or of a session its program lost.
- A version of a program that can't do it says so in the chat, everything is as it was, and `chat.afresh` is the way on.
- A host put back to an older version just after Claude Code's agent went back, before its next message, begins that session empty.

**A turn that a passing fault cut short goes on by itself** (`src/chats/goes-on.ts`): after `overloaded` and `network`,
about 30 seconds later, then 2, 8, 20 and 60 minutes, at most five tries in a row; after `limit`, once a sign-in it can use
has room, if its program said until when. Never after any other kind (the filter's refusals above all), nor a command, a
fresh run or a turn that only had notices. The plan, `again: {at, n}`, is in the turn's own `turn_finished` event, and
`again` in the list is its time. It's a new turn, begun by the host's message (`again`: the turn it goes on with), which
says that the last one was cut short and why, which steps it had begun, that they may have run, and what it had been given,
whole: only past 600,000 characters are messages left out, the oldest first, and the agent and the person are told. A wake
that came into the turn and may not have been read comes again by itself, not in this. An answer is given with its question
(`answering`: the questions that closes). Once that message is on its way to the agent (`dispatching`) it's never given a second time, also if the host is killed.
Whatever anyone writes goes first: that turn begins by being told of the one cut short, and the plan is over; so it is with
`chat.interrupt {turn}` for that turn, and with `chat.clear`. A command of the person's (`/cost`) changes nothing of it: `stopped` stays in the list. A
turn that goes on and that the host stopped before `dispatching` counts as never begun (three times at most). Wakes wait till it's over, and it waits while the person has
paused wake-ups on that host. A plan more than a day overdue (the
computer was off) isn't taken up. A sign-in that failed is looked at again after 1, 5 and 20 minutes: if the program says
that it's signed in by then, what waited goes on.

`claudeModels` is the Claude models the host offers, for a client's model menu: `[{id, label, line}]` in menu order,
the default first (today `{id: "claude-opus-5-6", label: "Opus 5.6", line: "opus"}`, then Fable 5.2, Sonnet 5.6 and
Haiku 5.5: [agents.md](agents.md)). A Claude conversation's `model`, in `chat.list`, `chat.create` and `chat.set`, is
always one of their ids, the one it runs: with no model chosen, the default's. `chat.set` keeps a Claude
conversation's model as its line's exact id (`opus`, `opus[1m]` or `claude-opus-5-5` becomes `claude-opus-5-6`) and
refuses, with `BAD_PARAMS` and nothing changed, one naming no Claude line: only a whole name counts (a line's alias,
`opusplan`, `opus[1m]`, `sonnet[1m]`, or an exact Claude ID of a line), never one with a line's name somewhere in it
(`sonneteer`). A model chosen after Claude Code's own `/model` switched a conversation's running process restarts it on the
same session, so the next turn runs the model chosen. A Codex or open model's conversation's model is as chosen.

`chat.search`'s hits are `{conversation, seq, t, entry, kind, field, key?, piece?, n, more?, snippet?}`: the event (`seq`) that
began it, and the text's place in the chat as the page has it (the message or turn, `entry`; `text`, a tool call's `summary` or its
`body`, `field`; the message's or call's id, `key`; of a message the person steered into, which part, `piece`), how many matches it holds, and a snippet of plain text with its
first match's place. The newest first, messages before tool calls; at most 300, and of one conversation 20 messages and 5
tool calls (`cut` names the conversations with more). With `conversation`: that one's only, in its order, without
snippets, at most 2,000. A newer search on the same connection ends the last one.

**Notifications to every paired client:**
- `chat.event {event}`, for each new event (of the chats a connection follows, once it said which: `chat.follow`);
- `chat.changed {n, chats, gone}`, when the list changes, to a connection that asked for it with `changes: true`: the
  chats that are new or changed, the ids of those that are gone, and the list's number, one more than the last. One that
  finds a number missing asks for the list again. A chat that only got more events (`last`, `updated`, `lastReply` while its turn runs) comes with its next
  change, or with another's a minute later;
- `chat.list {chats}`, the whole list, when it changes, to every other (an older page);
- `accounts.changed {}`, when an agent's program was installed on the host, whoever waited for it: `chat.models` may
  have more to say now;
- `chat.models {claude, codex}`, when what `chat.models` answers changed: the programs were asked again (after an hour, or
  when a program or a sign-in here changed) and said something else.

A client that was away asks `chat.events` from its last seq. A page holds at most `max` events and about 4 MiB of
them (`bytes`: fewer; always one event at least), so it always fits the channel; the client asks again after the last
event given until it reaches `last`. With `end` it gets the last such page instead: what a page shows of a long chat. Those before it (`before`) come only as the person
scrolls up to them, a piece at a time: a month of an agent's work is tens of megabytes, and nobody waits for them, or
pays for them on a phone, to see how it is. The files it made come in short beside them (`chat.files`), and a search is
the host's (`chat.search`). What the person sent before that and still waits for its turn comes with the end too
(`waiting`: each message's event, and a receipt that it's queued), from what the host knows of the chat, not from its log:
nobody has to scroll up to see it, or to take it back.

With `brief: true`, a page can ask for up to 5,000 events (otherwise 2,000). The reply says `brief: true` and keeps
every sequence number. A tool's input longer than 200 characters has its first 200 in `input` and its original length
in `input_left`. A finished tool's body longer than 200 and a diff whose JSON is longer than 1,000 have only their
lengths, `body_left` and `diff_left`. These lengths count JavaScript string units. For each turn, only its last usage
on the page is whole. Earlier ones have `{type: "turn_usage", left: true}` in `params.event`. The byte budget counts
the resulting events array in UTF-8. To read any of these in full, ask `chat.body` with its conversation and seq.
A connection can also ask `chat.follow` for brief events. It gets the same short tool fields, with live output and
each new usage whole. Older hosts ignore the option and send the full events.

Each event goes to the person's pages as it's logged (`chat.event`): to one that said which chats it shows
(`chat.follow`), only those chats'; of the others it's told what the list says, when that changes. A page that never
says, an older one, gets them all.

Only the person's own devices may call these verbs: the
transport checks the device before any verb runs, and a peer host can't call them.
