# la.banded: banded, tridiagonal, cyclic and block-tridiagonal systems

Real double precision. u = 2^-53, eps = 2^-52. Rust, std only. Indices start at 0.

## What already exists in Sagebrush
Nothing in the Rust engine (`engine/nd` has dense LU, Cholesky, condition estimation). In Python, `lib/scipy/interpolate.py`
has a private pure-Python tridiagonal solve (`_solve_banded_11`), `lib/_matlab_sparse.py` has MATLAB's `spdiags` and a
banded path for backslash; `lib/scipy/linalg.py` solved `solve_banded` and `solveh_banded` with a full
matrix. They, `cholesky_banded`, `cho_solve_banded` and `eigvalsh_tridiagonal` call this crate now, through `lib/_packs/eigen_banded.py`.

## Conventions
- **Finite input.** NaN or infinity in an input is `NonFinite`. A result that isn't finite, or a number on the way to it, is
  `Overflow`, never returned as a number (exceptions, where the value is infinite if it exceeds the range: `norm`, `Det::value`, and `berr` when the products in
  |A||x| overflow; a failed system of `batch_solve` is NaN). That holds for errors too: a pivot that is zero after an earlier number of the
  factorization overflowed is `Overflow`, not `ZeroPivot` or `SingularBlock`; a multiplier e/d beyond the range is `Overflow` in `SpdTri` and `Thomas`.
  (`BandChol` needs no such test: |l_ij| <= sqrt(a_ii) for a positive definite matrix, so but for rounding an overflow there means "not positive definite".)
- **Underflow** isn't reported. When entries differ by more than about 100 powers of ten, a pivot that should be tiny can lose digits, or become 0
  (then `ZeroPivot`), and `det` is wrong by the same factor, even by many powers of ten. As in LAPACK's elimination, the error is
  below rounding level of the largest entry if that is above about 1e-307.
- **Right-hand sides** are column after column in one slice, solved in place; the length must be n times the number of
  columns (n = 0: empty), otherwise `Shape`. After an error the slice's content is unspecified.
- **Cancel.** `cancel: &dyn Fn() -> bool`; true means stop, reported as `Cancelled`. The loops that
  scale, eliminate, substitute or form residuals ask at least once per 65536 rows (or numbers), or per column (block) when
  that is more work. Between them stand plain passes that don't ask (allocating, copying, looking for NaN, sums and the largest entry
  of a vector or factor, scale factors applied to a right-hand side): their time is proportional to the storage. Conversions, the product
  with one vector, norms, determinants, `logdet`, `inertia` and closed forms take no cancel check; they are single passes over at most 2^31 numbers.
- **Sizes** are computed with checked arithmetic; one array, and the band array a view describes, has at most `MAX_ELEMENTS` = 2^31 entries, else `TooLarge`;
  an allocation that fails is `TooLarge` as well. (On wasm32 one array has at most 2^28 doubles, so there the bound refuses nothing that would fit.)
- **Strides.** `MatView`/`VecView` describe any strided array (offset, strides of either sign), checked against the slice
  before use; `gather`/`scatter` move strided vectors.
- **Singular** means: a computed pivot that is exactly zero (`ZeroPivot{index}`), except where a rounding-level test is stated below.
  For a matrix that is singular to rounding level the outcome depends on rounding and so differs between functions: `tridiag_inverse_band` can
  say `ZeroPivot` where `TriLu` returns numbers, and `Thomas` returns numbers of size 1/eps for a weakly dominant matrix that is exactly
  singular, like [a a; b b] with the doubles a = 0.30000000000000004, b = 2.8. No plain solve warns of this; `rcond` does.

## Storage (`BandMatrix`, m by n, kl sub- and ku superdiagonals)
| source | rule |
|---|---|
| LAPACK, `scipy.linalg.solve_banded` | A[i,j] = ab[ku+i-j, j] |
| `solveh_banded` upper / lower (`SymBand`) | A[i,j] = ab[w+i-j, j] (i <= j) / ab[i-j, j] (i >= j) |
| SciPy `dia_matrix`, `spdiags(data, offsets, m, n)` | A[j-d, j] = data[k, j], d = offsets[k]; columns past data's width are zero, surplus ones ignored |
| MATLAB `spdiags(B, d, m, n)`, m >= n | A[j-d, j] = B[j, k] |
| MATLAB `spdiags(B, d, m, n)`, m < n | A[i, i+d] = B[i, k] |

The two MATLAB rows are the documentation's "lower part / upper part of the column" sentences; its examples (5x6 and 6x6) are
tests. `Unused::MustBeZero` makes a conversion refuse a nonzero number in a place the layout doesn't use
(`UnusedNonzero`): that is what a diagonal shifted by one produces. `Unused::Ignore` does what SciPy and LAPACK do. Repeated
offsets are refused. Bandwidths >= the size are cut to size - 1, each by its own dimension (kl by m, ku by n), also when the other dimension is 0:
a 0 by n matrix from `from_dense` stores n numbers, and the 100000 by 0 matrix with kl = 99999 is allowed (it stores nothing) while its
`transpose`, 10^5 columns of 10^5 numbers, is `TooLarge`.

`BandMatrix::from_columns` and `SymBand::from_columns` take over an array that already is LAPACK's, without a copy.

Operations: `get`, `set`, `to_dense` (column after column), `from_dense`, `to_dia`, `to_matlab`, `transpose`, `matvec` (A or A'), `mul` (band times
band), `norm` (1, infinity, largest entry, Frobenius, the last one scaled against overflow).

## Solvers
Everything called "refined" returns, per column, x and `berr` = max_i |b - Ax|_i / (|A||x| + |b|)_i with the residual evaluated
in doubled precision (0/0 = 0; two-term sums and fused multiply-add, so products below about 2^-969 lose accuracy). Refinement stops when berr <= eps/2, when it fails to halve, or after 10 steps, and returns the
best x seen; `berr` belongs to the returned x. **It is a measured number, not a promise**: berr <= 3 w eps
(w = kl+ku+1) is what the tests see on matrices that aren't close to singular; it isn't proved for all input. It can be much larger for a good x when
all terms |a_ij x_j| and b_i of one row are zero or tiny, because x_j that should be 0 are rounding errors; and when the entries are spread over
some thirty powers of ten, also if `rcond` is harmless (seen: 3e5 eps for a cyclic matrix of order 5 with entries from 1e-16 to 1e17, `Folded`).
For `LowRankLu::solve_refined` the system measured is the bordered one, [B U; V' -I][x; y] = [b; 0], not (B + UV')x = b.
`Factor::solve` is the plain solve and returns no error measure; `Ok` alone doesn't say that x has correct digits. (Exceptions are the checked solves under 6.)
In elimination with partial pivoting the numbers can grow by up to 2^(n-1) for a full matrix of order n, and the digits lost grow with them: for Wilkinson's
matrix (1 on the diagonal and in the last column, -1 below) of order 64 no digit of x may be right. That is rare, but possible in `BandLu`, `AbdLu`
and `Folded`, for wide bands or blocks, and in `BlockTriLu` when the blocks differ much in size. `BandLu::growth` shows it; `BlockTriLu::growth` is relative
to the largest block and may not (see 5); `AbdLu` and `Folded` report no growth. `solve_refined` measures the error and
was right for these matrices in our tests.

`rcond` (any matrix with a factorization) multiplies its right-hand sides by a power of two near the square root of the norm, so the size
of the matrix's numbers doesn't matter. The estimate is a lower bound for |A^-1| in exact arithmetic, so rcond isn't too small
beyond the errors of the solves (which are large when the growth is: a factor 500 too small was seen at order 64 with growth 9e18); it can be too large (Higham (15.6) shows matrices where it is). It is 0 when a solve overflows
even so. A norm above the range is `Overflow`.

1. `BandLu`: partial pivoting, PA = LU, storage 2kl+ku+1 per column, O(n kl (kl+ku)); O(n (2kl+ku)) per solve, A or A';
   `det` = mantissa in [0.5, 1) and binary exponent; `rcond` in the 1- or infinity-norm; `growth` = max|U|/max|A|.
2. Tridiagonal (`Tridiag`: dl, d, du):
   - `TriLu`: partial pivoting; growth <= 2 (Higham after Thm 9.11).
   - `Thomas`: no pivoting. `new` first *verifies* |d_i| >= |dl|+|du| by rows, or by columns, exactly (the sum's rounding error is
     taken into account), else that the matrix is symmetric and all computed pivots are positive; else `NotDominant{row}` (first
     row that breaks row dominance). Weak dominance is enough: Higham Thm 9.13, 9.14 give |dA| <= 3h(u)|A|, h(u) = (4u+3u^2+u^3)/(1-u)
     (without the 3 for positive definite, there for u small enough). For positive definiteness the evidence is the computed pivots, not an exact proof.
   - `ToeplitzTri`: constant (a, b, c), dominant; keeps pivots only until they repeat. Once u_{i+1} = u_i in floating point all later
     ones are equal (same operation, same operands), so the result is bit for bit `Thomas`.
   - `SpdTri`: LDL' for positive definite; `NotPositiveDefinite{index}` at the first pivot <= 0; `logdet`.
   - `SymTriLdl`: symmetric indefinite, 1x1 and 2x2 pivots, no interchanges (Higham Alg. 11.6, Bunch); `inertia`, `det`.
     Normwise backward stable (Higham Thm 11.7). Inertia is that of a matrix within rounding of A. The determinant of a 2x2 pivot
     [a b; b c] is b^2 (ac/b^2 - 1), the quotient formed from mantissas and exponents: c/b may overflow, ac/b^2 is below 1 by the pivot
     test. Such a matrix has `det` and `inertia`, while `solve`, which needs c/b, is `Overflow`.
   - `batch_solve`: m systems of order n, entry i of system s at [i*m+s]; same operations as `TriLu`, so bit for bit the same,
     and the same reason when the factorization fails; one `BatchStatus` per system; a failed system's column is set to NaN.
   - `tridiag_inverse_band`: the three central diagonals of A^-1 and its trace, tridiagonal A without conditions on dominance or
     symmetry, O(n) (below). It returns no condition number: a singular matrix whose computed pivots aren't exactly 0 gives numbers of size
     1/eps. Where that matters, ask `rcond` with a `TriLu`.
3. Cyclic (`CyclicBand`): row i has coefficient k (-kl <= k <= ku) added to column (i+k) mod n; for small n several fall on
   the same place and are summed (kl+ku+1 > n), in rounded arithmetic: the matrix solved, and the one `berr` refers to, has the rounded sums
   (1e16 + 3 - 1e16 counts as 4). The same holds for a cyclic `BlockTri` with one or two block rows. `CyclicLu` has two methods. `Folded`: equations and unknowns in the order 0, n-1, 1, n-2, ...
   neighbours at cyclic distance k are at most 2k apart, so the matrix has bandwidth 2max(kl,ku) and `BandLu` applies: no small
   matrix at all. `Bordered`: the last max(kl,ku) unknowns form the border (below). Both first scale rows and columns by powers of
   two: the largest entry of each row, then of each column, into [1/2, 1), or columns first if that leaves less grading. This undoes a
   bad scaling of the rows, or of the columns; for both at once, or D A D, the matrix can stay graded and be refused below. **Rounding-level test** for both: `IllConditioned{rcond}` when the estimated rcond (1-norm)
   of the scaled matrix is < 2(kl+ku+1) eps; that is how the periodic second difference is refused when no pivot is exactly 0.
   `Bordered` is meant for matrices whose leading band block B is harmless, as in splines and implicit schemes. A well conditioned
   cyclic matrix can have a B with an inverse that grows exponentially with n and no single small pivot to show it: the circulants with rows (1, 2),
   (0.1, 0.4, 1.25) or (0.25, 0.5, 1, 3) do. Then `Bordered` refuses for large n (`Growth`, `IllConditioned`, `SmallMatrix`,
   `TooManyTinyPivots`, or `Overflow` when B^-1 E leaves the range; see "Checked solves" under 6). `Folded` solves them.
4. `BandChol` (`SymBand`): A = LL', `NotPositiveDefinite{index}`, solve, `logdet`, `rcond`, `inverse_band`
   (entries of A^-1 inside the band, O(n w^2)), `trace_inverse`.
5. `BlockTriLu`: blocks of any order m >= 1, block LU, partial pivoting inside the diagonal blocks. A block tridiagonal matrix can be
   nonsingular and have a singular leading block, so this can fail where `BandLu` doesn't: `SingularBlock{block}`, or
   `Growth{growth}` when g = max(1,max_i |L_i|)·max_i |U_i| / max|A_i| · max(1, max_i r_i) > 2^26 (infinity-norms of blocks; `Overflow` if max|A_i|
   exceeds the range). r_i is the growth inside the diagonal block U_i: the largest entry of its own upper triangular factor over the largest entry of U_i.
   Then use `BlockTri::to_band` with `BandLu` and `solve_refined`. `growth()` is g, so at most 2^26. A large g means that the plain solve may have lost
   that many digits. A small g doesn't show the opposite: it is relative to the largest block, so a large block above the diagonal hides the growth. For
   [W hI; 0 I], W Wilkinson's matrix of order 64 and h = 1e13, g is 5.9e7 and accepted while the plain x has no correct digit
   (`BandLu::growth` gives 4.6e18, and `solve_refined` is right). No bound for the error is proved; the check requires a backward error <= 100·3m·eps·g on its cases. `solve_refined` measures.
   `BlockCyclicLu`: the last block is the border; the same limit holds for the blocks before it, and its solves are checked as under 6. There is no folded form for it; when it refuses, the
   matrix can be given to `CyclicBand` with kl = ku = 2m - 1.
   `AbdLu`: almost block diagonal in de Boor's description: block i has nrows, ncols and `shift` (its leading columns that no later
   block touches). A block may not end before the one above it (`Shape`): [2 1 1; 0 3 0; 0 0 4] needs its second block as (3 0), two columns, not
   as (3). Rows left over go to the next block, so each pivot is the largest of *all* remaining entries of its
   column: this is Gaussian elimination with ordinary partial pivoting. If up to some block there are fewer rows than columns that end
   there, or more rows than columns, the matrix is singular by its shape: `Structure{block}`, before any elimination. So at most
   ncols rows are open at a block, and the factors take at most 2 shift ncols numbers for a block, nothing for one with shift 0. The sum is
   checked against `MAX_ELEMENTS` before anything is allocated. Time O(sum of shift ncols^2), and ncols^2 for each block that is
   wider than what is open.
6. `BorderedLu`: [B E; F G], B banded n by n, p border rows and columns. `BorderedMatrix::arrow` has diagonal B;
   `LowRankLu` solves (B + UV')x = b as [B U; V' -I][x; y] = [b; 0]. O(n(kl(kl+ku) + p(kl+ku) + p^2) + p^3).
   `Bordered` cyclic and `LowRankLu` use it.
   r <= p is the number of raised pivots (below).
   The (p+r) by (p+r) Schur complement S is scaled by powers of two, factored with pivoting and **checked**:
   S is a difference and known only to about eps W, W = the absolute values of its terms added up, so the number looked at is
   rcond = 1/| |S^-1| W |_inf; `SmallMatrix{rcond}` if it is < 4(p+r) eps. (The usual condition number of S sees nothing for p = 1.)
   S^-1 is computed by plain solves, so the number itself is inexact when the elimination of S has a large growth (16 times too small was seen at order 64).
   If these sums overflow, rcond counts as 0. With p = 0 no pivot may be raised, so a singular B is `TooManyTinyPivots`.
   **Checked solves.** S says nothing about digits lost in x1 = B^-1 b1 - B^-1 E y, which happens when B^-1 E is large. So each solve of
   `BorderedLu` (hence of `CyclicLu` with `Bordered`, and `LowRankLu`) and of `BlockCyclicLu` computes the residual, refines
   while the componentwise backward error is above 16 eps (at most 10 steps, as above), and returns x only if
   |b - Ax|_i <= 2^-40 (sum_j |a_ij| max|x| + |b_i|) for every row i, for the scaled matrix (`BlockCyclicLu`: the given one);
   else `Growth{growth}`, the largest quotient in units of eps. So an x that is returned solves a system whose rows are within about 1e-12
   of the given ones; its error is at most about 2 cond times that, cond being the condition number in the infinity-norm of the scaled matrix (row-equilibrated).
7. `sturm_count` (eigenvalues <= x of the symmetric tridiagonal T), `eigenvalues_in` ((lo, hi], ascending, repeated by
   multiplicity; the zero matrix gives exact zeros), `toeplitz_eigenvalues` (closed forms, Yueh 2005: corners b, b -+ sqrt(ac)).

## Two arguments that aren't in the references
**Inverse band of a tridiagonal matrix.** Fix i, 0 <= i < n-1. Reduce rows 0..i from the top by plane rotations until only
one of them, (r_i, s_i), still involves x_i, x_{i+1} and nothing before; it is a unit combination of rows 0..i in which row i
has coefficient p_i. Do the same from the bottom: (t, v) on x_i, x_{i+1}, with coefficient q of row i+1. With M = [r_i s_i; t v],
M (x_i, x_{i+1})' = (p_i b_i + ..., q b_{i+1} + ...)', where the dots don't contain b_i, b_{i+1}. Hence
[X_ii X_i,i+1; X_i+1,i X_i+1,i+1] = M^-1 diag(p_i, q) for X = A^-1. The two reductions together are an orthogonal Q with
(QA) block triangular around M, so M^-1 is a submatrix of A^-1 Q' and |M^-1|_2 <= |A^-1|_2: no pivoting and no large
intermediate numbers appear unless A^-1 is large. The top reduction is a QR factorization, so A is singular exactly when
R has a zero on its diagonal (the column to be reduced is 0 in both rows, or the last row is 0); that is `ZeroPivot`. Rows and columns are
first scaled by powers of two (as for cyclic matrices) and the result is scaled back; the argument is about the scaled matrix. Both rows of M are brought to
about 1 before det M is formed, so its two products don't both underflow, and it is evaluated with one extra product error, so
that cancellation in it costs nothing beyond the entries' own errors. What remains outside the argument: a matrix whose
entries still differ by more than about 1e300 after the scaling can lose small ones by underflow.

**Boosted pivots.** If B is singular or nearly so, the border method breaks although [B E; F G] may be well conditioned.
All of A is first scaled as for cyclic matrices. In the elimination of B a pivot below sqrt(eps) times its row's scale gets tau added. The pivot row is original row k minus
multiples of earlier pivot rows, so this is the same as adding tau to B[k,j]. The exact system is recovered with one more
border unknown y = x_j and equation k corrected by -tau y. At most p pivots are boosted. That is a limit, not a proof that p are enough: a
nonsingular matrix with p border columns has a B of rank >= n - p, but elimination can meet more zero pivots than n - rank B (B with ones
above the diagonal and zeros elsewhere has rank n - 1, and every pivot is 0). With more tiny pivots a second pass uses 8 eps; still too many:
`TooManyTinyPivots`, also for some good matrices: with that B, a border that makes the whole a permutation matrix is refused.
Refusals of good matrices aren't rare when B has rows of zeros. Of random matrices of order 18 to 164 with one to three such rows and a condition number between
3e3 and 1e7, between 1 in 150 and 2 in 5 were refused, by kind of matrix, as `SmallMatrix` or `TooManyTinyPivots`. `BandLu` of
the whole matrix has no such limit, at the price of the full bandwidth.

**Sturm count.** With T scaled to entries below 1, the loop is q_i = (d_i - x) - e_{i-1}^2/q_{i-1}. In floating point, without
underflow, q_i = [(d_i - x)(1+a_i) - e^2 (1+b_i)/q_{i-1}](1+c_i) with |a_i|, |c_i| <= u and b_i from the squaring and the division.
Put q_i = (1+a_i)(1+c_i) p_i. Then p_i = (d_i - x) - e^2 (1+b_i) / ((1+a_i)(1+a_{i-1})(1+c_{i-1}) p_{i-1}): the p_i are the exact quotients
for the same d and x and off-diagonal entries changed by a relative error of about 2.5 u, and have the signs of the q_i. A |q_i| <= 2^-1022 is
replaced by -2^-1022, a change of d_i of at most 2^-1021 of the matrix's size.

## What isn't there
Complex or single precision; a blocked (level 3) band LU; eigenvectors; a proof for the refinement bound; a bordered or block-cyclic
solve for good matrices with a bad leading part (they are refused, see 3 and 6).
