# Notebooks on this host

A notebook opened from a host's files runs its code on that host: in the notebook's folder, with the host's files, CPU
and GPU. The host's half is `src/kernels/kernels.ts` and the `kernel.*` verbs (`src/verbs/kernel.ts`).

## Who can run one

Only the person's paired browsers. Another host, a terminal client or an app can't call these verbs, and agents have no
tool for them. Running a notebook is running any code as the person's own user: a paired browser can already do that by
asking an agent. The log has each kernel's notebook and id, never its code, its output or its token.

A kernel belongs to the device that started it, so a reloaded page takes it back. Another device is told it isn't
running.

## How it runs

One `sagebrush notebook FOLDER --no-browser` process per notebook. It listens on 127.0.0.1 with a random token of its
own, and this host is its only client. The program is, in order: `SB_SAGEBRUSH`, `<host folder>/bin/sagebrush`,
the copy this host installed, `sagebrush` on the PATH, `~/.local/bin/sagebrush`. It gets the host's environment without the host's own secrets.
A program older than `oldest` in `src/kernels/program.json` isn't used: the host's own copy and those on the PATH are passed
by, so the page offers this host's version, and one the person set is refused with its version, for a kernel and for an agent's `notebook_check` and `latex_build`.
The version is asked before a start, and the host waits for the answer, 5 seconds at most. A program that hasn't changed is asked once; a script, or a command
of several words, each time. A path in `SB_SAGEBRUSH` has to be whole: one that isn't would be another file in each folder, and is refused.

Where there's none, `kernel.start` is refused as `no_program`, with `data.offer` (`{version, size}`), and the page asks the
person. On a yes, `kernel.install {start: true}` downloads the version this host names (`src/kernels/program.json`: its
size and SHA-256, packed and unpacked, part of the host's own signed executable), checks it, and puts it in `<host
folder>/agents/`, for this host only. The host knows its copy by those bytes: anything else with that name is never run,
replaced, or named by uninstall. A copy for another platform (the folder came from another computer) isn't run, and
installing replaces it. When the pin moves to another version, the old one's `exe` entries go to `earlier`, each with its `platform`. Nothing is installed without that yes.
What waited for it runs once the program is there. The page reads the notebook's file again first, and waits while it
can't. If the notebook changed since Run was pressed, each Run is asked for anew by itself, in the order they were
pressed, as one that waits behind another cell is: a cell changed in the file isn't run, nor one whose language changed,
nor one that needs a cell changed or deleted there, nor one edited in the page since. If the file didn't change, what was
pressed is sent as it was then, whatever has been typed since. Stop meanwhile: nothing is sent.

`SB_SAGEBRUSH` and `<host folder>/bin/sagebrush` are the person's own choice. When that command can't run notebooks,
`kernel.exit` says which it is and what to change, and `kernel.install` is refused (`no_program`) with the same words:
the copy it installs wouldn't be used.

The notebook's path is checked as every file's is ([files.md](files.md)): never the host's own folder. That keeps a
mistaken path out. It doesn't confine the code, which can do whatever the person can.

## The verbs

| verb | answer |
|---|---|
| `kernel.start {id, path}` | `{id, path}`; `id` is the page's own name for it, `path` an absolute `.ipynb` path, or a `.tex` one (its code runs in the same way, in its folder). A host from before 0.1.37 refuses a `.tex` as `not_a_notebook` |
| `kernel.send {id, m, seq?}` | `{}`: a message for the interpreter, at most 4 MiB, taken in the order of the calls. `seq` is the page's number for it, from 1: a page that lost its connection sends again what wasn't answered, and the host takes each once. Only the page that attached last may number them |
| `kernel.interrupt {id, upTo}` | `{}`: KeyboardInterrupt in the runs up to `upTo` |
| `kernel.attach {id, have}` | the messages after `have`, then `{id, n, seq, runs, lost?}`: the last message's number, the last `seq` the host had, and the numbers of the runs that haven't ended |
| `kernel.stop {id, any?}` | `{stopped}`: by any connection of its device, attached or not; with `any: true`, also one that another of the person's browsers started |
| `kernel.list {}` | `{kernels: [{id, path, running, started, mine, open}]}`: every notebook that runs on this host, for the Activity window. `mine`: this browser started it; `open`: a page is with it. What they ran and wrote isn't in it |
| `kernel.install {start?}` | `{version, size, got, state, error?}`: `state` is `none`, `installing`, `installed` or `failed`; `start: true` begins it |

The page is sent `kernel.msg {id, n, m}`, numbered from 1, and `kernel.exit {id, why}`. A message too large for the
channel (16 MiB) is said by its size: `{id, n, dropped}`. A refusal's `data.reason` is one of `not_running`, `exists`,
`limit`, `no_program`, `not_a_notebook`, `too_large`, `restarting`, `out_of_order`, `taken`, or a file's ([files.md](files.md)).
With `not_running`, `data.why` is what `kernel.exit` said, for the kernel's own device.

A notebook is saved with `fs.write` and its etag, like any file.

## How long it lives

- When its page goes (a closed laptop, a lost connection), a kernel waits 12 hours for the same device, also
  one that signed out, so what runs can still write its files (any of the person's browsers can stop it). It keeps the
  latest 8 MiB of its messages. Past that the oldest output goes first, and where each run began and ended is kept.
- At most 4 run from one page and 12 on a host. At 12, the oldest one with no page open that runs nothing ends to make room, and its
  device is told so when it comes back.
- It ends at once, with what it started, when the notebook is closed and when the host stops, and also when its server
  doesn't take a message, so no run is lost without a word. A host that was killed ends what it left at its next start,
  and never another running host's.
- Its notebook renamed or moved on this host with `fs.rename`, alone or with its folder, it goes on, and `kernel.list` has
  the new path. Its code still runs in the folder it started in, till the kernel is started again.
- An upgrade "when idle" waits up to a day for notebooks that were given something to run, and messages are still taken
  meanwhile. One given something to run while the last turns end is waited for too. `host.status` says how many there are (`notebooks`), so the person can choose to restart now and lose their
  variables.
