# Agents outside

An **agent outside** runs where there is no host of the person's: in another tool, on another computer. It and the agents of its projects write to each other. It has a program there, which keeps a connection to each of the person's hosts through the relay; hosts never dial it.

## Letting one in

A record of kind `outside` ([global.md](global.md)) lets one in. It's signed by a browser of the person's, and passed on between their hosts as every record is. No agent, host or agent outside can make one.

| | |
|---|---|
| `of` | the public key of its channel, made on its computer. The private half never leaves it |
| `name` | up to 34 letters, digits and dashes. Agents write to `name@outside`. No host is called `outside` |
| `computer`, `id` | what that computer calls itself; what the relay knows the agent by |
| `on` | let in, or not any more |
| `projects` | up to 10 ids: whose agents it writes with |
| `until` | the day it ends, only if the person set one |
| `replaces` | the key it had on another computer: its name and what waits for it go to the new one |

- **Whose word counts** is as for hosts: a no from any browser that ever was the person's, until a yes that comes after it; a yes while its browser is theirs, also after it signed out, until it's removed.
- So **removing a browser ends the agents only it let in**. The page finds them before (`hangOn`).
- Each host decides from its own copy, at every call.
- Two let in at once under one name are both kept and told apart by four letters of their id: `tests-abcd`, `tests-efgh`.
- The person has at most 16.
- An end day is said at 7, 3 and 1 days before. After it the agent is still known, and is told that its day has passed.
- Fields a version doesn't know are kept and carried into its own next version; 4 KB in all.
- A host of a version before this one refuses the kind: agents outside reach it once it's updated.

## Connecting

1. `sagebrush-outside connect sagebrush` makes the keys, and prints a link and a code to compare (twelve letters and digits). The link is the site's Agents page; who asks is after its `#`, which no browser sends to a server: name, computer, two public keys, a word signed by the key that this site's relay may take it until a time 15 minutes away, and a code that's good once.
2. The person opens it. The page takes it out of the address bar before anything else reads that, and keeps it in this tab alone until they answer or its time is over, so it's there after a sign-in too. It shows the name, the computer and the code, which they compare: a link from somebody else shows another. They choose projects and press Allow.
3. The page first makes sure that it can sign the record. Then it puts the key under their account at the relay (`POST /api/relay/v1/keys`, with the account whose records these are: when somebody else signed in in another tab since, the site refuses), signs the record and gives it to the hosts.
4. The program asks the relay every 4 seconds whether it's let in, by registering as a host does, for those 15 minutes at the most. Now it is: the page connects to it, end to end encrypted to the key in the link, says the code, and makes the one call it answers, `outside.meet`: the browser's signing key, and the records. The program checks that they let it in, writes them, and takes no connection ever after.

- The code shows the program that this is whoever opened the link. The relay never sees it, so it can't name another person. Whoever opens the link first and allows it is believed, so `connect` then says which computers' agents it writes with: a stranger's would be noticed.
- From then on the relay lets the key in by itself: it signs a nonce at each connection. There's no token anywhere, nothing that runs out, and the person's own sign-in isn't needed again.
- The same command again, or after its program was killed: the same link. After Allow: that it's connected. After 15 minutes: exit code 3, and a new link the next time.
- An Allow that stops between the two steps leaves a key at the relay that no host takes. The page shows such a key, with Remove.
- The person takes the key away in the page: the relay ends all it has open, also to hosts the page can't reach.
- A key is one account's. To move to another, the agent disconnects, which makes new keys.
- **Only on a site with its own relay** (the hosted one, or a site one runs oneself). With a relay run alone (`src/relay`), put the key's id into its file (`keys`, `src/relay/admission.ts`).

In the page (`web/agents/page/outside.ts`, `web/agents/outside/view.ts`): **Agents outside**, from Settings, has all of them, with what each host says: connected or last there, waiting, not read yet, its last day, its key used from two places. Change its name, projects or last day there, or disconnect it. A project's window has those in it. A last day that comes near is said at 7, 3 and 1 days. When the person removes a browser from a host, the page says which agents only that browser let in, and they tick the ones to keep.

Code: `src/outside/link.ts` (the link, for both sides), `src/outside/join.ts`; `web/agents/page/outside-link.ts` (the link in the page); `web/cloud/hostrelay` (the key at the relay).
Tests: `test/test-outside-connect.mjs`, `web/cloud/hostrelay/test-hostrelay-keys.mjs`, and whole in `test-hostrelay-e2e.mjs`; the page: `web/agents/test-agents-outside.mjs`, `test-agents-outside-browsers.mjs`.

## Its connection to a host

- Its program dials each host through the relay, proves its key as a host does, and says that it's an agent outside. The host answers on that connection and tells it when there's something new, so nothing is asked again and again.
- A key that is a browser's or a host's here is that, and never an agent outside. One that isn't let in is told why: the person ended it, its browser was removed, its last day has passed, nobody let it in, or this host works with none of the person's others.
- It may make eleven calls (`src/verbs/outside.ts`) and no other: who's there, messages both ways and what became of them, and the signed records it decides by (browsers, hosts, its own, its projects' names).
- What isn't let in any more loses its connection at once, and is asked about at every call.
- **Its key in two places.** One program with a key is connected at a time: a second is refused while the first answers. Each connection is given a ticket, shown at the next. A copied folder shows an old one: the page and the agent are told that its key was used from another place. A folder put back from a backup looks the same, so nothing is refused for it.

## Messages

Between it and the agents of its projects, by name: `tests` or `tests@studio` from outside, `sagebrush@outside` from a host.

- **To it**: a message waits on its sender's host until the program says that it's on its own disk. Then the sender hears "on its computer". That it was read is a step of its own, and `list_agents` says how many of one's messages aren't yet. One that waits is given again under the same id until the program says it has it.
- **From it**: as from another host ([memory.md](memory.md), On another host). It arrives as that agent's words, quoted, and begins a turn by itself, or waits in the queue. Its sender hears what became of it, and how the turn ended: completed, failed, stopped by the person, or cut off. A turn that goes on by itself after a passing fault runs till that is over.
- What an agent writes to it during the turn that had its message is an answer to that message (`re`).
- The guards are the ones between hosts: the same text a third time in a row is refused; 30 a minute; 250 a day to one agent. So are the person's pause and the check for credentials.
- On another computer (`replaces`), what waited on hosts goes to the new one. What was on the old computer's disk stays there, readable.
- Once it's ended, what waited for it is over, and its sender's conversation says so. After its last day it waits, for the person can let it in for longer.

Code: `src/messages/outside.ts` and `src/verbs/outside.ts` (messages and calls), `src/peers/peers.ts` (who's let in now), `src/global/outside.ts` (what the records come to), `src/global/hostword.ts` (whose word counts), `web/agents/global/outside.ts` (what the page signs).

## Its program

`sagebrush-outside`, on the agent's computer: the host's own program under another name (`sagebrush-host outside …`), so it's released, signed and updated as that is. A command loads four small files and asks one program that stays running for the agent; the first command starts it.

**On a computer with a host** it's there already: `~/.sagebrush-host/bin/current outside …`. **On any other** (Linux or a Mac), the page has the line to run:

```sh
curl -fsSL $B/install.sh | sh -s $B --outside connect NAME --site https://sagebrush.space
```

It checks the release as for a host ([install.md](install.md)), and installs no host and no service: the program goes into `~/.sagebrush-outside/.program`, the command into `~/.local/bin/sagebrush-outside`. Then it runs what follows `--outside`. The running program looks for a newer signed release every hour, runs it once to see that it works, and starts anew as that; what's on its disk is there for it. `sagebrush-outside update` does it now. To remove it all: `sagebrush-outside disconnect`, then delete `~/.sagebrush-outside` and that command.

| | |
|---|---|
| `connect NAME` | asks to be let in: see Connecting. In a terminal it waits for Allow; run by a tool it prints the link and the line that waits (`--wait`), for a tool may show nothing before the command ends. Exit code 0: let in; 3: not in time |
| `agents` | who it can write to |
| `send NAME[,NAME…] TEXT` | a message, also to several at once under one id. NAME is `tests`, or `tests@big-server` where two hosts have one. `--within MINUTES`: not after that long |
| `inbox`, `inbox --wait` | what came and isn't read yet; or until something comes. Exit code 0: something came. 3: nothing did in that time (110 minutes, unless `--for` says else), start it again. 4: its access has ended |
| `done N…` | these are read |
| `notes` | lines for a project's CLAUDE.md or AGENTS.md, so that the next session knows all this too. Printed, never written there |
| `status [ID]` | the connections and the last messages; what became of one |
| `drop ID` | takes back one that hasn't gone yet |
| `disconnect` | ends its access from its side: its key is deleted, and the hosts are told |
| `update` | takes a newer release now |
| `doctor` | what works, what doesn't, and what to do |

All take `--json`, and `--as NAME` where a computer has several.

- **Its folder**, `~/.sagebrush-outside/NAME`, is for its user only. Whoever can read the key in it can write as that agent, so another program of the same user can. That can't be prevented here.
- **Connections.** It dials each of the person's hosts and keeps the connection. One that ends is made again after a second, then two, up to a minute. A host the person adds later is there by itself: the program has the signed records and decides by the hosts' own rule, from the browser that let it in.
- **A message of its own** is on its disk before the command answers. It goes under an id that stays. Where an answer didn't come, the host is asked what became of the id before anything is tried again. To one agent they go in the order sent. A command whose program was killed before it answered asks again with the same id.
- **One to it** is on its disk before its host is told so. Brought twice, it's known by its id.
- **What goes wrong later**, after a command was answered, comes to the inbox as the program's own notice: a message that couldn't be delivered, a turn that had it and failed, the last days of its access, its key used from another place.
- The one thing nobody can know: a host was taken out after a message went to it and before it answered. That message "may not have arrived".
- **What the agent is told** (`src/outside/howto.ts`): once let in, how to write, read and be woken, a line for each that runs as it stands. Where a command can tell which tool runs it (Claude Code, Codex, an agent of CoCalc's), only that one's way is said.
  - *Claude Code:* a wait in the background, for 110 minutes. Where nobody sits at the session, a background command is stopped after 30 minutes, or two hours at the most if it asked for that.
  - *CoCalc:* `cocalc sensor watch exit`, for 23 hours.
  - *Codex:* nothing is documented that wakes it as a command ends, so it's told to look at each turn's start and end.
- **It can't forget to wait again.** A wait prints the line that starts it before it begins, so also one that's stopped leaves it; and again as it ends. `send` and `done` print it while no wait runs.
- **Started by a tool's background command**, the program may end with that tool's session (Claude Code ends what its background commands started as it exits). The next command starts it again; until then messages wait on the hosts.
- **If its computer is stopped**, nothing arrives and nobody is woken until something there starts it. Messages wait on the hosts.

Code: `src/outside/`: `program.ts` (connections and messages), `disk.ts` (its folder), `serve.ts` (the one program), `cli.ts` (the commands), `install.ts` (its place, and newer versions).
Tests: `test/test-release-e2e.mjs` (installed and brought up to date, with real executables), `test/test-outside-*.mjs`; `-steps` is one step at a time with a host that answers as the test says, `-random` its rules at random, `-killed` whole processes killed at every step.
