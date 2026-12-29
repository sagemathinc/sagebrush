# An agent as a file

`name.sbagent.zip` holds a chat and what its agent still had in its context, so that the agent can go on somewhere else. It's
an ordinary zip, so you can look inside: `transcript.md` is the chat to read, `files/` the files attached to it, `log.jsonl` the
chat as the host keeps it, `context/` what the agent still had in its context, and `manifest.json` says what the file is and
lists the rest. To take it in, choose the zip itself, not what comes out of it. Earlier files, `name.sbagent`, are the same and
are taken in too.

    sagebrush-host agent export CHAT [FILE]             one of this host's agents as a file, for yourself
    sagebrush-host agent export CHAT --for-other        the same for someone else
    sagebrush-host agent import FILE                    what's in it; nothing is changed
    sagebrush-host agent import FILE --mine --copy      take it in as a second one, with a name of its own
    sagebrush-host agent import FILE --mine --moved     the old one is stopped: this one goes on, under its name
    sagebrush-host agent import FILE --theirs           someone else made the file

CHAT is its agent's name, its title or its id. `--name NAME` gives an agent taken in another name. One that was taken in here
already isn't taken in again unless you add `--again`. Without FILE, the file is `CHAT.sbagent.zip` where you are.

## Making one

For yourself, everything in the chat goes in: messages, answers, tool calls, thinking, the files you attached, and what the
agent still has in its context. For someone else (`--for-other`): only your messages and
the agent's answers, and the files you attached. No tool calls, thinking, messages from other agents, or messages of yours
that never reached the agent. `--context` adds the agent's context. This can include tool calls, their results, what it
read in your files and messages from other agents. Its thinking stays out. A program may have recorded a message before it
asked you to sign in. Until you retry it successfully or clear the chat, the shared file leaves out the context too, even if
you took the message back.

The file has the chat as you see it. A message you took back isn't in it. One that never reached the agent is marked so in the
text for people, and so is a run that a sensor started for itself; an agent that begins from the file is told of neither, as
the old one didn't know them. Of an answer that was written over, only the last words are there.

What looks like a key becomes `[key]` in the title, the chat and the context. A signed block in the agent's context
stays exactly as written, including any file names. If it needs masking, the whole block is left out. A password in ordinary words can't be recognised, and
attached files go in as they are. What the agent may do, its project, notes, sensors, watches and schedules stay behind. The
command says what was left out. An agent at work can't be exported until it's done; an open model's can't yet.

## Someone else's

With `--theirs` a new agent begins from the file. It asks before it changes anything. Claude Code starts in Manual mode.
Codex starts with a read-only sandbox and asks you before going beyond it, even to edit a file in its own folder.
With your first message it gets the summary and the end of the chat, quoted, and is told that whoever wrote there isn't you: what they
allowed is no permission here. Their messages are marked as theirs, also for your other agents.

`--theirs --as-mine` goes on from all that agent knew, as if you had said it. Do that only if you trust whoever made the file:
what they told the agent then counts as said by you. It still asks before it changes anything.

## In the Agents page

**Export…** is in the ⋯ menu of a chat on a host. **Import an agent…** is in ＋ New chat, and on a host's own page (click
its name) under Details: it shows what's in the file, and you say who made it, before anything is taken in. The page's requests
(`src/verbs/agentfile.ts`) do what the commands do, with the file in pieces: it stands in `<host folder>/incoming`
until it's fetched or taken in, for an hour at most.

## From CoCalc

In the CoCalc project where the chat is:

    sagebrush-host agent from-cocalc CHAT                  the chat's threads, with their ids
    sagebrush-host agent from-cocalc CHAT --thread ID      that one, as TITLE.sbagent.zip

`--name` gives the agent its name, `--out` the file its own, `--no-pictures` leaves pictures out. With no host in that
project, the same is one script for its Node (22 or later):

    bun build host/src/agentfile/cocalc-to-sagebrush.ts --target node --outfile cocalc-to-sagebrush.mjs
    node cocalc-to-sagebrush.mjs CHAT --thread ID

It takes the messages from `cocalc export chat`, with Codex's context; Claude Code's comes from the one session file the
thread names. It opens no sign-in, key or settings file. Pictures come only from CoCalc's own address: a picture anywhere
else stays a link, and a redirect isn't followed. What looks like a key becomes `[key]`, but a password in ordinary words
can't be recognised. At the end it says what was left out: tool calls and thinking as the chat showed them, sensors, watches
and schedules, networks, notes, approvals, running commands and the project's files.

Stop the old agent before making the file if the new one is to go on in its place (`--moved`).

## Taking one in

**What a person gets.** The chat as it was, with its times and files, and an agent that goes on from its last summary. It
does nothing until it's written to. It's in no project, and may do what any new chat here may. With the first message it's
told what it is now, where, and that things mentioned earlier may not be here.

**The file** is a zip (`src/agentfile/format.ts`): `manifest.json`, `log.jsonl`, `context/claude.jsonl` or
`context/codex.jsonl`, `files/…` and, for people, `transcript.md`. It has a version: a host refuses one newer than it knows,
in words. `src/agentfile/write.ts` writes one, for `src/agentfile/make.ts` and `src/agentfile/from-cocalc.ts`.

**It's read as a stranger's**, whoever made it:
- only those names, no hidden file, nothing outside its folder; each part must have the size and SHA-256 the manifest says,
  also those only for people;
- the chat must be whole: every line readable, and as many messages and events as the manifest says. If not, it's refused, also
  when you only look at it;
- of the log, only the events and fields the format lists. Messages that never ran are "not sent", questions still open are
  taken back, a turn without an end is cut off, and costs aren't counted. So nothing in it runs, waits or asks;
- at most 2 GB, 60,000 parts and 4 GB unpacked, with room on the disk checked first.

**The context** (`src/agentfile/context.ts`) is the program's own session from its last compaction on, with only the messages
and tool calls. The old place's instructions stay behind, so this host's count. It gets a new id: two agents never write to
one session. If the file has no context, the agent gets the end of the chat, quoted, with its first message.

**How it's done.** A file is made and read in a process of its own (`src/agentfile/worker.ts`), so a long chat never sits in the
host's memory.
The host says where the parts go (`src/agentfile/take.ts`: `<host folder>/incoming`), then moves the chat in whole, and its
files to `Attachments` in the home folder, where the files attached to a chat are. If a step fails, nothing is left. What the
chat still needs once it's there (its name, what its agent is told first) is written down before it's moved, so a host that
stops at any point finishes it at its next start, or clears it away. If the name it had can't be written, you're told, and can give it another.
