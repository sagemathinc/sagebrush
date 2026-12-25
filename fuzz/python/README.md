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
- **write** (24): 1–6 characters of a repeated chunk: letters, `\r\n`, `a\r\nb` or a bare `\r`. 8% of writes are large: exactly 1, 3 or 9 MiB. 9 MiB is above CPython's write buffer on any file system. Writes go through `H[k]`, with no alias left to keep a dropped writer alive.
- **flush** (5).
- **seek** (8): `0`, `0, 2`, `1`, `2`, `10` (past the end).
- **truncate** (5): `truncate()` or `truncate(n)`, for n in 0, 1, 2, 3, 4, 5, 8, 20, 100 (past the end) and -1 (refused).
- **handle-read** (3): `print(repr(H[k].read()))` from the handle's position.
- **handle-read-n** (3) and **readline** (2): `seek(0)`, then `read(1)`, `read(2)`, `read(5)` or `readline()`, so a writer's own handle has data to read.
- **read-truncate** (2): `seek(0)`, a partial read, then `truncate()` with no size, which cuts where the read-ahead buffer is (#13680's review).
- **close** (5).
- **drop** (4): `del` of a handle. Not an appender's, since two dropped appenders' order is a documented divergence.
- **reader** (8): `R(p)` reads the file through a new handle. CPython first prints `HELD` if a handle open for writing is on that very file (the same device and inode, through `gc`; a writer of a file since renamed or replaced does not count), else `FREE`; Sagebrush prints `-`.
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

### strings (`gen/strings.cjs`)

str, bytes and bytearray: 60 independent checks a program, each `P(lambda: expression)`, which prints the value's type
and repr or the exception's type and text. The operations: every method of the three types with drawn arguments (of the
wrong type at times), indexing and slicing, comparison, `in`, repetition, `%` formatting of str and bytes, `format()`
and f-string specifications, `str.format` fields, the conversions between text, bytes and numbers, encoding and decoding
with each error handler, and a bytearray's changes in place. No files: it is compared by lines, not by `run.py`:

`python3 lines.py --seeds 1-200 --ref "python3 -I" --impl "node dist/src/cli.js" [--skip REGEX]` prints each kind of
difference once, with a seed and the check, which is its own minimal program. The checks that differed are in
`test/str_bytes_cases.py`.

### numbers (`gen/numbers.cjs`)

int, bool, float and complex: 60 independent checks a program, compared by `lines.py --domain numbers`. The operations:
every operator between drawn numbers of any two types (and of a wrong type at times), `pow` with a modulus, `divmod`,
`round` with digits, the conversions, `to_bytes` and `from_bytes`, the methods of the four types, every function of
`math` and `cmath`, sums, chained comparisons and `range`. A float is compared by its repr, so to the last bit.

Next, in order: containers, control flow, attributes and the standard library.

## Running

- **On a spot VM.** The project's load rule keeps batches off the shared machine:

  `SBGCP=<spot-VM tools directory> fuzz/python/vm.sh NAME files 1-10000 out.jsonl master.cjs [head.cjs]`

  It creates a 16-vCPU spot VM (about $0.08/h) named `NAME-TOKEN`, a name of its own, and labelled with the same token, runs, copies the results back, and on any exit deletes that VM if it still carries the label, so it can never delete another run's VM. A VM that cannot be looked up or does not carry the label is left running and named, and the run fails; so does a failed deletion. Run it from a copy, not a file being edited: bash reads a script as it runs. It writes `out.jsonl.meta.json` with the seeds, the CPython version and the bundle hashes.
- **Directly.** `python3 run.py --domain files --seeds 1-100 --impl ref="python3 -I" --impl master="node master.cjs" [--impl head=...]`. A command word naming a file here is made absolute first, since each program runs in its own directory. Each record holds the files left (SHA-1 prefixes), the output lines, the exit status and the bytes of each file of 64 KiB or less.
- **Comparing.** One comparison, `compare.py`, is shared by classify, shrink and pin. A read CPython marked HELD never
  counts; every other value, including a handle's own output, is compared by position, so a run cut short by a crash
  or a timeout differs at each read it lost. The exit status is compared where both are recorded. Agreement (the
  nightly mode, pinning) also needs as many values.
- **The held-writer class** (`held_early`, ruled on December 13): Sagebrush shows a still-held writer's data where
  CPython's buffer holds it back. A read difference is listed as `held_early`, not counted, only when it is the same
  bytes shown earlier: a read `R(p)` marked FREE, after a read of the same `p` marked HELD, whose value is nonempty and
  exactly a value CPython itself shows for `p` at a later `R(p)` (never `''`, never a `tell()`, `seek()` or
  `truncate()` result or a handle's read); and the end state is CPython's (the same files once every handle is
  closed, the same exit status, as many values). The paths come from the program's `R(p)` calls (`--domain`).
- **Classifying.**
  - A PR's gate: `python3 classify.py out.jsonl --ref ref --base master --head head`. It exits 1 on a regression: a file left, a counted read or the exit status, where CPython and master agree and the head differs (`held_early` aside). It exits 2, not a gate, when master's or the head's records are all empty or never agree with CPython's (a wrong `--impl` command). Seeds already ruled on go in `--accept`, one per line: the seed, then its class and proof.
  - Nightly: `python3 classify.py out.jsonl --ref ref --base master` lists where master differs.
- **Shrinking.** `python3 shrink.py --domain files --seed N --impl ...` reduces a differing program to a minimal one and gives its signature, `domain/class/hash`, with literals abstracted; the class is `files`, `reads`, `status` or a `+` of them, and the deletion passes repeat to a fixed point. Issues carry the signature, so one bug is one issue.

## Nightly

- **Size:** 25,000 programs per domain.
- **Output:** the records go to the run's uploaded artifact. A one-line summary goes to the coordinator: programs, differences and new signatures.
- **Filing:** a crash, data loss or a silent wrong result on ordinary input is filed as a bug; the rest is backlog. At most 10 new issues a night.
- **Regression tests:** a fixed signature's shrunk program becomes a permanent test.

## In CI

`test/fuzz-python.test.ts` runs the files domain's 200 pinned seeds on the built CLI against the reference's recorded
results (`pinned/files.out`). It compares the files left, the counted reads and the exit status. The programs are
straight-line, with no loops and at most 16 statements, so the result is the same on every host; the test's own
900-second timeout and a 120-second cap per program only end a hang. Pinned seeds are
the ones Sagebrush matched when they were pinned. A change that makes one differ fails the test. A re-pin,
`pin.py out.jsonl --n N --keep pinned/files.out`, keeps every pinned seed and fails if one no longer agrees, then adds
new ones; it never drops a regressed seed. Seed 133 also has `held`, the files Sagebrush leaves: its program opens a
file again while an earlier appender of it is still open, and the bytes of the two come in the other order, as
`design/python-deviations.md` says. `test/fuzz-python-tools.test.ts` covers the comparison, the gate, the nightly
mode, shrink's classes and the re-pin.
