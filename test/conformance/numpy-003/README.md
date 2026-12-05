# NumPy scalar and zero-dimensional conformance 003

48 independently written acceptance rows exercise the public scalar methods
sum, mean, max, round, astype and item, reduction-result chaining, method
arguments, original scalar boxing, zero-dimensional array/indexing distinctions,
and four mixed int64/float64 scalar or zero-dimensional results. This is the
scalar-method and boxing path of issue #4153. Inputs are synthetic; no private
course material or identifiers are included.

The previous 173-row promotion/casting corpus and 126-row common-array corpus
were inventoried. Setup and expression ASTs, including alpha-renamed local
variables, have no identical programs. Feature review excludes another broad
promotion/casting lattice: the four mixed rows observe receiver/result boxing,
while astype rows use scalar or zero-dimensional receivers and actual method
arguments. The useful inventory is 48 rows, below the requested limit of 60.

## Original observations

The same observe.py executes against reference and target. It captures original
class module/name, dtype, shape, ndim and array/scalar/container kind BEFORE
numeric coercion or tolist. NumPy scalars are checked before Python builtins.
The observer never uses scalar .item() to encode another method's result.
Integer values, all metadata, signed zero, errors and ordered warnings compare
exactly. Floating values are encoded as binary64 bits after their original
scalar dtype is captured; float32 values embed exactly in binary64. NaNs use a
canonical marker; NaN payload agreement is not claimed. Complex components are
encoded separately. No numerical tolerances or result normalization are used.
An encoder failure aborts; a missing required observation cannot become KNOWN.

## Reference and target

The live reference is NumPy 2.5.1 with CPython 3.14.10. record.py asserts these
versions, Haswell BLAS with one thread, and no enabled AVX-512 dispatch. It needs
threadpoolctl 3.6.0 for runtime metadata. The recorder applies
OPENBLAS_CORETYPE=Haswell, OPENBLAS_NUM_THREADS=1, OMP_NUM_THREADS=1 and
NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR' before importing NumPy
and in the observation subprocess. Two independent final-recorder executions
produce identical golden bytes. An existing output file is never overwritten.

CPU metadata is allowlisted to architecture/model/topology. Machine paths,
hostnames, instruction Flags and raw feature maps stay out of public fixtures.
The original private CPU/runtime evidence is hashed; provenance.json states the
redaction and retains BLAS architecture/thread/dispatch policy. The committed
reference version agrees with catalog/python/numpy.json; no newer oracle was
substituted.

Target commit 9e9b0afbf66db4291f8555bac5d618fff93631c5 was freshly resolved
from master and pinned before work. Its committed Wasm pins were pending,
pointing to another Rust source. The recording therefore uses a fresh build
of the exact committed Rust source, all five modules bound by source and
length/hash, followed by fresh TypeScript and CLI builds. No product change is
part of this packet. Public CI and independent final review remain required.

## Current disposition

19 rows are exact complete observations. 26 rows are capability gaps: missing
scalar methods or unsupported required scalar method arguments. These provide
ZERO numerical agreement. Three additional rows return the same encoded number
with wrong scalar versus zero-dimensional ndarray boxing; these are behavior
gaps and are not counted as agreement. Every mismatch has the immutable real
golden and an exact current observation in KNOWN.json, an owning numpy work
item, and issue #4153. These are observed cases, not 29 distinct new bugs.

The normal harness requires every KNOWN to remain different from reference and
identical to its pinned current observation. Missing exemption, changed
observation, or newly conforming result fails for deliberate triage. Integrity
pins cover the cases, observer, recorder, golden and KNOWN files. Test controls
exercise unmarked mismatch, changed golden, KNOWN drift/missing exemption,
Python-int boxing, ignored method arguments, wrong zero-dimensional unwrapping,
available-but-wrong result and missing observation, then restore a green replay.

```sh
pnpm run build
node --test dist/test/conformance-numpy-003.test.js
python3 test/conformance/numpy-003/record.py --output new-recording.json
```

CLEAN-ROOM: no reference implementation source read, including vendored code.
Only public API execution/documentation and known Sagebrush-owned files were
used. Reference execution is unnecessary in CI; saved goldens remain immutable.
