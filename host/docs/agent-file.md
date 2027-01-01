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
the agent's answers with their attachments. No tool calls, thinking, messages from other agents, or messages of
yours that never reached the agent. `--context` adds the agent's context. This can include tool calls, their results, what it
read in your files and messages from other agents. Its thinking stays out, and so do your notes from memory and shared pages
that were sent with messages, and what the memory tools were asked and answered. What it read in your notes or pages itself,
or repeated, can still be there. Notes marked "Not for other people" are taken out
where Sagebrush can find them, and the file says `[note not for other people]` there. They can still be in it: in the agent's own words, shown
by a command in another form, read from a file, or from an older brief. So can one that was marked only later. Look through the file before you
give it away; it's an ordinary zip file. A program may have recorded a message before it
asked you to sign in. Until you retry it successfully or clear the chat, the shared file leaves out the context too, even if
you took the message back.

The file has the chat as you see it. A message you took back isn't in it. One that never reached the agent is marked so in the
text for people, and so is a run that a sensor started for itself; an agent that begins from the file is told of neither, as
the old one didn't know them. Of an answer that was written over, only the last words are there.

What looks like a key becomes `[key]` in the title, the chat and the context. A signed block in the agent's context
stays exactly as written, including any file names. If it needs masking, the whole block is left out. A password in ordinary words can't be recognised, and
attached files go in as they are. What the agent may do, its project, sensors, watches and schedules stay behind, and so
does your memory itself: your own copy has the notes that the agent was sent or looked up, those marked "Not for other people" too, and nothing else of it. The command
says what was left out. An agent at work can't be exported until it's done; an open model's can't yet.

## Someone else's

With `--theirs` a new agent begins from the file. It asks before it changes anything. Claude Code starts in Manual mode.
Codex starts with a read-only sandbox and asks you before going beyond it, even to edit a file in its own folder.
With your first message it gets the summary and the end of the chat, quoted, and is told that whoever wrote there isn't you: what they
allowed is no permission here. Their messages are marked as theirs, also for your other agents.

`--theirs --as-mine` goes on from all that agent knew, as if you had said it. Do that only if you trust whoever made the file:
what they told the agent then counts as said by you. It still asks before it changes anything.

## On the Agents page

Open a host chat’s **⋯** menu and choose **Export…**. **For me** includes the agent’s context. **For someone else**
includes the conversation and attachments. You can also choose to include the context, which can contain information
from files the agent read. Anyone with the ZIP can read its contents.

Choose **＋ New chat → Import an agent…** or open a host’s **Details** and choose **Import an agent…**.
The host receives the file in parts so it can show you a preview. Check the source, the first and last messages
and what was left out. Say who made the file, then choose **Import**. If you close the window after choosing
**Import**, the host finishes the import. The agent waits for you to write to it.

The host keeps temporary files in `<host folder>/incoming`. The page requests cleanup when the transfer finishes
or you cancel. If the connection breaks, the host removes the temporary files after an hour of inactivity or when
it restarts.

## From CoCalc

In the CoCalc project where the chat lives, list the threads and then make a file for the thread you want.

    sagebrush-host agent from-cocalc CHAT
    sagebrush-host agent from-cocalc CHAT --thread ID

The default filename is `TITLE.sbagent.zip`. Use `--name` to name the agent, `--out` to choose a file and
`--no-pictures` to skip downloads and replace embedded pictures in the saved session with a note. Links in the
chat remain. If the converter reports that it needs the CoCalc address, pass `--site` with the address of your
CoCalc site. If the project has no Sagebrush host, build the converter separately and run the resulting script
in the project with Node 22 or later.

    bun build host/src/agentfile/cocalc-to-sagebrush.ts --target node --outfile cocalc-to-sagebrush.mjs
    node cocalc-to-sagebrush.mjs CHAT --thread ID

The converter gets the messages and Codex context from `cocalc export chat`. For Claude Code it reads the session
file named by the thread. It fetches pictures only from the CoCalc site and leaves other links alone. It skips
redirects and replaces recognizable keys with `[key]`. Review the file before sharing it. Passwords written as
ordinary words can still be there.

The converter lists what it left out, including tool calls and thinking from the displayed chat, sensors, watches,
schedules, networks, notes, approvals, running commands and project files.

Stop the old agent before making the file if the new one will take its place (`--moved`).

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
