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
  is given it), `delivered` into it, `queued` for the next turn, `started` (a queued message, when its turn begins),
  `possibly_delivered` (a steer whose outcome a restart didn't find: never run again), or `dropped`, with a `reason`
  when it wasn't an interrupt (`stopped`, `restart`, `storage`, `not_started`, `withdrawn`, `said_again`: the same words were
  sent again after an install failed). A dropped message never ran. Then,
  of a steer, `read`, once its agent is known to have it; and of an answer (or a message that carried a dismissal's
  note) whose turn a restart ended before its agent had it, `unread`: its question is open again.
- `turn.event`: a turn's event, as the drivers emit it, with its `turn_id` and the `agent` that ran it (`claude` or
  `codex`), so a turn read back after the conversation switched agents keeps its own.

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
  finds no outcome after it reports it `possibly_delivered` and doesn't run it again. A steer may name the turn it's for
  (`turn`): if that one isn't running, it's refused (`NOT_ALLOWED`), and nothing of it is logged;
- or else is queued (`queued`). Queued messages run together as the next turn when this one ends (one of Claude
  Code's own commands, `/compact`, in a turn of its own: its line has `command`), before anything sent later, even if the turn's chunk couldn't be closed (it stays in `live.jsonl` and closes later).

If a turn's events can't be written (the disk is full, or the folder isn't writable), the turn ends rather than run
on where no client can see it, and what was queued behind it is dropped (`storage`), so it can be sent again.

**Interrupting** ends the running turn and drops what was queued. When the host stops, what was queued is dropped
(`stopped`); a message still queued when the host last stopped (a crash) is dropped when it starts (`restart`), and
so is a logged message that was never accepted (no receipt, or its own turn logged nothing).

**A turn whose agent's program isn't on the host yet** waits while it's installed (`model_prep` events say how far it
is), and so does what's queued behind it. When the host stops or crashes meanwhile, the next start goes on with it: the
same messages, in their order, each with what was open beside the chat when it was sent, on the model and thinking
level the turn started with. That last, which no event says, is in the conversation's `waiting.json` (readable by the
host's user only) for as long as the turn waits, or until it's tried again; it's never in the log. If the install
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

## The verbs

```
chat.create {agent: "claude"|"codex", title?, key?}         -> {conversation}   (the same key again: the one it made)
chat.list {}                                                -> {chats: [meta + last, running, queued], claudeModels}
chat.send {conversation, id, text, steer?, turn?}           -> {state: started|delivered|queued|duplicate}
chat.events {conversation, after, max?}                     -> {events, last}
chat.questions {conversation}                               -> {questions}   (its agent's open questions: docs/tools.md)
chat.answer {conversation, question, id, text}              -> {state: as chat.send, or closed}
chat.dismiss {conversation, question}                       -> {dismissed}
chat.interrupt {conversation}                               -> {interrupted}
chat.retry {conversation, turn}                             -> {retried}         the last turn, whose agent's program couldn't be installed
chat.set {conversation, title?, model?, effort?, agent?}    -> {conversation}
chat.remove {conversation}                                  -> {removed}
```

`claudeModels` is the Claude models the host offers, for a client's model menu: `[{id, label, line}]` in menu order,
the default first (today `{id: "claude-opus-5-6", label: "Opus 5.6", line: "opus"}`, then Fable 5.2, Sonnet 5.6 and
Haiku 5.5: [agents.md](agents.md)). A Claude conversation's `model`, in `chat.list`, `chat.create` and `chat.set`, is
always one of their ids, the one it runs: with no model chosen, the default's. `chat.set` keeps a Claude
conversation's model as its line's exact id (`opus`, `opus[1m]` or `claude-opus-5-5` becomes `claude-opus-5-6`) and
refuses, with `BAD_PARAMS` and nothing changed, one naming no Claude line: only a whole name counts (a line's alias,
`opusplan`, `opus[1m]`, `sonnet[1m]`, or an exact Claude ID of a line), never one with a line's name somewhere in it
(`sonneteer`). A model chosen after Claude Code's own `/model` switched a conversation's running process restarts it on the
same session, so the next turn runs the model chosen. A Codex or open model's conversation's model is as chosen.

**Notifications to every paired client:**
- `chat.event {event}`, for each new event;
- `chat.list {chats}`, when the list changes;
- `accounts.changed {}`, when an agent's program was installed on the host, whoever waited for it: `chat.models` may
  have more to say now.

A client that was away asks `chat.events` from its last seq. A page holds at most `max` events and about 4 MiB of
them, so it always fits the channel; the client asks again after the last event given until it reaches `last`. Only the person's own devices may call these verbs: the
transport checks the device before any verb runs, and a peer host can't call them.
