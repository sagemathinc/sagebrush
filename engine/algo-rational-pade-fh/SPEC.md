# apx.pade-fh: robust Pade approximants and Floater-Hormann rational interpolation

Serves `scipy.interpolate.pade`, `scipy.interpolate.FloaterHormannInterpolator` (SciPy 1.18) and the `padeapprox` of
Gonnet, Guettel and Trefethen (2013; "GGT" below). Std only, no `unsafe`, no panics. u = 2^-53.

Every call that can be long takes `cancel: &dyn Fn() -> bool`; when it returns true the call ends with
`Error::Cancelled`. Everything works on binary64, real (`f64`) or complex (`C64`).

## 1. Pade

Given c_0..c_M, M = m + n, f = sum c_k z^k. The type (m, n) approximant is r = p/q, deg p <= m, deg q <= n, q != 0, whose
Taylor series agrees with f as far as possible (GGT (2.1)). It exists and is unique. If its exact type is (mu, nu)
(p and q coprime), the *defect* is delta = min(m - mu, n - nu), and r is characterised by r - f = O(z^(m+n+1-delta))
(GGT (2.2)). The books' stricter definition (Baker) asks for O(z^(m+n+1)) and q(0) = 1; then r may not exist.

### 1.1 `pade`, `pade_complex`: robust (GGT Algorithm 2)
Input c (more coefficients than m+n+1 are ignored; fewer is `TooFewCoefficients`: pad with zeros yourself when f is a
polynomial), m, n, and `PadeOptions { tol, scale, steps }`. Default: tol = 1e-14, no scaling asked for, `Steps::Guarded`.
`Steps::Paper` is the published Algorithm 2 and nothing else.

**Meaning of tol.** Let ||c|| be the 2-norm of the (scaled) c_0..c_M and tau = tol ||c||. The data are taken to be uncertain
by about tau *absolutely, coefficient by coefficient*; so
 - if |c_0|, ..., |c_m| <= tau, r = 0;
 - C is the n x (n+1) Toeplitz matrix C[i][j] = c_(m+1+i-j) (c_k = 0 for k < 0). Its rank rho is the number of singular
   values > tau. If rho < n, both degrees go down by n - rho and the step is repeated (never below m = 0: once m = 0 only n
   goes down. In exact arithmetic that case does not arise, section 1.4);
 - b is a unit null vector of C, a = the first m+1 coefficients of f q. Leading b_j with |b_j| <= tol are cancelled with
   the same number of a_j (common factor z^lambda), trailing b_j with |b_j| <= tol and trailing a_j with |a_j| <= tau are
   dropped. The largest b_j is never dropped, however large tol is.

**The variable.** The rule is absolute, so it matters in which variable f is written: when |c_k| grows like K^k, K^(m+n) > 1/tol, then c_0..c_m
are "noise" next to the last coefficients and the rule gives r = 0, for log(1+10z) at (15, 15) for instance. The sources know this. GGT (section 4, and step 1 of
Algorithm 2) say that it may be beneficial to replace f(z) by f(z/g) first, with g such that the coefficients don't vary widely, and leave g to
the user; Beckermann and Matos (section 1, before (1.3)) say that one should replace f by a f(bz) with |c_j| <= 1 of comparable size. The published
program does not do it. `Scale` (below) does, and `Steps::Guarded` does it where the program's answer would be useless.

`Steps::Guarded` therefore judges every result, r = 0 or not, and looks further when it is not good enough.

**The measure.** For weights W_k > 0 let ||c||_W be the 2-norm of the W_k c_k, and
 R_j = W_j |(f q - p)_j| / (||c||_W ||b||_W), j = 0..m+n.
Two sets of weights are used:
 1. *asked*: W_k = 2^(sk), the variable asked for (s = 0 for `Scale::None`).
 2. *own*: W_k = phi(-slope k), phi(x) = 2^floor(x) (1 + x - floor(x)), which is 2^x to 7 %, with the slope of Auto (below), not rounded. In this variable the coefficients on the hull are most alike, so each c_k is weighed against the size the hull has at k.
    The slope is a fraction and phi is computed in integers and exact doubles: no libm. (With the rounded slope the weights drift by up to 2^(k/2) from the hull; cos(z) + 1/(1-z) in a variable .35 z at (46, 33) then passed with a wrong type.)

The order condition for a set: R_j <= L = max(tol, 8(n+1)u) for all j < m+n+1-defect.
 - **What is promised** (`status`, `matched`, `residual` of the result): (1) always; (2) too when the coefficients don't decrease in the variable asked for (-slope <= s), and under `Auto`; the worse counts (`matched`: the smaller one; `residual`: the larger one). With `Steps::Paper` (1) is the only one.
   Reason: where they grow, the first coefficients are small next to ||c||, (1) doesn't see that they were lost (log(1+4z) at (20, 5) came out 1 % off at z = -1/8 with a residual of 5e-15), and that is an error in all of the disc of convergence. Where they decrease, the last ones are small.
   In |z| <= 1, or the disc asked for, an error of the size tol ||c|| in them doesn't show, and they can't be told from noise of that size: a polynomial is a fit of a polynomial plus noise.
 - **How candidates are compared** (below): by the worse of both, whatever is promised.

**The steps.**
 - **Lower type, if it fits.** b is known only to about tol/sigma, sigma = sigma_n(C)/||c||, so rounding errors larger than tol can survive as extra coefficients (extra poles).
   The type obtained by dropping entries below tol/sigma is tried: computed anew by the algorithm at that type, and taken only when it is of
   lower total degree and satisfies the order condition above for the original (m, n). Then repeated. It can fail: extra poles do survive now and then, more often far above the exact type or with noise (rates in RESULTS.md).
 - **Other variables, if the order condition fails.** f(2^s' z) is tried, the same algorithm with the same lower-type step, for s' = Auto's, s + (the slope of q's coefficients found), Auto's + (the same for Auto's q), and, only while every result was 0,
   s-k, s+k, Auto-k, Auto+k, k = 1..12. It stops at the first that satisfies the order condition with both sets (also when the first result keeps the promise already: for exact decreasing series there is a better one for |z| > 1). A candidate that is not 0 takes the place of the best one so far when that is 0; or when the candidate
   satisfies the order condition with both sets, or its residual (the worse) is below 1/8 of the other's, and it has no pole that only fits noise. Where only (1) is promised and the first result keeps that promise, it is not given up for a candidate whose residual in (1) is above 1000 L. (Smaller ones are let through, and end as `Misses`: 1/(1-z/100)^3 at (20, 5) becomes the true type (0, 3), 1e-13 off in |z| <= 1 and 1e-11 at z = 50, where the first result, of type (7, 0), is 37 % off. Larger ones were 1e-9 off at z = 1/2, where the first had all digits.) (1/8: residuals that miss by the same factor or so say nothing about which is better, and the first one is in the variable asked for.) That a good one is found is not proved.
 - **Poles that only fit noise.** Let p be a pole of a candidate, rho its residue. The part rho/(z - p) of the candidate has the coefficients -rho/p^(k+1). With the weights W_k = 2^(vk) of one variable, its *share* is max_k W_k |rho/p^(k+1)| / ||c||_W; the sizes are geometric in k, so the first or the last is the largest.
   p only fits noise when |p| <= 8 in Auto's variable (farther out it is harmless) and
   (a) the coefficients decrease in the variable asked for (-slope > s, not `Auto`), and the share there is <= 1000 L, or p lies in the disc asked for, |2^-s p| < 1. (The first result keeps the promise without it, the coefficients decrease, so such a pole has a zero beside it.) Or
   (b) they don't, the candidate has more poles than what it would replace, the residual of that is at most 1e6 L (rounding doesn't explain a larger misfit), and the share in Auto's variable is <= min(1e4 times the residual of what it would replace, 1e7 L, 1e-4). (If a real pole of share S were missing there, its residual would be about S.)
   Such a candidate is not taken. It can also be a good one with a pole and a zero on it to spare, so the algorithm is run once more in the same variable from the candidate's own type less the number of these poles in both degrees, under the same rules.
   The limits are experience, not theory: with 1e8 L instead of 1e7 L in (b) no series lost anything yet, and real poles were seen with shares from 2.7e-6 at tol = 1e-14, 20 times the limit. The rates with and without noise are in RESULTS.md (`tools/noise.py`, `tools/fits.py`). `Steps::Paper` and the first result are not filtered.
   *Residues*: rho = p(z)/q'(z) at the pole, evaluated like `eval`. *Poles*: all zeros z_i of q at once. Newton's method for g_i(z) = q(z)/prod_(j != i)(z - z_j) has the step g_i/g_i' = 1/(q'(z_i)/q(z_i) - sum_(j != i) 1/(z_i - z_j)), because (log g)' is the bracket; the newest z_j are used, up to 200 rounds, until a step is below 1e-13 |z_i|. (Known as the Ehrlich-Aberth iteration;
   no text or program was used.) Start: q's zeros have about the sizes 2^-slope of the edges of the hull of q's coefficients, as many as the edge is long (at a zero two terms of q must balance); the angles are multiples of that of .6+.8i, which is no root of unity. Zeros that have not converged only blur this heuristic: r itself doesn't depend on them.
   r = 0 can come out although c_0..c_m are not all 0 because they are below tau, or because q's coefficients differ by more than 1/tol and dropping the small ones dropped p (c = (1e-6, 1, 1, ...), type (0, 13)).
   A consequence: leading coefficients that *are* noise of size 1e-17 are approximated, not dropped. Set them to 0, or use `Steps::Paper`.

**`status`** says how it ended: `Fits`: the order condition holds; `Misses`: it doesn't; `Negligible`: r = 0 although c_0..c_m are not all 0, i.e. NOT an approximant of f. `fits()` is false for the last two.
 - None of them is an error estimate. `Fits` says that r is what was asked for, an approximant of type (m, n) to the tolerance; at (5, 5) that can be far from f, like the exact approximant. (In RESULTS.md's 19 299 runs on exact series every `Fits` with an error above 1e-9 had,
   to a factor of 3, the error of the exact approximant, but for 5 at |z| = 2.5 to 50, outside the disc that is promised. Close to a singularity the factor can be larger: log(1 - z/1.05), (9, 22), at |z| = .9: 9.8e-9 against 9.4e-10, as with `Steps::Paper`.)
 - `Misses` is often a false alarm, for growing coefficients and under `Auto`: the measure weighs the smallest coefficient like the largest, and results with all their digits miss it (exp(4z), say; the next paragraph).
 - **Noise of one absolute size on growing coefficients** (|c_k| like K^k, K > 1, error eps max|c|): once K^(m+n) eps > 1 the first coefficients are nothing but noise, and nothing in c says so. Paper's answer is 0, `Negligible`; the default approximates the series
   given, with `Fits`, and its values are useless. (Rational functions with noise far below 1/K^(m+n) are served: `tools/noise.py`.) The default takes growing coefficients to be good relative to their own size.
 - Noise of one absolute size on coefficients that *decrease* to it (a polynomial plus 1e-16, say) is recognised with `None` and `Pow2`. Under `Auto` it is not: every coefficient on the hull is then taken to be meant, and noise becomes poles, also in |z| < 1.
 - With `Scale::None` r is meant for |z| <= 1, or the part of it where the series is good; with `Pow2(s)` for |z| <= 2^s; with `Auto` for the disc in which the series is good, also when that is larger. A very negative s leaves the constant c_0 in
   Paper's hands; the default notices.

**The order condition can fail for a good result.** A reduction by n - rho drops singular values up to tol, and the approximant found further up the diagonal agrees with f only as far as those allow. For slowly decaying series
(sqrt(1+z), log(1+z)) reduced from (100, 100) to (10, 10) the residual is 1e-10 to 1e-9 or more in the highest coefficients, while the error in |z| <= 1/2 is about 1e-14. This is how the paper's algorithm works, and it is left so; `residual` and `status` = `Misses` report it.

**`Scale`**: `None`; `Pow2(s)`: work with f(2^s z); `Auto`: s = floor(1/2 - slope), slope = that of the upper convex hull of the points (k, floor(log2 max(|re c_k|, |im c_k|))), c_k != 0, over their mean k (at a corner of the hull: from
the corner before to the one after); 0 with fewer than two nonzero c_k. Integer arithmetic, no libm. (The hull: the points are taken from left to right; with o, p the last two corners kept and q the new point, p is dropped while it lies on or below the segment oq, for then it is no corner. What is left bends down at every corner and has no point above it.) Auto assumes that the c_k on the hull have small *relative* errors. Zeros that are rounding noise, however small, lie below the hull of
the others and don't matter (tested: 1e-17 and 1e-60 of the neighbours, every second or three of four); noise in *all* of the first or last coefficients can still mislead it. It can end with any status: exp(.0115z) + (.4z)^20 at (18, 24) gives
`Negligible`, and exp at (30, 30) goes down to (9, 10), `Misses`, with an error of 2e-7 at z = 4. Auto is not the default because it changes what tol means.
Scaling by powers of two is exact. **Replacing f(z) by 2^i f(2^j z) changes nothing under Auto but the exact rescaling of a and b, and s becomes s - j**, as long as nothing leaves the normal range.
Proof: the points become (k, e_k + i + jk). An affine function of k added to all leaves the hull's corners and the mean where they are and adds j to each slope; floor(1/2 - slope - j) = floor(1/2 - slope) - j. The scaled coefficients
c_k 2^(sk+t) are then the same doubles, and everything after works on these; the second set of weights moves with the slope; the other variables tried are given relative to s. (With fewer than two nonzero c_k s stays 0; a and b are still right.)
For every choice, c is also multiplied by a power of two that brings the largest coefficient into [1, 2).

**Output** `Pade<T>`: `a`, `b` ascending, b[0] = 1 exactly (the denominator's normalisation), no common factor z, last entry of
each nonzero; `mu` (None for r = 0, whose a = [0], b = [1]), `nu`; `defect`; `matched`: the number K <= m+n+1 of leading
coefficients j with R_j <= max(tol, 8(n+1)u) with every set of weights that is promised, measured after everything was dropped (so a caller can see when dropping
cost agreement: matched >= m+n+1-defect is what the definition asks for); `sigma_kept`, `sigma_dropped`: the smallest
singular value counted and the largest not counted, over ||c|| (the margin of the decision); `b0`: |b_0| of the null vector before
the division, over the length it has after small entries were dropped (small means a nearly defective case: coefficients lose about log10(1/b0) digits); `hops`; `scale`.
`scale`: the s used. If a rescaled coefficient overflows, or the leading one of p or q underflows to 0: `Error::Range`.
`residual`: max of R_j over j < m+n+1-defect and the promised sets (for r = 0: the largest of |c_0|..|c_m| over ||c||, in the variable of `scale`). `tools/status.py` recomputes both in rational arithmetic. `fits(m+n+1)`: matched >= m+n+1-defect and not `Negligible`.

`eval(z)`: Horner's rule, a_0 + z(a_1 + z(a_2 + ...)), for |z| <= 1; otherwise p = z^mu P(1/z), q = z^nu Q(1/z) with P, Q the reversed polynomials, and z^(mu-nu) by repeated squaring (z^e = the product of z^(2^i) over the ones in e's binary digits). At a pole: infinite or NaN. At real +-inf: the limit.

### 1.2 `pade_plain`, `pade_plain_complex`: SciPy's convention
`pade_plain(c, m, n)`: **m is the degree of the denominator**, n of the numerator, None meaning len(c)-1-m, as in SciPy. The
linear system with q(0) = 1 is solved by LU with partial pivoting. SciPy factors the (m+n+1)-square matrix [I | B]; its
first n+1 columns are unit vectors, on which elimination does nothing and never swaps, so factoring only the trailing
m x m block is the same elimination in exact arithmetic. In floating point the order of the operations differs, hence the last digits, and on an
*exactly singular* matrix one of the two can meet a pivot that is exactly 0 where the other is left with a rounding error (about 1 in 1000 problems with small integers, both ways; RESULTS.md). No scaling, no degree reduction.
 - A computed pivot that is exactly zero: `Error::Singular` (SciPy: LinAlgError). This also happens when an approximant exists. When a singular matrix gets through, `ill_conditioned` was set in every case seen.
 - Otherwise `rcond` = 1/(||A||_1 ||A^-1||_1) of the full matrix, from the computed inverse, and `ill_conditioned` = rcond < 2^-52. SciPy warns (LinAlgWarning) on LAPACK's
   *estimate*, which is never below the true rcond up to rounding; so whenever SciPy warns we do, not conversely.
 - SciPy 1.18 marks its `pade` as deprecated. This is the same function for those who have used it; new code should take `pade`.
 - Results are ascending and not trimmed; SciPy's `poly1d` is descending and drops leading zeros.

### 1.3 `pade_table`, `pade_table_complex`
Approximants for all (i, j), 0 <= i <= m, 0 <= j <= n, each computed independently (so the pattern of equal exact types shows the
square blocks, GGT section 3 and Fig. 2). The entry's phrase "Pade-type tables" is read as this; Brezinski's "Pade-type approximants" with
prescribed poles are not served.

### 1.4 What is proved
 - *Exact arithmetic, tol = 0*: Algorithm 1 returns the Pade approximant of exact type (GGT Theorem 2.1). When c_0..c_m are not all
   0, the rank deficiency chi satisfies chi <= delta <= m - mu, so m - chi >= mu >= 0: the "never below m = 0" rule is not used.
 - *Per result*: `check/` verifies in exact rational arithmetic that f q - p has the claimed order up to a stated
   tolerance, and against the exact approximant when the data are rational. `matched` is the same, in floating point.
 - *Not proved*: that results have no spurious poles. The method lowers their number; it is a theorem that it cannot exclude them (Beckermann and
   Matos 2013, Example 2.3 and the Mascarenhas example they cite). For a defective block a perturbation of c of any
   size changes r discontinuously (GGT section 7), so "the right answer" there is a matter of tol.
 - No forward error bound is claimed; for nondegenerate r the map has condition number about ||c||/sigma_kept (BM Theorem 1.2, Lemma 3.2).

## 2. SVD (`singular_values`, `svd` and complex versions)
One-sided Jacobi on the columns of a rows x cols matrix (row-major; transposed inside when rows < cols), columns ordered by size at
each step, stopping when every pair has |<x, y>| <= rows u |x||y|. Input scaled by a power of two. At most 60 sweeps, then
`Error::NoConvergence`. `svd` gives thin U, s (descending), V with A = U diag(s) V*. For a singular value 0 the column of the longer factor is
zero: of U when rows >= cols, of V when rows < cols; the other factor is orthogonal throughout. A column that has become shorter than 2^-450 of the largest entry counts as 0.

**Derivations.** *Rotation.* Columns x, y, al = |x|^2, be = |y|^2, g = <x, y> = |g| f, |f| = 1. With y' = conj(f) y, <x, y'> = |g| is real. (c x - s y', s x + c y'), c^2 + s^2 = 1, t = s/c, have the inner product
c^2 (|g| (1 - t^2) + t (al - be)), which is 0 when t^2 + 2 z t - 1 = 0, z = (be - al)/(2|g|); the smaller root is t = sign(z)/(|z| + sqrt(1 + z^2)). The new squared lengths are al - t|g| and be + t|g|. Each rotation is unitary and takes 2|g|^2 from the sum of the squared off-diagonal entries of A*A, so the stopping
rule says how far A*A is from diagonal. Taking the largest column first is a choice of order (attributed to de Rijk); nothing depends on it.
*Null vector* (`orthogonal_to`). H = I - b v v*, v = x + (x_0/|x_0|)|x| e_0, b = 2/|v|^2 = 1/(|x|(|x| + |x_0|)), is unitary and Hx is a multiple of e_0 (put in and expand). Applied to the columns in turn, H_n..H_1 A is upper triangular, so H_1..H_n e_n is orthogonal to all n columns and has length 1.
*LU, solves, rcond* (`src/plain.rs`): row k's multiples are taken from the rows below, the largest entry of column k first, so P A = L U; then L y = P b from the top and U x = y from the bottom, each equation solved for its only unknown. rcond is its definition, with the inverse solved for column by column:
[I B1; 0 B2]^-1 = [I, -B1 B2^-1; 0, B2^-1] (multiply out).

## 3. Floater-Hormann
Nodes x_0 < ... < x_(N-1) (N nodes; the paper's n is N-1), values f_i, 0 <= d <= N-1. For i = 0..N-1-d, p_i interpolates at x_i..x_(i+d),
lambda_i(x) = (-1)^i / prod_(j=i..i+d) (x - x_j), and r = sum lambda_i p_i / sum lambda_i (paper (4), (5)). Then
r(x) = sum w_k f_k/(x - x_k) / sum w_k/(x - x_k), with w_k of (18). d = 0 is Berrut's interpolant, d = N-1 the interpolating polynomial.

### 3.1 Construction
`FloaterHormann::<f64>::new(x, y, cols, &FhOptions, cancel)`; y row-major N x cols. Complex values on real nodes: `new_complex_values` (r is linear in f and w is
real, so real and imaginary parts are 2 cols real columns, interleaved). `FloaterHormann::<C64>::new` for complex nodes.
 - Unsorted real nodes are sorted, values with them.
 - `repeated`: `Error` (default: `RepeatedNode`), or `KeepFirst`, which is SciPy's silent behaviour. -0 = 0.
 - `non_finite`: a NaN or infinite value: `Error` (default), or `DropRow` (SciPy: the node goes, for all columns). Non-finite nodes are always an error.
 - d >= the number of nodes *left*: `BadDegree`. (SciPy tests d before dropping; when too few remain all its weights are 0 and it returns NaN.)
 - No nodes: `Empty`. cols = 0 is allowed.
 - When the largest node is 2^501 or more, or below 2^-500, all are multiplied by the power of two that brings it into [1, 2). When that would round one of them (one is then below 2^-1022 or loses bits there: large nodes together with some about 300 decades smaller or more, as in [1e-160, 1, 1e151], [1e-100, 1, 1e300], [5e-324, 1, 1e151]): **`Error::Range`**.
 - Complex nodes: the order matters. `order`: `Given` (default; e.g. along a curve) or `Lexicographic` (by re, then im; NumPy's, hence SciPy's). Weights are those of the definition,
   w_k = sum_i (-1)^i prod_(j != k) 1/(x_k - x_j). **SciPy takes |x_k - x_j| for complex nodes too, which is not the definition**, see 3.7.
   Theorem 1 (no poles) does not apply; at a pole the value is not finite.

### 3.2 Weights
The pyramid of Hormann and Schaefer: V^d_i = 1, V^l_i = V^(l+1)_(i-1)/(x_(i+l) - x_(i-1)) + V^(l+1)_i/(x_(i+l+1) - x_i), w_k = (-1)^(k-d) V^0_k; O(N d), against O(N d^2) for the formula. Each V
is held as mantissa and exponent, so no product over- or underflows here for any N, d (nodes that `Error::Range` didn't refuse, 3.1). `weights()` are divided by the power of two that puts
the largest into [1, 2) (r does not change); `weights_exponent()` gives it back: paper's w_k = weights[k] 2^E.
A weight smaller than 2^-1074 of the largest is stored as 0. **Proved, real nodes:** every term is positive, each level has one subtraction (of
data), one division, one addition, so every computed weight not in the subnormal range has relative error <= gamma_(3d), gamma_k = ku/(1-ku).
For complex nodes terms can cancel: a weight can be nothing but rounding (nodes on a circle, in some order). By induction over the levels its error is at most a small multiple of d u times M_k,
M the same pyramid with the size of every term, M^l_i = M^(l+1)_(i-1)/|x_(i+l) - x_(i-1)| + M^(l+1)_i/|x_(i+l+1) - x_i|. M_k is kept beside w_k and used in 3.3; `weights()` itself has no mark.

### 3.3 Values
`eval(z)` gives z.len() x cols. z equal to a node: the given value, exactly. The node nearest to z is found among the two next to z
(comparisons, no differences: z - x_k can round to the same number for several k). Any other z, however near a node: the barycentric formula, which is
accurate there (x - x_k is exact by Sterbenz, and is a common factor of the dominating terms). There is no "close enough" test. Terms are formed as w_k (delta/(z - x_k)), delta = min |z - x_k| (times 2^500 when it is small), when 1/(z - x_k) could overflow or be tiny.
 - `eval_with_bound` (real): also a bound E with |computed - r(z)| <= E, r the exact interpolant of the given doubles. **Proof.** t_k = delta w_k/(z - x_k) carries at most 3d+4 roundings
   and the sums at most N, so with g = gamma_(3d+N+10), S = sum|t_k|, F = sum|t_k f_k|: |N^-N| <= gF, |D^-D| <= gS, and N^/D^ - N/D = (N^-N)/D - (N^/D^)(D^-D)/D. E = 1.01 (gF + |r^| gS)/(|D^| - 1.01 gS) + u|r^|.
   When the denominator cancels, D^ is that of 3.5, a sum of numbers of one sign with at most 7N+6d+30 roundings each, g' = gamma_(7N+6d+30), and there are two more forms:
   r = f_i + (z - x_i)B/H (3.4), E = 1.01 g sum|t_k (f_k - f_i)|/|D^| + 1.01 g' |r^ - f_i| + 2u|r^|, and r = N/D^, E = 1.01 gF/|D^| + 1.01 g' |r^|. (N^/D^ - N/D = (N^-N)/D + (N^/D^)(1 - D^/D); the quotient's own rounding is among the 7N+6d+30, which are more than there are.)
   Of the three the one with the smallest E is given. The second one is best for f that varies little, the third where f_i is much larger than what the others add up to; its E is the condition number sum|t_k f_k|/|D| times g, plus g'|r|.
   It does not use the far form, so outside the nodes `eval` can be much better than this value. When r^ is not finite, E is infinite.
   Underflow: a weight stored as 0 or subnormal, a term, a product or a scaled value that underflows is off by at most 2^-1074 times a factor of at most max(1, delta) 2^406; N of these are added to gS and gF. When |D^| is not above 1e-250, E is infinite. The result's own
   rounding to a subnormal adds 2^-1072. Nodes above 2^500 or all below 2^-500 are scaled, and z with them: E is infinite when that rounds z. E = 0 only at a node.
   The factor 1.01 covers that S, F and D are computed ones, for N < 2^40.
 - When the denominator cancels by a factor of more than 16 (real nodes and points; sum|t_k| > 16 |sum t_k|: clustered nodes, large d, points outside), the plain formula loses that
   factor. Then, beyond the first gap outside the nodes, the far form (3.6) is used. Everywhere else, and where that form has a number that fits no double, or one column's table would lose digits to underflow, `eval` gives the best of the three forms above.
   When those of 3.5 fail too, the plain value is given only if at least one digit of it is certain (E < |r^|, or 1.01 g S/|D^| about 1e-3 or less); otherwise the value is **NaN**, column by column.
   So a value lost for want of range comes out as NaN (that no other case is left is tested, `tools/far.py`, not proved: the far form has no bound). It can be NaN although r(z) fits a double (seen with nodes, or points, over more than 60 decades; E is then infinite, or nearly as large as r).
   For |z| near 1e308 the same.
 - Columns don't influence one another: the values and derivatives of a column are the same, bit for bit, whatever the others hold and however many there are (two or more). The table of 3.6 is made and, where it must be, given up for each column alone. A column by itself (cols = 1) is summed in another order, so its last bits can differ. (Until round 4 the table was shared, and one column's tiny differences took the far form from all: 100 + x/3 beside exp(-x^2/2), nodes -40, -39.5, ..., 40, d = 8, z = 120: 118.68 for 140.28.)
 - A column with one value throughout gives that value, and derivatives 0, everywhere (real nodes: no poles).
 - r(z) keeps its condition number with respect to the data, sum|t_k f_k|/|D|: large for large d on many equispaced nodes near the ends (no digit left for N = 3000, d = 1500), for tight pairs of nodes with d >= 1, and for graded nodes, the more the larger d is and the more decades they span: 0, 1, 5, 10, 30, 60, 300, 600, 1800, 3600, 7200, 86400 and y = x at 46800 gives 46799.99935 for d = 3, 47509 for d = 5, -2.7e6 for d = 7; 10^(-3 + i/5), i = 0..45, and y = x at 794328.23 has no digit left for d = 3 (-60271). E shows it (2.8e8 there).
 - z = NaN gives NaN. z = +-inf: for d = 0 and N odd the limit sum(-1)^i f_i. Otherwise NaN: the denominator's 1/z coefficient sum w_k is exactly 0, and the limit is infinite unless the data are special. SciPy divides the rounding error of sum w f by that of sum w.
 - Complex z on real nodes: `to_complex()`, then `eval`. **For complex points, and complex nodes, there is only the plain formula**: neither the far form nor 3.5 is used (their proofs need real numbers), and there is no bound. The formula loses the factor S/|D|, S = sum|t_k|, at complex nodes with M_k (3.2) in place of |w_k| in t_k, and once
   less than about 3 digits are certain by that (g S/|D^| > 1e-3) the value is **NaN**, in `eval` and in `derivative`. That happens from some distance outside the nodes on, at 1000 lengths for N = 20, d = 3; and within some 1e-13 of a node whose weight is mere rounding, and for the derivatives there (the value at the node itself is the one given). An estimate, not a proved bound: S and D^ are computed, and |.| is |re| + |im|. A real point is better given to the real `eval`.

### 3.4 Derivatives
`derivative(z, k)`, k >= 0 (compared with exact ones up to k = 100): the k-th derivative, at nodes and between, one formula. Let x_i be the node nearest to z. Multiplying (1) by x - x_i,
 r(x) = f_i + (x - x_i) B(x)/H(x), B = sum_(j != i) w_j (f_j - f_i)/(x - x_j), H = w_i + (x - x_i) sum_(j != i) w_j/(x - x_j).
Everything is analytic at z, H(z) = (z - x_i) D(z) (or w_i at the node) is not 0 for real nodes, and no term is singular as z -> x_i.
Taylor coefficients of B and H at z in units of the distance to the second nearest node, then a power series division. For constant data all derivatives are exactly 0. When some H_m cancels by more than 64 (real points), H is taken from 3.5, and for each column also the other numerator is formed,
 (x - x_i) sum_j w_j f_j/(x - x_j) = w_i f_i + (x - x_i) sum_(j != i) w_j f_j/(x - x_j),
and used where the sum of its terms' sizes is the smaller one: where f_i is much larger than what the other values add up to. Beyond the first gap outside, everything is from 3.6, and from 3.5 when that overflows; NaN when both do and the plain value has no certain digit.
The derivative at a node equals the known first-order formula sum_(j != i) (w_j/w_i)(f_j - f_i)/(x_i - x_j) (Berrut and Trefethen (9.4)-(9.5) for polynomials), which is the case k = 1, z = x_i.
**What to expect.** Where |r^(k)| is far below M_k (high orders, all poles farther away than the second nearest node) no digit need be right, and nothing says so: nodes -2, -1.5, -.5, 0, 1, 1.25, 2, 3, d = 3, at 1 gives 3e-2 for the 24th Taylor coefficient, right is 4e-4. In the tests errors are small relative to M_k = max(|r^(k)|, k! max(|r|, |f|)/gap^k), gap = the distance to the second nearest node, |f| = the largest value at any node, or the value is NaN. (With |f_i| of the nearest node alone that isn't so: where f_i = 0 rounding of the other values shows, y = x on 0, .1, .3, 1, ..., 1000, d = 1: r''(0) = -8.9e-15, right is 0.) For the second: where H comes from 3.5, the rounding error is estimated. q = N/H changes by (dN - q dH)/H to first order. With s = the sum of the sizes of the numerator's terms, q_m and g_m the Taylor coefficients of q and 1/H, and errors of 4u s in each coefficient of N and 4u|H_l| in H_l, q_m moves by at most
 e_m = 4u sum_(l=0..m) |g_l| (s + sum_(j=0..m-l) |H_j| |q_(m-l-j)|).
When e_k exceeds |q_k|, |f_i| and |q_0| (the last only counts when e_0 < |q_0|), the value is NaN: the data's condition number has eaten all digits. This happens for nodes over many decades between the wide gaps, and at nodes whose weight is
tiny next to the others' (order 1 at z = 481.49, 24 nodes 10^-3..10^3, d = 8, sin 3t + t^2: 1.6e15, but a condition number of 2.8e33). It is an estimate, not a bound: the sums' errors are taken as a few u, not N u. `tools/deriv.py` compares with exact derivatives: RESULTS.md. For complex points the test is that of 3.3 only.
For near pairs of nodes at a distance h
the k-th derivative depends on differences of values over h, and errors grow with a power of 1/h (RESULTS.md: no digit for pairs 1e-12 or 1e-18 apart). At a node whose stored weight is 0 the result is NaN.

### 3.5 The denominator without cancellation
z real, x_i its nearest node (one of the two next to z), L_j(x) = (x - x_i) lambda_j(x). The paper's proof of Theorem 1 splits the lambda_j(z) into those whose window contains z (all of one sign) and, on each side, the rest, which alternate and
decrease away from z; the pairs, taken from z outward, have the sign of the first group. A pair is computed as one product:
 lambda_j + lambda_(j+1) = lambda_j (x_j - x_(j+d+1))/(z - x_(j+d+1)) to the right, lambda_(j+1) + lambda_j = lambda_(j+1) (x_(j+1+d) - x_j)/(z - x_j) to the left.
The windows are visited from one that contains x_i, a = min(i, N-1-d), outward. No node lies between x_i and z, so no window after a is left of z and none before a is right of z; the code counts the windows it has added and gives up (plain formula) unless there are N-d.
So D(z) is a sum of terms of one sign, each a product of at most O(N + d) factors: relative error at most gamma_(7N+6d+30). The factor (x - x_i) keeps it finite at the node. For derivatives the same products are done on power series cut after t^k
(only products and quotients with linear series occur).

### 3.6 The far form
Let z be left of all nodes, u_j = x_j - z > 0 (increasing); right of all nodes the order is reversed and u_j = z - x_j. Let G_i = 1/prod_(j=i..i+d) u_j, h_i = |x_(i+d+1) - x_i|, and
F_i = f[x_i..x_(i+d+1)], the leading coefficient of the polynomial through these points. (With p, p' the polynomials through the first l and the last l of l+1 nodes a..b, ((x - a)p' - (x - b)p)/(b - a) takes the right value at each; its leading coefficient gives f[all] = (f[last l] - f[first l])/(b - a). Newton's form p = sum f[x_i..x_(i+l)] prod_(j<l)(x - x_(i+j)): each term leaves the earlier nodes' values.) Then G_(i+1) = G_i u_i/u_(i+d+1), so
 G_i - G_(i+1) = G_i h_i/u_(i+d+1) > 0, and
 G_i p_i - G_(i+1) p_(i+1) = (G_i - G_(i+1)) p_i + G_(i+1)(p_i - p_(i+1)),
 p_i - p_(i+1) = s^(d+1) h_i F_i prod_(j=i+1..i+d) u_j, s = -1 left, +1 right,
because p_i and p_(i+1) agree at the d common nodes and their leading coefficients differ by h_i F_i. Pairing i = 0, 2, 4, ... (a last single one is
positive too) makes the denominator a sum of positive terms: relative error O((N+d)u). The numerator is as good as the divided differences. f is taken relative to the end's value,
so constants stay exact. The product 1/G_0 has an exponent of its own: far out it fits no double though r does. Derivatives: the same on power series. O(N d) numbers are kept, O(N d (k+1)) operations per point and column. The differences of each order are kept with a common power of two, so that tight nodes don't overflow them; when a difference is below 1e-290 of that unit (nodes over some 150 decades, or values such as exp(-x^2/2) beyond 36) that column's table is given up, and the column gets the best form of 3.3. The columns are taken in groups, as many at a time as have tables of 2^24 numbers together, but at least two; a column that would be left alone goes with the last group. So the tables in memory at once have at most 1.5 * 2^24 numbers when one has 2^23 or fewer, and two or three tables' numbers when one has more: then two or three columns are taken together.
Not proved: a bound for the numerator; it loses digits when differences cancel (smooth data on irregular nodes: up to 1e-8 seen).

### 3.7 Differences from SciPy, each with its reason
 1. Complex nodes: with |x_k - x_j| the result is not (4). Proof: nodes 0, 1, i, d = 2, f(z) = z. (4) is the interpolating polynomial, z itself. SciPy's documentation promises polynomial interpolation for d = n-1;
    its weights are, up to a factor, (1, -1/sqrt 2, 1/sqrt 2) in the order 0, i, 1, whereas the polynomial's are 1/((0-i)(0-1)), ... . `tests/fh.rs` (complex_nodes) and `tools/compare.py` show it.
 2. Conflicting values at a repeated node are an error unless asked otherwise.
 3. d >= nodes left after dropping: an error, not NaN.
 4. Far outside the nodes, real nodes and points: correct digits where SciPy has none (RESULTS.md). For complex points: NaN, where SciPy gives finite values without a digit. Between the nodes the gain of 3.5 is small (a factor of 1 to 10), because there sum|t_k f_k|/|D| is the condition number of r(z) with respect to the data; it does make the error bound finite.
 5. z = +-inf, d >= 1 (or N even): NaN, not noise.
 6. Weights cannot overflow (SciPy's can overflow or underflow, e.g. nodes 1e-160 apart with d = 3, and then values are NaN).
 7. Query within 2^-1024 of a node: SciPy's 1/(z-x_k) overflows and gives NaN.
SciPy's `poles()`, `residues()`, `roots()` of the interpolant are not in this crate: lib/_packs/rational_pade_fh.py computes them from the weights.

## 4. Sizes and costs
No size is refused but one that can't be addressed (`TooLarge`): memory is the caller's business, time that of `cancel`. Pade: seconds from n = 800 on, a minute at 2000 (RESULTS.md), O(n^3) per SVD sweep, O(mn). When the order condition is missed with either set of weights up to three more variables are tried, each with one or two such runs; up to 52 runs when no variable gives a nonzero r. `pade_plain`: O(m^3 + n m^2). Floater-Hormann: O(N d) construction, O(N cols) per value, O(N (k+1) cols) per derivative. Outside the nodes tables of N (d+2) numbers a column besides, for up to three columns or 2^24 numbers at a time, whichever is more.
