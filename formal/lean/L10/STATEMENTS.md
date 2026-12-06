# L10 — exact delayed-reduction batch limits

Source: master `1a5eeb979502b4cd70f93507da1ded97fbc36233`. The master tip was obtained from the GitHub commits/master API before the survey and statement review. This packet resumes that approved job after project interruptions; it does not claim this old pin is the tip at packaging time. The raw API response is retained with the original acceptance packet. This source publication records the commit, Rust module hashes and accepted archive digest in SOURCE_CHECK.json.

Statement review: CLEAR before proof authoring. The reviewed clarifications are included below.

## Actual extracted targets

- `engine/arith/src/nmod_poly.rs:58`, private `batch`.
- `engine/arith/src/nmod_mat.rs:91`, private `batch_len`.

Let $U=2^{128}-1$, $W=\mathrm{Usize.max}$, $S=(n-1)^2$. Both functions read only `Modulus.n`; the remaining reciprocal fields are unrestricted. The backend supports both 32-bit and 64-bit usize. Neither primality nor reduced inputs to the helper is assumed.

For $2\le n<2^{64}$ both functions terminate successfully, with the exact returned value
$$k=\min(\lfloor U/S\rfloor,C),$$
where $C=W$ for `batch` and $C=2^{30}$ for `batch_len`. In both cases:
$$1\le k\le C,\qquad kS\le U,\qquad k<C\implies (k+1)S>U.$$
These are contracts of the generated implementations, including checked cast/subtract/square/divide/min and final usize cast. At $n=1$, **both** functions return exactly $W$ through the zero-square branch; the matrix cap does not apply in that branch. No successful contract for $n=0$ is claimed.

For the actual returned $k$, $t<k$, $A\le tS$, $x<n$ and $y<n$:
$$A+xy\le(t+1)S\le kS\le U.$$
A generic finite-list corollary proves that the sum of at most $k$ products of reduced residues fits u128.

## Audited caller relationships, separate from proofs

`batch` is used only by `mul_classical` (line 69; call at 71). Its accumulator starts at zero, adds one product per iteration and resets when the count reaches k (lines 80-86).

`batch_len` is called at nmod_mat lines 30, 306, 538 and 638: triangular-solve dot products, update_row/elimination and matrix multiplication blocks. These four consumers use the same capacity condition. The packet proves the helper and natural accumulation bound; it does not extract and prove those callers. Their chunk/reset discipline and reduced-coefficient invariants remain obligations. `batch64` and u64 delayed sums are outside this packet.

No claim about full polynomial/matrix algorithms, coefficient/index bounds, poll counters, modular reduction correctness, allocation, raw pointers, SIMD, or floating-point behavior is made. A future whole-loop proof must establish reduced coefficients and the count/reset invariant before applying these lemmas.
