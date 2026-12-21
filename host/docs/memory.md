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
