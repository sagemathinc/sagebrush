# nu.cone-socp-ipm: second-order cone programs by a self-dual interior point method

## 0. What the engine already has

Nothing for cone programs. A search of `engine/` and `lib/` for "socp", "second order cone", "interior point",
"linprog", "quadprog" and "coneprog" found no solver of this kind. `engine/nd/src/chol.rs` has a dense Cholesky
factorisation; no sparse LDL' was found. This pack uses std only, none of the engine crates.

## 1. The problem

Given `c` in R^n, `G` (m x n, sparse), `h` in R^m, `A` (p x n, sparse), `b` in R^p and a cone K in R^m:

    (P) minimise c'x           subject to G x + s = h,  A x = b,  s in K
    (D) maximise -h'z - b'y    subject to G'z + A'y + c = 0,      z in K* = K

K is a product, in the order of the rows of G, of

- `NonNeg(k)`, k >= 0: all k entries >= 0;
- `Soc(k)`, k >= 1: (t, u) with t >= ||u||, t first; `Soc(1)` is t >= 0;
- `Rotated(k)`, k >= 2: (u, v, w) with 2uv >= ||w||^2, u >= 0, v >= 0.

`||.||` is the 2-norm everywhere. n, m, p may each be 0. Rows of A may be redundant or contradictory.

### Input
`solve(&Problem, &Options, cancel) -> Result<Solution, Error>`. Matrices are compressed by columns (`Csc`); rows within a
column in any order, no repeated position, explicit zeros allowed. All data must be finite doubles.

| option | default | allowed |
|---|---|---|
| `max_iter` | 100 | any |
| `tol` | 1e-8 | [1e-12, 1e-2] |
| `nearly_tol` | 1e-5 | [`tol`, 0.1] |
| `max_factor_entries` | none | the caller's limit, any; the blocks that hold the factor take at most twice as many numbers of 8 bytes |

### Errors
`Dimension` (lengths of c, h, b against G, A), `BadCone` (`Soc(0)`, `Rotated(0)`, `Rotated(1)`, dimensions that do not sum to
the rows of G), `BadMatrix` (inconsistent arrays, index out of range, repeated entry), `NotFinite`, `BadOption`, `TooLarge`
(a dimension or number of entries above 2^29, where the indices of 32 bits end; the factor above the caller's limit or 2^63 bytes, 2^31 on 32-bit
targets, the most that one array can have; or not enough memory), `Cancelled`, `Internal` (a broken invariant; none was seen).

*Memory.* `Size::plan_bytes` bounds what the ordering holds and `Size::solve_bytes` what the solution holds, from N, E (Section 6) and the size of
the factor; src/size.rs derives them. On random problems the bounds were 1.8 to 5 and 1.2 to 3.3 times the measured peak. Before each of the two parts
its bound is requested once, in one piece, which is given back at once; if the request is refused, the result is `TooLarge`. Another
program can take the memory in between, and a system that promises more memory than it has (as Linux does by default) refuses only absurd
requests. In a WebAssembly module nothing is requested: there the host admits a call by the same bounds. `Csc::from_triplets` asks in
the same way; `Csc::zeros`, which has no error value, then leaves `colptr` empty, and `solve` refuses that matrix.

`plan` and `solve_planned` are `solve` in two parts, with the same result: the first gives the order of elimination and the size of
the factor (`Size`), the second takes them.

`cancel` is polled by work in every part: about every 10 to 50 ms. Sorting and copying whole arrays are single steps; the longest time
between two polls that was seen in WebAssembly, on a loaded machine and with 400 000 rows, was about 0.2 s. The first `true` ends the call with
`Cancelled`.

## 2. The result

Everything reported is recomputed at the end from the caller's data and the returned vectors, with sums and products
carried in double-double (norms and quotients in ordinary doubles, so a limit in the table holds up to a relative error of
about k 1e-16 for a norm of k terms).

Let `P = ||(Gx + s - h, Ax - b)||`, `D = ||G'z + A'y + c||`, `gap = s'z`, `pobj = c'x`, `dobj = -h'z - b'y`,
`g = max(s'z, |pobj - dobj|)`. "Each row within its own limit" means that
|(Gx + s - h)_i| <= t (1 + |h_i|), |(Ax - b)_i| <= t (1 + |b_i|) and |(G'z + A'y + c)_j| <= t (1 + |c_j|) for all i and j,
with t = `tol` or `nearly_tol`.

| status | what holds |
|---|---|
| `Optimal` | s, z in K; P <= tol (1 + \|\|(h, b)\|\|); D <= tol (1 + \|\|c\|\|); g <= tol or g <= tol max(\|pobj\|, \|dobj\|); each row within its own limit |
| `PrimalInfeasible` | z in K; h'z + b'y = -1 (within 1e-9); \|\|G'z + A'y\|\| <= tol. x and s are empty |
| `DualInfeasible` | s in K; c'x = -1 (within 1e-9); \|\|(Gx + s, Ax)\|\| <= tol. y and z are empty |
| `NearlyOptimal`, `NearlyPrimalInfeasible`, `NearlyDualInfeasible` | the same with `nearly_tol` |
| `Stalled` | no claim. The best iterate and its errors; s, z in K |

- The limit for each row is stricter than entry.json, which compares only the norms. With the norms alone one bound of 1e8 in
  h allows an error of 1 in every other row, and small infeasible linear programs were called `Optimal`.
- `g` is stricter than s'z alone: with large x or y the two can differ through the residuals.
- "In K" is meant exactly, not up to rounding: Section 5.
- x, s, y and z always have finite entries, and the lengths n, m, p, m unless the table says that they are empty.
- For the statuses `Optimal` and `NearlyOptimal` both objectives, s'z, P, D and the norms of the data must be finite
  numbers. If one of them overflows (with an objective such as 1e310 - 1e310, or a norm of (h, b) above 1.8e308) the status
  is `Stalled`, and the numbers concerned are reported as NaN or infinite. If overflow leaves no usable iterate, `Stalled`
  returns the point x = s = y = z = 0 with its errors.
- The objectives of a certificate are +inf (primal infeasible) or -inf (dual infeasible); its gap, and the residual of
  the side that is empty, are NaN. Otherwise `ray_value` is NaN.
- A status other than `Stalled` also requires the same error, measured on the internally scaled problem, to be within its
  tolerance (up to a factor 1.001). A point returned with a weaker status can therefore meet the limits of a better one.
  So `x >= 1e9` is not called infeasible on account of z = 1e-9, whose residual is 1e-9.
- If both problems are infeasible, either certificate may be returned.
- `stop` says why the iteration ended: `Converged`, `NoProgress`, `IterationLimit`. It can end with `NoProgress` and
  still have reached `Optimal`; and with overflowing data it can end with `Converged` and be `Stalled`.
- `tol` may be as small as 1e-12, but that is often not reached; the status then is a weaker one.

## 3. Method

1. Rotated cones are mapped to Q_k by (u, v) -> ((u + v)/sqrt 2, (u - v)/sqrt 2), which is orthogonal and its own inverse.
2. Rows and columns of [A; G] are scaled by Ruiz's iteration, with one factor for all rows of a cone Q_k, and then c and
   (h, b) to largest entry about 1. All factors are rounded to powers of two, so this scaling does not round (unless a
   number leaves the range of doubles).
3. Iteration on the homogeneous self-dual embedding with tau, kappa: Nesterov-Todd scaling W, affine direction,
   sigma = (1 - alpha_aff)^3, combined direction with Mehrotra's correction, step 0.99 of the way to the boundary, at
   most 1. The starting point is that of the CVXOPT report, Section 7.3, or s = z = e if that one is very large.
4. Per iteration one factorisation of

       K = [ 0  A'  G' ;  A  0  0 ;  G  0  -W^2 ]   plus  diag(d, -d, -d),  d = 1e-7,

   with every cone in the sparse form of Section 4, and three solves with iterative refinement against K without d.
5. The ordering is an approximate minimum degree ordering, computed once; the LDL' is supernodal and has no pivoting. The
   sign of each pivot is known; a pivot with the wrong sign or below 1e-13 is replaced by +-1e-7 and counted
   (`replaced_pivots`).

Redundant rows of A need no detection: d keeps the factorisation going and refinement reduces its effect.
Contradictory rows lead to a certificate y with A'y = 0, b'y = -1.

## 4. Two differences from the papers

**Every cone Q_k enters by a diagonal plus rank-two form**, not only those with k > 50, and the splitting is not that of
the ECOS paper. W^2 = eta^2 (2 w w' - J) with w = (w0, w1), w0^2 - ||w1||^2 = 1. Let e = w1/||w1|| (any unit vector if
w1 = 0) and l = (w0 + ||w1||)^2 >= 1. Then

    W^2 / eta^2 = I + u u' - v v',   u = sqrt((l - 1)/2) (1, e),   v = sqrt((1 - 1/l)/2) (-1, e).

*Proof.* 2ww' - J maps (1, e) to l (1, e) and (-1, e) to (1/l)(-1, e): the first entry of the first image is
2 w0 (w0 + ||w1||) - 1 = w0^2 + ||w1||^2 + 2 w0 ||w1|| = l, and the others follow in the same way with
(w0 - ||w1||)(w0 + ||w1||) = 1. On vectors orthogonal to both it is the identity. The right-hand side has the same
eigenvectors and eigenvalues: 1 + ||u||^2 = l, 1 - ||v||^2 = 1/l, and 1. QED

Hence u is orthogonal to v and I - v v' is positive definite, with least eigenvalue 1/l. With one extra variable with
pivot -1 for v and one with pivot +1 for u, the enlarged matrix has the block -(eta^2 I) bordered by eta v and -1, whose
Schur complement is -eta^2 (I - v v'); so the enlarged matrix with d added is quasidefinite, and by Vanderbei's Theorem 2
its LDL' exists for every ordering (in exact arithmetic). Because u'v = 0, the two extra variables of a cone are not
coupled after its rows are eliminated. Writing W^2 out as a dense block was tried and lost definiteness by rounding
when the eigenvalues l and 1/l were far apart.

**Refinement works on (x, y, W z)** and not on z: a rounding error in z would be multiplied by W^2 in the residual. And the
remaining defect e of the row G dx + ds - h dtau is subtracted from ds for each half-line or cone where ||W^-1 e|| is at
most 1/1000 of sqrt(det lambda). This changes only the direction, never what is reported.

## 5. What is proved, and what is not

**Proved for a returned result** (tolerances as in Section 2, for exact arithmetic on the returned numbers):

1. *Membership.* Before a status is given, s and z are tested for membership with a rounding error bound: 2uv - ||w||^2 or
   t^2 - ||u||^2 is summed in double-double and must exceed 8 (n eps)^2 times a bound on the sum of absolute values, with
   n = 2k + 4. If the test fails, the leading entries are raised to the boundary and then by relative steps that
   start at one unit in the last place and double, until it succeeds, and the residuals are computed after that. A point
   for which it does not succeed (this needs an overflow) is never returned.
2. *Lower bound.* If the result is `Optimal`, every feasible x* of (P) has c'x* >= dobj - D ||x*||.
   *Proof.* With r = G'z + A'y + c: c'x* = r'x* - z'(h - s*) - y'b = dobj + z's* + r'x*, and z's* >= 0. QED
   In the same way every feasible (y*, z*) of (D) has -h'z* - b'y* <= pobj + P ||(z*, y*)||.
3. *Primal infeasibility.* If (y, z) is a certificate with value v = h'z + b'y < 0 and residual r = ||G'z + A'y||, then
   every feasible x* has ||x*|| >= |v|/r, which is about 1e8 or more at the default tolerance; if r = 0 there is no
   feasible point. *Proof.* v = z's* + x*'(G'z + A'y) >= -r ||x*||. QED
4. *Dual infeasibility.* If (x, s) has value c'x = v < 0 and r = ||(Gx + s, Ax)||, every feasible (y*, z*) of (D) has
   ||(z*, y*)|| >= |v|/r. *Proof.* v = -z*'Gx - y*'Ax = z*'s - z*'(Gx + s) - y*'Ax >= -r ||(z*, y*)||. QED

5. *`Optimal` and an infeasible problem.* Suppose the result is `Optimal` and (P) is infeasible with an exact certificate:
   z* in K, G'z* + A'y* = 0, h'z* + b'y* = -1. Then sum_i |z*_i| (1 + |h_i|) + sum_i |y*_i| (1 + |b_i|) >= 1/tol.
   *Proof.* With r = Gx + s - h and q = Ax - b: z*'r + y*'q = z*'s + 1 >= 1, and |r_i| <= tol (1 + |h_i|), |q_i| <= tol (1 + |b_i|). QED
   For 2x >= 1, 3x <= 1, 0 <= x <= 1e8 the certificate (3, 2, 0, 0) has the sum 10, so `Optimal` is impossible.
6. *Upper bound.* If the result is `Optimal`, every feasible (y*, z*) of (D) has
   -h'z* - b'y* <= pobj + tol (sum_i |z*_i| (1 + |h_i|) + sum_i |y*_i| (1 + |b_i|)), and every feasible x* of (P) has
   c'x* >= dobj - tol sum_j |x*_j| (1 + |c_j|). *Proof.* The first difference is z*'r + y*'q - z*'s, with z*'s >= 0; the second is
   item 2 before the norms are taken. QED

Items 5 and 6 hold for `NearlyOptimal` with `nearly_tol` in place of `tol`.

So a certificate with r > 0 does not exclude feasible points that are very far away. This is what a certificate in
floating point can say. For example x1 + x2 = 1, x1 + (1 + 1e-9) x2 = 2 has a solution, of norm 1.4e9, and may be called
primal infeasible (it is, with c = 0).

The data need not look unusual for this. The chain x_1 >= 1, x_{i+1} >= 2 x_i (i < n), whose nonzero data are -1, 1 and 2, has
the solution x_i = 2^(i-1). With n = 28 and the default options, "min x_28" (value 2^27) ends `DualInfeasible` with residual 8.8e-9, and
"min x_1" (value 1) ends `PrimalInfeasible` with residual 8.4e-9; with n = 24 "min x_1" ends `NearlyPrimalInfeasible` with residual
1.3e-7. The same happens with the factor 3 at n = 20 and the factor 10 at n = 10. These certificates meet the definitions
of Section 2; items 3 and 4 say all that follows from them: feasible points, or feasible dual points, have a norm of about 1e8 or more
(1e5 for `Nearly...`). With n = 16 both problems are `Optimal`. A user who expects large solutions should change the units of x.

**What the tolerances allow.** `Optimal` does not prove that (P) is feasible, nor that the value is right to 1e-8:

- A row is compared with its own h_i. x >= 1e9 + 1 with x <= 1e9 is infeasible, and "min x" ends `Optimal` near 1e9: 1 is below 1e-8 times 1e9.
  In a cone the same holds for each entry.
- The value can be wrong by the amounts in item 6. They are large if every optimal x* or (y*, z*) is large, and these are not
  known. For `NearlyOptimal` they are 1000 times larger at the default options.
- `Stalled` returns a point whose value means nothing. "min x1" with x1 >= 2, x1 <= 1 and x2 <= 1e12 returns 1.5 with P = 0.71, although
  it is infeasible.

**Large bounds.** Entries of about 1e8 and more in h, b or c beside entries near 1 often cost accuracy: the status is then
a `Nearly...` one or `Stalled` also for small and easy problems (RESULTS.md has the counts). A bound that only stands for "no limit"
should be left out.

**Not proved:** convergence, or any bound on the number of iterations, in floating point; that a problem with an optimal
solution gets `Optimal`; the accuracy of x, s, y, z themselves. A small gap bounds the value, not the solution: for the
smallest enclosing circle the centre is only accurate to about the square root of the gap.

**Not claimed:** strong duality without a Slater point, attainment, or uniqueness. Examples (in `tests/degenerate.rs` and `tests/fixed.rs`):

- min u with 2uv >= 1 has infimum 0, not attained: the status is `Optimal` or weaker, with a value near 0 and large v;
- (t, t, 1) in Q_3 is weakly infeasible: `NearlyPrimalInfeasible`, with a z of size about 1e8;
- min x2 with (x1, x1, x2) in Q_3 and x2 >= -1 has optimal values 0 and -1: `Stalled`.

**Units.** The residual of a certificate and the absolute part of the gap test depend on the units of the data. The
requirement on the scaled problem removes most of that, not all. With magnitudes near the ends of the range of doubles
even a simple problem can be `Stalled`: min 1e-150 x with 1.7e308 x >= 1.7e308 returns x = 1 up to one unit in the last place, but no
dual point that is good enough. And with costs far below `tol`, as in min 1e-320 x with x >= 1, the absolute gap test accepts
points far from the optimal one (x = 2.0 is returned). A row whose entries are all rounding noise, say 1e-16 where 0 was
meant, is scaled up like any other and treated as a real constraint.

**Ill-conditioned columns.** The shift d = 1e-7 is removed by refinement, which converges slowly or not at all for directions
in which the scaled [A; G] has singular values far below sqrt(d). Problems of this kind (least squares with nearly dependent
columns, for example a polynomial of degree 8 on [0, 10] in the monomials) can end `Stalled` far from the solution, also
with data of ordinary size: RESULTS.md, "What is weaker".

## 6. Cost

With N = n + p + m + 2 (number of cones) and |L| the entries of the factor: memory O(|L| + nnz), time per iteration
sum_j |L_j|^2 for the factorisation and O(|L| + nnz) for each of the solves (three right-hand sides, up to 40 steps of
refinement each). |L| depends on the sparsity and can reach N^2/2. A column or row with more than max(16, 10 sqrt N)
entries is ordered last. One thread.

Checked range: up to 102 401 rows (RESULTS.md).
