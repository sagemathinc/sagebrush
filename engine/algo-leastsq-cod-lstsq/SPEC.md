# nu.la-cod-lstsq: pivoted QR, the complete orthogonal decomposition, minimum-norm least squares

A is a dense m x n matrix of doubles, real or complex, any shape; B is m x s. Rust, no unsafe, no threads; std and `engine/nd`'s
matrix product only. u = 2^-53, k = min(m, n).

## What is computed
1. **QR with column pivoting** (Businger and Golub), A P = Q R: Q unitary, R upper trapezoidal; at step k the pivot is the remaining column of
   largest remaining 2-norm, of equal ones the first in the present order. So |R_kk|^2 >= sum_{i=k..j} |R_ij|^2 for j > k, but for
   rounding.
2. **A numerical rank r**, by a rule the caller names:

   | `RankRule` | r |
   |---|---|
   | `Condition(tau)`, 0 <= tau < 1; the default, tau = max(m, n) 2^-52 | columns are taken while smin >= tau smax, the estimates of the extreme singular values of R(1:k, 1:k) by incremental condition estimation (LAPACK's xGELSY) |
   | `Diagonal(tau)`, 0 <= tau < 1 | the leading k with \|R_kk\| > tau \|R_11\| |
   | `Absolute(tol)`, tol >= 0 | the leading k with \|R_kk\| > tol |
   | `Fixed(r)`, r <= min(m, n) | r |

   Under every rule a zero on R's diagonal ends the count, so the triangle that is inverted is never exactly singular. A NaN, a negative tolerance, or one outside the range given is the error `Tolerance`; `Absolute` of infinity gives 0.
3. **The complete orthogonal decomposition** A P = Q [[T, 0], [0, 0]] Z + E: Q (m x m) and Z (n x n) unitary, T upper triangular, r x r, with a real nonzero
   diagonal, E = Q [[0, 0], [0, R(r+1:, r+1:)]]. ||E||_F, what the rank decision threw away, is returned (`dropped`). Write A' = A - E P^T.
4. **Solutions**, one for each column b of B:
   - `Cod::solve`: x = P Z^H [T^-1 Q1^H b; 0], of all x with ||b - A' x|| least the one of least 2-norm. At full column rank (r = n) there is only one, and `solve` is `solve_basic`.
   - `PivotedQr::solve_basic`: x = P [R11^-1 Q1^H b; 0], with at most r entries that aren't 0. Its residual is as small as the other's for A',
     its norm in general is not the least.
   - `Cod::solve_adjoint`: the first for A'^H x = c.
   - `residual_norms`: ||(Q^H b)(r+1:m)|| = ||b - A' x||. **If something was dropped this is the residual for A', not for A.** It is the norm for the exact x; for the x returned ||b - A' x|| can differ from it by c u (||A|| ||x|| + ||b||), at full column rank by
     c u (sum ||a_j|| |x_j| + ||b||), u = 2^-53. **No bound for c is claimed.** To give an idea: on constant and grouped columns, where rounding errors add up instead of cancelling, the largest c seen was 19, with 257 rows and three right-hand sides at once; the median was under 0.5, and wide matrices (up to 10^6 columns) had c up to 75. Other matrices can give more (RESULTS.md, "Changes in round 7"). This is for x well over 2^-1022: see "Solutions under 2^-1022" below.
5. Orthonormal bases of the range, the row space, the null space and the left null space of A'; its pseudoinverse.
6. **From an SVD made elsewhere** (`lstsq_from_svd`): x = sum over the counted i of v_i (u_i^H b) / s_i. See "The SVD path".

A = 0 gives r = 0, x = 0. m = 0 or n = 0 is allowed: r = 0, x is the zero n x s matrix. No column scaling is applied.

**Example.** [[1,1],[1,1]] x = (1,3): r = 1, x = (1,1); the basic solution is (2,0). [1 2 2] x = 9: x = (1,2,2).

**Signs.** LAPACK's: R_kk is real and equals -sign(Re a) ||column||, a the pivot entry (a = 0 counts as +), except that a column already zero below a real a
is left alone, so R_kk = a. The last row of a square real matrix is such a case. R's own factorization uses another sign (below).

**Errors are values** (`LsError`): `Shape`, `NotFinite` (a NaN or an infinity in A or B), `Tolerance` (NaN or out of the range above), `TooLarge` (an array of more bytes than an address can count, 2^31 - 1 in
WebAssembly's 32 bits, or the allocator's refusal, but for a few arrays of at most n, m or s numbers, as in `PivotedQr::dropped`: there a refusal ends the program, as it does in Rust's `clone()`; there is no other limit on a size. Working arrays count too: the products of complex numbers hold the parts of a factor or of the result apart), `Cancelled`, `Singular`, `Empty`, `BadSvd`, and `Overflow`: an entry of x, R, T, Q^H C or the pseudoinverse
is over the largest double. x never holds a NaN or an infinity but where a front end below says so. `residual_norms`, `dropped`, `smax` and `smin` are infinite when they
are over the range and may underflow to 0; no decision uses them in that form. `cancel` is asked at each column, at each block of at most 96 reflectors, inside a matrix product about every
2^28 operations (or 96 columns, if those take more) and each time a product with more than 2^14 terms an entry is halved, in passes over a whole matrix about every 2^22 entries, and in those of a pivoting step along R's row (long where a matrix has millions of columns) about every 2^24. Not asked: while an array is being allocated and filled with zeros,
in the passes over one column that look for its largest entry or copy it, and in simple passes over n numbers: for 2^27 numbers a few tenths of a second each. `r` and `t` only copy, and take no `cancel`.

**Scale.** A column of A whose largest part (|re| or |im|) is under 2^-700, or 2^1001 or more, is multiplied by a power of two **of its own** first (to [1, 2), or down to about 2^960). In R's factorization every column is, to [1, 2): a huge one can come after a tiny one there, and its small entry of x must not underflow while R x is formed. Reflectors and pivots don't depend on such factors if the
norms are compared with them, and R's columns carry them as exponents. So **in A P = Q R, in the rank rules, and in solutions at full column rank or by `solve_basic`** a small column beside a huge one counts at its own size (diag(1.7e308, 5e-324) has rank 2 at tolerance 0, and |R_22| is 5e-324;
[1e200 1e-220; 0 1e-220] x = (1, 1) gives (0, 1e220)), and norms never overflow or underflow on the way. **Solutions of least norm below full column rank, and those of `solve_adjoint`,** are right for the norms of A and x only: Z mixes columns, so an entry of x that is far smaller than others can be wrong, also when it belongs to a huge column.
For the first T's rows are divided by powers of two of their own, chosen so that no entry of R is lost if it is over 2^-1982 of its row's R_ii. If one is lost (columns more than 2^1900 apart), and matters by more than 2^-52 ||b||, x may not solve the problem, and its `residual_norms` entry is ||b - A' x|| computed from the x returned: large,
though the exact x may leave nothing. (Once, with columns about 2^1900 apart, a reviewer got 0 for an x that leaves 2^120.6, with ||b|| = 2^93.5: that is within u ||A|| ||x||, the error stated under 4.) The SVD path has the first of these limits too: x is right for the norms only, as in SciPy's gelss. The columns of B, and of C in Q^H C, are scaled in the same way, each by itself. If a column's x overflows on the way (R x's terms can be far larger than b),
**that column alone** is solved again, 2^300 lower each time (at most 7 times); the others and all residual norms stay as they are. The rank rules compare R's values in A's own units, or their ratios, with the exponents kept apart: a tolerance the caller gives (absolute, relative, 0) means the same at every scale, but for the rounding of entries under 2^-1022. So multiplying A by a power of two changes
x by that power, bit for bit, while entries, and the numbers on the way to them, stay normal (tested from 2^-1000 to 2^1000).
*Limits.* Within one column of A or b, what is under 2^-1022 of its largest part may be lost (in a column of b that had to be solved lower, under 2^-74 at worst): errors are relative to the column's norm. The entries of Q, R and T are doubles, rounded to a multiple of 2^-1074 at the end; those of x too, but a small x can have far larger errors (next paragraph); `smax` and `smin` may lose digits when
they are under 2^-1022 of |R_11|. **If one column's x is out of range the whole call is `Overflow`**; solve the columns one by one to keep the others. Q^H C is an error where an entry of it is really over the largest double:
so `r_lm_fit` is an error if an effect is (y = 1.7e308 (1,1,1,1) on a constant), though `RQr::fitted` and `resid`, which don't return the effects, give their values.

**Solutions under 2^-1022.** A column of x whose entries are all near 2^-1022 or under it can be wrong by many units of 2^-1074, **also at full column rank, and even by more than its own size, without a notice.** A b whose largest part is from 2^-700 to just under 2^1001 isn't scaled, so if A is large the triangular solve itself works on numbers under 2^-1022, each rounded to a multiple of 2^-1074. It multiplies
these errors, by up to about the condition number of T, and the products with Z (or Q, in `solve_adjoint`) add up more of them, the more the larger the matrix. No bound is claimed. Example: A = 2^500 [1000 999; 999 998], condition 4 10^6, and c = A^H x0 for x0 = (152, 157) 2^-1074, exactly: `solve_adjoint` returns (697309, -697698) 2^-1074. Seen besides, in units of 2^-1074:

| A (times 2^500 or 2^800) | rank | `solve_basic` | `solve` | `solve_adjoint` |
|---|---|---|---|---|
| random 200 x 200 | 200 | 1.7 | 1.6 | 1,900 |
| random 40 x 200000 | 40 | 1 | 172 | 7 |
| random 300 x 900 | 250 | 1.8 | 34 | 23 |
| Vandermonde 12 x 12 | 12 | 1 | 1 | 4.7 10^6, all of x |
| Kahan's, c = 0.2, 90 x 90 | 90 | 2.2 10^6 | 2.6 10^6 | 1.0 10^7, more than x |

*The way round it:* solve for 2^600 b and divide x, and the residual norm, by 2^600. The multiplication is exact, nothing that matters underflows on the way, and x is rounded once, at the end. In the example this gives (152, 157) 2^-1074 (test `underflowing_solutions_from_2_600_higher`, 1800 solutions with exact answers). For the pseudoinverse, solve for 2^600 I.
*What it doesn't do:* the usual error stays, relative to x about (kappa + kappa^2 ||r|| / (||A|| ||x||)) u (below, Wedin). For an x this small the second term is large as soon as b isn't very nearly in the range, and then x can be all error, whatever the scale: A = 2^500 [1000 999; 999 998; 1 1] and b = 2^-574 (K x0 + 2^41 w), K that small matrix, w = (1, -1, -1), orthogonal to its columns, and x0 = (197, -271), gives (169083, -169326) 2^-1074 by this way too. And entries of b from 2^424 on would overflow. With such a b a column of x this small needs a b nearly orthogonal to the range (the part of b in it is A x, of norm at most sum ||a_j|| |x_j|, and ||a_j|| |x_j| is then about 4 sqrt(m) at most); a smaller power of two, as large as b allows, helps as far as it goes. Choose the power for each column of b by itself. *Where it isn't needed:* by a rough estimate, not a proof, these errors are under u ||x|| if x has an entry over 2^-900 and the condition number is under 2^80.

**Cost** (real; complex about 4 times): 2 k^2 (max(m, n) - k/3) operations or so for R, half in matrix-vector products; r^2 (n - r) times 2 for T; s right-hand sides 4 m r + r^2 + 4 r (n - r) each.
Memory, in numbers of A's kind, beside the arguments (measured with a counting allocator, RESULTS.md):
- *A P = Q R:* a copy of A, two n x b blocks (b = 32, or 48 from min(m, n) = 512 on, and at most min(m, n)), and at most about eight numbers for each column and two for each row.
- *R's factorization:* a copy of A, two m x 32 blocks **and one 32 x n**, and about five numbers for each column and two for each row. For 33 x 40000 that is 12.6 MB beside the copy of 10.6 MB.
- *The complete orthogonal decomposition,* beside the factorization, which it keeps: r n for T and Z, and while it is computed an (n - r) x 32 block and a 32 x r one.
- *A solution* for s right-hand sides (`solve`, `solve_basic`): copies of B and x, two m x b blocks (b = 32, 64 from r = 401 on, 96 from r = 1001 on) and one of at most 96 x s, a few b x b ones, and a few numbers for each row and column. Below full column rank also r^2, an (n - r) x 32 block and an (n - r) x s one. Columns that have to be solved again, because x overflowed on the way, take as much once more.
- *Matrix products,* in all of these: once 1.25 MB (nothing for small ones). Complex ones also copy what they multiply into three arrays, each as large as the largest product needed it: a product of m' x k and k x n' numbers is taken at most 2^25 / (m' k) columns at a time (96 if that is less), and a piece of p columns needs m' k + 2 k p + m' p numbers besides. For the factorization of a complex 1000 x 1000 matrix, 16 MB, that is 13 MB. A product with k over 2^14 is done in halves until k is at most that (so k counts as 2^14 at most in the sizes above), and each halving holds one more m' x n' block meanwhile: Q for 100000 x 300 real numbers takes 0.2 MB more for it.

If columns are over 2^1900 apart below full column rank, `Cod::solve` also goes through R's r x n part once or twice for each right-hand side, with exponents apart, for the residual norms: 800 x 1600 with 50 right-hand sides took reviewers 0.9 to 8 s, against 0.02 to 0.04 s for an ordinary matrix.

## What is proved, and what is not
**x, given r.** The computed x is the exact minimum-norm least-squares solution for some A'' of rank r and some b'', with ||A'' - A||_F <= ||E||_F + c u ||A||_F
and ||b'' - b|| <= c u ||b||, c a modest polynomial in m and n. (For each right-hand side by itself: A'' depends on b.) **This is about an x for which nothing that matters underflows:** an entry under 2^-1022, of x or of the numbers on the way to it, is rounded to a multiple of 2^-1074, and then nothing of the kind holds.
[[1e300]] x = 1e-300 and [[3]] x = 5e-324 give x = 0, right to 2^-1074, but 0 solves no problem near these. With a larger A the error can be far more than 2^-1074 ("Solutions under 2^-1022" above). (What the tests check: the claim, for the solution found 2^600 higher; and that the x returned directly is that one to a few times 2^-1074 and a few u of itself **on their own small matrices**, which is no bound for others.) *Assumption:* the backward error theorems for products of Householder
reflectors and triangular solves (Higham, 2nd ed., 2002, Theorems 8.5, 19.4 and Lemma 19.3), from which c comes; c is not computed. *Proof.* These give exactly unitary Q~, U~ near the computed ones, with
P^T-permuted A = Q~ [[T, 0], [0, 0]] U~^H + E + F, ||F|| <= c u ||A||; y with (T + dT) y = c1, c1 the head of Q~^H (b + db); and x = P U~ ([y; 0] + f), ||f|| <= c u ||y||. The rounding f
may put a little of x outside the row space. But there is a unitary G with ||G - I|| <= 2 ||f|| / ||y|| or so and a number a = 1 + O(c u) such that [y; 0] + f = a G [y; 0]. So with W = P U~ G,
x = W [a y; 0] is the exact minimum-norm solution for A'' = Q~ [[(T + dT) / a, 0], [0, 0]] W^H and b + db, and A'' differs from A by E and terms of size c u ||A||. []

*At full column rank, each column at its own size.* The same x (again if nothing that matters underflows) solves exactly the problem for some A'' with ||a''_j - a_j|| <= c u ||a_j|| for **every column j**, and b'' as above. *Proof.* Householder's reflectors act on each column by itself, with an error of c u times its norm (Higham, Theorem 19.4 is by columns), and the
solution of R y = c1 is exact for some R + dR with |dR| <= c u |R| entry by entry (Theorem 8.5), so column j of dR is at most c u ||a_j||. [] check/ tests this as |a_j^H (b - A x)| <= tol ||a_j|| (||b|| + sum ||a_i|| |x_i|).

This says nothing about r being right, nor about x being near the solution for A: that takes a gap between the singular values at the tolerance, and an error of about (kappa + kappa^2 ||r|| / (||A|| ||x||)) u is
unavoidable with kappa = sigma_1 / sigma_r (Wedin).

**The rank is a heuristic.** What holds:
- ||E||_F >= sigma_{r+1}(A) (Eckart and Young): a small ||E|| proves that A is near a matrix of rank r.
- The estimates are norms ||x^H R11|| of unit vectors, so smax <= sigma_1(R11) and smin >= sigma_r(R11), but for rounding. So when `Condition(tau)` stops at r < k,
  the condition number of R(1:r+1, 1:r+1) really is over 1/tau: the rank is **never too small** for that rule. It **can be too large**, since the estimate may be
  below the condition number. No bound for the factor is claimed. (One reason, as in LAPACK: where a new |R_kk| is under 2^-53 of `smin` so far, it is taken as the new `smin` itself, though the entries above it can make sigma_k smaller. check/ holds it to 10 to 30 in the tests' families.)
- |R_kk| can be far above sigma_k. **Kahan's matrix** (n = 90, c = 0.2), with column j shrunk by the factor 1 - 1e-10 j, is its own R, and |R_nn| is over 10^5 times sigma_n (5.8 10^6): `Diagonal` calls it
  of full rank at tolerances where it isn't. Without the shrinking all remaining columns tie at every step, rounding permutes them, and |R_nn| comes out as 19 sigma_n; MATLAB's rule for ties keeps the order, so `matlab_decomposition` shows it on the matrix itself. The test `kahan_shows_the_rank_is_a_heuristic` pins this. It can't
  be far below: |R_kk| >= sigma_k / sqrt(n - k + 1), since sigma_k <= ||R(k:, k:)||_F and each of those n - k + 1 columns is no longer than |R_kk|.
- Without a gap at tau the rank is a convention, and x may differ much from the one the truncated SVD gives.

**The pivots are what the definition says, but for rounding.** LAPACK until version 3.0, and LINPACK, downdate the norms w := w sqrt(1 - (|r|/w)^2) with a test that lets the error grow to order 1; a zero column
could become a pivot (Drmac and Bujanovic 2008). For each column we keep alpha, the norm when last computed from entries, t = 1 - sum (|r_i| / alpha)^2 over the rows finished since, and `size`, the size of the numbers whose rounding errors the column has: alpha if the norm was taken from the stored column;
the norm at the block's start if it was taken from a copy brought up to date ahead of the block's end; and never under m 2^-1021. The norm is alpha sqrt(t). **One rule decides when it is computed anew: it is used only while alpha^2 t > 2^-26 size alpha.**
*Claim:* the relative error of the norm's square is at most c u size alpha / (alpha^2 t) < c 2^-27, c a modest polynomial in m and k, whatever way the norm was found and however small it is.
*Proof.* Three errors add up. (a) The first norm's own. The entries it was taken from differ from those the finished block gives by at most c1 u size in norm: rounding in the block's update is relative to the column at the block's start (Higham, 2nd ed., Lemma 19.2, for the reflectors), and the rounding of m products to multiples of 2^-1074
is at most c2 m 2^-1074 = c2 u (m 2^-1021). So alpha^2 is off by at most 2 alpha c1 u size, and by c3 u alpha^2 for the sum. (b) Each later row's r_i has an error of at most c1 u size, so |r_i|^2 <= alpha^2 has one of 2 alpha c1 u size. (c) Each term is subtracted from t once, all partial values are in [0, 1]: a few u alpha^2 for each. As
alpha <= size, the sum is c u size alpha; divide by alpha^2 t. [] Round 2 had two rules, t > 2^-26 and alpha > 2^-26 size, each right by itself; together they lost accuracy twice, and gave wrong pivots on ordinary matrices with columns that shrink by about 1e-6 twice. LAPACK's present code (3.1 and later) uses the threshold 2^-26.5, the square root of its epsilon 2^-53.

**Tiny remainders.** After the first column of a constant matrix (or the first r of one of rank r) the rest is rounding error, whose rounding errors come next, and so on down to 2^-1074. When every remaining column is under 2^-600, the remaining rows and columns are multiplied by a power of two. Reflectors, pivots and Q are the same, and
no arithmetic is done near underflow; at the end R's rows are divided again, each part of an entry rounded once. When all of it would be rounded to 0 it is 0, and the factorization ends. So the order of the pivots holds as elsewhere, up to R's **last rounding**: with d = 2^-1074 (times 2^e for a matrix with columns divided by 2^e, those with entries of 2^1001 or more),
every part of an entry is off by at most d / 2, twice, so |R_kk| by d and a column's norm by sqrt(2 k) d, k = min(m, n). The tests allow (1 + sqrt(2 k)) d and nothing more. (Round 2 allowed 1024 * 2^-1074; what it covered was the second of the defects above.)
All of Q's rounding errors go the same way on constant matrices: for 129 x 65 entries 1 + i, ||Q^H Q - I||_F is 1.5 max(m, n) 2^-52, judged in exact arithmetic (SciPy: 0.3, or 0.5 with another OpenBLAS kernel).
So sums along a column aren't run from the first row to the last. How many rounding errors, one after the other, a term can meet, for real numbers (PROVENANCE.md has the counts, and those for complex ones):

| sum over m rows | how | at most |
|---|---|---|
| inner products | blocks of 256 rows in four lanes, then pairwise | 68 + ceil(log2(ceil(m / 256))) |
| norms | groups of 64, up to 64 of them one after the other, then pairwise | 74 + ceil(log2(ceil(m / 4096))), for the sum of the squares |
| V^H V for a block of reflectors | groups of 32 rows, each in an array of its own, up to 128 of them one after the other, then pairwise | 160 + ceil(log2(ceil(m / 4096))) |
| other products, m' x m times m x n', if m' m n' <= 2000 | groups of 32, then these one after the other | 95 |
| and larger ones | the engine's blocks of 256 terms, up to 64 of them one after the other, then pairwise | about 320 + ceil(log2(ceil(m / 2^14))) |

A sum's error is at most that many u times the sum of its terms' sizes, to first order. So it hardly depends on m, but **it isn't small: up to some hundreds of u where all terms round the same way**, most of all for a few hundred rows and several right-hand sides, which go to the engine. On the constant and grouped columns tried, 10^4 to 10^7 rows, ||Q^H Q - I||_F came to at most 147 u (SciPy's to 4970 u). (Up to round 6 products of the fourth kind, and the third for at most 7 reflectors, were summed term by term.)

**Not claimed.** Bounds with explicit constants. That the permutation is LAPACK's: ties are decided by rounding (RESULTS.md). Accuracy for a column relative to its own norm in solutions of least norm below full column rank, in `solve_adjoint`'s, and in those from an SVD.

## Front ends (`front`)
### MATLAB
| call | function | solution |
|---|---|---|
| `A\B`, A rectangular | `matlab_mldivide` | basic |
| `lsqminnorm(A, B, tol)` | `matlab_lsqminnorm` | least norm |
| `decomposition(A, 'qr' or 'cod', 'RankTolerance', tol)`, then `dA\B`, `dA'\B`, `rank` | `matlab_decomposition` | basic, least norm; `dA'\B` for 'cod' only |
| `[Q, R, p] = qr(A)`, `qr(A, "econ")` | `matlab_qr` | |

- *Documented:* the rank is the number of diagonal entries of R from `qr(A,0)` over tol in absolute value (lsqminnorm, decomposition); lsqminnorm uses the complete orthogonal decomposition and minimizes norm(x) too, backslash need not;
  'qr' can't solve `A'\b`; `qr(A,"econ")`; abs(diag(R)) decreasing. The default tolerance is *not* documented as a formula ("based on the QR decomposition of A").
- *Inferred:* the default is max(m, n) 2^-52 |R_11|. It reproduces the tolerances printed on two documentation pages to all 7 digits: 1.072041e-14 for [1 2 3; 4 5 9; 6 7 13]
  (lsqminnorm) and 1.153778e-15 for ones(3) (decomposition), and the 1.882938e-13 = 8 * 2^-52 * 106 printed for magic(8)'s first 6 columns on pinv's page (backslash). These have m >= n: whether it is max(m, n) or m isn't decided by them. That backslash uses the same default and gives the basic solution is the repository's finding from three published outputs, one of which (magic(8)'s first 6 columns) is a test here.
- *The warning* "Rank deficient, rank = r, tol =  t." is due when r < min(m, n): always for `\` and decomposition objects (unless CheckCondition is false), for lsqminnorm only with "warn". `RankDeficient` prints it.
- *Ties:* remaining norms within 1e-12 (relative) are equal, and the first column wins (the repository's rule; magic(8)'s published answer needs it). Norms are then computed anew by the same rule with 0.01 instead of 2^-26, and R's diagonal may increase by that 1e-12.
- NaN or infinity in A or B: `NotFinite`; the front end decides (the documentation doesn't say). Empty A: zeros(n, s). A square A with `\` is not for this pack (LU), and sparse A neither. lsqminnorm's `RegularizationFactor` isn't covered.

### NumPy 2.5.1 and SciPy 1.18.1
| | `numpy.linalg.lstsq` (gelsd) | `scipy.linalg.lstsq`: gelsd (default), gelss | gelsy |
|---|---|---|---|
| function | `numpy_lstsq` | `scipy_lstsq_svd` | `scipy_lstsq_gelsy` |
| default cutoff | rcond = max(m, n) 2^-52 | cond = 2^-52 | cond = 2^-52 |
| counted (infinite ones as any other) | s_i > rcond s_1; an rcond <= 0 or >= 1 means 2^-53 | s_i > cond s_1; for gelsd a cond <= 0 or >= 1 means 2^-53, for gelss it is taken as it is | smin >= cond smax by the estimate; cond >= 1 keeps one column (equal estimates aside) |
| cond < 0 | as above (documented: -1 for machine precision) | ValueError; for m = 0 or n = 0 not looked at | the same |
| cond a NaN | **here an error, not there** (deviation 2) | the same | the same |
| residuals, squared | one for each column of b if m > n and rank = n; **else empty** | m <= n: empty; m > n: numbers if rank = n, **else NaN** | always empty |
| singular values | s | s | None |
| n = 0 | m > 0: \|\|b\|\|^2; m = 0: empty | \|\|b\|\|^2, also for m = 0 | the same, and s is an empty array |
| m = 0 | x = 0, residuals empty | the same | the same, s an empty array |
| NaN, infinity in A | LinAlgError (the SVD pack refuses the matrix) | ValueError | ValueError |
| in b | no error: NaN in x | ValueError | ValueError |

The empty and NaN residuals are documented; the values for rcond outside (0, 1), at equality and for empty shapes were observed. A squared residual over the largest double is infinite, as there.
`scipy.linalg.qr(a, pivoting=True)`: `scipy_qr`, 'full' (Q m x m, R m x n) and 'economic' (m x k, k x n); p from 0; NaN refused.

### R
| call | function |
|---|---|
| `qr(x, tol = 1e-7)`, real x, `LAPACK = FALSE` | `r_qr`; `$rank`, `$pivot` (add 1); `RQr::factorization` for qr.Q, qr.R, qr.qy, qr.qty (below) |
| `qr.coef`, `qr.solve`, `qr.resid`, `qr.fitted` | `coef` (NA is NaN, marked in `aliased`), `solve` (0 for NA), `resid`, `fitted` |
| `lm.fit(x, y, tol = 1e-7, singular.ok)` | `r_lm_fit`: coefficients, residuals, effects, rank, fitted.values, df.residual = n - rank |
| `qr(x, LAPACK = TRUE)`, complex x | `qr_pivoted`; R then says the rank is min(n, p) |

- *Documented* (the manual page `qr`, Arguments and Value): tol is "the tolerance for detecting linear dependencies in the columns of x", used only for LAPACK = FALSE and real x; `rank` is the rank "as computed by the decomposition", and `pivot`
  "information on the pivoting strategy". A note on the page adds that the routine moves columns with near-zero 2-norm to the right-hand edge of the matrix. What is compared, and how, is not documented. This is **not** LAPACK's pivoting: columns keep their order unless they are
  found dependent, and |R_kk| isn't sorted.
- *Observed,* the rule for dependent columns. The calls are in tools/r_rule.R, R 4.3.3's answers in tests/r_rule.txt (90 calls) under the names given here; e1, e2, ... are unit vectors.

  **Columns are taken in the order given. Let v be what is left of column x_j when its projection on the columns kept before it is subtracted. The column is dependent if ||v|| < tol ||x_j||, else it is kept. P: the kept columns in their order; then those not looked at; then the dependent ones in
  their order. The rank is the number kept.**

  | question | calls and answers |
  |---|---|
  | compared with what? | *its own norm:* (2^20 e1, 2^-30 (1,1,0)) at tol 2^-5 has rank 2 (`small_column_kept`), so not with the matrix, the largest column or a fixed number; (2^-30 e1, (1, 2^-10, 0)) has rank 1 (`small_column_first`), so not with the columns before. Both at 2^-40 of the size: the same (`both_small`, `both_small_sent`), and with columns scaled by 2^-1000 to 2^1000 (`sizes_kept`, `sizes_sent`) |
  | the norm at the start, or one step before? | *at the start:* (e1, e2, e3, (1, 2^-4, 2^-8, 2^-12)) loses 2^-4 at each step and has rank 3 for tol = 2^-5, 2^-7, 2^-9 and 2^-11, and rank 4 for 2^-13 (`in_steps`) |
  | equality? | *kept:* at tol = 1 the first column (3, 4), and 2 e2 after e1, stay; at 1 + 2^-52 both go (`untouched_first`, `untouched_second`) |
  | zero columns | *dependent for every tol > 0,* also 2^-1074; *kept for tol <= 0,* and counted in the rank (`zero_columns`, `all_zero`). The same for a column of which exactly nothing remains (`nothing_remains`) |
  | tol <= 0; tol > 1 | every column is kept, up to n (but see deviation 8); none is, and P is the identity (`zero_columns`, `over_one`) |
  | order of the dependent ones | *as given,* also if found at different steps: (a, 2a, 0, b, a+b, -b, d, a-d, e5, b+d) has the pivots 1 4 7 9, 2 3 5 6 8 10 (`order_1` to `order_4`) |
  | n < p: once n columns are kept | *the rest isn't looked at* and stays before the dependent ones, dependent or not: 1 3, 4 5 6 7, 2 (`wide_1` to `wide_4`, `one_row`) |
  | the last row | is like the others: (e1, (1, 2^-10)) in 2 rows has rank 1 at tol 2^-9 and 2 at 2^-11 (`last_row`) |

  *Is ||v|| computed anew, or carried along from step to step?* The outputs differ measurably from the rule, so R's norm isn't one computed anew (tools/r_norms.R, tests/r_norms.txt). Columns c after e1, ..., ek, whose ratio ||v|| / ||c|| is known exactly, 500 for each distance from tol = 1e-7:
  where c's entries fall in 3, 5 or 10 steps, R decides wrongly in about half of them (43 to 57 percent) if the ratio is within 1e-3 of tol, relatively, in 9 to 15 percent at 1e-2, and in none from 3e-2 on; in one or two steps, or where all entries are of one size, in none, to 1e-8. In other matrices it is wrong farther away (deviation 7).

  *What outputs could not settle, and what we do.* (1) How R carries the norm along, and when it computes it anew. We didn't look for it: ours is computed from the entries of v for each decision, by `nrm2`, which can't overflow. But v has the reflectors' rounding errors: our decisions are the rule's **for a matrix whose columns differ from those given by at most c u of their own norms** (c, and the theorem assumed, as in "What is proved").
  For the matrix given, that depends on the columns kept before. If they are far from dependent, v's error is about c u ||x_j||, so about 1e-9 of ||v|| near tol = 1e-7. A kept column of which only the part p of its norm remained gives a direction with an error of about u / p, and so v one of about u / p ||x_j||: after one with p = 1e-7 that is about 1e-2 of ||v||,
  **and after two or more such columns our decision can be another than the rule's though the ratio is far from tol, by a factor of thousands.** Seen at tol = 1e-7, after kept columns with ratios 1.05 to 20 times tol: after one, wrong up to 1 percent from tol; after two, up to a factor of 990; after three, of 4500 (farther was hardly tried). R's decisions there were wrong about as often as ours.
  (2) Equality, ||v|| = tol ||x_j|| exactly. We compare with "less than" everywhere, with tol ||x_j|| rounded once; but the computed ||v|| has its own rounding errors, and here they decide, **also at tol = 1:** the columns (1, -1), (1, 1) have rank 2 at tol = 1 by the rule and in R, and rank 1 here.
  Of 5703 small integer designs with equality at tol = 1, R kept the column in all, and we send 1170 away. Below tol = 1 R's answer too is that of its rounding ((4, 3) after e1 at tol = 0.6 goes, (15, 8) at 8/17 stays; `rounding_`). (3) Whether R treats a zero column apart, or compares 0 with something: every call agrees with both.
  Here it is a case of its own: it has no direction and no norm to compare with. (4) Whether a dependent column is looked at again later. It can't matter: what is left of it only gets shorter. We decide once. (5) For tol under about 1e-15 rounding decides whether something remains, in R and here, and the two can differ.

  R_kk = -sign(a) ||column|| also when the column is already zero below a, the last row excepted (`sign`, `sign_zero_entry`, `sign_one_row`). `qr.solve` is an error if rank < min(n, p); lm.fit without rows is an error, and with singular.ok = FALSE if rank < p.
- *How it is computed* (`src/limited.rs`). At most 32 columns are decided at a time, each on a copy brought up to date by the reflectors of its window; then all columns that aren't kept get the window's reflectors in one block. A kept column costs one exchange of columns, a dependent one none until the end, so
  the work is that of a QR factorization without pivoting, and about 64 m operations (at most 128 m) for each column besides.
- **Past the rank**, observed in R 4.3.3 on 1843 rank-deficient designs and in 60 kept as a test: Q is the product of the first `rank` reflectors only, in `qr.Q`, `qr.qy`, `qr.qty` and lm.fit's `effects` (the rows past the rank are what those
  reflectors leave of y). But `qr.R` is triangular in the dependent columns too, by further reflectors that Q leaves out. So there qr.Q %*% qr.R isn't x's column. It differs from it by at most **2 tol** times the column (but for rounding): what is left of the column after the first `rank` reflectors, at most tol of it, stands in R turned over by the further ones, x = [[1,1],[0,9e-8],[0,0]] gives 1.8e-7. `q`, `r` and `apply` of `factorization()` do the same: x = cbind(1:3, c(1,2,3+2^-30)),
  y = (1,2,4) has the effects -4.54344, -0.338187, 0.492719.
- **Where rounding decides, R and we can differ.** (1) A kept column whose pivot entry is 0 in exact arithmetic (dummy variables): the sign of R_kk is that of a rounding error. If it differs from R's, so does the reflector, and with it, *in size and not only in sign*, everything after it: the later rows of
  effects, `qr.qty` and `qr.qy`, and Q's later columns. Coefficients, residuals and fitted values don't depend on it. A reviewer found it in 58 of 5865 small rank-deficient designs, each with such an entry. (2) `qr.R`'s entries past the rank come from reflectors chosen by what little is left of those columns: they can differ by about 1e-9 of the column;
  the norms of what is left agree.
- `factorization().solve_basic(r)`, `rank` and `dropped` are about x and R, not about that shorter Q: they are right for any r up to min(n, p), also over R's rank, since a solution of rank r takes the first r of all the reflectors that made R. R has no such call.
- The rank 1e-7 rule is a heuristic of the same kind: R(1:r, 1:r) may be ill conditioned though no single step drops by 1e7 (the 9 x 9 matrix with the entries 1 / (i + 2j)^2 has rank 7, `squares` in tests/r_rule.txt).

## The SVD path, and how la.svd-dense joins
gelsd and gelss need singular values and vectors, which that pack makes. Nothing of it is used or linked here: `SvdInput { u, s, v }` takes u (m x k or wider), s (k values) and
**v, not v^H** (n x k or wider), which are `Svd`'s fields for `Vectors::Thin`; its `Mat` and `C64` have the same form as ours (columns, `into_data()`), so joining them is `Mat::new(m, k, svd.u.into_data())`, or one shared type when both
are in the engine. The front end calls `svd(a, Thin, DivideAndConquer, cancel)`, then `numpy_lstsq` or `scipy_lstsq_svd`; its `NotFinite` is NumPy's LinAlgError and SciPy's ValueError.
Checked: shapes; s finite, nonnegative, descending. **Not checked, the caller's word:** that u and v have orthonormal columns and u s v^H = A. If A's norm is over the range s_1 is infinite, and refused: scale A by a power of
two first and divide x by it. For the solution, a relative error c u in each of the three makes x the exact one of a problem that near, by the argument above, for the rank counted.

## Deviations from the references
1. **No division by a zero pivot.** gelsy with cond = 0 on an exactly singular matrix accepts the zero (0 >= 0) and divides by it; we stop there. No x is lost: with a zero R_kk no solution of rank k exists.
2. **A NaN tolerance is an error** (`Tolerance`, "the tolerance is NaN or out of its range"), in the core and in every front end, also for an empty matrix (`r_lm_fit` without rows: `Empty`). This differs from NumPy and SciPy, which accept it: gelsd then counts every singular value, also a 0, gelss every one but 0, gelsy one column. R's `qr` refuses it too, and infinite ones;
   R's `lm.fit` takes them (NaN and Inf: rank 0; -Inf: every column), and `r_lm_fit` refuses all three. Otherwise negative, zero and infinite ones do as the reference does (test `odd_tolerances`). For MATLAB, which wasn't run, a negative one is refused.
3. **x out of range is an error** (`Overflow`), where SciPy and NumPy give inf ([[1e-200]] x = 1e200).
4. **An infinity in one column of b** makes only that column of `numpy_lstsq`'s x NaN. NumPy scales all columns by the largest entry, and all are lost (a NaN loses only its own column there too). With n = 0 such a column's residual is NaN here, infinite there.
5. **No right-hand sides:** the rank is still the matrix's (gelsy says 0; gelsd in SciPy raises an internal error).
6. gelss also drops singular values under 2^-1022 whatever cond says; we only drop zeros. They are correct inverses (tested with 1e-320), and cond = 2^-52 drops them anyway unless s_1 is as small.
7. **The norms in R's rule are computed from the entries at each step.** Where a ratio is near the tolerance R's choice can differ from what exact arithmetic gives for its rule; **for tolerances under 1e-7 also where it is far from it.** Then other coefficients are NA than in R. Designs of powers of years (3 to 8 columns, 6 to 59 rows; years from 1 to 2450), 3000 for each tolerance, judged in 120 digits:

   | tol | 1e-5, 1e-6 | 1e-7 | 1e-8 | 1e-9 | 1e-10 | 1e-11 |
   |---|---|---|---|---|---|---|
   | R's rank or pivots aren't the rule's | 0 | 27 | 1087 | 1042 | 883 | 719 |

   At 1e-7 the farthest ratio decided wrongly was 10 percent from tol. From 1e-8 down R kept columns of which only about a thousandth of tol remained, or less, and at 1e-8 it sent one away at 2.6 tol. Ours were the rule's in all of these. In 6000 more, at 1e-5, 1e-7, 1e-9 and 1e-11, only those where R and we differ were judged: ours failed once, at tol = 1e-11, with a ratio 1.6e-4 (relatively) from it.
   (After kept columns near the tolerance both can fail farther away, also at 1e-7: (1) above.)
   **At the default tolerance, on ordinary designs:** of 16,000 (tools/r_judge.py: powers of 2 to 5 of calendar years or of measurements, and columns of which 1e-9 to 1e-5 remains) rank or pivots differ in 20 (19 with another OpenBLAS kernel, which makes slightly other designs), 17 of them powers of calendar years, and in all of them ours is what the rule says in 120 digits (as it is in the other designs of the 16,000). Example: the columns 1, t, ..., t^4 for the 22 years t = 2000, ..., 2021, tol = 1e-7. Of t^3 0.244e-7 of its norm is left and of t^4 0.976e-7, both under tol: we
   find rank 3, and t^3 and t^4 are NA. R 4.3.3 keeps t^4: rank 4, only t^3 is NA, and the other coefficients differ (`rounding_years` in tests/r_rule.txt). (For 20 years both give rank 3, for 24 both rank 4.) Centre the years, or use orthogonal polynomials, and the question doesn't arise.
   And our rule holds at every scale: R keeps a column that is a multiple of the first when its norm is very small (always below about 2.4e-317, for some columns from 1.4e-316 down), and then gives NaN or huge coefficients; ours is dependent.
8. **R with tol <= 0 and a column of which nothing remains** (x = [[1,0],[2,0]]): the rank counts it, as in R (on larger designs with repeated columns R's own numbers can turn into NaN there, and its rank is then under min(n, p): in 29 of 4000 designs with 15 to 130 rows and columns, in none of 20,000 up to 14 x 14; a reviewer also saw it with entries of 2^931 to 2^984; ours counts every column); R's coefficients are then meaningless numbers, ours an error, `Singular`.

## Open
- Strong rank-revealing QR (Gu and Eisenstat), which has the bounds this one lacks; lsqminnorm's regularization; single precision; iterative refinement; a QR factorization without pivoting first for m much larger than n.
