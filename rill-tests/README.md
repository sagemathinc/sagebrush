# rill-tests: recorded R outputs for Rill

Rill is Sagebrush's R mode (the design: `design/rill.md`). This directory holds the cases Rill is compared against, and what real R printed for each one.

- **Case files.** `<area>/test_<n>.R` hold cases separated by lines `#-- <id>`. Each case runs on its own, in a fresh R session.
- **Manual examples.** `intro/ch<N>.R` use the same case and recording format and are measured separately from the scoped replay. See [Intro coverage](intro/COVERAGE.md).
- **Recorded outputs.** `<area>/test_<n>.out.json` holds each case's stdout, stderr and exit status, with the headers described under *Clean room* below. These files are written **only** by `python3 rill-tests/run.py --regen`, which runs the cases in R 4.5.3 on the oracle host as a black box, with a pinned environment: `LC_ALL=C.UTF-8`, `TZ=UTC`, and `options(width = 80, digits = 7, scipen = 0, OutDec = ".")`.
- **Provenance.** `PROVENANCE.json` records the oracle's environment, as printed from inside the runs, and the sha256 of every case file and output.
- **Held-out files.** `heldout/<phase>/` holds held-out files. Each is written and recorded before its phase's code, and frozen by its `SHA256SUMS`. A held-out case is never edited; a needed fix becomes a new visible case.
- **Checks.** `test/rill-provenance.test.ts` and `run.py --verify` check that every output comes from the oracle and that the held-out files are unchanged. `test/rill-corpus-{1..4}.test.ts` replay the case files listed in `SCOPE.json` through Rill, each case in a fresh Rill session, and compare stdout, stderr and the exit status with the recorded output byte for byte; a case listed in `KNOWN.json` must instead still give the output whose sha256 is recorded there (`RILL_KNOWN_UPDATE=1` rewrites those hashes, an explicit update stated in the PR).

**Oracle bumps.** A new R version re-records everything (`run.py --regen --all`), in one PR that shows the diff.

**Dataset values.** With the local oracle configured, `python3 rill-tests/check-datasets.py` checks the stored data frames against R 4.5.3's default and full-precision `dput()` bytes.

**Clean room.** R is used only by calling functions and recording what they print. No R source is read, and no function's code is printed. An error or warning header names the call that failed, and for an error inside one of R's functions that is a line of its code. `--regen` therefore records such a header without its call (`Error: <message>`), and Rill shows the message alone too; a header whose call is the program's own stays as R writes it. So does one whose text stands in a string of the program (`message("Error in f(x) : no")`). If a program puts such text together from parts, a header that can't be told from R's own is refused. A case whose output holds a function of R's own, or any call that is neither in the program nor in `run.py`'s short list of R's notation, is refused: use `conditionMessage(e)`. A help page is recorded as one line, `[help page: solve, package base]` (a search as `[help search: solve]`), and the call that shows it must be the case's last; any other documentation text is refused.

## Distribution accuracy

`rill-tests/sample-dist.py` repeats the random samples quoted in design/rill.md.

With mpmath installed, run `python3 rill-tests/check-dist.py` on a checkout with Rill's distribution builtins.
The checker evaluates 2,858 scalar calls (2,856 seeded plus two fixed boundaries) across all 21 registered d/p/q functions through the Rill
parser and evaluator in CPython and reads the
returned doubles before display rounding. The mathematical reference uses mpmath at 200 bits. This check
requires no R installation. Use `--function pnorm` to rerun one function.

The report counts binary64 steps from the rounded reference, treating both signed zeros as equal. It prints
each result over 2 ulps, or over 4 ulps when the smaller probability tail (for p/q) or density/mass (for d)
is at most $2^{-32}$. An unexpected nonnumeric result or mismatched infinity always fails.

`dist-thresholds.json` pins the ordered call grid for each function and records a larger allowed error only
for individual existing outliers. The checker exits with status 1 if a point exceeds its allowed error.
Grid changes require reviewing the call hashes and point indices. Tighten an exception when the implementation
improves. This mathematical comparison complements the recorded R corpus, which also checks compatibility
and formatting.

The central t and F references use regularized incomplete beta probabilities and log-space inversion.
Their grids cover finite positive degrees of freedom, both tails and both probability scales. Noncentral
parameters and infinite degrees of freedom are not included. All 818 t/F grid points meet the 2/4-ulp target,
including two appended nonzero subnormal Cauchy-density witnesses where directly squaring the input overflows.
The other families retain 42 individually pinned pre-existing outliers; these are regression tolerances,
not claims that those results meet the mathematical accuracy target. Seven pins annotated
`r_matched_inexactness` are oracle-confirmed R 4.5.3 results, not Rill compatibility errors. Their exact
digits-17 outputs are guarded by `dist-inexact/test_1.R`, so a mathematical improvement cannot silently
drift from R's deterministic behavior. The baseline was measured with
CPython 3.14.10, glibc 2.39 and mpmath 1.3.0, with reference rounding checked at 200 and 260 bits.

**R's own options.** With the local oracle configured, `python3 rill-tests/check-option-names.py` checks that `R_OPTIONS` (the options Rill refuses unless it implements them) is exactly R 4.5.3's documented and vanilla option names.

**First hour of R.** `first-hour/test_1.R` holds the first-hour list (design/rill.md §15), recorded like every other file but not in `SCOPE.json`. `python3 rill-tests/coverage.py rill-tests/first-hour/test_1.R` (from the repository root) prints its parses / runs / exact tiers.

**Checklist for every Rill PR body.**
- The first-hour line: "first hour: parses P / runs R / exact E of 100", and which items moved.
- "Fixes #N" or "Part of #N" for each audit issue it touches, with the fixed items named.
- **Licence check for ported code or imported test data.** Name the package or project, its version, its licence (from its DESCRIPTION `License` field and LICENSE file), and the files ported. MIT, BSD and Apache-2.0 may be ported with attribution in the file header and the repository's licence notices. GPL code is never read (design/rill.md §2).
- Each new or changed KNOWN row with its class and reason.
