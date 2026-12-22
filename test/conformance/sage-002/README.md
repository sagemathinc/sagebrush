# Sage exact matrix conformance batch 002

150 deterministic black-box cases over **ZZ, QQ, GF(2), GF(5), GF(7)**:

- 25 empty-matrix cases for 0x0, 0x1, 0x3, 1x0 and 3x0, recording shape, base, transpose, rank, kernels and identity products;
- 35 kernel cases with zero extents, full rank and dependent rectangular/square matrices;
- 50 consistent-system cases, each with left/right vector and matrix right-hand sides;
- 40 inconsistent-system cases, including nonzero right-hand sides against zero-column matrices, tested in both orientations with vector/matrix right-hand sides.

The five parent families each run the same 30 explicit input matrices. No random seed is needed. Stable IDs identify the parent, family and input. All scalars and comparisons are exact. No characteristic polynomial is evaluated.

## Canonical observations

Matrix observations retain shape and row-major entries even when there are no entries. Kernel observations record ambient degree, dimension, canonical basis matrix and the defining zero-product check. Integral bases are normalized by public `hermite_form()`; field bases by public `echelon_form()`. Zero products are checked entrywise, avoiding unrelated matrix-versus-scalar equality conventions for rectangular matrices.

A solve observation records the returned parent, vector length or matrix shape, and exact returned entries. The harness certifies every successful defining equation using independent TypeScript BigInt rational arithmetic (or cross-products modulo the prime), before applying any KNOWN annotation. The target never generates its own consistent RHS or checks its own solution: those RHS entries are pinned from a separate real Sage run, with source, raw output and hashes committed. It deliberately does not compare coordinates of nonunique solutions: a different valid representative is not a failure. Expected refusals record the exception class, not version-specific message wording. Each suboperation captures its own exception, so one refusal cannot hide the other checks.

## Run

```sh
node scripts/wasm-fetch.mjs
npm run build
node --test dist/test/conformance-sage-002.test.js
```

The test runs the built CLI in Sage mode, validates complete ordered JSON rows, checks the raw-oracle hashes and every golden, then compares current observations. CI does not require Sage installed. Infrastructure errors, stderr and missing/reordered/duplicate rows fail. The 120-second infrastructure deadline scales with `SAGEBRUSH_TEST_SCALE`; it is not a performance assertion.

## Record from real Sage 10.10

```sh
python3 test/conformance/sage-002/generate.py
# A tiny launcher preserves options belonging to the Sage command:
printf '%s\n' '#!/bin/sh' 'exec sage -python "$@"' > reference-python.sh
python3 test/conformance/sage-002/record.py --sage-python sh reference-python.sh
```

`--sage-python` accepts an executable command that runs Python with real Sage available. Put launcher options such as `-python` inside the wrapper, so argparse does not treat them as recorder options. The recorder checks the public `sage.version.version` metadata is exactly `10.10`, first executes `rhs-input.py` to record consistent right-hand sides, inserts those real-reference entries into the inputs, then executes `oracle-input.py` and records stdout. `rhs-probe.py` is recording-only and is never run by the target. It rejects stderr, missing IDs and unexpected top-level reference refusals. `generate.py` produces inputs only; `session.py` uses public mathematical APIs only. Golden outputs are extracted solely from actual real-reference execution. The exact source, raw JSON stdout, version, UTC time, platform and input/output SHA-256 are included. A second reference execution verifies byte-identical observations.

At the recorded base, 130 cases match and 20 are KNOWN: 36 integral-valued left/right solve-vector subcalls return ZZ instead of QQ. All 120 kernel observations, 200 consistent-solve defining equations and 160 inconsistent-solve refusals agree; matrix right-hand-side parents also agree.

`known.json` is a separate current-Sagebrush baseline, never an expected-value source. A known discrepancy is TODO/xfail only if its entire current observation matches that pinned baseline. An unexpected changed discrepancy fails; a complete fix passes with FIXED. The immutable reference golden is always used for correctness. Solution entries are certified independently and then omitted from the canonical comparison so different valid nonunique solutions remain acceptable. The independent equation assertion fires before the pinned parent-loss TODO can apply. A negative control negates nonzero solutions over ZZ, QQ and GF(5); each must be rejected.

CLEAN-ROOM: no reference source read. No reference installed modules, inspect/getsource, web source, source search snippets or implementation introspection were consulted.
