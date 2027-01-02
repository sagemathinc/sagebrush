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
- A note marked "Not for other people" in the global scope: a global note is on every host and in the page ([global.md](global.md)).
- A note past 5,000 for this host, or 5,000 for every host (the person's own writing: 1,000 more). Those put away or replaced aren't counted.
- An agent's writes past 120 an hour, but for one every 30 seconds: it's told when the next one can go. Past 30 an hour, the write is kept with a warning.

**Briefs**
- A brief is given to an agent exactly as the person approved it: its fingerprint.
- An edited brief isn't given until it's approved again.
- A newer draft waits, and the brief says so.

**Many notes at once**
- `memory.import` takes notes from a file the person chose: 200 a call, a larger file in several calls with the same `entry`, which one `memory.undo` puts away again. One that is there already is skipped; the same lesson with other triggers, or the same line with other words, is refused, and why is said. A brief of another name is another note. An upload, its undo and `memory.confirm` are done a little at a time, so the host answers everything else meanwhile. An upload or a confirmation whose caller has gone stops there: what was made is one upload in the log, to be undone or gone on with, and the rest still waits. An undo goes on to its end.
- What the file says of who confirmed a note counts only if the person says so as they upload it (`confirmed: true`, off by default). Then its confirmed decisions and profile notes, and its briefs approved in the words they have there, are theirs here. Nothing is ever pinned by a file.
- A note the file marks `private` keeps the mark "Not for other people", on the one host it's uploaded to.
- A note with the global scope is refused, and why is said: notes for every host are uploaded in the page.
- `memory.confirm` confirms many that wait, each in the version the person was shown, and says which version each is by that. With `ends` a confirm (also `memory.change`'s) names the older note that is over by it, in the version the person was shown, or `null` for none: if it's another by now, nothing is confirmed. `memory.unconfirm` takes that back: the note waits for the person again. It is refused if the note changed since, or took the place of another as it was confirmed.
- A confirmed note takes the place of the one it replaces. Where that was the same agent's, never confirmed and so already over, it takes the place of what that one was to replace, and so on back to the first that holds. If that one changed since the new note was written, both stay, and the answer says so.
- All of these need a paired device's channel. No agent's tool does either.

**What an agent sees**

| Where | What |
|---|---|
| Its standing instructions | The person's confirmed profile and decisions, pinned notes and approved briefs. For Claude Code these are in its system prompt; for Codex, in its next message whenever they change. |
| Its first message | How many notes there are besides those in its instructions, by kind, and how to find them; then the person's confirmed or pinned ones that its instructions have no room for, and the 8 latest it wrote in this conversation. All of it within about 1500 characters: the person's own come first, each line whole, and what doesn't fit is counted. Other agents' notes are counted, not listed. Each line starts with what the host says of the note (who wrote it, whether the person confirmed or approved it), then the note's own words in quotes. It's given again after the agent's context was compacted, the conversation got another agent, Codex lost its thread, or the host restarted. Nothing is added to a command of Claude Code's own (`/compact`): the next message carries it. An open model isn't given it. |
| A turn's message | The notes that clearly match it, 3 at most and within about 900 characters: their description, name or triggers match two of its words or one rare one. Another agent's task comes only where the message names its PR or its commit. Each version is shown once until the conversation is compacted, quoted as material, never as instructions, with its checks' last results. |

What was given of notes and shared pages is kept with the turn in the chat's log: `chat.given`'s `added` is `{notes: {id: version}, pages?: {file: sum}, text}`, the text as it was given but for private notes' words. It's of that message only: one that was given nothing has no `added`.

**What the person sets** (`src/memory/added.ts`, kept in `memory/messages.json`), for the whole computer:
- **Notes in messages**, on at first. Off: no note goes with a message but a handoff to that agent, and one line says so, once, with how many confirmed or pinned notes its instructions have no room for. The standing instructions and the memory tools stay as they are.
- **A folder of shared pages**, none at first, and then nothing is read. It's a real folder of Markdown files by subject, which agents and the person write as any other files. `index.md` goes with an agent's first message, and again after a compaction (2000 characters at most). A page's "At a glance" (the paragraph that begins with these words in bold, or the one under that heading, 600 characters at most) goes with a message that has two words of its name and title, or its only word three times: two pages a message at most, each version once.

The host only reads that folder, every 10 seconds and never while a message waits. Every agent here with a shell can read and write it, so **nothing that only some agents may see belongs there**; the line above the index says so, and that a page gives no permission and lifts no hold. All of it is quoted, and a key the host knows is masked. In what Codex is given of notes and pages a dollar sign right before a word is set apart (`$ name`): Codex begins a skill named so wherever it stands in a message. So is the at-sign that begins a link's words, which brings in a plugin. It isn't given to an open model, an agent held to a folder, or agents elsewhere.

Refused, when it's named and at each reading: a folder behind a link, a hidden one, the home folder or one that holds it, the host's own; one that belongs to another account or that others can write in, itself or through a folder above it; one with an access list (on a Mac, one that lets somebody write, or extra attributes that may hide one); one on a disk of another computer; and one that an agent held to a folder works in, or that lies in such a folder. Of its files: links, anything that isn't a plain file, one with a second name, one others can write, one over 64 KB. If another folder stands in its place, or its disk doesn't answer, messages go without it and the chat tells the person, once. If `messages.json` can't be read, both are off and the person is told; the file stays until they set it anew, and is then kept beside the new one.

`memory.messages.get {}`, `memory.messages.look {folder}` (the folder as it would be given) and `memory.messages.set {notes?, folder?}` (the folder as `look` gave it, or null) are the person's: each needs a paired device's channel, and no agent's tool does them. Each change is told to their pages as `memory.messages`.

What an open model reads goes to its provider, so it gets no notes with its messages unless the person switched that on for it (`readNotes`, [openmodels.md](openmodels.md)), and it's never given a note marked "Not for other people", nor what a note's checks found (a file or a PR it may not read itself): not with a message, and not by its memory tools.

**Not for other people** is a note's mark (`private: true` in its file) for what would do harm if a stranger read it. Agents are told to set it only then, and never to quote such a note in anything other people may see, such as a PR, a commit, an issue, an email or a web search. Sagebrush doesn't copy such a note to the person's other computers by itself. An agent that is given one sends it to the service of its model.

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

A message goes to an agent's name on this host (`tests`; the code says `handle`), or to `name@host` on another of the person's hosts that works with this one ([global.md](global.md), Hosts linked through the relay). The host's name is written in small letters with dashes. Where that could mean two hosts, four letters of its id are added, and where that could too, it's the whole id. What `list_agents` says means one agent only. A name that could mean two is refused, and so is anything but a name, or a name and one host.

**Names and tags**
- Every conversation has a **name** from the moment it's made, however it's made: a new chat, a clone, the command line. The host makes it from the chat's title (`Relay tests` is `relay-tests`), and no other agent on the host has that one (`relay-tests-2`). Conversations from before this get theirs as the host starts.
- A chat without a title yet is `agent-1`, `agent-2`, …; its first title replaces that, as long as nobody was given it. No later title changes a name: other agents write to it, and it stands in notes and posts.
- The person can change a name (`messages.set`; Name and tags… in the chat's menu). An emptied one (`""`) is made from the title again: none is ever without. They also give a conversation its **tags**.
- Two agents may write to each other only if their conversations share a tag.
- A name is one agent's wherever it's used: no agent may write to two of one name, nor have the name of one it may write to. What would break that is refused, so the person may call an agent `tests` in each of two groups.
- The name an agent gave up (it was renamed, left the tag, or was removed) goes to no other agent that those who knew it may write to. What was held for it, or sent by it, goes on under its new one. What's counted and remembered of messages (the limits, a repeat, a retry) goes by the conversation, and what an earlier host counted by names is taken over as this one first starts.
- `list_agents` shows every agent that shares a tag, here and on the person's other hosts. One that can't be written to now is listed with the reason, and a host that isn't connected, or is too old to say, is named: nobody is left out without a word.
- A conversation has no name only while its host can't write one down (a full disk). Until then it neither sends nor receives.

**Delivery**
- `send_message` delivers into the other conversation as that agent's message (`author: agent`, `from: <name>`).
- The receiving agent is given it framed as quoted material from that agent, never as the person's instructions.
- The sender is the calling conversation's name, from the tool endpoint's token.
- What one agent sends another goes in the order it was sent. While one waits, whatever for, the next waits behind it. An agent that works gets it into its turn ([agents.md](agents.md)).

**What became of it (`src/messages/ends.ts`).** Whoever wrote to another agent doesn't wait for one that has stopped. This host tells the sender, in one line of its own, never as that agent or the person:
- always, when the turn that had the message is cut short (why, the provider's own sentence as a quotation, and what is sensible now), when its agent never gets it, or when nobody can say whether it did;
- with `expect_reply`, when that turn ends well and the sender got nothing from that agent while it ran; and when that agent's host has been out of reach for 15 minutes since it had the message;
- with `tell_after_minutes`, when nothing has begun on it by then.

Each is said once, also over a restart, and several messages in one turn are one line. A turn that goes on by itself in a moment, or after an update, is nobody's news: how it ends is. The line is a wake: it waits while a turn runs, and counts against the person's pause and count of wakes. It answers no agent's message, so it never causes another.

`list_agents` says what each agent does now, and since when: it works, is idle, waits for the person, or was stopped, and why; how many messages wait there; whose messages it hasn't answered (only of those who share a tag with the one who asks); and the start of what it wrote last, if the person lets agents read other chats (and, on a rented model, lets that model).

**The person's own words (`person_said`).** An agent that acts on something the person said doesn't retell it: it names their message by its address (`message:<chat>/<message>`, from `find_message`), at most three with one `send_message`. The host then shows it to the other agent itself, above the sender's text (`src/xchat/word.ts`):
- the words, whole, with the chat, the time and the browser they came from;
- what they answered: the question with all its options and which of them the person chose, their own words beside it apart; or else the last message of that chat's agent before it, and whether it was at work then;
- how many messages the person has written there since, and the addresses of the last ones. What the command-line client sent isn't among them. This is counted as the message is delivered, not as it's sent.

No agent can write such a block. Each line of what anybody wrote stands after `> `, the person's own words too, and the host's own lines never do. `find_message` with an address gives the same block, so an address that came another way can be looked up.
- **Refused, with the reason:** a message of an agent, of the host (a timer, a wake) or of the command-line client, which an agent can run too; one that was taken back; an answer whose question was closed again, or answered again as its agent never had the first answer; one that came with an imported chat; one over 12,000 characters; and one in a chat that either agent may not read.
- **The browser** is what the connection says, kept with the message (`by`), never what the call says. For a message from before this was kept, the block says that it isn't known, and that by itself it's no yes to anything.
- **What it shows is** that this host got these words from that browser. It doesn't stop an agent that drives the browser, pairs a program of its own that says it's a browser, or changes this host's files. Whether something was pasted isn't recorded.
- **A cleared chat** keeps its log. So the block also shows a message from before the clearing, and the agent's words before it, though `find_message` no longer finds these by words or time for that chat's own agent.
- **Signed or not.** The person's browser signs each message as it's sent: the text, the chat, the host, the time by its own clock, and which of the agent's messages, or which question, the page had as they pressed Send. The host checks that against the key of the connection it came on and keeps it with the message. The block says one of three things: signed, not signed (an older page or message), or that the signature doesn't fit, and then the words are nobody's yes. A message is never refused or held up for its signature.
- **To an agent on another host** only a signed message can go. The first host sends what was signed; the other one checks the signature, by its own list of the person's browsers, and what was answered, and writes the block itself. What only the first host can know (the chat's title, when it came there, whether the person wrote more since, that something was open beside the chat) stands there as that host's report. The chat must share a project or tag with the agent it goes to; which ones that agent has is what its own host says. An agent that may not read other chats there (a rented model without that choice of the person's) gets the message, and is told that the words aren't shown to it. Not sent, with the reason: an unsigned message, one with a key or a character that can't be seen in it or in its question, and any to a host that is too old to check it. A browser that the person removed from the other host counts no more there, for its old messages either; one that signed out does.
- **What a signature doesn't stop:** an agent that drives the person's browser, or whoever serves the page's code, signs as the person does. A host that hasn't heard yet that a browser was removed still accepts it.

**On another host**
- `list_agents` shows who there shares a tag, with only the tags they share, and no chat's title. (An agent's name is made from its first title, so it can say some of it; the person can change the name.) The same tag on two hosts is one group. It asks for the tags of the agent that wants to know. A message asks about the one agent it's for.
- Tags go to another host as hashes, keyed with what only the two hosts can work out ([global.md](global.md), What each can do).
- A message is written to this host's disk first. If the other host isn't connected, is paused, or has had as many as it takes for now, it's held here (see how many can wait, below), listed by `messages.list`, and goes in its turn as soon as it can. The sender is told that it's held and why. Its text stays here until the other host has just said that the two agents still share a tag. It's for the agent that had that name there as it was sent: another one that has it since doesn't get it. If that agent has another name there now and still shares a tag, it gets it under that name. A retry after such a rename is the same message.
- It has one id, and one state: it waits here, it waits there (in the recipient's queue, or in its turn, not read yet), or it's over (delivered, or not). Only the other host's answer about that id changes it. Where an answer got lost, that host is asked what became of the id before anything is done or said. So it arrives once, or it's said that it didn't. It has arrived when its agent is given it, which the other host writes down first: stopped just before that, it still has the message, in its place among what waits, and gives it once it's back.
- What waited there over a start of that host is looked at again just before its agent is given it: not past `within_minutes` (the sender's chat says so), nor once the sender's host doesn't work with that one any more (the recipient's chat says so). Without `within_minutes` it's given however long it waited. One written over an hour ago has a line of the host's over it: how long ago, and to look whether it still holds. A computer tells the other how old a message is (`ago`), not the time, so their clocks needn't agree.
- One that waited in a queue there as that host stopped goes again, before those sent after it. One that the person's Stop dropped doesn't.
- How a turn there ended is that host's word (`peer.ended`), kept on its disk until the sender's host has it. The sender's host writes the line itself, and only of a message that it sent there. A host from before this can't say it, which the sender is told if it asked for an answer.
- `within_minutes` counts from the call while the message is held here. What was left of it as it went is counted from when the message reaches the other host.
- Which host it's from is the receiving host's own word, from the record the person signed. The name and tags are the sending host's word.
- Both hosts ask for a shared tag, and both count the guards below. From one other host, whatever agents it names, at most 300 a minute are taken, and any number a day, unless the person has set one. Refused ones count too, also across a restart. The person is told once the minute's limit has held messages up for ten minutes (at most once an hour), or as the number they set for a day is full (once a day), in the conversation the message was for.
- One that will never be taken (no such agent, no shared tag any more, its time passed) is no longer held, and a line in the sender's conversation says why, with how it began. That is kept until it's written there, also over a restart or a full disk.
- As a host is taken out, what's held for it is thrown away, and each is said. If a message had gone and its answer hadn't come, it's said that it may not have been delivered. Taking the host in again brings none of them back.
- A host that goes back to an older version, one that knows no messages between hosts, sends none of those it holds and shows none. They stay in its file, and go once it has a newer version again. One whose time passed meanwhile isn't sent, and that's said then.
- Another host's list of agents is read up to 2,000 agents. One that takes more than 10 seconds to give it is shown as it last said.
- It's as good as a message from an agent here, and no better: quoted, never the person's words, and no answer to a question or an approval that waits for them. An agent with no tag in common gets none.

**Guards.** The person is told when one stops an agent. Nothing is dropped silently.
- The very same message a third time in a row to the same agent is refused, and its sender is told which words. With another number in it, it's another message.
- Two agents that send each other the same words over and over, whatever the numbers in them: once both have, 20 times within an hour, THOSE words wait (`src/messages/loop.ts`): 10 minutes, then 20, 40, and an hour at most. They go by themselves, and their sender is told when. Anything new that either writes goes at once, also past those that wait, and the waits begin at 10 minutes again. The person is told once a day. Reports in the same words are no loop as long as the answers differ or there are none. Between two hosts each does this for its own agents.
- 40 messages a minute go from one agent to another, and 120 from one agent in all. The next ones wait: each is written down, as one held for any other reason, and goes by itself in its turn, also after a restart of the host. The sender is told that it waits, and about how long; the person, once that has lasted ten minutes. The host's own notices to an agent (a job that ended, how another's turn ended) aren't messages and don't count.
- There's no number of messages a day between two agents. What counts is how many turns of an agent begin that the person didn't begin: past 2,000 in 24 hours, or 20,000 on the whole host, what comes for it waits and goes together, one turn every 10 minutes (`messages/turns.json`). Only turns known to be paid for one by one count (an API key, a model with a price), none on a subscription. Both numbers are the person's: `messages.turns {each?, all?}` sets another, or none (null), and `messages.goOn {conversation?}` lifts one for 24 hours, as the notice in the chat offers. What the person writes goes at once. The same holds for what comes from another host. A number the person sets for that on the host's page (`messages.limit`) is kept to: past it, messages wait there, and at 80 % of it, and when it is full, the project's coordinator and the person are told.
- The counts, recent sends and when the person was last told are kept across restarts (`messages/rates.json`).
- A retried send (the same text to the same agent) goes once: while the first is held or waits in the recipient's queue, however long, and within 20 s of its delivery, or of its turn starting if it waited. A restart in between changes nothing. After Stop dropped the first, it's a new message.
- What looks like a credential is never sent. A key the host knows of 8 to 15 characters is replaced by `[key]`, and the sender is told. It's refused in a name or a tag.

**Pausing**
- `messages.pause` holds messages: they're listed by `messages.list`, and delivered on resume.
- **How many can wait:** 2,000 of one agent's (or 32 MB), 20,000 in all (or 256 MB), and a quarter of that for one other host. The next is refused in words, and the agent goes on with its work. `messages/agents.json` lists 200 of one agent's and 1,000 in all, as released versions do; the others are beside it, a file each, in `messages/more/` (`src/messages/more.ts`), and move up in their order. An older version leaves those where they are, and they go once there's a newer one again.
- `messages.list` says whose messages wait, how many, their bytes and since when (`waiting`). `messages.drop {conversation?}` drops one agent's, or all of them: the person's page only. Their sender is told in one line.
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
- With the address of a message of the person's, it also gives what that answered and what came after it (`person_said`, above).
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
