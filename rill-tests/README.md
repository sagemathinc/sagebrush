# rill-tests: recorded R outputs for Rill

Rill is Sagebrush's R mode (the design: `design/rill.md`). This directory holds the cases Rill is compared against, and what real R printed for each one.

- **Case files.** `<area>/test_<n>.R` hold cases separated by lines `#-- <id>`. Each case runs on its own, in a fresh R session.
- **Recorded outputs.** `<area>/test_<n>.out.json` holds each case's stdout, stderr and exit status. These files are written **only** by `python3 rill-tests/run.py --regen`, which runs the cases in R 4.5.3 on the oracle host (VM4) as a black box, with a pinned environment: `LC_ALL=C.UTF-8`, `TZ=UTC`, and `options(width = 80, digits = 7, scipen = 0, OutDec = ".")`.
- **Provenance.** `PROVENANCE.json` records the oracle's environment, as printed from inside the runs, and the sha256 of every case file and output.
- **Held-out files.** `heldout/<phase>/` holds held-out files. Each is written and recorded before its phase's code, and frozen by its `SHA256SUMS`. A held-out case is never edited; a needed fix becomes a new visible case.
- **Checks.** `test/rill-provenance.test.ts` and `run.py --verify` check that every output comes from the oracle and that the held-out files are unchanged. `test/rill-corpus-{1..4}.test.ts` replay the case files listed in `SCOPE.json` through Rill, each case in a fresh Rill session, and compare stdout, stderr and the exit status with R's recorded output byte for byte; a case listed in `KNOWN.json` must instead still give the output whose sha256 is recorded there (`RILL_KNOWN_UPDATE=1` rewrites those hashes, an explicit update stated in the PR).

**Oracle bumps.** A new R version re-records everything (`run.py --regen --all`), in one PR that shows the diff.

**Dataset values.** With the local oracle configured, `python3 rill-tests/check-datasets.py` checks the stored data frames against R 4.5.3's default and full-precision `dput()` bytes.

**Clean room.** R is used only by calling functions and recording what they print. No R source is read, and no function's code is printed.
