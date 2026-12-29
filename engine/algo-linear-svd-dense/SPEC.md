# la.svd-dense: the dense singular value decomposition

For an m x n matrix A of doubles, real or complex, with k = min(m, n):
A = U S V^H, S diagonal with s_1 >= ... >= s_k >= 0, and U and V with orthonormal columns.
In Rust, no unsafe, no threads; std and `engine/nd` (its matrix product) only.

## Interface
| function | result |
|---|---|
| `svd(a, vectors, method, cancel)` | `s`; for `Thin`, U m x k and V n x k; for `Full`, U m x m and V n x n; `vh()` gives V^H |
| `singular_values(a, cancel)` | `s` |
| `bidiagonal_svd(d, e, side, vectors, method, cancel)` | the same for a real bidiagonal matrix |
| `front::*` | the conventions of NumPy, SciPy, MATLAB and R for the decomposition, its values and condition numbers, below |

`Mat<T>` holds a matrix by columns (`from_row_major` for NumPy's order); T is f64 or `C64`.

**Methods.**
- `DivideAndConquer` (the front ends use it): Householder reduction to a real bidiagonal matrix, blocked over 32 columns; QR iteration up
  to 25 x 25 and for values alone, divide and conquer above; then the Householder reflectors, blocked. A matrix with one
  side at least 11/6 of the other (complex: 17/9) gets a QR factorization first. This is LAPACK's xGESDD.
- `QrIteration`: the same with implicit zero-shift QR at every size (xGESVD's algorithm).
- `Jacobi`: QR with column pivoting, then one-sided Jacobi on R^H (Drmac and Veselic). Slower; see Accuracy. **`bidiagonal_svd` has no
  Jacobi method**: asked for it, it runs divide and conquer (QR iteration without vectors) and sets `fallback`. Small values are then only
  right to about u s_1: for d_i = 10^(-i/2), e_i = 0.3 d_i, n = 60, s_60 is 1e-16 with vectors, where `QrIteration` gives 3.0e-30.

**Order, signs and phases.** s is descending and has no negative zero. The vectors are not unique: a pair (u_i, v_i) may be
multiplied by one number of modulus 1; for equal singular values any orthonormal basis of the space will do; and so for
the columns past k of a full U or V, and the vectors of zero singular values. We return what the algorithm gives, the
same on every run on one machine: the steps, deflation rules and sign choices are LAPACK's, so in most cases
the signs are NumPy's too (counts in RESULTS.md). That is an observation and not a promise; nobody should rely on a sign.

**Errors are values** (`SvdError`): `NotFinite` (a NaN or an infinity in A), `Shape`, `TooLarge` (a factor asked for has more bytes than an array can have, `isize::MAX`: refused before any work;
or the allocator refuses an array, at any point; there is no limit of our own), `Cancelled`, `Empty`, `Range` (`r_kappa` only, deviation 3), and
`NoConvergence`: QR iteration passed 6 n^2 steps' worth of sweeps, or a factor came out with a NaN or an infinity (neither was seen;
the values and factors are looked through before they are returned, by `bidiagonal_svd` too, so a NaN can't pass for an answer).

**`Svd::fallback`** is true if another method than the one asked for computed the answer:
- QR iteration on the same bidiagonal matrix for divide and conquer, when a merge failed (not seen since the merged values are sorted: before, 15 of 3,816 matrices I + x N, x near 1e-15, n = 450 to 650, did it, and a review found 10 of 5,318 such matrices with wrong vectors and this flag false; tested by making every merge fail);
- divide and conquer for `Jacobi`, when the sweeps don't settle or the vectors they give are not orthonormal: |V^H V - I|_F and |U^H U - I|_F, U's
  first min(m, n) columns, are computed, and over 40 (max(m, n) + 4) u the answer is dropped. The first happens on matrices of rank one or two such as all ones
  (5 of 12 built for it), and near underflow: 4.8 % of random matrices with entries over 600 decades. The second was never seen: a review counted 0 in 400,000 small matrices near underflow, where the first happened 198,302 times;
- in `bidiagonal_svd` whenever `Jacobi` was asked for.

The answer is as good as the other method's. Of the front ends only `matlab_svd` and `r_svd` return the flag; `numpy_svd` drops it.

**Cancelling.** `cancel` is called before each of these pieces of work: a column of the reduction or of pivoting; 32 to 96 reflectors
(also within their products, as follows); 2^26 multiplications' worth of a matrix product, or a piece of 96 rows and 96 columns of it if that is more; a reflector of the QR
factorization, and each column it is applied to if that has 2^18 entries; 64 roots,
or 64 columns of the arithmetic after them; one column's Jacobi rotations; and in QR iteration 2^20 entries touched, or one sweep if
that is more. It is called between the passes over A at the start and the end (looking for a NaN, copying, scaling), but not within one of them, or within a sort. Seen: 3.5 s for 3 x 10^7 values of a bidiagonal matrix without vectors.

**Scaling.** A is multiplied by a power of two 2^-e that brings its largest |re| or |im| into [2^464, 2^465), and s is scaled back. Squares of
norms stay finite there. The multiplication is exact but for entries under 2^-1486 of the largest, which lose digits, or everything when under 2^-1538. A
singular value over the largest double comes back as infinity, one that is subnormal is rounded; the vectors are the scaled matrix's, and
finite. `bidiagonal_svd` brings the largest entry to [2^1000, 2^1001). `cond` and `kappa` are formed before
s is scaled back: deviation 3.

**Cost.** Real, m >= n: 4 m n^2 - 4 n^3 / 3 operations for the values, and for n x n vectors about 4 n^3
more to apply the reflectors and up to 8 n^3 / 3 in divide and conquer, less when it deflates; complex: four times the first two.
Arrays used on the way have at most twice as many numbers, of the matrix's own kind, as the largest of A and the factors asked for; the work of the last merge, up to 2 n x (n - 1), comes close.
The matrix product's scratch isn't counted there: it has a fixed size, 155648 doubles (1.2 MB), more than a small A.
Memory for n x n with vectors: about 6 n^2 numbers (measured at n = 2000) beyond the input.

## Front ends
| | NumPy 2.5.1 | SciPy 1.18.1 | MATLAB | R |
|---|---|---|---|---|
| decomposition | `numpy_svd`: U, s, V^H; `full_matrices` | the same function | `matlab_svd`: U, s, **V**; full, `"econ"` thin, `0` thin only for m > n | `r_svd`: d, u, **v** with nu, nv columns, default k; none for 0 |
| values | `numpy_svdvals` | the same | `matlab_svdvals` | `r_svd` with nu = nv = 0 |
| cond | s_1 / s_k; p = -2: s_k / s_1; 0/0 is inf | | the same | `r_kappa`: `kappa(exact = TRUE)`, s_1 / the least s_i that isn't 0; 0 for a zero matrix † |
| NaN in A | LinAlgError "SVD did not converge" | ValueError "array must not contain infs or NaNs" | svd, cond: NaN throughout, usual shapes | error (`kappa` ‡) |
| infinity in A | see deviation 1 | as for NaN | as for NaN | error (`kappa` ‡) |
| empty A | full: identities, s empty; thin: m x 0, 0 x n; cond: LinAlgError | the same | the same shapes; cond 0 | error, in both † |

eps = 2^-52. **No condition number here decides a rank.** `numpy_cond` and `matlab_cond` divide the largest computed value by the least: infinity (0 for p = -2) only if that is exactly 0 or the ratio is over the largest double. So a singular matrix is
called singular only when its least value comes out as 0; often it comes out at some eps s_1, and the answer is a number near 1 / eps; for small matrices of low rank it can be far larger. `r_kappa` leaves out the values that come out as exactly 0; it has no tolerance either.

Sources: NumPy and SciPy were run, and their own (BSD) Python source and docstrings read; MATLAB from the documentation pages in
PROVENANCE.md (svd's NaN rule from a session in real MATLAB recorded in the repository); R from
its help pages: d, u and v, nu and nv, the error for NaN and infinity in `svd`, and `kappa(exact = TRUE)` as the largest over the smallest non-zero value. **Known only from a run of R 4.3.3 as a black box, not from the help pages** (marked † in the table): `svd` and `kappa` refuse an extent of zero ("a dimension is zero"); for a zero matrix `kappa`
is 0 (with a warning); and the 1 in deviation 3's example. **Neither from the help pages nor from a run, but inferred** (marked ‡): `kappa` refuses NaN and infinity, as `svd` does. No R was run for this version. Stacks of matrices and `hermitian=True` are for the front end; the last can use this
SVD as it is (the values are the same).

## Accuracy
Write F for the Frobenius norm and u = 2^-53. The numbers called "seen" or "measured" are the largest of our and the reviews' runs, not limits.

**Checked for each answer, not assumed.** For A not zero, `check/` measures r = |A - U S V^H|_F / |A|_F, |U^H U - I|_F and |V^H V - I|_F. If they
are r, a and b, then |s_i - sigma_i(A)| <= (r + ((1 + a)(1 + b) - 1) s_1 / |A|_F) |A|_F for all i; it adds a bound of its own
rounding to each number, so all of them are upper bounds. For A = 0 it asks for s = 0. Proof: with polar factors
U = Q_1 (I + E_1), |E_1| <= a, since each singular value x of U has |x - 1| <= |x^2 - 1|; the same for V; so U S V^H differs from
Q_1 S Q_2^H, whose singular values are the s_i, by at most ((1 + a)(1 + b) - 1) s_1, and Weyl's inequality finishes it. The
library doesn't run this check itself: it costs a matrix product or two.

**Expected, by the cited analyses** (backward stability, constants not proved here): r, a and b are a modest multiple of
max(m, n) u, for every method, however far apart A's entries are. Tests hold them to 60 (max(m, n) + 4) u; RESULTS.md has what was seen.

**Sums along a column.** The terms of a sum along a constant column all round the same way, and the error of a running sum of m of them grows like m u. So inner products add blocks of 256 terms pairwise (`dotc`, `dot4` and `cdot` in `scalar.rs`), norms the same with
blocks of 4096 (each of 64 sums of 64), and a matrix product with over 2^14 terms an entry is done in halves. *Bound*, to first order in u: a term that goes through q roundings is off by at most q u; in a real inner product that is 1 for the product, at most 63 for its lane (of four), 2 to join the lanes, 3 for
a remainder (the lane then has at most 62), and d = ceil(log2(ceil(m / 256))) for the pairs: so the error is at most (68 + d) u |x|^T |y|, 84 u for 10^7 rows. A complex one: (130 + d) u for each part, times the sum of the products' sizes. This bounds the sums, not the whole decomposition. With constant and grouped columns
of 10^4 to 10^7 rows the residual was at most 23 units of eps |A|_F with up to 20 columns (RESULTS.md), and 59 with 33 and 40 (a review). Not covered: sums over columns, and products of at most 2000 multiplications in all, which are running sums.

**Checked inside divide and conquer.** A merge replaces the vector z of its middle matrix M (first row z, diagonal D below) by the
z' for which the computed roots are exact singular values (Gu and Eisenstat; it exists because the roots interlace, which the
brackets below enforce). So |z' - z| bounds the error the roots make, whatever the root finder did. It is computed, and
over 32 k u |M| the merge counts as failed. Largest seen: 1.7 k u |M|.

**High relative accuracy.**
- *Bidiagonal, with `QrIteration` or for values alone.* For every singular value over the floor max(2^-1022, 1e-290 s_1) we write the relative error
  as c n u. **c is measured, and no bound for it is proved.** On random matrices (n from 2 to 2000, sizes from 1e-307 to 1e305, up to 300 orders of magnitude in one
  matrix) c was at most 46, and the tests hold those to 60. A search for bad matrices finds more: 135 at n = 4 (d = [0.6016, 0.009316, 2.303, 0.1475], e = [1.606e-5, 2.148,
  0.01402], rounded; the test has all digits) and 164 at n = 12; the same search against LAPACK's QR iteration found 88 at n = 4. What the cited theorems say (Demmel
  and Kahan 1990): a zero-shift sweep changes every value by a relative 69 n^2 u at most (theorem 6; 88 n u / (1 - t)^2 if every rotation has sin^2 <= t,
  theorem 7), and k of them by about k times that; setting an off-diagonal entry to zero by the relative tests, h = 98.7 u, changes every value by a relative n h / sqrt 2 at
  most (theorem 4; the absolute test, 6 n^2 2^-1022 after scaling, matters only under the floor). A shifted sweep has an absolute error of a multiple of u times the block's
  largest entry x. It is used only when a number g > x / (98.7 n), and g is at most sqrt n times the block's least singular value; so relative to
  that value the error is a multiple of up to 98.7 n^1.5 u. This last term is what is seen: a smaller h changed nothing. Below the floor, a rotation between
  entries more than 2^1022 apart has a cosine that underflows, and a value may be lost altogether (0 for 1e-250 beside 1e279).
- With `DivideAndConquer` and vectors the error is relative to s_1.
- *`Jacobi`* on A = C D, D diagonal and the columns of C (for m >= n; the rows for m < n) of unit length: every singular value to a
  relative error of a modest multiple, growing with m and n, of |C^+| u, however graded D is (Drmac and Veselic 2008, part I,
  proposition 2.4 and corollary 2.5, for full column rank). A square matrix with graded *rows* is not of that kind: pass its transpose. The
  first method only gives an error near u s_1. The pivoted QR factorization is LAPACK's dlaqp2 and the sweeps follow its dgesvj, whose limit is sqrt(m) u. Here they stop when no pair of columns has a cosine over max(4, sqrt n) u; if 40 sweeps, or six in a
  row without progress, leave one over n u, or if the vectors fail the check above, `fallback` is
  set and the answer is the first method's, without this accuracy. Not claimed where s_k / s_1 is under 1e-290; the vectors' orthogonality is, always.

**Convergence.** *The secular equation.* The steps with two poles, the first guesses of all roots but the last and the switch between the two methods are those of LAPACK's dlasd4 (Li 1993); what makes the iteration end is ours, as follows. A root is kept as mu = s - d_p, d_p the nearer pole, inside a bracket (lo, hi) of
numbers of one sign at whose ends f has opposite signs. Let N be how many doubles lie strictly between them; N < 2^63. Each point is
strictly inside and becomes an end. Eight steps are free; after them, whenever two steps have not halved N the next one goes a little past the
model's root, and if N still isn't halved the one after is the middle double, which halves it. So N halves at least once in four steps,
and a root takes **at most 8 + 4 * 63 + 1 = 261 evaluations**, whatever the steps, the rounding or the values of f do; the loop ends at
the latest when no double is left. Seen: 4.4 on average, 52 at most, over 320000 roots of two-scale matrices; the second review saw 77 in
equations made to be hard. A term that
overflows next to a pole is never taken for a root. *QR iteration* has LAPACK's limit of 6 n^2 steps.

## Deviations from the references
1. **An infinity in A is always `NotFinite`.** NumPy raises for some and for others returns NaN factors without a warning, and
   then `cond` says inf ([[1, inf], [2, 3]]). There is no decomposition.
2. **`Jacobi`** has no counterpart in NumPy, SciPy, MATLAB or R.
3. **cond and kappa are ratios of the singular values t of 2^-e A** (see Scaling), all of them finite. So a norm over the largest double is no obstacle: for [[M, M], [M, -M]] with M = 1.5e308 NumPy has s_1 = inf, and cond inf; here cond is 1. Only a returned s that can't be represented is inf.
   - *Why.* If scaling is exact, s_i = 2^e t_i, so s_1 / s_k = t_1 / t_k.
   - *Entries very far apart.* Let low = 64 max(m, n)^2 2^-1022, about 2^-1470 t_1 for small matrices. Scaling moves an entry by at most 2^-1075, so every t by under 2^-1061 (Weyl), far
     less than low. Under low, numbers may have lost digits or vanished. `r_kappa` gives **`Err(Range)`** if some t is 0 and A has nonzero entries that scale to less than low, unless the least t that isn't 0 is itself under low: then the ratio is over the largest double, and the answer is inf. The test looks at A's *entries*: a value that underflows as a product of larger ones comes back as 0, as in LAPACK, without an error. Example: [[1e300, 1e65], [1e65, 0]]
     has s = 1e300, 1e-170, but `r_kappa` gives 1 (what R's help page asks for once the least value is 0; that R does it is known from a run only). `cond` needs no such case: with a least t under low the ratio is over the largest double, so inf (and 0 for p = -2) is right.

## Not in this version
**Numerical rank, pseudoinverse, range (orth) and null space.** They count the singular values over a tolerance, and near the usual tolerances a computed value is not good enough for that: [[2.8e15, 2.8e15], [2.8e15, 2.8e15 + 6]] has exact rank 2 and a smallest singular value of 1.2 times the default tolerance max(m, n) eps s_1, and the rank function that was here counted 1, without an error.

A caller who counts the values returned here over a tolerance gets wrong counts near it, in both directions. Seen, not proved: true values up to 2.11 times 1e-15 s_1 and up to 1.56 times max(m, n) eps s_1 came out under the tolerance. In the other direction 1e-15 s_1 is no usable tolerance over 32 columns: exact zeros came out at up to 35 times that (769 x 769, nearly constant), and at 33 x 33 a true value of 0.2 times it came out at 1.13. Over max(m, n) eps s_1 no exact zero of a nearly constant matrix came out (largest 0.73 times it).

## Open
- Two-stage reduction (dense to band, band to bidiagonal), which would put nearly all the work of large values-only problems into
  the matrix product.
- dqds for the values alone: a relative error without the factor 98.7 n that a shifted sweep brings, and faster. QR iteration in the better of
  the two directions is what we have; its values can be 0.8 n eps s_1 off (identity + 1e-8 noise, n = 500), divide and conquer's 0.15 n eps s_1; near the identity up to 5.9 max(m, n) eps s_1 for 4 x 3; [[1, 20 eps], [0, 1]] gives 1 and 1, 10 eps off, where NumPy's values alone are right.
- A better orthogonality for all-ones matrices (up to 11.6 times NumPy's error, RESULTS.md).
- Single precision, a partial SVD (by index or by value), and a certificate returned with the answer.
- Blocked Jacobi, and Drmac and Veselic's second QR factorization, for speed.
