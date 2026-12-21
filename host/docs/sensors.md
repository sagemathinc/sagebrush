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
  - only a plain file: a pipe, a device or a folder is refused, and never opened;
  - opened without following a link and without blocking, then checked to still be the same file (device and inode) the path names, and, by what this process actually opened, inside the agents' folder and not the host's own, so a link swapped in for the file or for a folder along its path is refused, not read;
  - only whole lines are read; a line still being written waits;
  - past 12 wakes an hour, new lines wait for the next wake, each cut to 300 characters.
- **Regexes:** an agent's regex is matched in linear time (`safe-regex.ts`), never by JavaScript's backtracking RegExp. One with a line break, a control or an invisible character is refused, and a wake quotes the regex it names.
- **A watch's life:** 7 days by default, at most 30 (`until_hours`); a reminder's is counted from when it's due. Reaching its end wakes it once with "expired".
- **A failed read** is said on that watch only ("last checked … failed"); other watches of the same repo go on.
- **Limits:** 200 live watches in a conversation; ended watches are kept a week for the person's view, at most 500.
- **Not built:** a watch on a command (an agent runs commands with its own tools) or on another agent's turn.

## Wakes

- **What a wake is:** a message from the host in the conversation (`chats.ts` `wake`, author `host`).
  - It's given to the agent as the host's, never as the person's words, and starts a turn of its own.
  - It's held first, on disk, and taken out only once it's in the conversation, so a host that stops or restarts sends it later.
  - If a turn is running or messages wait, it stays held, and is sent within a few seconds of the conversation being free.
  - If the host can't take it now (it's restarting for an upgrade), it's tried again after 10 s, then 20 s and so on, at most every 10 minutes; the overview says "delivery failed; trying again".
  - If it's in the conversation but its turn can't start, the person is told so in a notice, and it's never written again.
  - It's never dropped. Past 300 held for one conversation, the oldest are counted and said as a number.
- **Batching:** a conversation's wakes within a few seconds are one message. Its id comes from the wakes in it, so sending it again is the same message.
- **Untrusted text:** anything a wake quotes (titles, comments, file lines, check names) is untrusted. It's quoted on one line, with control, separator and invisible characters (bidi controls, zero-width characters, tags) removed, and the message says it's data, not instructions. Links are GitHub's own only.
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

## Sensors (`src/sensors/sensors.ts`, `schedule.ts`)

A sensor is the agent on a schedule. Things that execute are written only through attributed verbs.

- **The agent proposes** with `sensor_propose`, for the calling conversation.
- **The person approves** the exact proposal they were shown, by its sha256 (`sensor.pending` gives the whole spec and its sha; `sensor.approve {id, sha}` refuses any other).
- **Only the host's approved copy ever runs:**
  - it's kept in `<host>/sensors/approved/<id>.json`, under the host's own folder, which agents' file tools can't reach;
  - it's checked against the approved sha before every run;
  - a copy that changed doesn't run: the sensor is paused, the agent is told, and the person approves it again;
  - a changed version is a new proposal, and the approved one keeps running until the person approves the change.

| kind | what runs |
|---|---|
| `script {title, purpose, language: sh \| python \| node, script, schedule, timeout_seconds?}` | the program, in the agents' folder (see the run details below) |
| `prompt {title, prompt, schedule}` | the prompt, sent as the host's message on its schedule (a paid turn each time, so at most every 5 minutes) |

- **A script's run:**
  - a fresh environment of five variables: `HOME`, `PATH`, `LANG`, `SB_SENSOR_STATE` (a JSON file it may keep state in) and `SB_SENSOR_ID`; never the host's own secrets;
  - its own process group, killed whole at its timeout (default 60 s, at most 300);
  - its output capped;
  - it wakes its agent by printing `{"wake": true, "summary": "...", "data": {...}}` (the last such line wins). The summary and data are quoted to the agent as untrusted data.
- **Schedules:** `{kind: "interval", minutes}`, `{kind: "daily", times, timezone}`, `{kind: "monthly", dates, times, timezone}`, optionally with days and a window.
- **Missed runs:** a run missed while the host was down, or while wakes were paused, runs once when it's back.
- **Never silent:** 3 failed runs in a row wake once with the error; 10 pause it and wake again.
- **The person** resumes it (`sensor.resume`), runs it now (`sensor.run`), turns a proposal down (`sensor.reject`) or ends it (`sensor.end`).
- **Limits:** at most 4 scripts run at once, and the rest wait their turn. Each sensor keeps its last 50 runs (`sensor_log`).
- **The overview:** sensors (scripts) and schedules (prompts) join `sensor.list` beside the watches, and their wakes go through the same delivery, pause and budget.
- **Not built yet:** fresh runs, where a wake starts a short fresh session of the agent instead of waking the conversation's.

## Kept

- **Files:**
  - `<host>/watches/watches.json`: the watches, the pause, held wakes;
  - `<host>/watches/budget.json`: the wake budget;
  - `<host>/sensors/sensors.json`: the sensors and their runs;
  - `<host>/sensors/approved/<id>.json`: each sensor's approved copy (0600).

  Both are versioned state files; one that isn't one is refused at start and left as it is.
- **Adding, ending and the pause** are written before they apply.
- **What a watch has seen** (a PR's head, the comments and labels known, a file's offset) is saved shortly after. A failure to save it is logged, and a restart may then see that change again.
