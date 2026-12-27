# Numeric corpus baselines

The tests run each program in the NumPy, SciPy and optional pandas corpora:
NumPy's in `conformance-numpy-{1,2}.test.ts`, SciPy's in
`conformance-numeric.test.ts` (with the ratchet's own tests) and pandas' in
`conformance-pandas-corpus.test.ts`. Each corpus has an `expected-pass.json` listing its passing
programs. CI fails on either a regression or a newly passing program and reports
its filename. The optional package workflow also checks pandas on package changes.

NumPy and SciPy use the existing `run.py` comparisons with CPython 3.14.10,
NumPy 2.5.1 and SciPy 1.18.1.

NumPy's corpus runs in two parts, `conformance-numpy-1.test.ts` and
`conformance-numpy-2.test.ts` (`numeric-corpus.mjs numpy --part K/2`). A
program's part is fixed by a hash of its file name (`partOf`), so adding a
program moves no other. Each part checks its own programs against their
entries in the one `expected-pass.json`, and reports their regressions, gains
and missing entries by name. `--part` works the same way for SciPy
(`numeric-corpus.mjs scipy --part K/N`), which CI runs whole: a part runs only
its own programs (`run.py` takes a name ending in `.py` as a whole file name,
not a substring) and counts only their results. The whole corpus took 246 seconds of a node test's
300 on a 4-vCPU CI runner; each part takes about half, and node runs the two
files in parallel. Add a part (`numpyParts` and a `conformance-numpy-K.test.ts`)
if one grows past about 150 seconds there. pandas uses its checked-in `.out` fixtures,
including the documented Sagebrush-specific cases and per-program limits.
Each pandas program has 120 seconds (`--timeout SECONDS` changes it). A
program that runs past that is killed and counted as failing, so the ratchet
reports it by name. On an idle 4-vCPU machine the slowest program takes about
12 seconds.

After reviewing a change in the pass set, regenerate the relevant list from the
repository root with the TypeScript build and WebAssembly modules in place.
Set `PYTHON_ORACLE` to the pinned Python executable if `python3` does not use it.

```sh
node scripts/numeric-corpus.mjs numpy --write-expected
node scripts/numeric-corpus.mjs scipy --write-expected
node scripts/optional-packages.mjs test --pkgset "$PKGSET" --write-expected pandas
```

For pandas, build the bundled CLI and a pandas package set first. `PKGSET` points
to the absolute path of that set's `pkgset/<id>.json` file. Options can come in
any order, so `--timeout SECONDS` works together with `--write-expected pandas`.

`--write-expected` adds the gains, but it never drops a pin without being told
to. If a pinned program now fails, times out (pandas) or is missing, the command
writes nothing, names those programs (`Pass -> fail (pin kept): ...`) and exits
with status 1. After reviewing them, add `--allow-drop` to the same command to
remove those pins. It then reports them as `dropped: ...`.

### Gains on merged trees (`NUMERIC_CORPUS_GAINS=report`)

A program can start passing only once two changes are combined, for example in a
merge train. With `NUMERIC_CORPUS_GAINS=report` set, the NumPy, SciPy and
long-SciPy ratchets don't fail on a gain (a passing program that isn't on the
expected-pass list):

- **Reporting:** they print `Unlisted pass (not failing): <names>`.
- **Recording:** they add the names to `$NUMERIC_CORPUS_GAINS_DIR/<corpus>.json`.
  The directory defaults to `build/numeric-gains`, and `<corpus>` is `numpy`,
  `scipy` or `scipy-long`.
- **Gains file format:** a sorted, de-duplicated JSON list of program names.
  Each run and each `--part K/N` adds to it, so the parts of one corpus share
  one file. A lock directory guards the read and write.

`Pass -> fail` and `Missing expected-pass programs` fail exactly as before. Left
unset or empty, the variable changes nothing, so PR CI stays strict. Any other
value is refused before the corpus runs. A follow-up `--write-expected` run pins
the recorded gains.
