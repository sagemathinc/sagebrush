# An agent as a file

`name.sbagent` holds a chat and what its agent still had in its context, so that the agent can go on somewhere else.

    sagebrush-host agent import FILE                    what's in it; nothing is changed
    sagebrush-host agent import FILE --mine --copy      take it in as a second one, with a name of its own
    sagebrush-host agent import FILE --mine --moved     the old one is stopped: this one goes on, under its name

`--name NAME` gives it another name. An agent that was taken in here already isn't taken in again unless you add `--again`. For now a host takes in only a file the person made for themselves (`--mine`): in
another person's file, their words would count as this person's.

## From CoCalc

In the CoCalc project where the chat is:

    sagebrush-host agent from-cocalc CHAT                  the chat's threads, with their ids
    sagebrush-host agent from-cocalc CHAT --thread ID      that one, as TITLE.sbagent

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
in words. `src/agentfile/write.ts` makes one, for `src/agentfile/from-cocalc.ts`.

**It's read as a stranger's**, whoever made it:
- only those names, no hidden file, nothing outside its folder; each part must have the size and SHA-256 the manifest says;
- of the log, only the events and fields the format lists. Messages that never ran are "not sent", questions still open are
  taken back, a turn without an end is cut off, and costs aren't counted. So nothing in it runs, waits or asks;
- at most 2 GB, 60,000 parts and 4 GB unpacked, with room on the disk checked first.

**The context** (`src/agentfile/context.ts`) is the program's own session from its last compaction on, with only the messages
and tool calls. The old place's instructions stay behind, so this host's count. It gets a new id: two agents never write to
one session. If the file has no context, the agent gets the end of the chat, quoted, with its first message.

**How it's done.** The command reads and checks the file in its own process, so a long chat never sits in the host's memory.
The host says where the parts go (`src/agentfile/take.ts`: `<host folder>/incoming`), then moves the chat in whole, and its
files to `Attachments` in the home folder, where the files attached to a chat are. If a step fails, nothing is left.
