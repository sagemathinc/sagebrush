# nu.cone-sdp-ipm: semidefinite programs by a primal-dual interior point method

In our own code (engine/, lib/) nothing solves semidefinite programs: grep for "semidefinite", "interior point",
"SDP" finds only unrelated hits. Used from the engine: the dense product of `sagebrush-nd` (`Kernel::gemm_*`).

## 1. Problem
Blocks k = 1..K, each `Dense(n_k)` (symmetric n_k x n_k) or `Diag(n_k)` (n_k scalars). <A, X> = trace(AX), n = sum n_k.

    (P)  minimise <C, X>   subject to  <A_i, X> = b_i (i = 1..m),  X psd
    (D)  maximise b'y      subject to  S = C - sum_i y_i A_i psd

"psd" for a `Diag` block means every entry >= 0. Notation: A(X) = (<A_i, X>)_i, A*(y) = sum y_i A_i, p* and d* the
optimal values, ||.|| the Frobenius norm, λmin the least eigenvalue.

## 2. Input and errors
`Problem::new(blocks, b, entries)`; an entry is (matrix, block, row, column, value), matrix 0 = C, i = A_i, the rest
from 0. An off-diagonal element is given in one triangle, or in both with equal values. `read_sdpa` reads the SDPA
sparse format; that format's problem is ours with C = -F_0, A_i = F_i, so its optimum is **minus** our objective.

| Error | When |
|---|---|
| `Empty` | no block, no constraint, a block of size 0 |
| `BadIndex` | no such matrix, block, row or column; off the diagonal of a `Diag` block |
| `NotFinite`, `OutOfRange` | NaN or infinity; a nonzero outside 1e-100..1e100 |
| `Unsymmetric`, `Duplicate` | the triangles disagree; the same position twice |
| `Dependent { index, distance }` | the first A_index that is 0 or dependent on the earlier A_i modulo the prime 2⁶¹ - 1 (then `distance` is 0). Exactly dependent A_i are always refused, at the first dependent index or, by accident, at an earlier one; independent ones are refused in this way only by accident. Or: the first one for which a combination of them was found at a distance of at most 1e-9 from A_index / norm (then `distance` is that number). Section 4 says what is proved about it. Consistent dependent constraints are refused too, not removed |
| `Memory { needed, cap }` | estimate 8(2m² + 18 Σ n_k² + 6 max n_k²) + 200 nnz + 1024 K + 16 MiB (an estimate, not a bound: a peak 7 % above it was measured, RESULTS.md) above `memory_cap`, if the caller sets one, or a dense block above 65536 (2¹⁶: positions in a block are kept in 32 bits). The rigorous functions need 48 n_k² bytes for the largest block |
| `OutOfMemory` | the system refused the memory for a large matrix. Smaller vectors (as long as a `Diag` block, or m) are allocated without this check: if the system refuses one of those, Rust's allocator **aborts the process** |
| `Cancelled`, `BadArgument`, `Syntax { line }` | as named |

`tolerance` is in 1e-12..1e-2. The cancel check is asked at least once per block column of a factorization, per group
of 96 columns of a product, per Lanczos step, and, in the passes over all blocks for every A_i, per A_i or per 64 blocks. Other steps
are not divided so finely (the sort of all data elements for the Gram matrix is one step), and no longest silence is promised.

## 3. Output and statuses
X, y, S, <C,X>, b'y, the measures, the status, a certificate if infeasible, and `primal_interior`, `dual_interior`.
X, y and S are finite, X and S are exactly symmetric, and their Cholesky factorizations completed. (An iterate is only
kept as the best one if ||X||, ||S|| in the given units are in 1e-280..1e280 and |y_i| <= 1e280; if there is none, or its
factorizations don't complete in the given units, the starting point is returned.) The objectives and measures are not
covered by this: with data near the ends of the accepted range they can overflow to infinity or NaN. With a_i = ||A_i||,
β = ||(b_i/a_i)|| (1 if b = 0), γ = ||C|| (1 if C = 0):

    primal residual  rp = ||((<A_i,X> - b_i)/a_i)|| / β        dual residual  rd = ||C - A*(y) - S|| / γ

DIMACS errors: e1 = ||A(X)-b||/(1+max|b_i|), e2 = max(0, -λmin(X)/(1+max|b_i|)), e3 = Σ_blocks ||C-A*(y)-S||/(1+max|C|),
e4 = max(0, -λmin(S)/(1+max|C|)), e5 = (<C,X>-b'y)/(1+|<C,X>|+|b'y|), e6 = <X,S>/(same). e2 and e4 are reported as 0
because the factorizations completed; that is numerical, a least eigenvalue of about -1e-15 ||X|| would pass. (Where the
change to the original units spoils the factorization, up to 1e-11 ||X|| is added to the diagonal until it completes,
before anything is measured.)

The residuals <A_i,X> - b_i and C - A*(y) - S, the objectives, <C,X> - b'y and <X,S> are evaluated in twofold precision
(Ogita, Rump, Oishi 2005, Dot2) for the X, y, S returned. A sum of N products then has an error of at most
u|sum| + γ_N² Σ|terms| without underflow, u = 2⁻⁵³, γ_N = Nu/(1-Nu) (their Proposition 5.5). So the rounding errors
that are in y and S themselves are seen. S is rounded to doubles: with a large ||S|| rd can't be below about
1e-16 ||S||/γ, and a smaller tolerance is then not reached.

**The tolerances hold** when rp, rd, e1, e3, |e5|, |e6| are <= `tolerance` (1e-8), and the gaps |<C,X>-b'y| and <X,S>
are also <= tolerance (min(1, βγ) + |<C,X>| + |b'y|), so that a small objective doesn't hide behind the 1.

* `Optimal`: the tolerances hold, interior points were found on **both** sides (`primal_interior`, which is
  numerical evidence, and `dual_interior`, which is proved), and with them an interval [L, U] for the optimal value such that the smallest interval holding L, U,
  <C,X> and b'y is not longer than 10 tolerance (min(1, βγ) + |<C,X>| + |b'y|). L is proved, U is numerical (section 5).
* `IllPosed`: the tolerances hold, the rest does not: an interior point was not found on some side, or the interval is
  too long. The values are those of a problem near the given one (it differs by the residuals), and can be wrong for the
  given one, also when the residuals are at the level of rounding errors.
* `PrimalInfeasible`: `y` with b'y = 1 (up to the rounding of the y_i; within 1e-6 unless `proved`, when b'y > 0 is what counts) and -A*(y) + shortfall·I psd. `proved` = shown with all rounding
  included that no feasible X exists. With `proved: false` the problem **can be feasible** (section 6). Never returned
  with `proved: false` beside an X that has rp, e1 <= tolerance.
* `DualInfeasible`: X positive definite (its Cholesky factorization completed), <C,X> = -1 (up to the rounding of the
  elements of X, within 1e-6), ||(<A_i,X>/a_i)|| <= shortfall. Never proved; never returned beside
  y, S with rd, e3 <= tolerance.
* `Stalled`, `IterationLimit`: no claim. The best iterate (or the starting point, see above), with its measures.

The shortfalls are at most the tolerance in scaled units: β·shortfall for `PrimalInfeasible`, γ·shortfall for
`DualInfeasible`. For the latter this is tested on the X that is returned, with the shortfall evaluated from the given data.

## 4. Method
Data scaled so that every A_i, b and C have norm 1. Infeasible start X = ξI, S = ηI, y = 0. Each iteration: the HKM
direction from M Δy = rhs with M_ij = <A_i, X A_j S⁻¹>, dense Cholesky with refinement (a relative shift of the
diagonal up to about 1e-9 if a pivot fails); affine predictor, Mehrotra corrector with ΔX_a ΔS_a; separate steps from a Lanczos
estimate, then confirmed by Cholesky, times 0.8 until it completes.
* ΔX is refined through M (up to three rounds) so that A(ΔX) = r_p; changes then have the form X(..)S⁻¹ and do no
  harm where X is nearly singular. What drift remains in A(X) is removed with the Gram matrix's factor, as far as a
  tenth of the way to the boundary.
* If the run stalls, a second one starts from the first iterate with a small primal residual and keeps this residual
  instead of reducing it. If (P) has no interior its perturbation still has one, and S stays smaller.
* The iteration goes on after the tolerances hold until the conditions of `Optimal` hold too, or it stalls; without an
  interior point on some side it ends when both residuals are below 1e-5 tolerance.
* The best iterate of both runs is returned; S is replaced by C - A*(y) when that is positive definite
  and the tolerances hold with it.

The constants of the start (after Toh, Tütüncü, Todd; data of norm 1; the factor 10 in front of each is our own, not theirs): for a dense block of order n with q_i the norm of A_i in
it, c that of C, ξ = 10 √n max(1, √n max_i (1+|b_i|)/(1+q_i)), η = 10 √n max(1, (1+max(q_i, c))/√n); for a diagonal block
10 max(1, max_i (1+|b_i|)/(1+q_i)) and 10 max(1, (1+max(q_i, c))/√n). Centering σ = (<X+αΔX_a, S+βΔS_a>/<X,S>)^e, at least
1e-6, with e = max(1, 3 min(α,β)²), or 1 once <X,S>/n <= 1e-6. Steps are 0.9 + 0.09 min(α,β) of the way to the boundary, with the
α, β of the step before (0.9 at first), at most 1.

M is formed block by block, for each A_i the cheapest of three ways (whole product, needed elements, double sum over
nonzeros).

**Independence of the A_i** (`depend.rs`), decided for the given doubles, before the iteration. The steps
treat the A_i before the first one that is 0; if none of these is refused, that one is.
1. The Cholesky factorization of G - s I, G the computed Gram matrix of the scaled A_i, N the largest number of elements of
   an A_i, s = 1e-9 + 4 m (m + N + 20) u. If it completes, the least eigenvalue of the exact G is above 9e-10: the error of the
   factorization is about m² u in norm (as in section 6), that of the elements of G at most about m (N + 5) u. Then every
   A_i is at least 3e-5 away from the span of the others, and nothing else is done. This is the usual case.
2. Otherwise the rank modulo the prime p = 2⁶¹ - 1; a double is a fraction with a power of 2 below, so it has an exact
   residue. The rows are first multiplied by the matrix (x_k^c), c = 1..m, with a fixed pseudorandom x_k for each position k.
   **If A_1..A_k are exactly dependent, they are dependent modulo p too, so exactly dependent A_i are always refused**, at the first
   dependent index or an earlier one. (Clear the denominators and common factors of the relation: some coefficient is not 0 modulo p.
   If p divides the coefficient of A_k, the relation modulo p is one between earlier A_i: (1, 1), (1, 2⁶¹), (0, 1) is refused at the
   index 2, though only A_3 is dependent.) The converse is not proved: independent A_i can be refused by accident, with the distance 0, in two ways. (a) p divides all the minors in
   question: the rows (0, 0, 1, 1), (0, 0, 1, 2⁶¹) are equal modulo p. (They get to this step only when step 1 fails, for instance
   beside a nearly parallel pair.) (b) The x_k are roots of the determinant of the product. By Cauchy and Binet that is the sum
   over the sets K of m positions of (minor of A in the columns K)·(product of the x_k, k in K)·(Vandermonde determinant of
   these x_k). Each monomial in the term of K contains exactly the x_k with k in K, so terms of different K don't cancel, and
   the polynomial is not zero if some minor is not. Its degree is m(m+1)/2, so for random x_k the probability is at most
   m(m+1)/(2p), 2.2e-11 for m = 10⁴. The x_k are fixed, so this is a heuristic for data that were not chosen against them.
3. Then a Cholesky factorization of the Gram matrix column by column. Where a squared pivot is below 1e-6, A_k minus its
   projection on the earlier ones is computed as a combination of the given A_i in twofold precision (31 digits), with
   refinement; if its norm is at most 1e-9 ||A_k||, A_k is refused, and if not, this rest with norm 1 takes the place of A_k in the
   basis, so the basis stays well conditioned. A `distance` above 0 is the norm of a combination that was really formed, so the true
   distance is not larger, up to about 1e-31 times the size of the terms. It is the true distance up to rounding as long as the
   distances of the few nearly dependent A_i that build on one another have a product well above 1e-22 (an estimate). Below that a distance
   under 1e-9 may be missed, and the problem is accepted, unless the dependence is exact.

Nearly parallel A_i that are accepted are still hard for the iteration: such a problem usually ends as `IllPosed` or `Stalled`.
The steps 2 and 3 cost O(m³ + m nnz), and O(nnz + m²) more for each A_k with a small pivot.

**Cost** per iteration O(Σ_k (m n_k³ + m² n_k²) + m³) at worst; for sparse A_i the first two terms shrink to
about Σ_i min(r_i n², ...) + m·nnz, r_i the number of nonzero rows. Memory: see the table. One thread.

## 5. What `Optimal` rests on
**Theorem** (strong duality). If (D) has y0 with S0 = C - A*(y0) positive definite, then p* = d* (both +∞ if (P) is
infeasible). If (P) has a positive definite feasible X0 and the A_i are independent, then p* = d* too.

*Proof.* p* >= d* since <C,X> - b'y = <X,S> >= 0. First case: L = {(A(X), <C,X>+s) : X psd, s >= 0} is a closed cone:
if the points for (X_j, s_j) converge, <S0,X_j> = <C,X_j> - y0'A(X_j) is bounded above, so the X_j are bounded, and
limits of subsequences give the limit point. Let v < p* be real. (b, v) is not in L, so some (w, τ) has
w'b + τv < 0 <= w'A(X) + τ(<C,X>+s) for all X psd, s >= 0. Hence τ >= 0 and A*(w) + τC psd. If τ > 0, y = -w/τ is
feasible with b'y > v. If τ = 0, y0 - λw is feasible for λ >= 0 with value -> +∞. So d* >= v for each v < p*.
Second case: L = {(A*(y)+S, b'y-s) : S psd, s >= 0} is closed: if the points for (y_j, S_j, s_j) converge, then
<X0, A*(y_j)+S_j> = b'y_j + <X0,S_j> converges while b'y_j is bounded below, so the S_j, then A*(y_j), then (by
independence) the y_j are bounded, and so are the s_j. For v > d*, (C, v) is not in L; separate: some (W, τ) has
<W,C> + τv < 0 <= <W,A*(y)+S> + τ(b'y-s) for all y, S, s. So W is psd, τ <= 0, A(W) = -τb. If τ < 0, X = W/(-τ) is
feasible with <C,X> < v. If τ = 0, X0 + λW is feasible with value -> -∞. So p* <= v. ∎

So a duality gap is possible only if neither side has an interior point. Small residuals alone say little about the value:
for a feasible X* the value of y is b'y = <A*(y),X*> = <C,X*> - <S,X*> - <R,X*> with R = C - A*(y) - S, so b'y can lie
above <C,X*> by as much as ||R|| ||X*||. This counts with the size of X*, which the returned X does not show. For A = (-1, 5·10⁵, -5·10⁴), b = -7·10⁴,
c = (1, -499992, 50006), x >= 0, there are x, y, s with ||x|| < 7, rd = 4.5e-10, a relative gap of 2e-9 and the value 70008; the
optimal value is 70000, at x = (70000, 0, 0). `Optimal` therefore compares the objectives with two bounds.

* `dual_interior = Some(y)`: C - A*(y) positive definite is **proved** (section 6) for the exact data. Then p* = d*.
* `primal_interior = true` is **numerical evidence, not a proof**: some iterate, moved towards A(X) = b, passed the
  Cholesky factorization with a margin of 2d + 1e-14 ||X||. Here d = |G^(-1/2) r| is the distance (Frobenius norm) of X from
  the affine set A(X) = b, computed from the residual r of the given data (twofold precision) and the Cholesky factor of the
  Gram matrix G. The factor 2 allows for the error of that factor: with an estimate of ||G⁻¹|| by the Lanczos method,
  1e-15 (m+10) ||G⁻¹|| <= 1/2 is required, or else no interior point is reported. (So nearly parallel A_i, from an angle of
  about 2e-7 for m = 2, end as `IllPosed` at best.) These error bounds are estimates, not verified.
* L = b'z rounded down, z on the segment from y to `dual_interior`, with C - A*(z) **proved** psd: L <= d* <= p*.
* U = <C,Z> plus the margin, Z on the segment from X (moved onto A(X) = b) to the interior point of the X side, again moved
  onto A(X) = b and positive definite with that margin. If the distance from
  A(X) = b is below the margin, there is a feasible point with a value <= U. **This is not proved.**

So when a problem ends as `Optimal`, p* >= L is a theorem, and p* <= U holds as far as U can be trusted; then both
objectives differ from p* by at most 10 tolerance (min(1, βγ) + |<C,X>| + |b'y|).

**Not claimed**: anything about the distance of X and y from optimal points, or about the error of the values under the
other statuses.

## 6. The rigorous functions
Every number is proved for the exact input doubles, under IEEE 754 double arithmetic with rounding to nearest.

**`least_eigenvalue_bound`** (and inside the others). Let Ã be symmetric with positive diagonal. Rump 2006, Theorem
2.3 with its underflow term: if the ordinary Cholesky factorization of Ã completes, then
λmin(Ã) >= -c, c = κ/(1-κ)·trace Ã + 3n(2n + max ã_ii)·η, κ = (n+1)u/(1-(n+1)u), u = 2⁻⁵³, η = 2⁻¹⁰⁷⁴.
We factor Ã = F - s I with the diagonal rounded, so F = Ã + E, E diagonal, and λmin(F) >= -c + min e_ii, evaluated with
every operation moved one double to the safe side. A symmetric matrix within R (elementwise) of F has λmin
at least λmin(F) - (largest row sum of R). The factorization is our own loop with separate products and subtractions.
-∞ is returned when nothing was shown (NaN, overflow).
The bound of `least_eigenvalue_bound` is below the eigenvalue by about 1e-9 of its size, on purpose (the shift s is taken that much
below an estimate): for the 1 x 1 matrix (-1) it is -1.000000001. `lower_bound` inherits this for a dense block with a negative
least eigenvalue, times t_k (-96.0000001 where -96 is exact); for `Diag` blocks only the last digits are lost.

**`lower_bound(y, t)`**. D = C - A*(y) is enclosed elementwise; d_k <= λmin(D_k) as above. For a feasible X with
trace X_k <= t_k: <C,X> - b'y = <D,X> >= Σ trace(X_k) min(0, d_k) >= Σ t_k min(0, d_k). So b'y + Σ t_k min(0, d_k), rounded
down, bounds <C,X> from below (Jansson, Chaykin, Keil, Theorem 3.2 with traces in place of n·λmax). The caller vouches
for the t_k. If they hold for an optimal X, the bound is one for p*. t_k = ∞ is allowed.

**`lower_bound_from_interior(y, inner)`** needs no t_k: it takes z = (1-t)y + t·inner with t = 0, 1e-14, 6e-14, ..., 1
until C - A*(z) is proved psd; then b'z <= d* <= p*. With `dual_interior` as `inner` the search ends with a finite bound
(at t = 1 z is `inner` itself). Jansson's Algorithm 3.1 (which solves perturbed problems) is not implemented.

**`prove_primal_infeasible(y)`**: b'y > 0 and -A*(y) psd are both proved; a feasible X would give 0 < b'y = <A*(y),X> <= 0.
A singular -A*(y) is only recognised when the singularity comes from rows of zeros.

**What an unproved certificate says.** Primal: X feasible => 1 = b'y = <A*(y),X> <= shortfall·trace X, so
trace X >= 1/shortfall. Dual: y feasible => 0 <= <S,X> = -1 - Σ y_i<A_i,X>, so ||(y_i a_i)|| >= 1/shortfall. These hold for
exact arithmetic; the shortfalls include an allowance for rounding that is not verified. So a problem whose feasible points all have trace above
1e8 (scaled) can be called infeasible: X11 - 1e-9 X22 = -1 with C = 0 is, with `proved: false`. (What is returned depends on
C: with C = I the same constraint ends as `Stalled`.) This also happens to problems with
strictly feasible points on both sides when their data are badly scaled (RESULTS.md).

## 7. Limits
* **A feasible problem without an interior point on one side is meant to end as `IllPosed` or `Stalled`**, even when it has
  no gap and the values are right. `Optimal` is excluded by proof when the y side has none, because `dual_interior` is
  proved. When the X side has none it is excluded only by the numerical test of section 5; a false `primal_interior` was
  not seen (RESULTS.md), but none of this is a proof. Such problems are common: a free variable written as x⁺ - x⁻,
  constraints that force an x_i or a diagonal element to 0, redundant inequalities that are always tight. The same happens
  when an interior point exists but is too thin to be found in double precision, or when the bounds stay too far apart: minimise
  Σ c_i x_i, Σ x_i = 1, x >= 0, the c_i a permutation of 1..n, ends as `Optimal` for n = 3000, but as `IllPosed` after 183
  iterations for n = 10000, with interior points on both sides and the right value 1. **`IllPosed` is common on ordinary small
  problems too**: 3190 of 8000 random integer linear programs that have an optimum (RESULTS.md). A caller has to expect it.
* A feasible problem can end as `PrimalInfeasible` with `proved: false` when all its feasible X are large in scaled units,
  which bad scaling of the variables is enough for. Only `proved: true` excludes feasible points. In the same way a problem with a
  feasible y can end as `DualInfeasible`, which is never proved, when all its feasible y are large in scaled units: minimise -x1,
  1e-9 x1 + x2 = 1, x >= 0 does, though both sides have strictly feasible points and the optimal value is -1e9.
* Data spread over very many orders of magnitude are accepted (1e-100 to 1e100) but often end as `Stalled`.
* When (P) or (D) has a very thin interior the run often stalls with errors between 1e-8 and 1e-4 (RESULTS.md, families
  hinf, gpp, control, qap). Tolerances below 1e-8 are accepted but often not reached, and can't be when ||S|| or ||X|| is
  large (section 3).
* A gap or infeasibility smaller than the tolerance, relative to the data, is not seen.
* Weakly infeasible problems have no certificate; they end as `Stalled` or `IllPosed`.
* No use of sparsity in X, S or M; X, S, M are dense. Dense blocks above 2000 and m above 4375 were not run.
* No low-rank method, no attainment claim, no parallel code.
* **wasm32**: the engine's own `sagebrush-nd` has the crate types `rlib` and `cdylib` and defines a `panic_handler` there, which
  collides with the one of std, so this crate does not compile for wasm32 against it. Both must go: without the handler alone the
  `cdylib` does not build. In the copy in base/, which has only `rlib` and no handler, it compiles. There sizes that overflow a
  32-bit `usize` give `OutOfMemory`, and a product of large blocks asks the cancel check as in section 2.
