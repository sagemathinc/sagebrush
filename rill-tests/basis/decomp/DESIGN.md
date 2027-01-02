# Design (written 2026-12-25 05:34 UTC, before the code)
Arranged our own way from the definitions. Two files: `core.py` (numbers only, no R values) and `decomp.py` (R values, arguments, names); `joined.py` has the signatures.

## Data
A matrix inside is a list of columns, each a list of floats. Products are dot products by `math.sumprod` (correctly rounded sums of products), lengths by `math.hypot` (no overflow). One object, the **reflector** H = I - v v'/v1, serves everywhere: for x, s = sign(x1), r = |x|: v = s x/r + e1, so v1 = 1+|x1|/r, v'v = 2 v1, Hx = -s r e1. LINPACK's compact form stores v itself (v1 in qraux), LAPACK's stores v/v1 with tau = v1; so one factorization writes both.

## Parts of core.py
1. `factor(cols, rule)`: Householder QR. Rule "tol": a column whose remaining length is below tol times its first length goes to the end, the others keep their order. Rule "largest": the longest remaining column comes next. Remaining lengths are computed afresh, never updated by differences.
2. `tridiagonal`: Q'AQ = T by reflectors from the lower triangle.
3. `tri_eigen`: eigenpairs of T: tears T in halves down to size 1, joins by a change of rank one (secular equation; what may be taken for 0 or for equal is decided once for the whole join; weights computed again from the roots), nothing else is needed for small pieces. For values alone each piece carries only the ends of its vectors. The joins are matrix products.
4. `svd_jacobi`: A P = Q R by "largest"; one-sided Jacobi rotations on the columns of R' until all are orthogonal in the relative sense. From order 40 on R' is first multiplied by the eigenvectors of its Gram matrix, so that few rotations are left; orthogonality is tested by one matrix product. Missing columns of U or V are completed by reflectors.
5. `real_eigen`: scaling by powers of 2 (most uneven row and column first, lengths with the diagonal; every result is measured on the unscaled matrix, and the better of two counts if it misses the bound below), Hessenberg form, double-shift QR to real Schur form (first column by differences; a looser test for zero only when nothing moves), back substitution in complex numbers (blocks of two by elimination with the largest pivot), vectors times Z.
6. `cholesky`, `cholesky_pivot`, `lu` (for the condition numbers), `triangular solve`, two condition estimators (Cline-Moler-Stewart-Wilkinson; Hager-Higham, on the matrix in pivot order).
7. `hermitian_eigen`: unitary reflectors, phases out, then `tri_eigen`.
8. Sign rules, apart from the numerical parts, so that they can be exchanged.

## Bounds
| What | Time (flops) | Extra memory (numbers) |
|---|---|---|
| qr (n x p) | 2np^2 | 2np |
| symmetric eigen | about 9n^3 at most, less with deflation | 4n^2 |
| svd (n x p, n >= p) | 2np^2 + 12p^3 + rotations | 3np + 5p^2 |
| general eigen | about 25n^3 | 4n^2 |
| chol, lu | n^3/3, 2n^3/3 | 2n^2 |
Errors aimed at, tested with factor 10 max(n,p) eps: |A-QR|, |A-UDV'|, |AV-VD|, |R'R-A| over |A|; |Q'Q-I|, |U'U-I|, |V'V-I|.

## What Rill gives
The helpers of lib/_rill/adapt.py; print() of the classes "eigen" and "qr"; `matmul`, the engine's product, for matrices from order 40 on. Arguments come unevaluated but for the first one, and are evaluated when `Ask` reads them. Before anything large is built, memory is asked for; test/rill-part-decomp.test.ts measures that the peak stays below it.

## Beside the part `linear`
`linear` has eigen(): it reads the arguments, decides whether a matrix counts as symmetric (`symmetric.py`) and answers for size 1 and 2. For larger ones it asks `eigen_pairs()` here. solve() of a "qr" object is `solve.qr()` here. determinant() is linear's alone.

## Round 4
Sign and phase have a section of their own in core.py: `leader` (the entry that decides), `in_phase` for complex vectors. Part 8 above means these. kappa() with norm = "I" turns the triangle and uses the one estimator there is.

## Round 5
**The symmetric case without a second method.** The definition gives one fact: taking abs(b) from the two diagonal entries beside an off-diagonal entry b leaves two independent smaller problems and a change of rank one. The fact holds for size 2 as for size 500, and a piece of size 1 is solved by looking at it. So `tri_eigen` is one short recursion, and `join` the only numerical step; shifts, sweeps and their limit are gone. The change of rank one needs only the last row of the upper vectors and the first row of the lower ones, so values alone are found from two numbers per value. Price: sizes up to 10 take two to three times as long (0.3 ms for size 4), values alone 1.3 to 5 times (size 200: 0.8 s), vectors from size 24 on up to a fifth more, at size 200 the same.

**Results that look like y.** `like_side` takes over the attributes of y as they are; `qr.resid` hands y back when the rank is 0.

## Round 6
**One loss for each join.** A join turns D + gg' into its eigenpairs; g carries the size of the torn entry itself, so no factor stands beside it. The question what may be neglected is asked once for the join, not entry by entry: L = eps times a bound of its norm. First the smallest couplings go together while their joint effect is below L (`without_smallest`). Then poles within L of each other form groups (`groups_of`), and one reflector, the object used everywhere else, gathers a group's couplings in its first member. What is left has different poles and no zero coupling, as the secular equation needs. Each join costs at most 2 L of backward error (rows 127 to 129).

**Symmetric or not.** One test for real and complex matrices: rows 1, 2, n - 1, n by themselves, then all, with one measure (`looks_symmetric` of the part `linear`).

**Missing values** are kept for each column (`Matrix.holes`), so that NA in one column doesn't turn the NaN of another into NA.

## Round 7
`spoiled` answers for one column of y, before any computing after LAPACK = TRUE, whether its result is worked out, is NA or NaN throughout, or is refused. The three places that build a result ask it: coefficients, solution, Q y and Q'y.
