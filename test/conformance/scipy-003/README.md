# SciPy odeint common-course conformance pilot

89 independently written synthetic public-API cases cover constant and scalar rates, two-component diagonal systems, oscillators, increasing/descending/repeated grids, args tuples, tfirst, empty/singleton grids, tolerances, full_output and input validation. Selection uses API usage metadata only; no course programs, identifiers or data are reproduced.

The immutable golden observations were recorded using real CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.0. The API catalog pins SciPy 1.18.0 while general CI requirements pin 1.18.1; this corpus deliberately follows the API catalog. Provenance records exact versions, CPU, NumPy configuration/runtime, Haswell BLAS, disabled AVX-512 dispatch and SHA-256 hashes. No target results or analytical solutions generate expected values.

Dtype, shape, container structure, info key names/status messages, warnings and errors compare exactly. Float solution values alone use each case's explicit rtol/atol: default 5e-7/5e-8, or 50 times explicit caller solver tolerances. These are conservative global envelopes for independent LSODA and RK numerical paths; maximum bounds are 5e-4/5e-5. Both-zero comparisons require the exact zero sign. NaN payloads are canonicalized; infinities compare exactly. The observer records full_output key names and the public message, never numerical work counters, step-size arrays or uninitialized arrays.

KNOWN.json freezes each current differing observation with a numeric-area work item. A still-different observation must match that snapshot exactly; drift fails. A corrected result that matches the reference under the declared policy passes with a KNOWN-resolved diagnostic. These are documented API gaps/refusals rather than new bug claims.

Run after building:

```sh
node --test dist/test/conformance-scipy-003.test.js
```

To intentionally re-record, use an isolated exact-version environment with OPENBLAS_CORETYPE=Haswell, OPENBLAS_NUM_THREADS=1, OMP_NUM_THREADS=1 and NPY_DISABLE_CPU_FEATURES="X86_V4 AVX512_ICL AVX512_SPR", then run `python test/conformance/scipy-003/record.py`. Review every changed golden and hash; normal CI never rewrites these files.

CLEAN-ROOM: no reference source read.
