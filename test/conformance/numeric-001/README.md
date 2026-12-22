# NumPy promotion and casting conformance: batch 001

173 stable `NP251-*` cases recorded by running NumPy 2.5.1 on CPython
3.14.10, rather than computing golden answers in Sagebrush. Cases prioritize
integer true-division promotion, weak and reflected scalars, typed/bytes/bool
construction, floor division and remainder signs, negative integer powers,
signed/unsigned comparison, floating-point error modes, casting and dtype
promotion. The small boundary corpus is explicit in `cases.json`.

`expected.json` is the real-reference output. `provenance.json` records versions,
CPU, environment, `numpy.show_config()`, `numpy.show_runtime()`, enabled dispatch
groups, package freeze and SHA-256 hashes. The installed repository oracle pins
are NumPy 2.5.1 and SciPy 1.18.1 (`.github/requirements-ci.txt`), and pandas 3.1.0
(`optional/pandas/tests/oracle-env.txt`). This batch exercises NumPy only.

The observer is executed unchanged by both runtimes. It preserves dtype, shape,
integer values, IEEE binary64 component bits (also after float32 conversion),
signed zero, exception class/message/phase and ordered warnings. NaN payloads
are canonicalized. No numerical tolerance is used. Encoder failures propagate
and fail the whole harness; they cannot be listed as a known product failure.
Each case resets NumPy's floating-point error state and uses a fresh scope.

Run after installing dependencies and fetching the source-matching wasm pins:

```sh
node scripts/wasm-fetch.mjs
pnpm run build
node --test dist/test/conformance-numeric-001.test.js
```

Every case, including each known failure, runs and asserts the reference answer.
`KNOWN.json` supplies Node test TODO annotations for current differences, retaining
observed actual output. A TODO applies only while the replay matches that
recorded observation exactly: any other result for a known case is a new
failure and stays red. A TODO
that starts passing is visible as an unexpected pass in TAP; remove that entry
when adopting its fix. The test never accepts a recorded buggy answer as golden.

To re-record, use an isolated CPython environment with exactly NumPy 2.5.1 and
`threadpoolctl` installed, then run from this directory:

```sh
OPENBLAS_CORETYPE=Haswell OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR' python3 record.py
```

`record.py` writes the recording environment's path as `<venv>/` and the host
name as `<recording host>` in `provenance.json`; keep these placeholders if the
metadata is ever edited by hand (public-text check).

`record.py` refuses a different NumPy version or active AVX-512 dispatch group.
NumPy 2.5.1's raw feature map also reports physical CPU features: the dispatch
intersection, not that raw map alone, determines the enabled loop families.
OpenBLAS is verified to report Haswell. CPU-specific uint32 float-cast behavior
is deliberately absent from this batch.

CLEAN-ROOM: no reference source read.
