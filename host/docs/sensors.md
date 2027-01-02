# Watches, sensors and what can wake an agent (P7)

An agent on a host can be woken by the host, not only by the person: a watch fires, a sensor's script prints a wake line, a schedule comes due. This page says what each is, what the person controls, and what the host promises.

## Watches (`src/watches/watches.ts`)

A watch is data, never a command. An agent sets one with the `watch` tool. It belongs to the calling conversation, taken from the tool endpoint's token, never from the call.

| kind | what it watches | polled |
|---|---|---|
| `pr {repo, number, events?, comment_regex?, label?}` | `head` moved; `checks` all finished at the head, none still running (the failing ones named); `closed` (merged or closed, then it ends); `comment` (matching); `label` added | every 60 s |
| `repo {repo, events, label?, title_regex?, base?, branch?}` | a new `issue`; a new `pr` (into base); a new `release` (never a draft); a `push` to a branch (default: the repo's default) | every 3 min |
| `time {at? \| in_minutes? \| every_minutes?, note}` | a reminder, once or repeating every whole number of minutes (on its grid: a host that was down fires once, not once per missed slot) | every 5 s |
| `file {path, regex?}` | new whole lines appended to a file in the agents' folder (its address, `~/app.log`, its absolute path, or a name in the folder; one outside it is refused; one that isn't there yet is said so, and read from its start when it comes; at most 12 wakes an hour; more lines wait, and go as soon as a wake is free) | every 5 s |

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
  - lines that go into a turn its agent is running aren't limited; past 12 turns started in an hour, new lines wait for such a turn or the next free wake, each cut to 300 characters. The agent is told so once, and the person sees how many wait and at what time they come. A turn is counted as it starts, once for each file whose lines it brings. They go when the hour has room, also when the file is gone by then, and when the watch ends (with how many there were).
- **Regexes:** an agent's regex is matched in linear time (`safe-regex.ts`), never by JavaScript's backtracking RegExp. One with a line break, a control or an invisible character is refused, and a wake quotes the regex it names.
- **A watch's life:** 7 days by default, at most 30; `until_hours` counts from when it's set. Without it, a repeating reminder lives 7 days from its first time, and a single one until it's fired. Reaching its end wakes it once with "expired", and only that, even if it was due too; a file watch's lines still waiting go with it.
- **A failed read** is said on that watch only ("last checked … failed"); other watches of the same repo go on.
- **Limits:** 1,000 live watches in a conversation; ended watches are kept a week for the person's view, at most 500.
- **Not built:** a watch on a command (an agent runs commands with its own tools) or on another agent's turn.

## Wakes

- **What a wake is:** a message from the host in the conversation (`chats.ts` `wake`, author `host`).
  - It's given to the agent as the host's, never as the person's words, and starts a turn of its own, or, while its agent works, goes into the running turn (below).
  - It's held first, on disk, and taken out only once it's in the conversation (written at once), so a host that stops, restarts or is killed sends it later, and never twice: wakes on their way are marked so before they go, and after a crash go again alone, as the same message, which the conversation takes once.
  - If a turn is running that doesn't take it, or messages wait, it stays held, and is sent within a few seconds of the conversation being free.
- **Into a running turn** (`chats.ts` `wakeInto`): what an agent's own watches saw, its reminders, what its sensors say, and what became of a job of its own, and what became of another agent's turn that it wrote to ([memory.md](memory.md)), reach the agent at the next step of the turn it runs (Claude Code, Codex, open models), so it needn't end its turn to hear it.
  - A scheduled prompt waits for a turn of its own, as it's work of its own; so does a sensor's fresh run.
  - None goes while the agent waits for the person's permission, nor before it's known to have read the last one. What comes meanwhile goes together as soon as it has (`watches.ts` `readOn`).
  - The pause and the wake budget hold these as they hold every wake, and each counts as one.
  - Never twice: it's recorded as on its way before the agent is given it. When the host stops just then, its next start looks in the agent's own record ([chats.md](chats.md)): what's there was read; what surely isn't is given now. Where that can't be told, it's said (`possibly_delivered`, and a notice), and it isn't given again.
  - A turn that ends, or is stopped, before its agent is known to have read it doesn't lose it: it's marked `unread` and starts the next turn, saying "this may have reached you already".
  - `watches` gives an agent that asks what its watches saw and it hasn't been told yet, whole; that isn't told again. Reminders aren't given so, and nothing is while the person pauses wake-ups.
  - If the host can't take it now (it's restarting for an upgrade, or the conversation's log couldn't be read at start), it's tried again after 10 s, then 20 s and so on, at most every 10 minutes; the overview says "delivery failed; trying again".
  - If that a message is on its way can't be saved (a full disk), it isn't sent: it stays held and is tried again every 10 s, and the watch and the overview say "couldn't save the delivery record, trying again".
  - If it's in the conversation but its turn can't start, the person is told so in a notice, and it's never written again.
  - It's never dropped. Past 2,000 held for one conversation, the oldest are counted and said as a number.
- **Batching:** a conversation's wakes within a few seconds are one message, of at most 56,000 characters: more go in the next message, never cut off. Its id comes from the wakes in it, so sending it again is the same message.
- **Untrusted text:** anything a wake quotes (titles, comments, file lines, check names) is untrusted. It's quoted on one line, with control, separator and invisible characters (bidi controls, zero-width characters, tags) removed, and the message says it's data, not instructions. Links are GitHub's own only.
- **A conversation that's gone** (its folder removed): its watches end.

## What the person controls

- **The pause** (`sensor.pause`): every wake on the host is held and listed, and nothing is checked; on resume, the held wakes go out and what's due is checked once.
- **The wake budget** (`watches/budget.ts`, `sensor.budget`):
  - by itself the host sets no number. Past 2,000 turns in 24 hours that the person didn't begin (`chats/turn-rate.ts`; 20,000 on the whole host), an agent's wakes and messages come together, one turn every 10 minutes. None is held for longer, and the page says when the next one is;
  - the person may set a number of wakes a day; what's past it waits, and +1,000 for 24 hours can be allowed;
  - once half of it is used, a conversation that had 3× its share waits;
  - each chat with an open model that's paid for by use (a paid one at OpenRouter, or one at another company's address with a key) also has a limit of 100 wakes in a rolling 24 hours. In Activity, the host's ⋯ menu, **Paid OpenRouter wakes per chat** sets it for each such chat on that host (`paidDaily`, 100 to 100,000). Raising the host's budget leaves it unchanged;
  - reminders for such a chat are at least five minutes apart: nearby ones wait and go together. Free models and servers on this computer or its own network keep their usual schedules;
  - while a chat's provider refuses whatever its agent is asked, wakes are held, which the chat says once; they go after its
    context is cleared, or a message gets through;
  - past a limit, wakes are held, with the reason shown, and sent once there's room;
  - the person (a line in the chat) and the agent (with its next turn) are told of a limit reached, once a day for each, and which watch or sensor most of that chat's wakes came from;
  - every wake is counted, however big the budget (a conversation's wakes within a minute are kept as one count, for 24 hours after the last of them, so no 24 hours ever have more than the budget);
  - never dropped.
- **Ending:** the person can end any watch (`sensor.end`). An agent can end only its own conversation's (`unwatch`).
- **Why a wake waits** (`watches/held.ts`): each conversation's held wakes say how many, since when, and the reason as data: the turn that runs, the host's restart, a reminder's time, the pause, a limit (which, used, of how many), or a delivery that failed (since when, and what went wrong).
- **One overview** (`sensor.list`): everything that can wake the person's agents, from every source (watches, and sensors and schedules as they register), with its conversation, what it watches, its state, its last wake and when it was last checked. With it, `wakes`: how many wakes each conversation had in each quarter of an hour of the last 24 hours, and what each came from as it was then: a command that ended or went quiet, a message or new lines, a version of a script or of a scheduled prompt. Those that had several causes are counted once, with all of them, first the one that set it off (`WakeBudget.times`).
- **The backstop:** 10,000 watches and sensors on a host together, against a runaway agent. It's not a quota.

## Sensors (`src/sensors/sensors.ts`, `schedule.ts`)

A sensor is the agent on a schedule. Things that execute are written only through attributed verbs.

- **The agent proposes** with `sensor_propose`, for the calling conversation. The tool is tagged `uses: ["run"]`: an open model is offered it only where the person allows that model to run things. The person's approval of a sensor doesn't stand in for that allowance.
- **The agent tests** a script with `sensor_test {language, script, timeout_seconds?}` before it proposes it: run once at once, just as the schedule would run it, in one of the same slots, with a state file kept for its conversation's tests. It hears what the script printed and whether it would have woken it; nothing is recorded and nobody is woken. It's the agent's own command, so it isn't approved, it ends with its turn, and it's refused to an agent on any mode but the default. Tagged `uses: ["run"]`, as proposing is.
- **The person approves** the exact proposal they were shown, by its sha256 (`sensor.pending` gives the whole spec and its sha; `sensor.approve {id, sha}` refuses any other). One with `fresh` instructions is approved with `fresh: true` too, which a page sends when it has shown them; without it, it's refused, and the person is told to reload the page.
  - A title or purpose with a control or invisible character (bidi controls, zero-width characters) is refused.
  - A script or prompt with them is proposed, but they're counted and marked by line and column in `sensor.pending`, and the agent is told so.
- **Only the host's approved copy ever runs:**
  - it's kept in `<host>/sensors/approved/<id>.<sha>.json`, under the host's own folder, with a MAC from the host's keys;
  - it's checked against the approved sha and the MAC before every run;
  - a copy that changed doesn't run: the sensor is paused, the agent is told, and the person approves it again;
  - a changed version is a new proposal, and the approved one keeps running until the person approves the change.

| kind | what runs |
|---|---|
| `script {title, purpose, language: sh \| python \| node, script, schedule, timeout_seconds?}` | the program, by the system's interpreter, in a folder of its own (see the run details below) |
| `prompt {title, prompt, schedule}` | the prompt, sent as the host's message on its schedule (a paid turn each time, so at most every 5 minutes) |

- **Fresh runs (`src/agents/fresh.ts`):** either kind may have `fresh {instructions}` (4,000 characters at most, shown to the person whole and approved with the rest). Its wakes then start a new session of the conversation's agent instead of waking the conversation's own: the same program, model, folder, mode and tools, with only the instructions and what woke it.
  - The run is a turn of its own in the conversation's log, and its session ends with it. The conversation's own session is neither read nor changed: its agent knows nothing of the run, and a clone's summary leaves it out.
  - It's a wake like any other: held, paused, counted against the budget and sent once by the same rules. One conversation's wakes for the same sensor go together; it never runs beside another turn of its conversation, and what the person sends meanwhile waits for its end.
  - `notify_agent {text, later?}`, for a fresh run only, tells the conversation's agent something: a wake of its own once the run ends, or, with `later: true`, a note with its next turn (`chat.note` in the log until then). It's quoted as another session's words. `ask_person` works as ever, and the answer goes to the conversation's agent.
  - The sensor's own trouble (3 failed runs, 10, two days of them) still wakes the conversation's agent.
- **What a script can do:** a script runs as this host's user, with that user's access to files; the environment carries no secrets. The approved-copy check keeps agents' file tools from changing what runs, and isolation profiles (later) are what confine a script.
- **A script's run:**
  - the interpreter is `sh`, `python3` or `node` from the system's folders (`/usr/local/bin:/usr/bin:/bin`), never one found earlier on a PATH or in the agents' folder; with no `node` there, a node script fails and says so (no other runtime stands in: bun would load `.env` and `bunfig.toml` files);
  - Python runs isolated (`-I`: no user site, no `PYTHON*` variables, not the script's folder on its path); a node script is a `.cjs` file, so no `package.json` decides how it loads;
  - it runs in a fresh folder of its own under the system's temp folder (0700, removed after the run; any left by a stopped host are removed at start), which is its cwd and its `HOME`, outside both the host's and the agents' folders: no startup file, user site, `.env`, `package.json` or `node_modules` an agent wrote is found from there, and a relative path from it doesn't reach the host's files. The trade-off: a script doesn't see the user's own home settings (a CLI's sign-in in `~/.config`, say); it reaches the agents' folder through `SB_WORK`, and keeps state in `SB_SENSOR_STATE`;
  - a node script loads node's own modules (`node:fs`, `fs`, ...) and files by their path only: a module by name is never looked for in the folders above (a preload the host writes pins it, for `require` and `import`, with `module.registerHooks`: a node older than 22.15 doesn't have it, so node scripts aren't run there, and the run says why);
  - a fresh environment of six variables: `HOME`, `PATH` (the system's), `LANG`, `SB_SENSOR_STATE` (a JSON file it may keep state in), `SB_SENSOR_ID` and `SB_WORK` (the agents' folder); never the host's own secrets;
  - its own process group, killed whole at its timeout (default 60 s, at most 300) and when the host stops, a restart for an upgrade or a rollback included (a run the host's stop ends isn't recorded, and never counts as a failure; a stopped host writes nothing more);
  - the run ends when the script exits (what it printed is read for half a second more) or at its timeout, whichever comes first. A process the script starts in a session of its own (`setsid`) leaves the group and can outlive the timeout; it no longer holds a run slot or the run. A cgroup or systemd scope that ends it too comes with isolation profiles;
  - its output read as UTF-8 (a character split between writes stays whole), and capped by keeping its end: the last wake line and the last stderr line are what's read; its stderr's last line is quoted wherever it's shown;
  - a run that can't be set up (its folder or files can't be written) is a failed run like any other;
  - its wake carries the title of the version that ran, even if a new one was approved meanwhile;
  - it wakes its agent by printing `{"wake": true, "summary": "...", "data": {...}}` (the last such line wins). The summary and data are quoted to the agent as untrusted data.
- **A prompt** is sent whole (8,000 characters at most, each line kept). Its wake is held on disk before its run stops being owed, so a host killed at any point still sends it, once.
- **Schedules:** `{kind: "interval", minutes}`, `{kind: "daily", times, timezone}`, `{kind: "monthly", dates, times, timezone}`, optionally with days and a window. The next run is the day's earliest slot after now; a time clocks skip when they spring forward runs as the gap ends, and a time they repeat runs the first time. A prompt never runs less than 5 minutes after its last slot, and a script 1 minute, even where a day's end or a clock change puts two slots closer.
- **Missed runs:** a run missed while the host was down, or while wakes were paused, runs once when it's back.
- **Owed runs:** a run whose time came is marked owed, with its next time, on disk before it waits for a slot (if that can't be written, it waits for the next tick: a run never happens twice). Nothing starts while the person pauses; owed runs start on resume, and after a restart. A run owed under a version since replaced is dropped: the new version runs on its own schedule.
- **Never silent:** 3 failed runs in a row wake once with the error. After 10 it's tried once an hour, which is said, and goes on by its schedule as soon as a run works; after two days of that its agent is asked once whether it's still needed. Each run is of the approved copy, byte for byte, or it doesn't run.
- **The agent** pauses one of its own conversation's with `sensor_pause {id}`. Only the person resumes it.
- **The person** pauses one of them (`sensor.suspend`: its schedule stops, and a run owed is let go, one waiting for a slot too; one under way ends as it would, and one they asked for still runs) and resumes it (`sensor.resume`; approving a new version of a paused one starts it too), its next run as far from its last as any other, reads its last runs (`sensor.runs`) and what they approved (`sensor.approved`: from the copy that runs, checked as before a run, so one that changed is never shown as theirs), runs it now (`sensor.run`: `started`, or `queued` when it waits for the sensor's run under way, a free slot or the end of a pause; it then runs the version approved by then, never two runs of one sensor at once), turns a proposal down (`sensor.reject`) or ends it (`sensor.end`).
- **Limits:** at most 4 scripts run at once, and the rest wait their turn. Each sensor keeps its last 50 runs (`sensor_log`). A conversation may have 50 proposals waiting, and propose at most 100 a day (turned-down ones count; kept with the sensors, so a restart doesn't reset it). Ended sensors are kept a week from when they ended, at most 200, still named.
- **The overview:** sensors (scripts) and schedules (prompts) join `sensor.list` beside the watches, and their wakes go through the same delivery, pause and budget.
- **Not built yet:** a watch whose wakes start fresh runs.

## Jobs (`src/jobs/jobs.ts`)

A job is a command an agent starts that goes on after its turn: a long build, a test run, a server. The host runs it, not the agent's program, so it goes on over the turn's end, the person's Stop, and a change of model, thinking level or sign-in.

- **Who may start one:** an agent that runs commands without asking (the default mode; an open model with "Run commands" on), in its own folder. Not a fresh run's.
- **Limits:** four at once in a conversation; 16 where the host keeps memory for itself that no program can take (`src/share.ts`), past four only while fewer than 32 run on the computer. 64 run on the computer altogether: past that every job waits, and as one ends, the conversation with the fewest that run is next. There is no limit on how long one runs.
- **The queue** (`src/jobs/queue.ts`): what comes past that waits, and starts by itself, in its order, as one that runs ends. Its agent hears "Queued" once it's on disk.
  - It outlives a restart. "starting" is on disk before the command begins, and a start that finds it doesn't begin it again: the agent hears that it isn't known whether it ran.
  - As its turn comes, its agent's rights of then count: it must still run commands, in the same real folder, and have all it had as it queued the job. Else it doesn't start, and the agent is told. The environment is taken then, too.
  - The record is signed by the host, 0600, and holds no value of the environment. A command with what looks like a key in it isn't queued. A record that was changed doesn't start, and the agent is told.
  - Where a dropped one can't be noted (a full disk), its record is removed at once. If neither can be done, the person's Stop says so.
  - A chat that couldn't be opened at a start keeps what waits for it: nothing in it starts or is told until it can be.
  - While wake-ups are paused, or an update waits, nothing in it starts. The person's Stop and "Stop everything" drop what waits; the agent hears so with its next turn. `job.end` for a conversation drops it too, and `job_end` one of them.
  - What waits for a chat that is held waits on, and its 24 hours go on.
  - A Stop that names a turn long over drops nothing. One for a turn that was cut off, while another runs, drops only what was queued before that one began.
  - A job that is dropped is told with a file that has its whole command (`<host>/jobs/dropped/`, a week, the newest 20 of a conversation).
  - 100 wait for one agent at most, each for 24 hours at most: after that it doesn't start, and the agent is told.
  - How long it had waited is said with its end, and `jobs` shows what waits.
- **Its end** reaches its agent once, as a wake does (held, paused and counted as wakes are; into the turn it runs, if one does): how it ended, and its last 15 lines, quoted as untrusted text. An end the agent asked for itself isn't told, nor one it has seen before it was told (`jobs` showed it as ended).
- **Quiet:** one that has printed nothing for three hours is said to its agent once, and shown so to the person. It goes on.
- **Its output** goes to `<host>/jobs/<id>.log`: the first 256 KB and the last 1 to 2 MB, with a line between them that says how much is left out. The files of a conversation's last 20 ended jobs are kept, for a week.
- **Ending one** (`job_end`; for the person `job.end`, of one or of all in a conversation) asks its whole process group to end, and after 5 s makes it. Only a group this host started, while its leader is known to be the same process.
- **With its conversation:** removed, all its jobs end, what waits is dropped, and nothing of them is kept. A clone, or a copy of the chat, has none of them.
- **A restart** ends every job. None that ran is run again by itself: the next start tells its agent that a restart ended it, with its last lines. After a host that was killed, the next start ends what's left of them first (`agents/left.ts`).
- **The person sees** them where the wake-ups are (`job.list`, `job.changed`): the command, since when, its last line, and End. `job.list` answers `{jobs, waiting}`: `waiting` is what waits in the queue, in its order (`[{id, conversation, title, command, at}]`, `at` when it was queued in ms; `[]` for none; an older host leaves the field out). `job.end {id}` ends one of either. `job.changed` comes also as one is queued, starts or is dropped. After Stop, the page says how many go on, with "End them too".

**Claude Code's own background work** isn't a job. When it finishes, Claude Code replies by itself: the host opens a turn for that reply (`chats.ts` `wentOn`), shown as "Went on after its turn had ended", which the person can stop and write into like any other. Nothing is sent to the agent for it, and it isn't counted as a wake. If the person writes just before such a reply begins, it goes into their turn, and the answer to them can come after that turn's end: that has a turn of its own then, too.

## Kept

- **Files:**
  - `<host>/watches/watches.json`: the watches, the pause, held wakes;
  - `<host>/watches/budget.json`: the wake budget;
  - `<host>/jobs/jobs.json` and `<host>/jobs/<id>.log`: the jobs, and what they printed;
  - `<host>/jobs/queued/<id>-<conversation>.json`: those that wait for their turn;
  - `<host>/jobs/dropped/<id>-<conversation>.txt`: the commands of those that didn't start;
  - `<host>/sensors/sensors.json`: the sensors and their runs;
  - `<host>/sensors/approved/<id>.<sha>.json`: each sensor's approved copy (0600). A new approval writes its copy first and then the state that names it, so a crash between leaves the approved one running; copies no sensor names, and run files a stopped host left, are removed at start.

  The state files are versioned; one that isn't one is refused at start and left as it is.
- **Adding, ending and the pause** are written before they apply. A sensor's next run is written before a run starts, so a host stopped mid-run doesn't run it again.
- **What a watch has seen** (a PR's head, the comments and labels known, a file's offset) is saved shortly after. A failure to save it is logged, and a restart may then see that change again. Where a file ends as its watch is set is saved with the watch itself, and how far a file was read is saved before the message with its lines goes.
