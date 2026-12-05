# SciPy scalar roots and basic linear algebra acceptance corpus

55 independently written synthetic cases were recorded twice in fresh real-reference processes using SciPy 1.18.1, NumPy 2.5.1 and CPython 3.14.10. All 55 observations were identical between recordings: 45 returned values and 10 documented input-validation/nonconvergence errors. Expected observations are never computed by Sagebrush or from analytical answers.

The governing pin is SciPy 1.18.1 in the current CI requirements, workflow and catalog's global upstream-name header. Older integrate/io catalog entries and odeint-003 use 1.18.0; those are legacy and are deliberately not followed here. The original version conflict and this decision are disclosed in provenance.

Cases cover brentq/root_scalar (23), solve (10), inverse (6), determinant (4), eig/eigvals (6) and least squares (6). Added contracts include direct imports, args and callback keyword closures, bracket direction and endpoint scalar results, explicit tolerances, failed convergence, RootResults attributes/type/keys/counts/status, vector and matrix RHS shapes, float32/complex64 preservation, transpose, ignored triangles selected by assume_a/lower, empty/singleton and invalid inputs, determinant scalar promotion, both left and right eigenvectors, least-squares residual containers/rank cutoffs and driver-dependent None values.

Every case is currently a capability gap on the frozen master: 0 exact agreements, 0 tolerance agreements and 55 KNOWN observations. The missing scalar-root APIs and scipy.linalg module are tracked by numeric-area issue 4155. KNOWN.json retains the exact current failure beside an immutable real golden; these are zero numerical agreements. An unchanged capability snapshot is accepted by the harness, an available-but-wrong or otherwise changed observation fails, and a correction matching the real reference is reported as KNOWN resolved.

The observer captures original Python type, NumPy scalar boxing, dtype, shape and container before extraction. Signed zero and nonfinite classes are preserved, with NaN payloads canonicalized. Exceptions retain type/message/phase; warnings retain ordered type/message. RootResults captures its original type, public isinstance contract, keys, root, iterations, function_calls, converged, flag and method. Counts and status metadata always compare exactly.

Eigenpairs with distinct eigenvalues are sorted by eigenvalue and each eigenvector is adjusted only by unit phase/sign, never divided by its norm. Original tuple arity and all original array types/dtypes/shapes are captured first. Original column norms remain separately visible in corresponding order. Live observer probes and ordinary-harness negative controls verify that vector scaling and incorrect original norms cannot be normalized away.

Only explicitly named numerical output fields use case-local tolerances. Root locations use relative 2e-12 and absolute 3e-12, covering default absolute termination accuracy while leaving all result metadata exact. Small well-conditioned double-precision LAPACK fields use relative 2e-13 and absolute 2e-14; single-precision fields use relative 3e-6 and absolute 3e-7. These bounds do not exempt dtype/shape/container, warnings/errors, integer ranks, status or counts. Both-zero comparisons require the identical zero sign; nonfinite classes must agree. Because all target APIs are currently unavailable, no numerical target accuracy is asserted by these proposed acceptance envelopes.

The 220 prior combinatorics, user-guide and odeint cases were inspected at their actual repository locations. No normalized setup/program duplicate occurs. Existing broad user-guide examples remain separate; the new cases add the kwargs, dtype, returned-metadata and LAPACK contracts above.

After a normal source-matching build, run:

```sh
node --test dist/test/conformance-scipy-004.test.js
```

The ordinary harness checks golden order/count and hashes for cases, observer, recorder and expected output, plus the target KNOWN hash. Validation used 14 negative controls: unmarked mismatch/missing exemption, changed golden, KNOWN drift, available-but-wrong result, missing observation, RootResults status/counts, array shape/dtype, scalar boxing, eigenvector scaling/norm-only corruption, zero sign and nonfinite class. Every mutation failed. Unchanged-real-golden and one-ulp root positive controls passed; the restored unmodified baseline passed 56 tests. Simulated-availability controls are harness checks, not target numerical agreements.

To record deliberately in an isolated exact-version environment, set Haswell BLAS with one thread and disable the AVX-512 dispatch groups as specified in provenance. Set SAGEBRUSH_SOURCE_COMMIT to the frozen source commit, then run the recorder with explicit separate --out and --raw destinations twice in fresh processes. Preserve both captures before reviewing any fixture changes. Normal CI never records. Public provenance retains CPU identity, active dispatch, versions and hashes; raw CPU features are represented by canonical JSON SHA256, the lscpu child uses C locale and omits its instruction Flags row, runtime paths/hostname are redacted, and original raw captures stay outside repository files.

Provenance limitation: the measured threadpool snapshot was taken before the cases and contains NumPy OpenBLAS (Haswell, one thread). SciPy linalg loads lazily, and its later-loaded BLAS pool was not separately sampled. The Haswell/single-thread environment was enforced for both real recordings; a measured SciPy-pool claim is deliberately not made. The original captures and recorder hash remain unchanged.

Clean-room disposition required: A routine NumPy configuration warning automatically displayed one internal warning-emission source line in private diagnostics. No reference implementation file was intentionally opened or searched, and no numerical algorithm implementation was inspected or used. This exception needs coordinator disposition; strict no-source-read compliance is not self-certified. No private course code, data or identifiers.
