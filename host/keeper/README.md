# The keeper

One small program per running agent. It has the agent as its child and stays while the host is killed, updated and
started again. It knows nothing of chats, turns, versions or updates.

    sb-keeper run [--segment=N] [--kept=N] <folder> <the agent's folder> -- program args...
    sb-keeper end SB_KEEPER=<mark> [cgroup]     ends all that has this mark, and asks none of it; 0: nothing is left
    sb-keeper is <pid> <start>                  0: that process lives, and began then (as `began` and `agent` count it)
    sb-keeper kill <pid> <start>                ends that one process, and never another that has its number since
    sb-keeper version

The host ends an agent by its number only in the start of the computer it began in, and only like this; after that by the mark.

- `src/step.rs` decides: a pure function (state, event) -> actions. The checker (`host/test/keeper/check.ts`) runs this
  very file, compiled to wasm, together with the host's own `host/src/keeper/side.ts`, through every order of events.
- `src/main.rs` carries out: one `poll`, two threads. The main one never waits for the disk once the agent runs.
- `src/sys.rs` has the system calls, and all of the `unsafe`.

## Its folder
| File | What | Written by |
|---|---|---|
| `about` | keeper's, agent's and host's version, the mark and cgroup by which it's ended, and of which host's folder it is (`of`: a copy of the folder ends nothing) | host, before there is a keeper |
| `began` | `keeper <version> <pid> <start> <boot>`, or `void`: whoever links this name first has the folder | keeper or host |
| `s` | the socket | keeper |
| `out.<byte>` | the agent's output, in files of about 8 MB, each named by where it begins | keeper |
| `in.<n>` | message n till the agent has read it | keeper |
| `ended` | `ended <code> <signal> <size> <taken> <passed>` | keeper, last of all |
| `start` | what is said before the keeper begins, by it or by what gives it a unit (systemd-run): why it didn't start | whoever is started |
| `err`, `err.1` | the last 256-512 KB of stderr | keeper |

## The socket
Lines; fixed for good, as a keeper is never updated. To the keeper: `hello <host start's number>` (0: only looks),
`write <n> <bytes>` and the bytes, `close`, `signal <n>`, `kept <byte>` (what's before isn't needed any more).
From it: `s <version> <taken> <passed> <first> <size> <refusals> <flags>.` whenever something changed, only the newest;
`stale <number>`: a later host was here; `no`: that was no sense.

## A disk that is slow or stands still
Output goes through a ring of 256 KB. While the disk takes nothing the keeper answers, passes signals on and is ended as
always; the agent goes on until the ring and its pipe (64 KB on Linux) are full, and then waits at its next write. Nothing is
dropped and nothing is said to be there that isn't. No disk space: the same, tried again each second.
With nobody connected it keeps 4 GB on disk at most, then the agent waits for a host.

## What "written" means
- **`size`, `taken`: handed to the system.** Safe from the death of the keeper, the agent, the host: of any process.
  Not from a power cut: the keeper never syncs, for a sync can take seconds, and after a power cut there is no agent
  left whose output it could go on with.
- **What a power cut must not lose is in the chat's log, and the host syncs it there**: a person's message before it's
  said to be sent; that message n of this agent is this one, before it goes to the keeper; an order to end it; and all
  output before the keeper is told `kept`, as the log is the only one that has it then. On a server's disk that takes 1 ms
  for each message, and 20 to 30 ms for each `kept`: after a turn, once 1 MB or more has come since the last (measured with
  20 MB turns; `early.mjs` and `long-turn.mjs` fail if it isn't synced).
- **So after a power cut:** the last seconds of output may be missing in the chat. The turn is cut off and says so, as
  after any end of a host without keepers, and the next one goes on in the same session (`host/src/chats/chats.ts` says which
  messages are given again). That session is the provider's file, which nobody syncs: what it lost of its last seconds, the
  agent doesn't remember.

## A keeper that can't be started
Its program is gone or may not be run, systemd-run fails, there is no room, or it does nothing in its time (13 s). The host
tries three times, 2 and 4 seconds apart, each with its reason in the host's log, and counted in the journal, so also over the
host's own end. Then the turn ends: the chat says what is wrong and what to do (`host/src/keeper/nostart.ts`), and Try again
gives the message, which nobody had. Stop ends the tries at any moment. Without a unit of its own a keeper would end with the
host's service, so where systemd-run fails it isn't started without one; the log says that too. Where the program is gone when
an agent's leftovers are to be ended, a Linux host does that itself (`end.ts`); on a Mac that waits until it's back. What was
started and never began is ended too, before its folder goes.

## Switched off again
A host that starts without `--keepers=on` ends the agents that run on, and takes away what was written down for them. If
one may still run and can't be ended it says so and doesn't start: that conversation would get a second agent. (One whose
`about` can't be read can't be ended by its mark. It may still run while its keeper or its program has the number in
`began` or `agent`.) It takes away only what is a host's by what it says itself: an agent's folder whose `about` names
this host's folder; and in `run/` and `calls/`, only where the mark `.sagebrush-keepers` is, which a host with keepers
writes there first, a file whose contents are those of its name (`host/src/keeper/whose.ts`). Without that mark it touches
nothing else there. An uninstall does the same.

## At a release
`host/src/keeper/floors.ts` says which keepers and which Claude Code this release lets go on. An update alone ends nothing: an
older one runs on until its program ends. **Who repairs a fault raises the floor, in the same pull request:**

1. A fault in the keeper: `VERSION` in `src/step.rs` and `KEEPER_VERSION` go up by one, and so does the floor.
2. A fault in Claude Code: the pinned version and `MIN_VERSION` (`host/src/agents/programs.ts`) go up, and `programs.claude`.
3. `now` for a security fault (and `replace` with it): the first host of that release ends each older one at once. A turn that ran
   is cut off, the chat says that a security fault was repaired, and the turn goes on by itself in the same session.
   `replace` for one that can wait: it finishes its turn, or ends at once if it's idle; nothing is said.

A security reviewer reads the change of a floor as they read the repair. A release without such a repair leaves the file as it is.

## How it's tested (`host/test/keeper`)
CI (`.github/workflows/host-keeper.yml`, on Linux and on a Mac, with the program it just built) runs `numbers.mjs` and
`../test-keepers.mjs`, for a pull request that touches the keeper or the host's part of it. It runs none of the others: they're
run by hand, before a change of either goes in.

| | What | Needs |
|---|---|---|
| `check.ts <case> <wasm>` | every order of events, with deaths, breaks, full and still disks, floors, power cuts at any place, for one or two agents and up to three messages; without a case: the names | `cargo build --release --lib --target wasm32-unknown-unknown`; the largest cases 25 GB and 12 min |
| `planted.py` | faults put into copies of `step.rs` and `side.ts`: the checker must find each | cargo, bun |
| `not-yet.mjs` | the host killed as a keeper has begun and its agent hasn't (no number to end it by), and at each step after a Stop then | 1 min |
| `kill-steps.ts` | the real programs, killed before and after each action (`KEEPER`: a build with `--features die`) | 1 min |
| `long-turn.mjs [MB...]` | how long a host takes to go on with a very long turn, and how much memory. On a 16-core server, 200 MB of a turn's output (230,000 pieces of words, 5,700 commands): the host is up 0.9 s later than with none and answers after 2.0 s. It takes 1.5 GB for that, and took 1.0 GB as the turn ran | `KEEPER`; 1 min |
| `violent.ts <minutes> [agents]` | the host killed every few seconds under many turns | |
| `violent-host.mjs <minutes> [chats]` | the same on the real host, with many chats: messages, steers, Stop; killed, stopped as for an update, keepers killed | `KEEPER` |
| `still-disk.ts`, `power-cut.ts` | the shipped program on a frozen file system; a device copied as a power cut leaves it | root |
| `no-start.mjs` | a keeper that can't be started, for each reason; Stop at moments all over the tries; a disk that fills up meanwhile | `KEEPER`; 5 min |
| `floors.mjs` | a release with a raised floor, and its first host killed at each step | `KEEPER`; 3 min |
| `host-steps.mjs` | the real host killed at each step of a turn's life; `SOFT=1`: stopped as for an update; `BREAK=1`: the keeper's program gone from each step on | `KEEPER`; 12 min each |
| `early.mjs`, `copied.mjs`, `off-same.mjs` | a turn just begun (`LATE=1`: one that waited for its program first); a copied host folder; the switch off: the same as before there was one | `KEEPER` |
| `real.mjs` | the real Claude Code, with one sign-in and a few short turns | a signed-in Claude Code |
| `with-keepers.mjs` | **any host suite with the switch on**: `BUN_OPTIONS="--preload=$PWD/host/test/keeper/with-keepers.mjs" KEEPER=... bun host/test/test-x.mjs`. With `POWER=1` every start of a host counts as another start of the computer, as after a power cut: no agent and no keeper lives through it | `KEEPER` |
| `numbers.mjs` | numbers that are another's by now, on the Linux and the Mac branch of the host; CI runs it on Linux and on a real Mac | `KEEPER` |
| `service.ts` | stopped and started as the systemd service it is | a systemd of this user |
