# Python differential fuzzing

Random Python programs run on the reference, CPython 3.14.10, and on Sagebrush. Their outputs, and the files they leave
on disk, are compared. A difference is a bug: its seed reproduces it exactly, and `shrink.py` reduces it to a minimal
program with a signature for de-duplication. This is one language's part of the plan for every language.

## Domains and their operations

Each domain is a seeded generator in `gen/<domain>.cjs` (mulberry32, so a seed is the same program everywhere).
`node gen/<domain>.cjs --ops` lists the operations it draws, with weights. **Every review miss adds its operation
here**: #13680's gate never drew a nonzero `truncate(n)`, so the miss went through.

### files (`gen/files.cjs`)

Two paths (`p`, `q`) and up to three handles; 4 to 16 statements. The operations:
- **open** (20): modes `w`, `wb`, `a`, `ab`, `r+`, `rb+`, `a+`, `w+`, `x`.
- **write** (24): 1–6 copies of a chunk: letters, `\r\n`, `a\r\nb` or a bare `\r`. 8% of writes are large: 1, 3 or 9 MiB. 9 MiB is above CPython's write buffer on any file system.
- **flush** (5).
- **seek** (8): `0`, `0, 2`, `1`, `2`, `10` (past the end).
- **truncate** (5): `truncate()` or `truncate(n)`, for n in 0, 1, 2, 3, 4, 5, 8, 20, 100 (past the end) and -1 (refused).
- **handle-read** (3): `print(repr(h.read()))`.
- **close** (5).
- **drop** (4): `del` of a handle. Not an appender's, since two dropped appenders' order is a documented divergence.
- **reader** (8): `R(p)` reads the file through a new handle. CPython first prints `HELD` if a writer of that file is still open (by name or by inode, through `gc`), else `FREE`; Sagebrush prints `-`.
- **dropped-writer** (3): `json.dump(n, open(p, 'w'))`, `open(p, 'w').close()`, `open(p, 'w').write('')`, and `print('a\r\nb\r\nend', end='', file=open(p, 'w'))`.
- **statement** (4): `open(p, 'w').write(S)`.
- **with-writer** (4).
- **replace** (3), **rename** (3), **remove** (1).

### appends (`gen/appends.cjs`)

The files domain's machinery with append-mode handles drawn most (`a`, `ab`, `a+`, `ab+`, beside `w`, `r+`, `rb+`), a
file seeded with content (CRLF too) before they open, and what a handle reports between writes: `tell()`, `read()`,
`read(n)`, `readline()`, absolute and relative seeks, `truncate()` with and without a size, and empty writes. Each
operation's exception is caught and its type printed. Added after #14313's reviews, each of which found the next
append-mode position or truncation edge. Not pinned in CI; a gate for any change to `open()`'s appenders.

Next, in order: str/bytes, then numbers, then containers, control flow, attributes and the standard library.

## Running

- **On a spot VM.** The project's load rule keeps batches off the shared machine:

  `SBGCP=<spot-VM tools directory> fuzz/python/vm.sh NAME files 1-10000 out.jsonl master.cjs [head.cjs]`

  It creates a 16-vCPU spot VM (about $0.08/h), runs, copies the results back, and deletes the VM on any exit. It writes `out.jsonl.meta.json` with the seeds, the CPython version and the bundle hashes.
- **Directly.** `python3 run.py --domain files --seeds 1-100 --impl ref="python3 -I" --impl master="node master.cjs" [--impl head=...]`
- **Comparing.** One comparison, `compare.py`, is shared by classify, shrink and pin. A read CPython marked HELD never
  counts; every other value, including a handle's own output, is compared by position, so a run cut short by a crash
  or a timeout differs at each read it lost. The exit status is compared where both are recorded.
- **Classifying.**
  - A PR's gate: `python3 classify.py out.jsonl --ref ref --base master --head head`. It exits 1 on a regression: a file left, a counted read or the exit status, where CPython and master agree and the head differs. Read differences of the held-writer class (ruled on December 13) are listed as `held_early`, not counted, only when every one follows a read CPython marked HELD, the run printed as many values, and the end state is CPython's: the same files once every handle is closed and the same exit status (data shown earlier, never different or lost). It exits 2, not a gate, when master's or the head's records are empty or never agree with CPython's (a wrong `--impl` command); `run.py` makes a command word naming a file absolute first, since each program runs in its own directory. HELD reads are the accepted held-writer divergence; seeds already ruled on go in `--accept`.
  - Nightly: `python3 classify.py out.jsonl --ref ref --base master` lists where master differs.
- **Shrinking.** `python3 shrink.py --domain files --seed N --impl ...` reduces a differing program to a minimal one and gives its signature, `domain/class/hash`, with literals abstracted. Issues carry the signature, so one bug is one issue.

## Nightly

- **Size:** 25,000 programs per domain.
- **Output:** the records go to the run's uploaded artifact. A one-line summary goes to the coordinator: programs, differences and new signatures.
- **Filing:** a crash, data loss or a silent wrong result on ordinary input is filed as a bug; the rest is backlog. At most 10 new issues a night.
- **Regression tests:** a fixed signature's shrunk program becomes a permanent test.

## In CI

`test/fuzz-python.test.ts` runs 200 pinned seeds of each domain on the built CLI against the reference's recorded
results (`pinned/<domain>.out`). It compares the files left and the FREE reads. The programs are straight-line, with no
loops and at most 16 statements, so the test needs no wall-clock limit and is the same on every host. Pinned seeds are
the ones Sagebrush matched when they were pinned. A change that makes one differ fails the test. A re-pin,
`pin.py out.jsonl --n N --keep pinned/files.out`, keeps every pinned seed and fails if one no longer agrees, then adds
new ones; it never drops a regressed seed. `test/fuzz-python-tools.test.ts` covers the comparison, the gate, the nightly
mode, shrink's classes and the re-pin.
