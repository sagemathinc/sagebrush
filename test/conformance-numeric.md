# Numeric corpus baselines

`conformance-numeric.test.ts` runs each program in the NumPy, SciPy and optional
pandas corpora. Each corpus has an `expected-pass.json` listing its passing
programs. CI fails on either a regression or a newly passing program and reports
its filename. The optional package workflow also checks pandas on package changes.

NumPy and SciPy use the existing `run.py` comparisons with CPython 3.14.10,
NumPy 2.5.1 and SciPy 1.18.1. pandas uses its checked-in `.out` fixtures,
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
to the absolute path of that set's `pkgset/<id>.json` file.
