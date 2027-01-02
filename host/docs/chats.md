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
- `live.jsonl`: the events since the last closed chunk, appended one per line. A last line cut short by a crash is
  cut off the file when the log is opened, and everything before it stands. Any other line that can't be read costs its
  own event alone: the whole lines after it stay, with their numbers, and go into closed chunks. An append that fails leaves no part of its
  line behind. The next event's number follows the last whole line, so numbers are never reused.
- `live.kept-<sum>.jsonl`: `live.jsonl` as it was, whenever opening the log had to change it. It's on the disk before
  anything is changed; where it can't be written (a full disk), the chat can be read, and nothing is added to it until it
  can. Nothing reads or removes these files: they go with their chat.
- `chunks/<a>-<b>.jsonl`: closed chunks, never changed again, also where a line in one can't be read. The log says which
  numbers it has no event for (`gaps()`), and a message whose answer may be among those isn't given to its agent again. A chunk closes at each turn's end, and every 500 events
  in a long turn. Once a chunk is in place its events are closed, even if `live.jsonl` couldn't then be emptied:
  opening the log skips the lines a chunk already holds and keeps every whole event after them. An event that fills
  a chunk which can't close still stands (the caller goes on), and the chunk closes later.

The list's order follows each conversation's last event, also after a restart.

A log whose format is newer than this host reads is not opened, and this is said in the host's log. The other
conversations open as usual.

**Events:**
- `chat.message`: a message, the person's or an agent's. One that starts a turn of its own names it (`turn_id`). One of the person's has `by`, the device it came from (its kind, name, fingerprint and account, from the connection). One of an agent's that names the person's messages has `word`, what the host showed of them ([memory.md](memory.md), The person's own words).
- `chat.receipt`: what became of a message sent while a turn ran: `dispatching` (a steer, recorded before the agent
  is given it), `delivered` into it, `queued` for the next turn (`reason` `update`: the host is about to update, and it
  begins once that's done), `started` (a queued message, when its turn begins),
  `possibly_delivered` (after a restart nobody can say whether its agent got it: never given again by itself; `say`: the
  person is told), or `dropped`, with a `reason`
  when it wasn't an interrupt (`stopped`, `restart`, `storage`, `not_started`, `withdrawn`, `said_again`: the same message, words
  and what was open beside it, was sent again after an install or a sign-in failed; `late`: the person's waited for a sign-in for over a day; another agent's was past its sender's `within_minutes`). A dropped message never ran.
  A steer already `delivered` is `queued` again (`ended`) when its turn was cut off, or its agent wasn't signed in, before
  it had it: it runs next. Then,
  of a steer, `read`, once its agent is known to have it; and of an answer (or a message that carried a dismissal's
  note) whose turn a restart ended before its agent had it, `unread`: its question is open again. Another agent's
  message that its turn isn't known to have read is `unread` too, and `queued` after that. What a watch saw
  that went into a running turn (`author` `host`, `steer`) has the same receipts; `unread` when that turn ended without
  its agent known to have it: it's given again, in a turn of its own ([sensors.md](sensors.md)).
- `chat.given`: just before a turn's agent is given something: the turn (`turn_id`), a sum of the words (`sum`), and where
  the agent's own record of the session ended then (`mark`). What goes into the running turn has the same in its
  `dispatching` receipt. `settled`: the host stopped in order, after the agent's program had ended and its record was on
  the disk. `found`: a start has looked, and never looks again (`had`: its agent had what the turn began with; of what went into it later, each message's own receipt says that; `hasnt`: it never had the turn).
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
  (`turn`): if that one isn't running, it's refused (`NOT_ALLOWED`), and nothing of it is logged.
  Another agent's message goes into the turn unasked ([agents.md](agents.md)); one line may say `dispatching` of several
  (`ids`). One that wasn't `read` as its turn ended goes to the next, which says that it may have come already; after a
  restart, that's found out first (below);
- or else is queued (`queued`). Queued messages run together as the next turn when this one ends (one of Claude
  Code's own commands, `/compact`, in a turn of its own: its line has `command`), before anything sent later, even if the turn's chunk couldn't be closed (it stays in `live.jsonl` and closes later).

If a turn's events can't be written (the disk is full, or the folder isn't writable), the turn ends rather than run
on where no client can see it, and what was queued behind it is dropped (`storage`), so it can be sent again.

**Interrupting** ends the running turn and drops what was queued; also what a host that dies just then had not dropped yet.
The commands the turn began are ended too (`SIGKILL`), with what they started. What goes on: a command an earlier turn
left running; what a command started in a session of its own (`setsid`, a service), with all under that; and, when the
list of processes couldn't be read as the turn began, every command.

**Whether an agent got what it was being given** as the host ended, the next start finds out (`src/agents/given.ts`), once,
for the turn that was cut short. Claude Code and Codex keep a record of each session on this computer; the host reads only what
came into that one after `chat.given`'s mark, and looks for the same words:
- They're there: the agent had it (`read`), and it's never given again.
- They surely aren't: it's given now, once, in its place, before anything sent later (a wake: by its watch).
- Nobody can say (the record can't be read or has been cut, the computer itself went down without stopping the host, or the
  agent's program still runs): it isn't given again by itself. The person is told, and so is an agent of this host that
  sent it, with its next turn.

An open model keeps nothing before it has begun to answer: until then it's asked again, once. When the host stops in order, it waits
up to a second for the agent's program to end and its record to be on the disk (`settled`), so that leaves nothing nobody can say.
As the person's Stop or an update ends a turn, that record is looked at too: another agent's message that is in it was read.

**When a provider cannot finish a turn**, the host records the reason in the optional `kind` of
`turn_error` and `turn_finished`. A failed turn can leave a `stopped` summary in `chat.list`, with the turn id,
time, reason, and a short explanation when available. Older hosts omit it.

After a network failure or an overloaded provider the host tries again at most five times. The waits are about
30 seconds, 2 minutes, 8 minutes, 20 minutes and an hour, varied by up to a fifth. If the provider asks for a longer
wait with `Retry-After`, the host keeps the latest deadline until a turn ends well, whatever faults with shorter waits come between.
A delay over seven days and one hour leaves the next try to the person. After a usage limit the host
waits one to three minutes past the earliest known availability of a sign-in. A guessed reset time doesn't count.
The host never schedules this for a refusal, lack of credit, a missing sign-in, a full conversation, a command,
a fresh run, or a turn the person stopped. A browser acting alone doesn't schedule it either.

A planned try has `again: {at, n}` in `turn_finished`, with the time in milliseconds since the epoch and the try
number. It survives a restart. Only an automatic retry uses up a try. A message from the person starts the count
over, including guidance the agent read while working. Messages from other agents keep the current count, also once all five tries are used, and go with the unfinished work on the next try.
A turn that ends well starts the count over too.
The summary shows `again` as the time, or `paused: true` while wake-ups are paused.
A plan expires when it is more than a day overdue or no messages remain to retry. A `chat.notice` records
its turn id in `lapsed` once. **Don't go on** sends `chat.interrupt` for that turn. Clearing the chat
also cancels the plan. A new conversation message takes precedence and its agent hears where work stopped.

When another message has already started a turn, **Don't go on** for the earlier task tells the running
agent to leave that task alone and removes it from future retries. If all five tries fail, **Go on** still
carries the earlier request. If the agent never received the task, the next message comes first with the
unanswered request quoted below it until Stop or a day after the last try. If it had begun on the task, the next message
lists the steps it took and asks it to look at what is there first. A request sent again before any answer is given once.
Once a provider's filter has refused a turn, its agent isn't given that turn's requests again with the next message: their words
may be what set it off. (A turn that failed for another reason is different: what it was given goes with the next one.)
After **Go back to before this** none of it is given again, nor after **Clear context and go on**, unless the
person ticked that.
A missing sign-in keeps that work waiting across a restart. While wake-ups are paused, a sign-in starts neither the
automatic retry nor a wake that waited for it. A command runs without the retry, and any message runs without the wake.
Both go once wake-ups aren't paused.
Stop cancels any message waiting for sign-in, including the first request. The person can choose
**Send again** beside their stopped message. A forwarded message
past its deadline is dropped, and so is one for a group its agent has left, on whichever computer its sender is. An answer to a reopened question travels with the retry only while the question
is still open. Dismissing it or giving another answer withdraws the old one. If the answer does not fit in
the retry, the question stays open.

The retry starts a new turn with a host message whose `again` names the earlier turn. The message quotes the
original requests and recent steps and asks the agent to check what ran before repeating work. File context
stays in `waiting.json` while it is needed. The ordinary delivery receipts record the handoff. A retry uses
the agent's subscription or paid key just as a new message does.

**When the host stops, or is killed,** the turn that ran is ended in its log with an error, `host_stopped` (as the host
stops, or at its next start), and never runs again by itself. What never ran does, at the next start, in its order and
once: what was queued (another host's agent's too, in its place), a message whose own turn hadn't begun, and a steer that turn's agent isn't known to have had
(`delivered`, no `read`), which gets a `queued` receipt then, so another stop doesn't lose it. After the person's Stop
nothing that waited runs, also if the host was killed right after it. Sent again meanwhile, it's a duplicate. A turn's `turn_started` event names the messages it has
(`messages`, their ids); from there on they ran, unless its agent surely never got them. Dropped at the start (`restart`), so it can be sent again: a message sent
more than a day ago (but for the person's that wait behind a turn that goes on, below, and other agents',
which are given however long they waited; over an hour old, each has a line of the host's with its age), and one that was never accepted (neither a
receipt nor a turn). An update that can't wait for the turns (`now`) does the same: it cuts them off, and starts none.
If it's then given up, or fails, and the host goes on, so does what waited. While an update waits for the turns, no other
begins: a message is `queued` (`update`), whether a turn ran or not (another agent's, sent to a turn that still runs, only
once that has ended without it), and its day counts from the last thing the host wrote,
so a long wait drops none. A turn that such an update cut off goes on at the next start, once, with a message of the
host's (`on-` and the turn's id), unless the person stopped it or a message that waits starts the next one anyway. It's
noted in `waiting.json` (`on`) before the turn is ended, so a host killed on the way does the same. If a second update cuts off the turn in its place, that one is `on`
and the first is `was`: should the agent never have had the second, the first goes on. If its agent had done
nothing yet, and its own record doesn't say that it had what it was given, that message has what the turn was for, as it was sent: with what was open beside the chat, and, where it
was an answer, for its question (`answering`: closed again, unless the person closed it since). If that turn fails too, as
its agent isn't signed in, it's the same with the next try: an answer goes only while its question is open, so not beside a
newer one. A Stop for the turn before
that one doesn't hold it back: the agent is told of it.

Another host's agent's message that waited over a start is looked at once more just before its agent is given it, also after
an installation or a sign-in, and where a turn that goes on gives it again: past its deadline it's dropped
(`late`); so is one whose host doesn't work with this one any more (`unlinked`), which a `chat.notice` tells the person,
at the next start if it couldn't be written. What came with it is given without it. A deadline (`within_minutes`) is
counted from when the message reaches the other host. The day of one that had gone into the
running turn already counts from that host's stop, not from its sending. One that was given, but may not have been read
before its turn was cut off, and can't be given again now, has an `unread` receipt with that reason, and a notice.

**Nothing is installed because somebody wrote a message.** The first time a chat needs a program that isn't on the host,
its turn ends with `model_prep {state: "failed", code: "not_installed", program, size, text}`, and its messages wait, as
after an install that failed. It's downloaded once the person has said yes, its size before them: with `chat.retry` for
that turn (`install: true` if another agent was chosen since), or by choosing the agent with `install: true` in
`chat.create` or `chat.set`. The yes is for that program on that host, and is kept until it's installed. Another agent's
message, a wake or a schedule never is one. Nor is a download that was begun before and broke off, nor
`chat.retry` for a turn that wasn't signed in. A newer version of a program that the host installed before isn't asked about.

**A turn whose agent's program isn't on the host yet**, and may be installed, waits while it's installed (`model_prep` events say how far it
is), and so does what's queued behind it. When the host stops or crashes meanwhile, the next start goes on with it: the
same messages, in their order, each with what was open beside the chat when it was sent, on the model and thinking
level the turn started with. What was open, for a queued message too, and that choice are said by no event: they're in the
conversation's `waiting.json` (readable by the host's user only) for as long as something waits, or the turn that has it runs; never in the log. If the install
fails, the messages wait: `chat.retry` tries the turn again (an answer too, while its question is still open), and the
person's next message takes them along, a command or a wake in a turn of its own as ever. A wake doesn't: it's held. Once the
person has chosen another agent, that one gets them only by one of these two: another chat's message waits behind them,
and signing in starts nothing, nor does an update, one given up, or a restart, whoever wrote meanwhile. What the person said so goes to that agent and to no other, and of the
open models, each of which is one of its own, to that model: where a command among it has a turn of its own and another is
chosen before the rest has begun, the rest's turn ends with `model_prep {state: "failed"}`, its agent given nothing, and
waits like the others. The person's next message says it anew, for that message and for what waits before it. Whose each is stands in `waiting.json` (`to`).
**Interrupting** a turn that waits fails if that can't be written: it's stopped, and written as soon as it can be, but
a host that starts again before then would go on with it.

**The person's choices** (a model, a thinking level, the agent itself) take effect at the next turn, never in a turn
already under way. A change is all or nothing: one bad choice refuses the whole change. The agent's process restarts
on the same session or thread. Another agent can't be chosen while a turn runs. A model and a thinking level belong to
one agent: a conversation switched to another has that one's own as they were last there, or its defaults.

**Removing** a conversation moves its folder into `.removed/` first, then stops its agent. It is never deleted
outright. If the move fails, the conversation stays as it was and removing can be tried again.

**The person's local time.** What an agent is given ends with it, for each message, also one into a running turn: `[Sagebrush: The person's local time: Monday, December 28, 2026, 12:41 PM (America/Los_Angeles).]`. The zone is the one their browser sends with a message (`tz`), the time this host's clock. It's always where the person is by their last message in that chat: a message that waited is given with the zone they've written from since, and so is one of another agent, a sensor or a schedule. Nothing but their browser or app can set it. With no zone known nothing is said; and a browser that says only UTC takes back the zone before it. It tells roughly where a person is, so it isn't in the chat's log or lists, and a file of the chat for someone else is made without it.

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
- **A line of a log that can't be read** costs its own event alone. A conversation whose log can't be read at all is left out
  from there on, and named (`unread`); the others are searched.
- **A removed conversation** is found no more from that moment, and its texts are deleted from the file after.
- **On a disk with less than 256 MB free** the index doesn't grow: searching says why it can't, and the logs go on.

One conversation of 47,000 events and 200 others (68 MB of logs): the index is made in 8 s and is 109 MB; a search takes
1 to 25 ms, one with 2,000 hits in the long conversation 0.15 s, and one of two letters that are nowhere 0.3 s
(`bun host/test/bench-search.mjs`).

The agents' `chat_search` ([memory.md](memory.md)) goes through the same index, one search at a time for each
conversation. While the index is still being made it reads the conversations instead, in short steps.

## The verbs

```
chat.create {agent: "claude"|"codex", title?, key?, install?} -> {conversation}   (the same key again: the one it made)
chat.list {}                                                -> {chats: [meta + last, running, turn?, queued, empty?, cut?, stopped?], claudeModels}
chat.send {conversation, id, text, steer?, turn?}           -> {state: started|delivered|queued|duplicate}
chat.events {conversation, after, max?}                     -> {events, last}
chat.turns {chats: [conversation, …]}                       -> {chats: [counts], reading, failed}   (at most 50; see "What's read")
chat.read {conversation, rev?, ranges?, unread?, was?}      -> counts + {ranges, marked}   (the person's pages and apps only)
chat.search {query, matchCase?, wholeWord?, conversation?, max?} -> {hits, more, cut, reading?, unread?}
chat.place {conversation, entry, part?}                     -> {seq}   (the event a message began with: a link to one; null: not found)
chat.questions {conversation}                               -> {questions}   (its agent's open questions: docs/tools.md)
chat.answer {conversation, question, id, text}              -> {state: as chat.send, or closed}
chat.dismiss {conversation, question}                       -> {dismissed}
chat.interrupt {conversation, turn?}                        -> {interrupted}   (turn: the one the person saw; a later one goes on)
chat.retry {conversation, turn, install?, agent?, model?}   -> {retried}         the last turn, whose agent's program couldn't be installed (agent, and an open one's
                                                                               model, "" for none: whose the button said; refused if the chat has another by now)
chat.folder {folder}                                         -> {folder}
chat.set {conversation, title?, model?, effort?, mode?, from?, folder?, agent?, install?} -> {conversation}
chat.clear {conversation, stop?}                            -> {cleared}
chat.afresh {conversation, turn, again?, note?}             -> {cleared, why?} (one whose `stopped` has `afresh`: cleared, and gone on)
chat.afreshNote {conversation, turn}                        -> {note}      (a beginning for that note)
chat.back {conversation, turn, to?}                         -> {back, soon?, why?} (one whose `stopped`, or `refused`, has `back`)
chat.archiving {conversation}                               -> {turn, queued, yours, seen, watches, sensors, jobs}
chat.archive {conversation, seen?}                          -> {archived, changed?}
chat.unarchive {conversation, handle?}                      -> {unarchived, name?}
chat.remove {conversation}                                  -> {removed}
```

`empty`: nothing is in the conversation though something was: each message was taken back before an agent had it. (One never
written in has `last` 0.)

`chat.afresh` is for a chat whose provider refused the last turn, or that is too long for its agent's model: `stopped` in
`chat.list` then has `afresh: true`. Its context is cleared, and a turn of the host's own begins at once that tells the
agent so, asks it to look at its notes and its folder, and says how many steps the last turn had begun. With `again: true`
that turn is given the messages the last one had, and the steps it had begun. The `chat.cleared` event names the turn it goes on
with (`goes`), so a host stopped just then still begins it. `turn` is the last one as the person saw it: `cleared` is false once
another has begun, and `why` says so: `newer`, or `done` (it was cleared or went back already), or `gone`.
`note` is what the person gives the agent to begin with: it's sent as a message of theirs, with the id `note-<turn>`, and begins
that turn in place of the host's own line. It's kept until it's in the log, so a host killed in between still sends it, once;
as long as it can't be written there, the chat has `noteWaits: true` in `chat.list`. Whoever may call this may call `chat.send`.
`chat.afreshNote` gives a page a beginning for it, which the person changes as they like and which is never sent by itself:
files, names, times and numbers from the log (`src/chats/went-back.ts`), and nothing that was said; `""` if there's nothing.
Clearing empties the agent's context, not the files it can read: one that may run commands can find this chat's log on the disk.

A chat whose turn a provider's filter refused is **held** (`src/chats/turnends.ts`): its agent is given nothing but the person's
own words until it went back to before that, its context was cleared, or a turn the person began got past the filter. What other
agents, watches, sensors, schedules and queued jobs have for it waits, in order, also over a restart; senders are told so.
`chat.list` has `filterHeld: {turn, at, waits, from}`: how many wait, and who sent what the refused turn was given, by name alone.

Where nothing of the person's was in the refused turn, nor came since the turn it would go back to, the agent goes back **by
itself** first, before anything that waits is given to it: once, and then not again until a turn of the chat has ended well.
Refused again before that, or with nowhere to go back to, the chat is held. The `chat.back` event then has `itself` (the refused
turn) and `from`; a notice in the chat says it; the agents whose messages were in that turn are told, without their words.

`chat.back` is for a chat whose provider's filter refused the last turn: what was refused stays in what its agent sends, so
each message after it can be refused too. `stopped` then has `back: {turn, at, further?}` if there is an earlier turn that
ended well which the agent can go back to: from then on its context is as it was at the end of that turn, in a new session
(Claude Code), a new thread (Codex) or the session as it was kept then (an open model). Nothing that was refused is sent
again, and files stay as they are. (What an open model was refused before it had answered or made a step isn't in its record
afterwards at all, also without going back: its next message says that something is missing.) The log keeps everything, with a `chat.back` event: `{to, at}`, the turn it went back to and
when that ended. The agent is told so with its next message, till it has done something, with what the host's log has of what it
had done since then: files by path, messages by whom to and when, numbers of commands and jobs, and no text
(`src/chats/went-back.ts`). The host keeps the last 8 such places
of an agent in a chat, and of those before the last of each hour for a day and of each day before that, 40 in all; clearing it
forgets them. `further`: it went back already and was refused since, so that place didn't help, and this is the turn before it.
(With none before it, the same one is offered once more, without `further`; refused twice, none is.) `back` then has `earlier`
too, the places before that one, the latest first, 20 at most: `[{turn, at, yours?}]`, `at` being when that turn began. `chat.back`
goes to one of them with `to`. `yours`, also in `back` itself: the agent's program made a summary before that place that keeps the
person's own messages word for word (Codex's does), so what is refused may be in there still. `turn` is the refused one as the person saw it, and `back` is false once another has begun. While its program looks
for the place, messages wait. A message that waited begins the next turn at once, often refused too: while that one runs, the
chat has `refused: {turn, back, soon?}` in `chat.list`, with the same `back`. Pressed then, `chat.back` answers `soon`: the agent
goes back once that turn has ended, before it's given anything else that waits, unless that one ended well. If it can't, the
chat says so. An older version of Claude Code or Codex that can't do it is said, and it isn't offered again
till another turn has ended well. A host older than 0.1.36, put back between going back and the chat's next message, doesn't
know of it, and says nothing: Claude Code begins an empty session there, an open model is given the refused request again,
and Codex goes on as it went back.

`chat.clear` starts the conversation's agent afresh: its next turn begins a new session (Claude Code), a new thread
(Codex) or an empty history (an open model), and what memory and the host told it before is told again. The log keeps
everything, with a `chat.cleared` event where it happened; the choices, sensors and watches stay. While a turn runs it's
refused, or with `stop: true` that turn is stopped first, and what waits behind it dropped, as by `chat.interrupt`. A message that
waits for a sign-in, or for an install that failed, is dropped too, and nothing said for its next turn is told any more: a
question closed, a turn stopped, a sensor's note. The
agent's own look back at its conversation (`find_message`, `chat_read`, `chat_search`) finds nothing from before; an
address of a message there still opens.

`chat.archive` puts a conversation aside: it's off till `chat.unarchive`, and every other verb refuses it. Its turn is
stopped and what waits is dropped, as with Stop; its watches, sensors and jobs end; nothing wakes it, it's in no list of
agents, and it isn't searched. An agent here whose message it hadn't read is told once that it was archived by its person; one
that writes to it is told so in the answer, also on another host. `chat.list` gives it in `archived`, with since when. In `chats` it has
a bare line, marked `archived`, since a page from before archiving takes a conversation that isn't listed as deleted; others
leave it out. `chat.create` with the key of an archived one is refused. The log, the agent's session, its notes and its name stay. `chat.archiving` says beforehand what would stop,
with how many messages wait (`queued`, also for a sign-in, or held for it while messages between agents are paused) and how many
of those are the person's own (`yours`): they stay in the log, dropped, and aren't given to the agent later. `seen`, given back to
`chat.archive`, names what was said: the turn, the messages, the watches, sensors (as approved) and jobs, and the last message its
agent had. If there's anything else by then, it answers `changed` and does nothing. A sensor's program that runs is stopped too.
It's refused while an agent whose message it hadn't read can't be told, since that can't be written down.

Back out, the conversation and its agent are told what had been stopped; none of it is started again. If the person gave its
name to another agent there meanwhile, `chat.unarchive` answers why it can't have it (`name`), and takes a new one (`handle`).

That it's archived is in its `meta.json` (`archived`, with what was stopped), written once its turn is over. A host stopped or
killed after that ends what still ran, and tells who is still to be told, at its next start. The file's version is 3 then, so
a host from before archiving leaves the conversation closed rather than run it.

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

### What's read

The host keeps what the person has read of each chat, so all their devices show the same numbers. `chat.list`'s `can` has
`turns` where it does.

- **Counts:** `{conversation, turns, unread, high, running, first?, firstHigh?, last, rev, unknown?}`. `first` is where the oldest
  unread one stands: `{no, seq, turn?, message?, messageSeq?}`. A chat that isn't here is left out. One whose log is still being
  read is in `reading`: ask again after about a second. One whose log can't be read is in `failed`.
- **Read = ranges of the log's numbers.** An item is read when the number of the newest thing in it (`news` of
  `web/workspace/agent-chat/turn-lines.ts`) stands in one. Send only the numbers of what the person saw: one item alone is
  `[news, news]`, "all" is `[1, N]` with N the last number the page has shown, never more.
- **`unread`** marks an item unread again (`u:<message>` or `t:<turn>`). Reading it takes the mark away only when `rev`, the newest
  the page has seen, is at least the mark's: a call that comes late or twice undoes no newer mark.
- **`was`** `{w?, o?, u?}`: how a browser kept it before, sent once by each. A chat with events from before the host kept this is
  `unknown`: those count as read until the first `was` says otherwise. Later ones only add what that browser had read.
- With `conversation` alone, `chat.read` changes nothing and answers with what's kept.
- It's in the chat's folder: `read.json` is the only copy; `turns.json` is made from the log again when it's missing. Both have
  numbers and ids only.

**Notifications to every paired client:**
- `chat.event {event}`, for each new event;
- `chat.reads <chat.read's answer>`, when what's read of a chat changed, also to the page that changed it;
- `chat.list {chats}`, when the list changes: at once, and what changes right after it together, about a tenth of a second
  later (so too for `chat.changed`, for a client that takes the changes);
- `accounts.changed {}`, when an agent's program was installed on the host, whoever waited for it: `chat.models` may
  have more to say now;
- `chat.models {claude, codex}`, when what `chat.models` answers changed: the programs were asked again (after an hour, or
  when a program or a sign-in here changed) and said something else.

A client that was away asks `chat.events` from its last seq. A page holds at most `max` events and about 4 MiB of
them, so it always fits the channel; the client asks again after the last event given until it reaches `last`. Only the person's own devices may call these verbs: the
transport checks the device before any verb runs, and a peer host can't call them.
