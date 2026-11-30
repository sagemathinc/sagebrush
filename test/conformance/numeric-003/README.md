# pandas construction and indexing: conformance batch 003

80 cases of Series dtypes and empty/null inputs, iloc/loc selectors and errors, scalar reductions, take, DataFrame extraction, copy isolation and attrs metadata.

The expected outputs were recorded by executing real pandas 3.1.0 on CPython 3.14.10
with NumPy 2.5.1. SciPy is pinned by `.github/requirements-ci.txt`; pandas is
pinned by `optional/pandas/tests/oracle-env.txt`. The explicit corpus has stable
fixture IDs in `cases.json`; `expected.json` contains only real-reference results.
`provenance.json` records exact versions, package freeze, CPU, NumPy configuration,
runtime, enabled dispatch groups, environment, recording time and fixture hashes.

The observer is identical for recording and replay. NumPy dtype, shape, scalar
dtype and IEEE binary64 component bits, integers, bools, strings, nested sequences
and dictionaries, pandas Series (dtype, name, index labels and values),
exception class/message/phase and ordered warnings compare exactly. Selector
cases return the raw selection, so a NumPy scalar's dtype and a selection's
labels are compared, not only its values. Signed zero is preserved; NaN payloads are canonicalized. No tolerance
is used. Encoder failures abort the harness instead of becoming product xfails.

```sh
node scripts/wasm-fetch.mjs
pnpm run build
node --test dist/test/conformance-numeric-003.test.js
```

Known current differences are TODO annotations in the Node harness, with exact
observations in `KNOWN.json`. Every TODO still executes and asserts the real
reference answer. A known test starting to pass appears as an unexpected pass
in TAP and its TODO should be removed with the fix. A TODO applies only while the
replay matches the recorded observation exactly: any other result for a known
case is a new failure and stays red.

The Sagebrush replay adds the checked-in optional pandas package to `sys.path`.
The reference recording does **not** add that path: its isolated CPython environment
imports the real installed pandas 3.1.0. This separation prevents recording the
implementation under test as its own oracle. The standard-library metadata and
public APIs are executed; no reference implementation source is read.

Re-record in an isolated environment with the exact reference version, NumPy
2.5.1 and threadpoolctl, from this directory:

```sh
OPENBLAS_CORETYPE=Haswell OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR' python3 record.py
```

`record.py` writes the recording environment's path as `<venv>/` and the host
name as `<recording host>` in `provenance.json`; keep these placeholders if the
metadata is ever edited by hand (public-text check).

The recorder requires Haswell OpenBLAS and no enabled AVX-512 dispatch group.
NumPy 2.5.1 also reports physical CPU features in its raw map: the dispatch
intersection determines which loop families are enabled.

CLEAN-ROOM: no reference source read.
