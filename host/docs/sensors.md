# Watches, sensors and what can wake an agent (P7)

An agent on a host can be woken by the host, not only by the person: a watch fires, a sensor's script prints a wake line, a schedule comes due. This page says what each is, what the person controls, and what the host promises.

## Watches (`src/watches/watches.ts`)

A watch is data, never a command. An agent sets one with the `watch` tool. It belongs to the calling conversation, taken from the tool endpoint's token, never from the call.

| kind | what it watches | polled |
|---|---|---|
| `pr {repo, number, events?, comment_regex?, label?}` | `head` moved; `checks` all finished at the head (the failing ones named); `closed` (merged or closed, then it ends); `comment` (matching); `label` added | every 60 s |
| `repo {repo, events, label?, title_regex?, base?, branch?}` | a new `issue`; a new `pr` (into base); a new `release` (never a draft); a `push` to a branch (default: the repo's default) | every 3 min |
| `time {at? \| in_minutes? \| every_minutes?, note}` | a reminder, once or repeating (on its grid: a host that was down fires once, not once per missed slot) | every 5 s |
| `file {path, regex?}` | new whole lines appended to a file in the agents' folder (at most 12 wakes an hour; more lines go with the next) | every 5 s |

- **GitHub goes through the shared checks module** (`checks/checks.ts`, `ghJson`). The host's own gh runs with a fixed argv the host built, behind the same sign-in check, time limit, output cap and concurrency as memory's checks. A read is kept until just before the next poll, so however many watches name one PR or repo, gh is asked once per poll.
- **The first look is the baseline:** only what happens after a watch is set wakes anyone. A PR already closed says so at once, and the watch ends.
- **Files:**
  - only under the agents' folder, never the host's own folder;
  - opened without following a link, then checked to still be the same file the path names, inside the folder, so a link swapped in is refused, not read;
  - only whole lines are read; a line still being written waits.
- **Regexes:** an agent's regex is matched in linear time (`safe-regex.ts`), never by JavaScript's backtracking RegExp.
- **A watch's life:** 7 days by default, at most 30 (`until_hours`). Reaching its end wakes it once with "expired".
- **Not built:** a watch on a command (an agent runs commands with its own tools) or on another agent's turn.

## Wakes

- **What a wake is:** a message from the host in the conversation (`chats.ts` `wake`, author `host`).
  - It's given to the agent as the host's, never as the person's words.
  - If a turn is running, it waits for the next one.
  - It's never dropped.
- **Batching:** a conversation's wakes within a few seconds are one message. Its id comes from the wakes in it, so sending it again is the same message.
- **Untrusted text:** anything a wake quotes (titles, comments, file lines, check names) is untrusted. It's quoted on one line, with control and separator characters removed, and the message says it's data, not instructions. Links are GitHub's own only.
- **A conversation that's gone:** its watches end.

## What the person controls

- **The pause** (`sensor.pause`): every wake on the host is held and listed, and nothing is checked; on resume, the held wakes go out and what's due is checked once.
- **The wake budget** (`watches/budget.ts`, `sensor.budget`):
  - 50 wakes a day plus 25 for each conversation with something live, or the person's own number, or +50 for 24 hours;
  - a conversation may use 3× its share while the host's budget has room;
  - past either limit, wakes are held, with the reason shown, and sent once there's room;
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
