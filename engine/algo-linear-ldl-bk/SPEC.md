# nu.la-ldl-bk: symmetric indefinite factorization

For an n x n matrix A of doubles that is real symmetric, complex Hermitian or complex symmetric:
A(p, p) = F D F^H (complex symmetric: F D F^T), that is P^T A P = F D F^H with P = I(:, p). F is unit triangular, D block
diagonal with 1x1 and 2x2 blocks. From it: inertia with an optional proof, solves, inverse, determinant, estimate of the
condition number. Rust, no unsafe, no threads; std and `engine/nd` (its matrix product) only.

It serves MATLAB `ldl` and `decomposition(A, 'ldl')`, SciPy `scipy.linalg.ldl` and `solve(assume_a='sym' | 'her')`, and R
`Matrix::BunchKaufman`. (MATLAB's `\` for a full Hermitian indefinite matrix has used LU since R2022a, says its page; base R's
`solve` uses LU too.)

**Warning: the inertia is not proved unless `certify_inertia` says `certified`.** `Ldl::inertia` is the inertia of the computed F D F^H, which is only near A. For an ordinary singular or nearly
singular A it is often wrong, without any sign of it: of 400 singular 3 x 3 matrices of small integers 119 came out wrong (a reviewer's count; 27% in tests/solving.rs). [[13, -12, -2], [-12, 13, 3], [-2, 3, 1]] has inertia
(2, 0, 1); both rules return (3, 0, 0), no pivot is zero, and `solve` answers without an error (rcond, 4e-18, does tell). A singular A is never certified.

## Interface
| function | result |
|---|---|
| `ldl(a, options, cancel)` | the factorization, `Ldl` |
| `Ldl::perm, factor, d, diagonal, subdiagonal, block_sizes, factor_max` | p (0-based), F, D, its diagonals, block markers (1; 2 then 0), max abs F_ij |
| `Ldl::inertia`, `zero_pivot` | (positive, negative, zero) of F D F^H, **often not A's if A is singular or nearly so: see the warning above**; the first exactly zero pivot |
| `Ldl::scaled_d, d_is_exact, loaded_exactly` | D as computed, and what scaling lost: "Scaling", "D at A's size" |
| `Ldl::solve, inverse, det, rcond, norm1` | see below |
| `Ldl::lapack` | the packed format and `ipiv` of xSYTRF, xHETRF, xSYTRF_ROOK |
| `backward_error_bound`, `certify_inertia` | proved bounds, see "The certificate" |
| `front::matlab_ldl, scipy_ldl, scipy_solve, r_bunch_kaufman` | the front ends |

`Options`: `triangle` (which is read), `symmetry` (Hermitian or Symmetric; the same for real A), `pivoting` (BunchKaufman or
Rook, the default), `order` (Forward: elimination from the first row, F = L lower; Backward: from the last row, F = U
upper), `block` (0 automatic, 1 unblocked, else the panel's width), `ignore_imaginary_diagonal`.

**The triangle.** Only the chosen one, with the diagonal, is read; the other may hold anything, NaN too, and the
answer is the same to the bit.

**Pivoting.** alpha = (1 + sqrt 17)/8 = 0.6403882032022076, the positive root of 4 x^2 - x - 1. For the first column of the current
Schur complement S (Forward), let c = max |S_i1| over i > 1, at i = r.
- c = 0 and S_11 = 0: the pivot is 0, the column of L is e_1, elimination goes on. |S_11| >= alpha c: 1x1 pivot S_11.
- *Bunch-Kaufman*: let g = max |S_ir| over i != r. If |S_11| g >= alpha c^2 (evaluated as |S_11|/c >= alpha (c/g), with S_11 != 0): 1x1 pivot
  S_11. Else if |S_rr| >= alpha g: 1x1 pivot S_rr. Else the 2x2 pivot of rows 1 and r.
- *Rook*: with i = 1, repeat: g as above; if |S_rr| >= alpha g: 1x1 pivot S_rr; if g = c: 2x2 pivot of rows i and r; else
  i := r, c := g, r := the row of g. (c grows strictly, so this ends.)
- Ties: the smallest index of A in each of the two parts (before and after the diagonal) of a searched column, and the
  part searched first (Forward: before; Backward: after) between them: LAPACK's rule.
  Under Rook two *complex* entries of equal modulus and different real and imaginary parts are a tie only up to rounding: if the squares of the sizes leave [1e-280, 1e280], the modulus is computed
  as a sqrt(1 + (b/a)^2), and its rounding decides. So the pivots of A and of 2^e A can differ there (`equal_moduli_far_from_one`: a 5 x 5 matrix of parts 0, 1, -1 and 2^-505 times it). Both factorizations are right.
- The size of a complex number is |re| + |im| under Bunch-Kaufman, as in LAPACK, so that the pivots are SciPy's; under Rook it is the modulus.

**Storage of blocks.** A 1x1 block at k: d_k. A 2x2 block at k, k+1: d_k, d_{k+1} and the entry D(k+1, k), not zero as computed (scaled back it can underflow: "D at A's size");
D(k, k+1) is its conjugate (Symmetric: itself). F has a zero at the place of the block's off-diagonal entry.

**Errors are values.** `NotSquare`, `Shape`, `TooLarge` (the allocator refuses an array, or its size is beyond
the address space; there is no limit besides), `NotFinite` (NaN or infinity in the triangle read, or in B), `ComplexDiagonal`
(Hermitian, nonzero imaginary part on the diagonal, and the option to ignore it not set), `Singular` (a solve with an
exactly zero pivot, and which), `Overflow` (a number of the answer beyond the largest double), `Cancelled`, `NotHermitian`
(inertia of a complex symmetric matrix). A singular A is not an error of `ldl`.
n = 0: empty factors, inertia (0, 0, 0), determinant 1, rcond infinity. n = 1: F = 1, D = A.

**Scaling.** Only by powers of 2. If a nonzero entry is under 2^-300, A is multiplied by the power that brings its largest |re| or |im| to about 2^960 (unless it is above
that already): exact, and it keeps pivots from underflowing. Nothing is scaled down at first, so that no entry is lost beside a large one: diag(1e300, 1e-300) has inertia (2, 0, 0). Only if elimination passes the
largest double (a NaN or an infinity in any column formed) is it done again with the largest entry at 2^960, then at 2^480 and at 1. Entries under 2^-970 of the largest may be
rounded by that, even to 0; `loaded_exactly()` is then false. That includes Bunch-Kaufman factorizations whose L overflows with A as given: where scaling down turns the small entries into 0, the answer is the
factorization of that other matrix, not `Overflow`, and can have a zero pivot though A is nonsingular: [[0, -2^981, -2^-570], [-2^981, -2^-990, 2^-1062], [-2^-570, 2^-1062, 0]], Backward, gives D = [[0, -2^981, 0], [-2^981, 0, 0], [0, 0, 0]] and `Singular`.
**The results of `scipy_ldl`, `matlab_ldl`, `r_bunch_kaufman` and `scipy_solve` carry no such flag**; `ldl` with the same options has it. Inertia, solves, determinant and `zero_pivot` use D as computed, and so does `scaled_d()`, which returns D / 2^e and e.

**D at A's size.** `d`, `diagonal`, `subdiagonal` and `lapack` return that D scaled back, each part rounded to a double. If A was scaled up, an entry of D can there lose digits or become 0, D(k+1, k) of a 2x2 block too
(2^-1074 [[10, 3, 1], [3, 1, 0], [1, 0, 0]] does this); `d_is_exact()` is then false. With Rook pivoting it is harmless: |F| < 2.79, so F D F^H changes by at most 17 n units of 2^-1074 in an entry.
With Bunch-Kaufman F is unbounded and can magnify it: **if `d_is_exact()` is false under Bunch-Kaufman, that D need not fit F** (the difference can reach the size of A, also in graded matrices whose largest entry is an ordinary number). `scaled_d` always fits.

The front ends that return Bunch-Kaufman factors, `scipy_ldl`, `matlab_ldl` with that rule and `r_bunch_kaufman`, therefore make a factorization for output: each pivot is put on the grid of A's doubles *before* L is computed from it
(off-diagonal entries and 1x1 pivots away from zero, the diagonal of a 2x2 block toward zero). D is then exact, no pivot becomes 0 by it, and the factors are those computed for A + G, where G is not 0 only at the places of D's entries and each part of an entry of G is under one unit of 2^-1074
(under sqrt 2 units in modulus). Real and complex alike; if A wasn't scaled up, G = 0 but for what "Scaling" loses. For an A that has entries of a few units of 2^-1074 (all of them, or a block of a graded matrix), A + G can have another inertia and other solutions than A: `ldl`, `scipy_solve` and all that is computed from an `Ldl` use the factorization without G.

**Division** of complex numbers is right to a few units in the last place of the quotient as a whole, |error| <= c u |quotient|, over the whole range, both parts from 2^-1074 to the largest double. The smaller part of a quotient alone can be wrong in all
its digits. Only a quotient that is itself out of range overflows or underflows.

**Solve.** Each column of B is scaled by a power of 2 according to its largest entry, and rescaled if the solution passes the range on the way. The solution is good normwise, column by
column: a small backward error against |A| |x| + |b| unless | |F||D||F^H| | is much larger than |A| (not proved, no constant given; `scipy_solve` returns the backward error of its x). An entry of B far smaller than the largest of its column can lose all digits: diag(1, 1e-80) x = (1e305, 1e-18) gives x_2 = 8.67e61, not 1e62.
For badly scaled matrices with a condition number over 1e12 `Overflow` or `Singular` can be the answer although the exact solution is in range.

**Determinant.** `Det` is mantissa and exponent, so it doesn't overflow; `sign_log` is slogdet. No sign of p enters. The determinant of a Hermitian matrix is real; the one returned for complex entries, and its sign, can
have an imaginary part of rounding size (at most 1e-15 of the modulus in the tests): take the real part.

**rcond.** 1 / (|A|_1 e), e the estimate of |A^-1|_1 by Higham's refinement of Hager's method, with a third, pseudorandom (fixed) start; at most 33 solves, usually 5 to 7, and as many again if one overflows. e is the 1-norm of
A^-1 x for an x with |x|_1 = 1 (or a smaller multiple), so it is a lower bound but for the solves' rounding: rcond is
not too small for the matrix F D F^H, up to that; for an A that is singular to working precision neither it nor its zero says how nearly A is singular. It is 0 only if a pivot is exactly zero, the estimate is below the smallest double, or a solve overflows at both sizes of the right-hand side. It can be too large; counterexamples to any such estimator exist. (LAPACK's two starts can both
be orthogonal to a null vector of small integers: before the third was added a matrix of 0, 1, -1 with perturbations of 1e-9 had rcond 0.25 for 6e-10.)

**Cost.** n^3/3 operations (complex: 4 times). Comparisons: at most 2 columns per step, O(n^2) in all, for Bunch-Kaufman; O(n^2) to
O(n^3) for Rook, where long searches are slower in the blocked code, which must bring each searched column up to date (n = 2000, entries growing along a path: 6.6 s, `block: 1` 2.4 s). Memory: A once more, and a panel of (at most 257) n numbers four times. The certificate holds up to 7 n x n arrays at once. Solves 2 n^2 per right-hand side.
`cancel` is asked at each step, rook iteration, piece of a matrix product (2^26 products at most), block of a solve and column of `scipy_solve`'s backward error. The accessors (`factor`, `d`, `perm`, `lapack`, ...), O(n^2) copies, have no check.

## What is proved
Exact arithmetic (u = 0), then what holds of the numbers returned. rho = largest entry of any Schur complement / largest of A.

1. **|L_ij| <= 1/(1 - alpha) = 2.781 with Rook** (Ashcraft, Grimes, Lewis; see Higham 1999, 3.1). 1x1: |L| = |S_ir|/|S_rr| <= 1/alpha = 1.562. 2x2 with
   off-diagonal c, |a| < alpha c, |b| < alpha c and other entries |w_1|, |w_2| <= c: |w_1 b - w_2 c| / |c^2 - a b| <= (1 + alpha)/(1 - alpha^2) = 1/(1 - alpha).
   *As returned*: < 2.79. The tests are made on the very numbers that are divided. In a panel S_ir and S_ri are computed separately and can
   differ when all is rounding noise; then g is not c. A 2x2 pivot in a panel is taken only if g <= 1.001 c, which gives
   |L| <= 1.001 (1 + alpha)/(1 - 1.001 alpha^2) = 2.7855; otherwise the matrix is brought up to date, where
   both are one stored number, and the step is taken there.
   *Range*: every factorization returned by Rook, whatever the sizes of A's entries, subnormal Schur complements included. The sizes compared are those of the numbers scaled by a power of 2 where they are tiny or their modulus overflows,
   so relative errors are a few u; the divisions likewise ("Division"; for a 2x2 pivot under 2^-900, c and the two columns are first scaled up); what underflows in a quotient is below 2^-170. 2.79 - 2.7855 is far more than that. The bound is on F as computed; an L that isn't finite is never returned.
2. **Bunch-Kaufman doesn't bound L**: [[0, e, 0], [e, 0, 1], [0, 1, 1]] gives L_31 = 1/e (Higham 1997). If 1/e overflows the answer is `Overflow`.
3. **Every 2x2 pivot of a real or Hermitian matrix has one positive and one negative eigenvalue**: |a b| < |c|^2, so its determinant is
   negative. Rook: |a b| < alpha^2 c^2. Bunch-Kaufman: |a| < alpha c^2/g and |b| < alpha g. As these are tests on the numbers returned in D, and alpha^2 = 0.41
   leaves room for the rounding of the tests, it holds for D as computed exactly; and for the D of the front ends, whose off-diagonal entries only grow and whose diagonals only shrink. With |re| + |im| in the place of the modulus, |a b| < 2 alpha^2 |c|^2 = 0.82 |c|^2.
   (So a complex 2x2 pivot can be much nearer to singular: an L of 14 was seen where no entry of the two columns is larger than c. No bound on L is claimed for Bunch-Kaufman.)
4. **Growth**: rho <= (1 + 1/alpha)^(n-1) < 2.57^(n-1), both rules (Bunch and Kaufman; Higham 1999, 3.1), for moduli. (Complex Bunch-Kaufman searches by
   |re| + |im|; the constant for that isn't worked out here.)
5. **Inertia.** F is nonsingular, so by Sylvester's law F D F^H has the inertia of D: by 3, one of each sign for a 2x2 block and the signs of the 1x1 ones;
   `zero` counts 1x1 pivots that were computed as exactly 0 (their columns then are 0 too), never "small" ones; there is no tolerance. Rounding can hide a zero eigenvalue
   (usual for a singular A), and cancellation or underflow can make a zero pivot of a nonsingular A: the matrix of 2 with e = 1e-307 has a pivot e^2 under Rook, which underflows even after scaling, and `zero` = 1. This is exact for the returned F and D: it is **the inertia of
   A(p, p) + E**, E = F D F^H - A(p, p), not necessarily A's. By Weyl's inequality it is A's if |E|_2 < min |lambda_i(A)|.
   - *A priori* (Higham 1997, theorem 4.1 and 1999, theorem 3.2, for real A): |E| <= p(n) u (|A| + P^T |F||D||F^T| P) + O(u^2), p linear,
     and the largest entry of |F||D||F^T| is at most 36 n rho max|A_ij| for Bunch-Kaufman. For Rook 15.6 n rho max|A_ij|: at most 2n products, each at most
     2.79^2 rho max|A_ij|. So |E|_2 <= n p(n) u c n rho max|A_ij|. p has no explicit constant there, so this is no test.
   - *A posteriori*: the certificate. It has explicit constants and nothing neglected.

### The certificate
`certify_inertia(a, f)` works on A and D scaled so that A's largest entry is in [2^-400, 2^401). Below |x| = |re| + |im| for complex numbers (submultiplicative, at least the modulus),
g_m = m u/(1 - m u) with u = 2^-53, C = A(p, p), and norms are infinity norms (row sums), which for a Hermitian matrix bound the 2-norm.
1. M = F D is computed with at most two products per entry, then R = C - M F^H by matrix product. In any order of summation, with or without fused
   operations, the computed R' has |R' - (C - M' F^H)| <= g_m (|C| + |M'||F^H|), m = 2n + 16 (complex 4n + 16), and |M' - M| <= g_16 |F||D|. With G = the norm of |F||D||F^H|, a product of
   matrices with a vector of ones, |E| <= |R'| + g_m (|C| + 1.01 G) + 1.01 g_16 G + t =: e. t = n (8n + 16) 2^-1022 (1 + |F^H|)(1 + |F|) bounds
   all underflows, those of this scaling of A and D included.
2. X, about C^-1, comes from the factors, and T = I - X C is bounded in the same way by r. If r < 1, C is nonsingular and C^-1 = (I - T)^-1 X, so
   min |lambda_i(A)| = 1/|C^-1|_2 >= (1 - r)/|X| =: s.
3. If e < s, no C + tE, 0 <= t <= 1, is singular, so no eigenvalue crosses 0 and A has the inertia of D: `certified`.
In the code 1.2e-16 m stands for g_m; the 8% over u covers the rounding of the few sums of nonnegative numbers (n + 20 steps, relative error under n u,
also multiplied in) for n below 10^5, more than fits. How F and D were found plays no part, so an error in the
factorization can only lose the certificate. A singular A is never certified (step 2 proves nonsingularity). e and s, scaled back and rounded outward, are returned.

**Assumptions of 1 to 5 as returned**: IEEE double arithmetic, round to nearest.

**Not proved**: the constants of the backward error of `solve`; the sizes seen are in RESULTS.md. **Not claimed**: that D is diagonal, band structure, the inertia of A without the
certificate, that a singular A yields a zero pivot (rounding usually hides it), high relative accuracy of small eigenvalues' signs in graded matrices.

## Front ends
| | MATLAB `ldl` | SciPy 1.18.1 `ldl` | SciPy `solve` | R `Matrix::BunchKaufman` |
|---|---|---|---|---|
| here | `matlab_ldl` | `scipy_ldl` | `scipy_solve` | `r_bunch_kaufman` |
| triangle read | lower; `'upper'` | lower (`lower=True`) | upper (`lower=False`) | `uplo`, "U" by default for a general one |
| identity | `[L,D,P]`: P'AP = LDL'; `'upper'`: P'AP = **L'DL**, L upper | a = lu d lu^H (`hermitian=False`: lu^T) | | A = P1' U DU U' P1 |
| elimination | from the first row in both cases | `lower=False`: from the last row, lu = P U | the same | "U": from the last |
| permutation | P = I(:, p); `'vector'`: A(p,p) = LDL', 1-based; `'upper'`: A(p,p) = L'DL (inferred, see below) | `lu[perm, :]` is triangular; 0-based | | `ipiv` in slot `perm` |
| fewer outputs | `[L,D]`: P L (upper: L P'), `l_two_outputs` | | | |
| complex A | Hermitian | `hermitian` | 'her' or 'sym' | Hermitian not offered |
| pivoting | not documented (the page cites Ashcraft, Grimes, Lewis); an argument here | Bunch-Kaufman | Bunch-Kaufman | Bunch-Kaufman |
| imaginary diagonal | ignored; `complex_diagonal` is set | ignored, `complex_warning` | ignored for n >= 2; n = 1: deviation 6 | |
| NaN, infinity | `NotFinite` if in the triangle read | anywhere: ValueError | anywhere: ValueError | |
| singular | D has a zero | d has a zero | exactly: LinAlgError; rcond < 2^-52: x and a warning | |
| n = 0 | empty | empty | empty | |

*MATLAB, from its page*: that `'upper'` eliminates from the first row follows from the example there (Du = diag(2, 1.5, 0.3333)), which is in tests/.
The page states the identity for `'vector'` only for the lower triangle; A(p, p) = L'DL for `'upper'` is **inferred** from P'AP = L'DL and P = I(:, p). **Not
confirmed**, for want of MATLAB: ldl of a matrix with NaN (generated code gives NaN, says the page; a front end can do that on `NotFinite`), and of a
complex diagonal. MATLAB's sparse `ldl` (MA57, scaling, threshold) is not served.

## Deviations from the references
1. **No infinities or NaNs in the factors or in a solution**, and `scipy_solve` also returns `backward_error`, computed from the x it returns. For [[0, 1e-310, 0], [1e-310, 0, 1], [0, 1, 1]] SciPy returns lu with inf and nan and d with -inf and nan, without a warning. Here: `Overflow` with
   Bunch-Kaufman, the right factors with Rook. An L with 1e310 in it doesn't exist in doubles, so no answer in that form is right.
2. **The test |S_11| g >= alpha c^2 isn't satisfied by underflow.** LAPACK computes alpha c (c/g), which can underflow to 0 and then accepts S_11 = 0, dividing by it. Here quotients are compared, and
   a zero is never accepted unless its column is zero.
3. **Rook pivots in a panel where the two copies of an entry disagree**: see "What is proved", 1.
4. Matrices with an entry under 2^-300, and those whose elimination overflows, are scaled (LAPACK's xSYTRF doesn't scale).
5. `solve` returns `Overflow` where SciPy returns infinities. For A or B far from 1 the right-hand side is scaled first, so that solutions in range are found.
6. SciPy's `solve(assume_a='her')` doesn't ignore the imaginary part of the diagonal when n = 1: `solve([[2j]], [1], assume_a='her')` is -0.5j. Here it is ignored for every n, so this is `Singular`.

## The checker
`check/` has two acceptance rules. `verify(tol)`: |A(p, p) - F D F^H| <= tol |A| in the Frobenius norm; used for Rook everywhere, and for Bunch-Kaufman in most tests at ordinary scales. `verify_growth(tol)`, for Bunch-Kaufman where L can be huge (tests/scales.rs, tests/ordinary.rs): tol times the growth g = | |F||D||F^H| | / |A|, which
the checker computes, the form of Higham's theorem; but only if g <= 100 n, and never a residual over 1e-9. (rho in the theorem's 36 n rho is up to 2.57^(n-1); a right factorization with such growth would be refused, a wrong one isn't excused.) tol is (n + 4) 2^-52 in the tests.

## Small formulas
1. **Complex division**, |d_1| >= |d_2| for d = d_1 + i d_2: with r = d_2/d_1, |r| <= 1, multiply x/d above and below by conj(d)/d_1 = 1 - i r. Below: d_1 + d_2 r = d_1 (1 + r^2), without cancellation. Above: (x_1 + x_2 r) + i (x_2 - x_1 r).
   If |d_2| is the larger, r = d_1/d_2 and the factor conj(d)/d_2 = r - i: below d_2 + d_1 r, above (x_1 r + x_2) + i (x_2 r - x_1).
2. **Modulus.** sqrt(s) with s = x_1^2 + x_2^2 if 1e-280 < s < 1e280: nothing overflowed, and a square that underflowed is negligible beside s. Else, with a the larger of |x_1|, |x_2| and b the other, a^2 + b^2 = a^2 (1 + (b/a)^2), so it is a sqrt(1 + (b/a)^2).
3. **Sizes and powers of 2.** A size under 2^-900 is held times 2^200, which is exact, also for subnormal numbers; two sizes held differently are compared after one of them is brought to the other's scale. The exponent of a double is read from its bits (subnormal: after a multiplication by 2^54).
   x 2^e is made by bringing x to [1, 2) exactly and multiplying by powers of 2 of which only the last can round.
4. **Jacobi rotation** (check/). For the real symmetric [[d, x], [x, e]] and the new columns c p - s q, s p + c q, the new off-diagonal entry is (c^2 - s^2) x + c s (d - e). It is 0 if t = s/c solves t^2 + 2 h t - 1 = 0, h = (e - d)/(2x). The root of smaller size, an angle of at most 45 degrees,
   is 1/(h + sqrt(h^2 + 1)) for h >= 0 and 1/(h - sqrt(h^2 + 1)) for h < 0; c = 1/sqrt(1 + t^2), s = t c. Each rotation lowers the sum of the squares off the diagonal by 2 x^2. A Hermitian H = R + iM acts on (Re v, Im v) as [[R, -M], [M, R]], so each eigenvalue comes twice.
5. **Exact elimination** (check/, tools/gen_cases.py). Let T be the Schur complement after k pivots and q the leading minor of order k (1 for k = 0). S = q T has as entries the minors of order k + 1 that border the leading one, so they are integers. With the next pivot p = S_kk the next Schur complement is T_ij - T_ik T_kj / T_kk and
   the next minor is p, so the next S_ij is (p S_ij - S_ik S_kj)/q, a division without remainder. The pivot of D is T_kk = p/q: positive if p and q have the same sign. If the diagonal left is 0 and S_ij is not, row and column i are added to row and column j, which makes S_jj = 2 S_ij; that and equal interchanges of rows and
   columns are congruences of determinant 1, so inertia and determinant stay. The last p is the determinant. gen_cases.py does the same on T itself, in fractions.

## Open
Aasen's method, a parallel version, single precision, refinement of a solve, the sparse case, updating a factorization.
