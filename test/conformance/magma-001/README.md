# Magma conformance batch 001

184 stable, independently recorded black-box cases from **Magma 2.18-5**:

- 100 constant-polynomial evaluations over ZZ, QQ, GF(5) and GF(9), checking type, polynomial-parent retention where applicable, and value;
- 60 finite-field trace, norm, minimal-polynomial and characteristic-polynomial cases, over GF(4), GF(8), GF(16), GF(9), GF(27), GF(25);
- 24 polynomial gcd, derivative, resultant and discriminant cases, including repeated factors, coprime arguments, characteristic-dependent derivative cancellation and derivative order zero.

The three fixed coverage grids use seed 113701 for the randomized polynomial coefficients. Each fixture ID describes its input. Cases use a single deterministic session, reinitializing the coefficient field/ring and operands before each frame. Field-generator conventions are part of the observed public API. No randomized reference algorithms or unordered factor lists are used.

## Run

From the repository root, after installing dependencies:

```sh
node scripts/wasm-fetch.mjs
npm run build
node --test dist/test/conformance-magma-001.test.js
```

This is part of the normal `test/*.test.ts` test discovery. It executes the freshly built CLI entry point with `--magma` on stdin, the supported session-recovery path. Infrastructure errors, stderr, missing/duplicate/reordered frames and unexpected outputs fail the test. Timeout is 120 seconds, multiplied by `SAGEBRUSH_TEST_SCALE` when larger than one; that is an infrastructure deadline, not a timing assertion.

## Record the oracle

```sh
python3 test/conformance/magma-001/generate.py
python3 test/conformance/magma-001/record.py --magma magma
```

`generate.py` produces **inputs only**. `record.py` runs the real Magma executable in batch mode, checks `GetVersion()` is exactly `2 18 5`, and records the framed stdout. It rejects stderr, missing frames and reference errors. `oracle-input.m`, `oracle-stdout.txt`, `oracle-stderr.txt` and `fixture.json` are the actual successful run, with version, UTC timestamp, recording method, platform, deterministic seed and input/stdout SHA-256. Golden expected values are extracted only from that real stdout. The harness verifies these hashes and checks every expected fixture against the raw recording. It does not need Magma installed during CI.

`known.json` is a **separate Sagebrush baseline**, never an oracle or an expected-value source. At base `177d860e9153b515379ae1d466eeb804f10254e6`, 164 cases match and 20 are KNOWN: eight zero-polynomial parent losses and twelve finite-field resultant/discriminant refusal cases. Each KNOWN row pins the entire measured Sagebrush transcript. An unchanged discrepancy is a TODO/xfail; a different discrepancy fails. A complete fix passes and prints FIXED, so its obsolete KNOWN entry can be removed. The original Magma golden is always retained. Partial fixes must update the reviewed Sagebrush baseline; they cannot silently widen an expected failure.

CLEAN-ROOM: no reference source read. The reference was used only as an executable oracle; no installed reference modules, source browser, inspection/getsource, web source or search snippets were consulted.

## Safe re-recording

The recorder runs both subprocesses and validates the version, stderr, complete ordered frames and absence of oracle errors before touching the prior recording. It then stages every replacement file in its own private directory on the same filesystem, flushes them, and promotes the validated files. A rejected run preserves every existing file byte for byte. This does not claim an atomic transaction across files if the operating system fails during promotion.

The Node harness also runs `python3 test/conformance/magma-001/test-record.py`. It injects version and runtime failures, stderr, missing/duplicate/reordered frames, unframed output and oracle errors; each rejection must preserve all file hashes and leave no staging directory. A successful control verifies promotion. These recorder tests need Python 3 but no installed Magma.

Recorder validation uses explicit exceptions, so rejection checks remain active with optimized Python. The preservation test repeats all rejection and acceptance controls with normal Python, `-O`, `PYTHONOPTIMIZE=1`, and `PYTHONOPTIMIZE=2`; all four saved recording artifacts must survive a rejected run byte for byte.
