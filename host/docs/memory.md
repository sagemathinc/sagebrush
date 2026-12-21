# Memory and checks (P6)

## Memory

The person's agents keep notes in **memory**: decisions, lessons, procedures, facts, tasks and briefs.

**Storage**
- Each note is a Markdown file, `<host folder>/memory/notes/<id>.md`: a JSON header between two `---` lines, then the note's text.
- Notes are readable, searchable and backed up like any file. Agents never write these files directly.

**Who writes what**

| Who | Through | What they may do |
|---|---|---|
| The person | the page (`memory.*` verbs) | Write any kind. Their decision or profile note is **confirmed**. They pin, confirm, approve briefs, archive, and edit in place. Every edit goes into the change log (`changes.json`) and can be undone exactly. |
| An agent | its tools (`memory_search`, `memory_read`, `memory_write`, `memory_archive`, `memory_brief`) | Write any kind. Its decision or profile note is **relayed** until the person confirms it. It changes a note by writing a new version (`replaces`), and archives only notes its own conversation wrote. |

- The host stamps every note: its id, time, author, and source conversation (from the tool call's token, never from the arguments).
- A relayed decision doesn't supersede the person's confirmed one until they confirm it.

**Refused**
- What looks like a credential.
- A note over 16,000 characters.
- A private note in the global scope.
- An agent's writes past 120 an hour. The person is told; past 30 an hour, the write is kept with a warning.

**Briefs**
- A brief is given to an agent exactly as the person approved it: its fingerprint.
- An edited brief isn't given until it's approved again.
- A newer draft waits, and the brief says so.

**What an agent sees**

| Where | What |
|---|---|
| Its standing instructions | The person's confirmed profile and decisions, pinned notes and approved briefs. For Claude Code these are in its system prompt; for Codex, in its next message whenever they change. |
| A turn's message | The notes that clearly match it: their description, name or triggers match two of its words or one rare one. Each version is shown once per conversation, quoted as material, never as instructions, with its checks' last results. |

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
- With no `gh`, or `gh` not signed in, the check is **unavailable**, and says so.

**Results**
- A result is untrusted text, shown quoted, one line, with control characters removed.
- A check can say what it expects. A different result says the note may be stale.

Not built: an `http-ok` kind. A stored URL the host fetches would reach this machine's own services.

## Messages between agents (part 2)

A message goes to a handle. This works on this host now; messages between hosts come with the peer links (part 2b).

**Handles and tags**
- The person gives a conversation a **handle**: unique on the host, and never changed once set. They also give it **tags** (`messages.set`).
- Two agents may write to each other only if their conversations share a tag.
- A conversation with no handle neither sends nor receives.

**Delivery**
- `send_message` delivers into the other conversation as that agent's message (`author: agent`, `from: <handle>`).
- The receiving agent is given it framed as quoted material from that agent, never as the person's instructions.
- The sender is the calling conversation's handle, from the tool endpoint's token.

**Guards.** The person is told when one stops an agent. Nothing is dropped silently.
- A third near-identical message in a row to the same agent is refused.
- 30 messages a minute per sender, or 250 a day per pair, stops it.
- A retried send (the same text, delivered within 20 s, or held) goes once.
- What looks like a credential is never sent.

**Pausing**
- `messages.pause` holds messages: they're listed by `messages.list`, and delivered on resume.
- A message past its sender's deadline (`within_minutes`) is discarded, never delivered late.

**What the framing is, and isn't.** A delivered message starts a turn in the recipient, with the same permissions as any of the person's agents. So an agent steered by text it read can ask another agent to act. The framing is advice to the model, not a boundary. The person's controls are the tags (who may write to whom) and the pause.

**Credentials.** Credentials are never kept in a note or sent in a message. `src/secrets.ts` is one shared list of credential patterns (including OpenRouter's `sk-or-v1-…`, the relay's `sbr_…` and `Bearer …`), plus the host's own secrets by value (its relay token and its agents' tool tokens).

**Handoffs** are memory notes of kind `handoff` with `to: <handle>`.
- The agent they're for is given them first, with its next message.
- That agent archives the handoff when it's done; other agents can't.

## The gardener

The gardener runs hourly, through the change log, so each of its rewrites can be undone exactly. Something the person undid, it never does again.
- It archives task notes whose PR was merged or closed more than a day ago. It asks through the one checker.
- It archives exact duplicates, keeping the oldest.
- It never touches the person's confirmed or pinned notes, or a note not written by this host.
- It never deletes, and never edits text.

## Reading other chats, chat search, context notes (part 3)

**Reading other chats.** An agent may list, read and search the host's other conversations (`chat_list`, `chat_read`, `chat_search`). That way it can see what another agent did or found, without the person carrying it between them.

**The person's controls**
- `xchat.set {agents}` turns reading other chats on or off for the host. It's on by default: agents could read the logs with a shell anyway, so the setting says what the person wants; it isn't a sandbox.
- `xchat.private` hides a chat from other agents' chat tools (chat_list, chat_read, chat_search); the tools say how many they left out, and its own agent still reads it. It isn't access control: an agent with file access on this host (not Strict) can still read the conversation's files on disk.
- Reading other chats is on by default for Claude Code and Codex. Open models (P8a) get these tools only if the person turns them on per model: the tools are tagged `uses: ["chats"]` for its strict allowlist.
- The person's own search (`xchat.search`) covers every chat, private ones too.

**What an agent reads**
- What comes back is quoted: every line after `> `, so nothing in it can close the quote.
- Control and invisible characters are dropped.
- Credentials (`src/secrets.ts`, and the host's own secrets by value) are replaced by `[key]`.

**Context notes**
- `chat.send` may carry `context`: what's open beside the chat (`{open: [{address, kind?, shown?}], folder?}`, checked).
- The agent gets it as a note after the message, facts only: `[Sagebrush: shown beside this chat: "…"; also open: …; current folder: "…".]`.
- With nothing open and no folder, there's no note at all.
- The log keeps the message as it was sent.
