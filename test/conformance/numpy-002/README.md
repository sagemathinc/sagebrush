# NumPy common-array conformance pilot 002

126 independently written cases cover linspace, array, meshgrid, concatenate,
vstack/column_stack, zeros, sum, matrix_power and eig. Selection used only API,
keyword and dtype usage metadata. No private curriculum code, identifiers, input
data or file names are included. This batch does not duplicate the earlier
promotion/casting or exact combinatorics corpora.

NumPy 2.5.1 is pinned by `catalog/python/numpy.json` and
`catalog/python/numpy-linalg.json`. Golden observations were obtained by running
that exact package in isolated CPython 3.14.10. `record.py` and `observe.py` are
runnable; the observer is unchanged between real-reference recording and target
replay. `provenance.json` records version, CPU, package freeze, Haswell OpenBLAS,
NumPy build/runtime configuration, disabled AVX-512 dispatch and fixture hashes.

The harness records array/scalar dtype, shape, nested values, sequence/container
types, exact exception class/message/phase and ordered warnings. NumPy scalar
types are handled before Python builtin numbers. Encoder failures abort the
harness rather than becoming target KNOWN failures. NaN payloads are canonicalized.
Signed zero compares exactly outside explicitly approximate numerical fields.

Only inverse and eigensystem numerical output fields have tolerances, stated
with a reason on each case. Dtype, shape and errors always remain exact. An
inverse uses rtol 1e-13, atol 1e-14. Eigensystem values/vectors use rtol 1e-12,
atol 2e-14 on small, well-conditioned inputs. All other fields compare exactly.
In approximate fields opposite signs of zero are mathematically equivalent.

Eigenpairs are canonicalized by ordering eigenvalues, normalizing each vector,
and making its first non-negligible coordinate positive real. Before any
rescaling, the observer records raw returned column norms aligned to that
same eigenpair order. These norms use rtol 1e-12/atol 2e-14, so a length
regression cannot be hidden by canonicalization. It also records the exact
result type name and reads the actual eigenvalues/eigenvectors named fields;
a plain tuple therefore fails. It also unpacks (`w, v = result`) and indexes
the result and records that it is a 2-tuple whose items are those same
fields, so a non-tuple class with only the two attributes fails too. Legacy numerical fields remain unchanged.
Canonicalization removes representation freedom only after this capture; it does not recompute or validate eig using
target NumPy. Canonicalization uses scalar Python operations, unchanged in both
runtimes. Only matrices with distinct eigenvalues, a singleton and an empty
matrix are included, avoiding arbitrary bases of repeated eigenspaces.

```sh
node scripts/wasm-fetch.mjs
pnpm run build
node --test --test-reporter=tap dist/test/conformance-numpy-002.test.js
```

Every current mismatch has a `KNOWN.json` entry naming its owning area, backlog
ID, reason and exact observed output. A KNOWN must still fail its reference
comparison and must still equal the pinned observation. A different failure,
or a now-correct result, is a red KNOWN-drift test, requiring deliberate triage.
The PR description lists **every** backlog ID. No product fixes are included.

To re-record in an isolated CPython environment with exactly NumPy 2.5.1 and
threadpoolctl installed, run in this directory:

```sh
OPENBLAS_CORETYPE=Haswell OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR' python3 record.py
```

The recorder verifies NumPy's version, Haswell BLAS and active dispatch groups.
Public CPU metadata omits the instruction Flags line; raw CPU hashes and the
omission are annotated. Machine paths and the runtime hostname are redacted.
The raw CPU feature mapping is kept privately and represented publicly by its
SHA-256; CPU model, runtime dispatch and BLAS profile remain public evidence.
Only enabled dispatch groups determine whether NumPy can choose an AVX-512 loop.
Reference execution is unnecessary in CI: the checked-in golden is immutable,
and its hashes are checked before testing.

CLEAN-ROOM: no reference source read.
