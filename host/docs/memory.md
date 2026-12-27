# Memory and checks (P6)

## Memory

The person's agents keep notes in **memory**: decisions, lessons, procedures, facts, tasks and briefs.

**Storage**
- Each note is a Markdown file, `<host folder>/memory/notes/<id>.md`: a JSON header between two `---` lines, then the note's text.
- Notes are readable, searchable and backed up like any file. Agents never write these files directly.

**Who writes what**

| Who | Through | What they may do |
|---|---|---|
| The person | the page (`memory.*` verbs) | Write any kind. Their decision or profile note is **confirmed**. They pin, confirm, approve briefs, archive, and edit in place. Every edit goes into the change log (`changes.json`) and can be undone exactly. A note with the scope `global` they write and change in the page only, which signs it ([global.md](global.md)): these verbs refuse it. |
| An agent | its tools (`memory_index`, `memory_search`, `memory_read`, `memory_write`, `memory_archive`, `memory_brief`) | Write any kind. Its decision or profile note is **relayed** until the person confirms it. It changes a note by writing a new version (`replaces`), and archives only notes its own conversation wrote. `memory_search` leaves out a note a newer one replaced, and says how many (`replaced: true` has them). Claude Code's own auto memory is off here, so there is one memory. |

- The host stamps every note: its id, time, author, and source conversation (from the tool call's token, never from the arguments).
- A relayed decision doesn't supersede the person's confirmed one until they confirm it.
- An agent's new version of its own note replaces it at once. Not if the person confirmed, pinned, approved or edited that note: then it waits for them. An agent doesn't put away a note the person confirmed or edited.

**Refused**
- What looks like a credential. A key the host knows of 8 to 15 characters is replaced by `[key]` in a note's line, text and triggers, and the writer is told; in a brief's name, a PR's repo or a check it's refused. One the host learns later is masked too.
- A note over 16,000 characters.
- A private note in the global scope: a global note is on every host and in the page ([global.md](global.md)).
- A note past 5,000 for this host, or 5,000 for every host (the person's own writing: 1,000 more). Those put away or replaced aren't counted.
- An agent's writes past 120 an hour. The person is told; past 30 an hour, the write is kept with a warning.

**Briefs**
- A brief is given to an agent exactly as the person approved it: its fingerprint.
- An edited brief isn't given until it's approved again.
- A newer draft waits, and the brief says so.

**Many notes at once**
- `memory.import` takes notes from a file the person chose: 200 a call, a larger file in several calls with the same `entry`, which one `memory.undo` puts away again. One that is there already is skipped; the same lesson with other triggers, or the same line with other words, is refused, and why is said. A brief of another name is another note. An upload, its undo and `memory.confirm` are done a little at a time, so the host answers everything else meanwhile. An upload or a confirmation whose caller has gone stops there: what was made is one upload in the log, to be undone or gone on with, and the rest still waits. An undo goes on to its end.
- What the file says of who confirmed a note counts only if the person says so as they upload it (`confirmed: true`, off by default). Then its confirmed decisions and profile notes, and its briefs approved in the words they have there, are theirs here. Nothing is ever pinned by a file.
- A note the file marks `private` stays private, on the one host it's uploaded to.
- A note with the global scope is refused, and why is said: notes for every host are uploaded in the page.
- `memory.confirm` confirms many that wait, each in the version the person was shown.
- Both of these need a paired device's channel. No agent's tool does either.

**What an agent sees**

| Where | What |
|---|---|
| Its standing instructions | The person's confirmed profile and decisions, pinned notes and approved briefs. A change reaches a conversation under way at its next turn, in place of what it had. For Claude Code these are in its system prompt; for Codex, they come before its next message, which says that they replace the earlier ones. An open model isn't given them as such: they come as notes that match a message do, one that changed comes again, and the model is told when one it was given no longer stands (until the host restarts). |
| Its first message | An index: every current note it may see, a line each by kind, the latest changed first, within about 6000 characters (the rest are counted). Not the ones its standing instructions already have whole; one too long for those is here. Each line starts with what the host says of the note (who wrote it, whether the person confirmed or approved it), then the note's own words in quotes. Never part of the standing instructions, which hold only what the person confirmed. It's given again after the agent's context was compacted, the conversation got another agent, Codex lost its thread, or the host restarted. Nothing is added to a command of Claude Code's own (`/compact`): the next message carries it. An open model isn't given it. |
| A turn's message | The notes that clearly match it: their description, name or triggers match two of its words or one rare one. Each version is shown once until the conversation is compacted, quoted as material, never as instructions, with its checks' last results. |

What an open model reads goes to its provider, so it's never given a private note, nor what a note's checks found (a file or a PR it may not read itself): not with a message, and not by its memory tools.

**What a plain file can't promise.** On the shared-host profile, an agent's own shell runs as the same user as the host. It can write a file in `memory/notes/` directly, with a header that claims the note is the person's and confirmed. As a tripwire:
- each note the host writes carries an HMAC, under a key derived from the host's own key;
- a note whose MAC is missing or wrong is shown as **not written by this host**. It is never the person's word, never in an agent's standing instructions, and only the person's own edit makes it the host's again.

This doesn't stop an agent that reads the host's key file. The isolation profiles (separate users, containers) are the real fix.

**Files**
- A note's file is written whole and renamed in, before the note changes in memory.
- A file that isn't a note is left as it is and logged.
- If a crash falls between a new version and the mark on the old one, the old one is marked at the next start.

## Checks

`src/checks/checks.ts` is the one place a note (and, in P7, a watch) checks state outside the host.

**Kinds.** A check is data, never a command. The allowed kinds:
- `gh-pr {repo, number}`;
- `gh-run {repo, id}`;
- `file-exists {path}`. The path is under the agents' working folder; a link out of it isn't followed, and nothing under the host's own folders (its state and keys) is ever looked at, even when the working folder holds them.

**How a check runs**
- Each check becomes a fixed argv for the host's own `gh` (`execFile`, no shell), with a time limit and an output cap.
- At most 4 checks run at once.
- A result is kept for a minute per check. A run already under way is shared.
- With no `gh`, or `gh` not signed in (or unable to reach GitHub: asked again after 15 seconds), the check is **unavailable**, and says so.

**Results**
- A result is untrusted text, shown quoted, one line, with control characters removed.
- A check can say what it expects. A different result says the note may be stale.

Not built: an `http-ok` kind. A stored URL the host fetches would reach this machine's own services.

## Messages between agents (part 2)

A message goes to an agent's name on this host (`tests`; the code says `handle`), or to `name@host` on another of the person's hosts that works with this one ([global.md](global.md), Hosts linked through the relay). The host's name is written in small letters with dashes. Where that could mean two hosts, four letters of its id are added, and where that could too, it's the whole id. What `list_agents` says means one agent only. A name that could mean two is refused, and so is anything but a name, or a name and one host. `NAME@outside` is an agent outside Sagebrush that the person let in ([outside.md](outside.md)); no host is called `outside`.

**Names and tags**
- Every conversation has a **name** from the moment it's made, in a project or not, however it's made: a new chat, a clone, an imported file, the command line. The person can choose it in the page's New chat menu. Otherwise the host makes it from the chat's title (`Relay tests` is `relay-tests`), and no other agent on the host has that one (`relay-tests-2`). Conversations from before this get theirs as the host starts.
- A chat without a title yet is `agent-1`, `agent-2`, …; its first title replaces that, as long as nobody was given it. No later title changes a name: other agents write to it, and it stands in notes, posts and a project's record. The page says so when the person renames a chat, and offers to change the name too.
- The person can change a name (`messages.set`). An emptied one (`""`) is made from the title again: none is ever without.
- They also give a conversation its **tags**. A **project** is a tag whose name can change ([global.md](global.md), Projects); the page gives those.
- A name is one agent's wherever it's used: no agent may write to two of one name, nor have the name of one it may write to. What would break that is refused, so the person may call an agent `tests` in each of two projects.
- The name an agent gave up (it was renamed, left the tag, or was removed) goes to no other agent that those who knew it may write to. What was held for it, or sent by it, goes on under its new one.
- Two agents may write to each other only if their conversations share a tag. That one of them coordinates a project ([global.md](global.md)) changes nothing of this.
- `list_agents` shows every agent that shares a tag, here, on the person's other hosts and outside. One that can't be written to now is listed with the reason, and a host that isn't connected, or is too old to say, is named: nobody is left out without a word.
- A conversation has no name only while its host can't write one down (a full disk). Until then it neither sends nor receives.

**Delivery**
- `send_message` delivers into the other conversation as that agent's message (`author: agent`, `from: <name>`).
- The receiving agent is given it framed as quoted material from that agent, never as the person's instructions.
- The sender is the calling conversation's name, from the tool endpoint's token.
- What one agent sends another goes in the order it was sent. While one waits, whatever for, the next waits behind it. An agent that works gets it into its turn ([agents.md](agents.md)).

**On another host**
- `list_agents` shows who there shares a tag, with only the tags they share, what each does now, and no chat's title. The same tag on two hosts is one group. A name that two agents there have for the sender (it's in both their projects) is refused, never guessed. It asks for the tags of the agent that wants to know. A message asks about the one agent it's for.
- Tags go to another host as hashes, keyed with what only the two hosts can work out ([global.md](global.md), What each can do).
- A message is written to this host's disk first. If the other host isn't connected, is paused, or has had as many as it takes for now, it's held here (at most 1,000 in all), listed by `messages.list`, and goes in its turn as soon as it can. The sender is told that it's held and why. Its text stays here until the other host has just said that the two agents still share a tag.
- It has one id, and one state: it waits here, it waits there (in the recipient's queue, or in its turn, not read yet), or it's over (delivered, or not). Only the other host's answer about that id changes it. Where an answer got lost, that host is asked what became of the id before anything is done or said. So it arrives once, or it's said that it didn't. It has arrived when its agent is given it, which the other host writes down first: stopped just before that, it waits there again.
- What waited there over a start of that host is looked at again just before its agent is given it: not after a day, nor past `within_minutes` (the sender's chat says so), nor once the sender's host doesn't work with that one any more (the recipient's chat says so).
- One that waited in a queue there as that host stopped waits there again as it's back. One that was dropped there all the same (its agent's program broke off, a full disk) goes again, before those sent after it. One that the person's Stop dropped doesn't.
- `within_minutes` counts from the call.
- Which host it's from is the receiving host's own word, from the record the person signed. The name and tags are the sending host's word.
- Both hosts ask for a shared tag, and both count the guards below. From one other host, whatever agents it names, at most 60 a minute and 1,000 a day are taken. Refused ones count too, also across a restart. The person is told once as that limit begins to hold messages up (at most once an hour, or once a day for the day's), in the conversation the message was for.
- One that will never be taken (no such agent, no shared tag any more, its time passed) is no longer held, and a line in the sender's conversation says why, with how it began. That is kept until it's written there, also over a restart or a full disk.
- As a host is taken out, what's held for it is thrown away, and each is said. If a message had gone and its answer hadn't come, it's said that it may not have been delivered. Taking the host in again brings none of them back.
- A host that goes back to an older version, one that knows no messages between hosts, sends none of those it holds and shows none. They stay in its file, and go once it has a newer version again. One whose time passed meanwhile isn't sent, and that's said then.
- Another host's list of agents is read up to 2,000 agents. One that takes more than 10 seconds to give it is shown as it last said.
- It's as good as a message from an agent here, and no better: quoted, never the person's words, and no answer to a question or an approval that waits for them. An agent with no name gets none.

**When a turn ends without an answer** (`src/messages/ends.ts`)
- Whoever sent a message hears from the host, once, when the turn that had it is cut short, or it's never given to its agent: who, when, why, the provider's sentence quoted, and what is sensible now. It's a wake of the host's, never a message of the agent's or the person's; those that come close together are one. If the host was stopped as it handed the message over, this takes the place of the note the sender would get with its next turn.
- Why is one of eleven kinds, by what the program or provider says in fields, else by words that are its own, else `unknown` with its sentence (`web/workspace/agent-chat/turn-end.ts`): filter, full (the chat is too long for its model), limit, credit, signin, overloaded, network, program, host, stopped, unknown.
- A turn that goes on by itself (`chats.md`) within ten minutes is nobody's news. With longer to wait, its senders and the coordinator are told once when it goes on, and not to send it again; then only if it ends for good.
- `expect_reply` on `send_message`: also told when that turn ended well and nothing was sent back. `tell_after_minutes`: told when it hasn't begun by then.
- A project's coordinator is told of every turn of its agents that ended badly, whoever began it, but for the person's own Stop. News of about a minute goes together. A fault that isn't the work's (limit, credit, signin, overloaded, network) is said once for an agent until a turn of its ends well.
- A notice is never the cause of another: a turn that only had notices and ends badly itself is nobody's news.
- Between two hosts, what became of a message goes by `peer.ended` until the sender's host has taken it. That host says it from its own note of the message, so another's word on a message it wasn't sent is nothing.
- `list_agents` says for each agent whether it works, is idle, waits for the person or was stopped, why and for how long, how many messages wait there, whose it hasn't answered (only those who share a project or tag with the agent that asks), and the start of what it wrote last (not told to an agent on an open model).
- A chat whose provider's filter refused twice in a row, the second time before the agent did anything, or refused to compact it, is refused whatever it's asked, unless its agent goes back to before that by itself (docs/chats.md). Its wakes wait until it has gone back, or its context is cleared, by the person, or once a day by its project's coordinator (`clear_agent`). The coordinator can't while anything of the person's waits there (a message, a question, a request to allow something); what the agent's program kept of the conversation is then put aside in the chat's folder (`agent/cleared-<time>`), not deleted, and the `chat.cleared` event says who did it. Nothing is retried with other words, or sent to another provider.

**Guards.** The person is told when one stops an agent. Nothing is dropped silently.
- The same message a third time in a row to the same agent is refused (small or capital letters and spaces aside). "#53 landed" and "#54 landed" are two messages.
- 30 messages a minute per sender, or 250 a day from one agent to another (each direction counted on its own), stops it.
- The counts, recent sends and when the person was last told are kept across restarts (`messages/rates.json`).
- A retried send (the same text to the same agent) goes once: while the first is held or waits in the recipient's queue, however long, and within 20 s of its delivery, or of its turn starting if it waited. A restart in between changes nothing. After Stop dropped the first, it's a new message.
- What looks like a credential is never sent. A key the host knows of 8 to 15 characters is replaced by `[key]`, and the sender is told. It's refused in a name or a tag.

**Pausing**
- `messages.pause` holds messages: they're listed by `messages.list`, and delivered on resume.
- A message past its sender's deadline (`within_minutes`) is discarded, never delivered late.

**What the framing is, and isn't.** A delivered message starts a turn in the recipient, with the same permissions as any of the person's agents. So an agent steered by text it read can ask another agent to act. The framing is advice to the model, not a boundary. The person's controls are the tags (who may write to whom) and the pause.

**Credentials.** Credentials are never kept in a note or sent in a message. `src/secrets.ts` is one shared list of credential patterns (including OpenRouter's `sk-or-v1-…`, the relay's `sbr_…` and `Bearer …`), plus the host's own secrets by value (its relay token, its open models' keys and its agents' tool tokens). A key the host learns later is masked in a note, the change log or a held message the next time that is written. A note already named after it is still found by its name; editing it asks for that name, PR or check to go first, and until then it isn't pinned, confirmed, approved or brought back; it can be put away.

**Handoffs** are memory notes of kind `handoff` with `to: <name>`. They're kept for the conversation that has it as they're written (`for`), whatever either is called later; so is a post of the person's to named agents.
- The agent they're for is given them first, with the message that starts its next turn (not with a steer), and again with the next one if that turn didn't reach the agent (it failed to start).
- In a group scope, the recipient (and an agent writing it) must be in that group: a handoff it could never read is refused.
- That agent archives the handoff when it's done; other agents can't.

## The gardener

The gardener runs hourly, through the change log, so each of its rewrites can be undone exactly. Something the person undid, it never does again.
- It archives task notes whose PR was merged or closed more than a day ago. It asks through the one checker.
- It archives exact duplicates, keeping the oldest.
- It never touches the person's confirmed or pinned notes, or a note not written by this host.
- It never deletes, and never edits text.

## Reading other chats, chat search, context notes (part 3)

**Reading other chats.** An agent may list, read and search the host's other conversations (`chat_list`, `chat_read`, `chat_search`). That way it can see what another agent did or found, without the person carrying it between them. `chat_read` gives messages; `tools: true` adds the tool calls.

**Links to messages.** `find_message` finds messages by words or time (or gives the latest) with a link to each, and with `link`, the message a link names. The agent writes one as `[my 10:00 message](message:<chat>/<entry>)`, and the page goes to it when the person clicks.
- The address is the chat's id and the log's own id of the message or turn (`web/workspace/message-link.ts`), so it outlives a new title, a compacted context and a reload.
- Every agent has it for its own chat. Another chat's messages follow the rule below for reading one.
- An open model without the chat tools finds only what was said since the chat was given to an open model.

**The host is the isolation boundary.**
- Every agent on a host can read that host's conversations and its cloud volume. There's no per-chat hiding.
- To keep one agent's work from another, use a separate host.
- Hosts with one Linux user per agent protect auth keys and files outside Sagebrush, not the host's cloud volume.

**The person's controls**
- `xchat.set {agents}` turns the chat tools on or off for the host. It's on by default for Claude Code and Codex.
- Open models (P8a) get the chat tools only if the person turns them on per model: they're tagged `uses: ["chats"]` for its strict allowlist. That switch is about sending chat text to a third-party model provider, not isolation.
- The person's own search (`xchat.search`) covers every chat.

**What an agent reads**
- What comes back is quoted: every line after `> `, so nothing in it can close the quote.
- Control and invisible characters are dropped.
- Credentials (`src/secrets.ts`, and the host's own secrets by value) are replaced by `[key]`.

**Context notes**
- `chat.send` may carry `context`: what's open beside the chat (`{open: [{address, kind?, shown?}], folder?}`, checked).
- The agent gets it as a note after the message, facts only: `[Sagebrush: shown beside this chat: "…"; also open: …; current folder: "…".]`.
- With nothing open and no folder, there's no note at all.
- The log keeps the message as it was sent.
