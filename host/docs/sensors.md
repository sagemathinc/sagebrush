# Watches, sensors and what can wake an agent (P7)

An agent on a host can be woken by the host, not only by the person: a watch fires, a sensor's script prints a wake line, a schedule comes due. This page says what each is, what the person controls, and what the host promises.

## Watches (`src/watches/watches.ts`)

A watch is data, never a command. An agent sets one with the `watch` tool. It belongs to the calling conversation, taken from the tool endpoint's token, never from the call.

| kind | what it watches | polled |
|---|---|---|
| `pr {repo, number, events?, comment_regex?, label?}` | `head` moved; `checks` all finished at the head, none still running (the failing ones named); `closed` (merged or closed, then it ends); `comment` (matching); `label` added | every 60 s |
| `repo {repo, events, label?, title_regex?, base?, branch?}` | a new `issue`; a new `pr` (into base); a new `release` (never a draft); a `push` to a branch (default: the repo's default) | every 3 min |
| `time {at? \| in_minutes? \| every_minutes?, note}` | a reminder, once or repeating every whole number of minutes (on its grid: a host that was down fires once, not once per missed slot) | every 5 s |
| `file {path, regex?}` | new whole lines appended to a file in the agents' folder (`app.log` and `/app.log` are the same file, at its top; at most 12 wakes an hour; more lines wait, and go as soon as a wake is free) | every 5 s |

- **GitHub goes through the shared checks module** (`checks/checks.ts`, `ghJson`). The host's own gh runs with a fixed argv the host built, behind the same sign-in check, time limit, output cap and concurrency as memory's checks. A read is kept until just before the next poll, so however many watches name one PR or repo, gh is asked once per poll.
- **The first look is the baseline:** only what happens after a watch is set wakes anyone. It's read fresh (never an older read another watch made), and checks already finished at the head are part of it. A PR that isn't open says so at once, and the watch ends, whatever events it asked for.
- **Lists:** a repo's issues, PRs and releases are read 100 at a time; a page with nothing already seen says that more may have been missed. Past five at once, labels and releases are counted ("and 3 more"), as issues and PRs are past eight.
- **Stopped or paused while reading:** what was read is dropped; nothing is said or written. A watch added while paused reads nothing until the person resumes.
- **Files:**
  - only under the agents' folder, never the host's own folder;
  - only a plain file: a pipe, a device or a folder is refused, and never opened;
  - opened without following a link and without blocking, then checked to still be the same file (device and inode) the path names, and, by what this process actually opened (`/proc/self/fd`; without /proc, the path resolved again, with the same device and inode), inside the agents' folder and not the host's own, so a link swapped in for the file or for a folder along its path is refused, not read;
  - only whole lines are read; a line still being written waits (a single line longer than one 64 KB read is taken as it is, so a file without newlines can't stall the watch);
  - another file at the path (rotated: a different device or inode), or the file cut shorter, is read from its start;
  - a regex is matched against the whole line; only what's quoted is cut;
  - past 12 wakes an hour, new lines wait for the next wake, each cut to 300 characters.
- **Regexes:** an agent's regex is matched in linear time (`safe-regex.ts`), never by JavaScript's backtracking RegExp. One with a line break, a control or an invisible character is refused, and a wake quotes the regex it names.
- **A watch's life:** 7 days by default, at most 30; `until_hours` counts from when it's set. Without it, a repeating reminder lives 7 days from its first time, and a single one until it's fired. Reaching its end wakes it once with "expired", and only that, even if it was due too; a file watch's lines still waiting go with it.
- **A failed read** is said on that watch only ("last checked … failed"); other watches of the same repo go on.
- **Limits:** 200 live watches in a conversation; ended watches are kept a week for the person's view, at most 500.
- **Not built:** a watch on a command (an agent runs commands with its own tools) or on another agent's turn.

## Wakes

- **What a wake is:** a message from the host in the conversation (`chats.ts` `wake`, author `host`).
  - It's given to the agent as the host's, never as the person's words, and starts a turn of its own.
  - It's held first, on disk, and taken out only once it's in the conversation (written at once), so a host that stops, restarts or is killed sends it later, and never twice: wakes on their way are marked so before they go, and after a crash go again alone, as the same message, which the conversation takes once.
  - If a turn is running or messages wait, it stays held, and is sent within a few seconds of the conversation being free.
  - If the host can't take it now (it's restarting for an upgrade, or the conversation's log couldn't be read at start), it's tried again after 10 s, then 20 s and so on, at most every 10 minutes; the overview says "delivery failed; trying again".
  - If it's in the conversation but its turn can't start, the person is told so in a notice, and it's never written again.
  - It's never dropped. Past 300 held for one conversation, the oldest are counted and said as a number.
- **Batching:** a conversation's wakes within a few seconds are one message, of at most 56,000 characters: more go in the next message, never cut off. Its id comes from the wakes in it, so sending it again is the same message.
- **Untrusted text:** anything a wake quotes (titles, comments, file lines, check names) is untrusted. It's quoted on one line, with control, separator and invisible characters (bidi controls, zero-width characters, tags) removed, and the message says it's data, not instructions. Links are GitHub's own only.
- **A conversation that's gone** (its folder removed): its watches end.

## What the person controls

- **The pause** (`sensor.pause`): every wake on the host is held and listed, and nothing is checked; on resume, the held wakes go out and what's due is checked once.
- **The wake budget** (`watches/budget.ts`, `sensor.budget`):
  - 50 wakes a day plus 25 for each conversation with something live, or the person's own number, or +50 for 24 hours;
  - a conversation may use 3× its share while the host's budget has room;
  - past either limit, wakes are held, with the reason shown, and sent once there's room;
  - every wake is counted, however big the budget (a conversation's wakes within a minute are kept as one count);
  - never dropped.
- **Ending:** the person can end any watch (`sensor.end`). An agent can end only its own conversation's (`unwatch`).
- **One overview** (`sensor.list`): everything that can wake the person's agents, from every source (watches, and sensors and schedules as they register), with its conversation, what it watches, its state, its last wake and when it was last checked.
- **The backstop:** 2,000 watches and sensors on a host together, against a runaway agent. It's not a quota.

## Kept

- **Files:**
  - `<host>/watches/watches.json`: the watches, the pause, held wakes;
  - `<host>/watches/budget.json`: the wake budget.

  Both are versioned state files; one that isn't one is refused at start and left as it is.
- **Adding, ending and the pause** are written before they apply.
- **What a watch has seen** (a PR's head, the comments and labels known, a file's offset) is saved shortly after. A failure to save it is logged, and a restart may then see that change again.
