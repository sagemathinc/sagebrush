# Differential fuzzing for Rill

Run from a built checkout with Python 3.11 or later. Only use generated
programs and trusted CLIs. A fresh working directory isolates files between
runs but provides no sandbox. The reference is a black box. The CI test
doesn't require R.

## Generate and smoke test

```sh
python3 rill-fuzz/gen.py --registry
python3 rill-fuzz/gen.py --seed 0 --count 2000 --out fuzz-out/cases
python3 rill-fuzz/run.py fuzz-out/cases --out fuzz-out/smoke --rill-only \
  --rill "master=node $PWD/dist/src/cli.js --rill" \
  --rill-commit "master=$(git rev-parse HEAD)" -j 4
python3 rill-fuzz/triage.py fuzz-out/smoke/results.jsonl --out fuzz-out/smoke
node --test dist/test/rill-fuzz.test.js
```

Use an empty directory for each batch. File `S-i.R` uses seed `S+i`.
Its `.ast.json` sidecar contains the seed and statement tree, and
`.ops.json` lists draws including nested constructors. The runner rejects
a source file that no longer matches the tree. Each command reads source
from stdin. Give absolute paths to CLI scripts because the runner changes
directory. Rill-only results are `Unchecked` or `Crash`. A timeout has its
own flag and counts as a crash in triage.

## Pinned comparison

Set `RSCRIPT` to the canonical stdin launcher, `PIN` to the bundle
prefix, `LOCPATH` to the copied locale directory and `MASTER` and `TRACK`
to absolute paths of built checkouts. Use the R 4.5.3, dplyr 1.2.1,
glibc 2.43 and ICU 78.3 bundles. The example uses Bash.

```bash
export LOCPATH
config=(--rscript "$RSCRIPT" --provenance-check --pinned-prefix "$PIN"
        --rill "master=node $MASTER/dist/src/cli.js --rill"
        --rill "track=node $TRACK/dist/src/cli.js --rill"
        --rill-commit "master=$(git -C "$MASTER" rev-parse HEAD)"
        --rill-commit "track=$(git -C "$TRACK" rev-parse HEAD)"
        --out fuzz-out/run -j 4)
python3 rill-fuzz/run.py fuzz-out/cases "${config[@]}"
python3 rill-fuzz/shrink.py fuzz-out/run/results.jsonl "${config[@]}"
python3 rill-fuzz/triage.py fuzz-out/run/shrunk.jsonl --out fuzz-out/report \
  --known known.json --cost "$COST"
```

The runner uses the corpus oracle's PRELUDE and environment, sets both
thread counts to one and enforces a 20-second timeout per process.
It checks R's version and, with the pin flag, verifies the mappings for
libc, libm and LC_CTYPE before the batch and in each reference process.
Supply the package and library versions through the staged bundle.
Each JSONL row includes the oracle side file, commits, raw streams,
normalized diagnostics, exit status, wall seconds, epilogue and file
manifest. The batch provenance records the seed range. The file epilogue
uses byte sums and position-weighted sums via `readBin` because Rill lacks
`tools::md5sum`. The runner also compares SHA-256 and size independently
on early exits. Current Rill builds refuse many file operations.

The shrinker tries statement chunks, bindings, same-type expressions,
shorter vectors and smaller literals, then optional arguments. It starts
again after each successful edit. Each candidate runs through both engines,
up to 300 reference launches per difference. The class and bug or backlog
decision must survive. Inspect `shrunk.jsonl` for the last reproducer.

Triage counts refusals separately, with an unattributed bucket when the
diagnostic names no operation. Errors only in R and differences in messages
go to the backlog. Timeouts or internal failures only in Rill, file loss,
different successful values and errors only in Rill produce offline drafts.
The report counts cases where master matches and track differs. A PR gate
requires that count to be zero. Pass an optional JSON list of known SHA-1
signatures or an object keyed by signature. Repeats appear with seeds in
`report.md`. Only new bugs get `issues/<signature>.md`. Omit `--cost` when
the cost is unknown. The single-line summary is in `summary.txt`.

Configure the TODOs in `nightly.sh` before scheduling. It stages pinned
bundles, builds two CLIs, runs 20,000 programs with 14 workers, shrinks,
triages and uploads reports. An independent watcher deletes the spot VM
on completion or at the one-hour deadline. No script files issues.
After a fix, retain the minimized program as a regression row under
`rill-tests/fuzz/` with output recorded by the corpus oracle.

## Registry

The 220 entries below are summarized by area. `gen.py --registry` gives
the exact names, weights, operand generators, optional arguments and
rendering templates. A typed operand can reuse a live binding or draw a
constructor. Entries with fixed syntax still draw varying operands.
Roughly a quarter of seeds include file operations.

| Area | Entries | Argument variation |
| --- | ---: | --- |
| Atomic values | 5 | Typed missing values, empty vectors, nonfinite numbers, signed zero, integer boundaries |
| Arithmetic | 19 | Recycling, overflow, mixed types, comparisons and logic |
| Vector builtins | 37 | Length, ordering, ties, missingness, digits and set operations |
| Indexing | 10 | Signed, zero, logical, missing, character, matrix and out-of-range indices, replacement |
| Strings | 18 | Formatting, padding, separators, fixed text and regex |
| Factors | 7 | Levels, labels, exclusions and breaks |
| Lists | 14 | Nesting, higher-order calls and names |
| Matrices and arrays | 12 | Dimensions, margins, row order and dimnames |
| Data frames | 14 | Extraction, joins, ordering, formula and grouped aggregation |
| dplyr | 10 | Groups, joins, verbs and both pipes |
| Stats | 12 | Missingness, quantile types and empty extrema |
| RNG | 7 | Default seed, replacement, probabilities and distribution parameters |
| Dates | 8 | Month boundaries, leap day, units and arithmetic |
| Functions and environments | 12 | Defaults, closures, control flow and exit handlers |
| Conditions | 7 | Errors, warnings, handlers, restarts and cleanup |
| Printing | 8 | Automatic display, separators, fill and summaries |
| File I/O | 20 | Connections, append, CSV, serialization, filesystem changes and sinks |

When a missed bug is within scope, add a drawer or argument shape and
pin a regression seed alongside the fix. Draw counts measure generation.
A program can stop before executing a drawn operation.
