# apx.lsq-polyfit: polynomial and orthogonal-basis least-squares fits

## Problem
Nodes x_1..x_m, values y (m x k, several right-hand sides), real weights w, a basis B_0, B_1, ... and a set of degrees. Real or complex x and y.

    minimise  sum_i | w_i (y_i - sum_j c_j B_j(x_i)) |^2                              (1)

**The weight multiplies the residual, not its square** (NumPy's rule: w = 1/sigma). Bases: powers, Chebyshev T, Legendre P, Laguerre L, Hermite H ("physicists'") and He, by DLMF Table 18.9.1.
The inputs are taken as exact doubles; the *node* of the problem is the double the convention computes ((x - mu1)/mu2 in MATLAB's, off + scl*x in numpy.polynomial's), because that is what its evaluator uses.

Fact used everywhere: with r = the number of distinct nodes that have w_i != 0, the matrix (w_i B_j(x_i)), j = 0..n, has rank min(r, n+1). (A nonzero polynomial of degree <= n has at most n roots, so n+1 <= r gives full
column rank; the first r columns span all functions on r nodes.) So for complete degree sets the exact rank is decided by counting, without a tolerance.

**A node of weight 0 is no node.** It is left out before anything is computed, so it can't influence scaling, rank, results or error estimates: without it every result has the same bits (tested), at whatever distance it lies. Exceptions, where NumPy's rule itself
uses len(x): the default rcond = len(x) 2^-52; `cov=True` divides by len(x) - p; residuals are present if len(x) > p; min(len(x), p) singular values are listed (the extra ones are 0); the default domain of `X.fit` contains all nodes. A NaN or infinity in x at such a node is still refused, and one in y
still makes that right-hand side NaN, because NumPy multiplies: 0 * NaN = NaN.

## What it serves
| user call | function | convention |
|---|---|---|
| `numpy.polyfit(x,y,deg,rcond,full,w,cov)` | `numpy_polyfit` | highest power first; singular values cut |
| `numpy.polynomial.<X>.<x>fit`, `<X>.fit` | `numpy_series_fit` | lowest degree first; domain, window; list of degrees; singular values cut |
| MATLAB `[p,S,mu] = polyfit(x,y,n)` | `matlab_polyfit` | highest power first; no cut |
| MATLAB `polyval(p,x,[],mu)`, `[y,delta] = polyval(p,x,S,mu)` | `polyval`, `polyval_delta`, `MatlabFit::predict` | |
| `numpy.polynomial` series evaluation | `series_eval` | |
| Vandermonde with Arnoldi (`polyfitA`, `polyvalA`) | `orth_fit`, `OrthFit::eval` | no coefficients in a fixed basis, so no loss from an ill-conditioned one. High degrees are allowed, but `precise` can be false: with equispaced nodes the values between them are ill-conditioned themselves (4000 of them at degree 2000: false) |
| R `poly(x,n)`, `predict`, `lm(y ~ poly(x,n))` | `r_poly`, `RPoly::predict`, `RPoly::lm` | orthonormal columns, `alpha`, `norm2` |

## The two conventions for deficient problems
**NumPy.** A = the weighted basis matrix, each column divided by its 2-norm (a zero column by 1), A = U diag(s) V*. Returned: the x of least norm **in the scaled coefficients** for A with every
s_i <= rcond * s_1 replaced by 0, then unscaled. rank = the number kept. Default rcond = m * 2^-52, m = len(x) including zero-weight rows. rcond <= 0 or >= 1 means 2^-53 (observed in NumPy 2.5.1). NaN is refused here (NumPy takes it, and cuts nothing). If the exact rank isn't known to be full (r < n+1, or an incomplete degree list), a value below 2^-90 acts as 2^-90.
Rank < number of columns is reported (`rank_warning`, NumPy's RankWarning). If nothing is cut, the result is the unique minimiser of (1).

**MATLAB.** The documentation says p = V\y and nothing about a cut. If r >= n+1, p is **the unique minimiser of (1), however ill-conditioned**; `ill_conditioned` reports trouble instead of the numbers changing.
If r < n+1 there are infinitely many minimisers and the documentation doesn't say which is returned. `RankDeficient::Basic` (default): the basic solution (at most r nonzeros) for the columns a column-pivoted QR of V picks, greatest
remaining norm first, ties to the higher power (norms that differ by less than 1e-13 of themselves count as tied; the fitted values are the same whichever is taken); it reproduces the documented example [1 2 0; 0 4 3]\[8; 18]. `RankDeficient::LowestDegree`: the unique minimiser of degree < r. The fitted values at the nodes are the same in both. This paragraph is about the exact solution; with `precise` = false, R can have fewer than r rows and other columns can be picked, and the sizes of the errors are only what `coef_error` says.

So for 6 points and degree 30, NumPy's answer has 31 small nonzero coefficients and MATLAB's at most 6; and at scaled condition numbers above 1/(m eps) NumPy's is *not* the least-squares minimiser and MATLAB's is.

## Outputs and definitions
NumPy: `coef` (p x k), `residuals` = the minimum of (1) per right-hand side, present only if rank = p and m > p, as NumPy; `rank`, `singular_values` (min(m,p) of them), `rcond`.
`cov`: three meanings. `None`: not computed. `Scaled` (`cov=True`): (A*A)^-1 * chi2/(m - p), chi2 = the residual sum of (1); needs m > p. `Unscaled`: (A*A)^-1 alone, for w = 1/sigma with sigma trusted. Here A is the weighted, unscaled basis matrix.
The covariance matrix is that of the exact A; if the fit was cut (rank < p) it is refused (`CovError::RankDeficient`): it wouldn't be the covariance of the returned coefficients. It is returned as a base matrix and one factor per right-hand side: (A*A)^-1 and chi2/(m - p) (`Unscaled`: 1), except that for `Scaled` with the largest weight outside 2^-250 .. 2^250 a power of 4 is moved from one to the other, so that neither leaves the range of doubles where the product doesn't.

MATLAB: `S.R` upper triangular with R*R = V*V (V: powers of the node, highest first) and positive diagonal; `perm` is the identity unless r < n+1, when R is r x (n+1) with V(:,perm)*V(:,perm) = R*R. `S.df` = max(0, m-(n+1)).
`S.normr` = the minimum of the residual norm. `S.rsquared` = 1 - normr^2 / norm(y - mean(y))^2; NaN for constant y (0/0). `mu` = [mean(x), std(x)] with N-1 (0 for one point); without normalization [0, 1].
`collinearity` = the greatest norm(V_j) sqrt(((V*V)^-1)_jj), j over the columns, for `ill_conditioned` (at least 1/(max(m, n+1) 2^-52)); infinite for a deficient fit. In double-double it is right to about 13 digits, and its last bit can depend on the build (debug or release: 5 of 1500 fits; no other output differed). From the long arithmetic it is computed from R and R^-1 in 1280 bits and rounded once (at most 1.6e-16 off in 120 fits), infinite beyond the range of doubles: for x = [0, 1e-30, 1], degree 2, it is sqrt(2) 1e30. `ill_conditioned` can be wrong only if the right value is within these errors of its limit.
delta(x) = normr/sqrt(df) * sqrt(1 + norm(v R^-1)^2), v = the powers of the node: the standard error of a new observation, from the documented covariance (Rinv*Rinv')*normr^2/df plus the observation's own variance. df = 0: delta = +Inf (no information), whatever normr is. `polyval_delta` works from S.R as MATLAB does, and reports how much the rounding of R can matter; `predict` avoids that.

R: Z has orthonormal columns orthogonal to 1, with positive leading coefficients; norm2 = [1, m, sum p_1^2, ...] for the monic orthogonal p_j, alpha = their recurrence's shifts.

`coef_error`: an **estimate** (not a proof) of the absolute error of each coefficient, against the exact solution of the stated problem. For complete degree sets it comes from running the recurrences a second time with every term changed by
about 2^-80 of itself. It includes the last rounding, also to subnormal numbers and 0. It is infinite where nothing is known (next paragraph).

`precise` = false means: don't use the numbers without looking at `coef_error`. It is false when
- an estimate exceeds 2^-26 of the largest coefficient or of norm(w y), measured after column scaling;
- a singular value is within 2^-46 (relatively), or within the error of the matrix (Method, 4), of the cut in double-double, or of an exact tie with it in long arithmetic;
- a coefficient is below the range of doubles and rounding it (to a subnormal number or 0) changed the polynomial by more than 2^-50 in the same measure. The residual (`residuals`, `normr`) is then that of the coefficients returned, not the minimum. Example: x = 1e200 [1, 2, 3, 4], y = [1, 4, 9, 16], degree 2, where the leading coefficient is 1e-400;
- nodes are so close together, or weights so different, that double-double doesn't find the full rank r, and the problem is too large for the long arithmetic below. Then all estimates are infinite, the covariance is refused (`CovError::Imprecise`), and p, R and normr are those of a polynomial of lower degree.

Whenever `precise` would be false for a reason other than underflow, the problem is solved again in 1280-bit arithmetic if (m + 2p) p (p + k) <= 2^23 (a quarter of that for complex nodes): for one right-hand side up to 25 coefficients at 10 000 nodes, or 125 at 250. At the edge of that budget it takes long: 22 s for 125 coefficients at 250 nodes, 7 s for 25 at 10 000 (measured); `cancel` is asked all the while. So x = [0, 1e-30, 1] is an ordinary problem. A fit that isn't cut is also solved again, if the budget allows a much larger one (32 times the nodes and 4 times the coefficients), when an estimated error is above 2^-54 of the largest coefficient (after column scaling) or, if a covariance is asked for, of its rows: there the last digits are repaired. It takes well under a second.
`OrthFit` has the same flag and does the same. `OrthFit::eval` and `MatlabFit::predict` give such an estimate for each value, and `predict` for each delta, also far from the data and for millions of nodes. The estimate of `OrthFit::eval` leaves out the rounding to a subnormal number: for a value below 2^-1022 it can be 0 where the error is up to 2^-1075. The other outputs (`residuals`, `normr`, `rsquared`, `collinearity`, the covariance, S.R, singular values, `RPoly::lm` and the fields of `RPoly`) have no estimate; the largest errors seen are in RESULTS.md. Singular values far below the cut can have no correct digit. The coefficients of `lm` are right to about 2^-52 of norm(y), not of themselves: beside a value of y near 1e15, -0.18665 came out as -0.18654, and nothing marks it. `predict` uses the unrounded coefficients, so for an ill-conditioned p its value is closer to
the exact fit than p at that point. For a rank-deficient fit delta is NaN, and with `Basic` in double-double the value comes from p itself.
**`precise` is about the coefficients, not about values.** Raw years 1950 to 1954, degree 8, `Basic`: p is right to the last digit and `precise` is true, but its five terms are as large as 2e13 and cancel, so the values have few digits or none: `predict` gave 0.9984 for 1, and -0.9676 for -0.966, in one case. Its error estimate says so (14 there). A front end must show that estimate, or use normalization or `LowestDegree`, which give the values to the last digit.

## Where this differs from the references, and why
1. **Accuracy.** NumPy solves in doubles, with an error of about (condition number) 2^-53 and more; here a fit that isn't cut is the exact minimiser to about 2^-53 while the scaled condition number is below about 10^16 (RESULTS.md), for a list of degrees with a small column (Method, 4) as far as the long arithmetic reaches, and with `precise` = false or a larger `coef_error` beyond.
   Proof of the difference: exact rational solutions.
2. **Complex x in numpy.polyfit.** NumPy 2.5.1 scales a column by sqrt(sum a^2) without absolute values, and forms A^T A for `cov`. For x = [1, i] that norm is sqrt(1 - 1) = 0 and LinAlgError follows, although the fit is unique. We use sum |a|^2 (as
   numpy.polynomial does) and A*A. An uncut fit is the same in both; a cut one is not. A^T A has no meaning as a covariance: its inverse has a complex diagonal.
3. **A repeated degree in the list** ([1, 1]) counts once. NumPy fits two equal columns, gets half the coefficient in each and keeps one: its result for [1, 1] is half of its result for [1], which is the least-squares fit.
4. **Zero columns in numpy.polyfit** (all x = 0) and all weights 0: a result as numpy.polynomial's, not LinAlgError.
5. **An infinity in one right-hand side** leaves the others alone: they are separate problems. In NumPy 2.5.1 it makes all columns NaN. (A NaN in one column leaves the others alone in both.)
6. MATLAB's `normr` is the norm of y - V p for its computed p; ours is the minimum itself (unless a coefficient underflowed). They differ by rounding, visible only when the fit is nearly exact (exact interpolation gives 0 here).
7. The signs and column order of `S.R` are not documented; only R*R = V*V is, and that determines everything `polyval` and the documented covariance use.
   R*R = V*V holds to rounding at any conditioning, but the last rows of R separately lose digits as the condition number grows (relative error of the worst row, measured: 2e-10 at 1e18 to 1e21, 5e-6 at 1e21 to 1e24, 1e-2 at 1e27 to 1e30, all with `precise` = true, which is about p). In doubles that begins at 10^10 or so.
8. **Nodes of weight 0 with huge x** (1e300 at degree 5): a result; NumPy's powers overflow and it raises LinAlgError.

## Special inputs
| input | result |
|---|---|
| m = 0; lengths differ; empty degree list | `Err(Empty)`, `Err(Dimension)`, `Err(Degrees)` |
| NaN or infinity in x or w (NumPy) | `Err(NotFinite)` (NumPy raises LinAlgError) |
| NaN or infinity in a column of y (NumPy) | that column's results are NaN, the others are unaffected |
| NaN in x or y (MATLAB) | all p, normr, rsquared NaN (documented); infinity is treated the same way |
| repeated x | allowed; only distinct nodes count for the rank |
| m = n+1 distinct, or no repeated node and r <= n+1 | residual exactly 0, df = 0 |
| m < n+1 | deficient, see above |
| all nodes equal, normalized | std = 0, nodes are 0/0: p is NaN, `degenerate_scale` = true |
| all x = 0 without normalization; all weights 0 | coefficients of the zero columns are 0 (NumPy's polyfit: LinAlgError; its polynomial.*fit: 0, as here) |
| degree 0 | the mean with weights w^2 |
| zero right-hand sides | empty results |
| a coefficient, an entry of R or of the covariance's base, `normr`, mu, or a normalized node beyond doubles | `Err(Range)` |
| `residuals` or the covariance's factor (squares) beyond doubles | infinite, as in NumPy; `precise` is about the coefficients |
| weights (or data) so far apart that the minimum of (1) is below about 2^-200 norm(w y)^2 | the coefficients are right, but `residuals`, `normr` and the covariance's factor are only right to about that amount: with w = [1e-25, 1e25, 1e-25, 1e25] a residual of 9e-46 instead of 5e-51, with 1e-50 and 1e50 3e8 instead of 5e-101, and infinite from about 1e200, where the true value is below the range (all at `precise` = true). NumPy's errors there are larger |
| coefficients below the range of doubles | rounded; see `precise` |
| entries of the covariance's base below the range of doubles | rounded to a subnormal number or 0, so with few digits or none, and **without a sign of it** (`precise` is about the coefficients). It happens for large x at high powers: at x about 1e27 and degree 7 the variance of the leading coefficient is about 1e-378. Scale x to avoid it |
| `r_poly`: norm2 beyond doubles; below | `Err(Range)`; 0 |
| `r_poly`: enough distinct x, but too close together for double-double (about 2^-90 relatively) | `Err(TooClose)` |
| `orth_fit` with all weights 0 | `Err(Empty)` |
| `X.fit` with a window of zero length, as [1, 1] | allowed: all nodes become equal and the fit has rank 1. (A domain of zero length: `Err(Domain)`) |
| `X.fit` without a domain, all nodes equal and above 2^53 | `Err(Domain)`: one wider on each side is the same double (NumPy: LinAlgError) |
| evaluation where double-double overflows inside | repeated with 192 bits and 64-bit exponents: a finite result is found |
| m (n+1) or m k numbers are more than one array can hold (2^63 bytes, 2^31 on wasm32) | `Err(TooLarge)`: there is no other limit on size |

`cancel: &dyn Fn() -> bool` (every function that fits or evaluates; `polyval` and the rest per point) is called at the start and after at most about 2^20 double-double operations, wherever the time goes: every 5 to 20 ms on the test machine (at most 0.08 s measured, busy, up to degree 1000) as long as there are at most a few million nodes.
Not interrupted: single passes over the data that only copy, scale or check it. They take up to about 0.015 s per million real nodes and 0.03 s per million complex ones (0.46 s measured at 1.6e7), so the longest gap grows with m: 0.25 to 0.42 s measured at m = 2^25 (degree 1), and 0.08 s for `r_poly` with a million nodes at degree 10. True gives `Err(Cancelled)`.

## Method
1. x is scaled by a power of 2. In double-double, build polynomials q_0, q_1, ... with values at the nodes orthonormal for the weights: q_{k+1} = gamma (x q_k - sum_j h_jk q_j) (Arnoldi; for real x three terms, Lanczos/Stieltjes). The dots are
   computed in doubles and repeated until the rest is orthogonal to 2^-40, so **each q_k is an exactly known polynomial** (gamma, h) and only nearly orthonormal. That is harmless: step 2 corrects it.
2. d = the coefficients in q_k, refined with double-double residuals: a correction contracts by norm(Q*Q - I) <= about n 2^-40.
3. Coefficients in the wanted basis: c = C d, C from running the recurrence of step 1 on coefficient vectors with x B_j = (B_{j+1} - b_j B_j + c_j B_{j-1})/A_j. The error is about kappa * 2^-104 (kappa = the condition number with columns scaled), not kappa^2: a perturbed recurrence still gives polynomials.
   Columns of M and rows of C carry their own power of 2, so degree 4000 on [-1, 1] stays in range; if C still overflows (coefficients of q_k beyond 1e300) it is formed with 192-bit numbers with 64-bit exponents.
4. The other direction, M (B_j in the q_k), gives A = Q M; the SVD for NumPy's rank and cut, R (Householder) for MATLAB and incomplete degree lists work on the small matrix N = (I + E/2) M, E = Q*Q - I.
   Singular values in doubles first (pivoted QR, then one-sided Jacobi); more precisely when one is within a factor 4 of the cut or below it, or below 2^-40 of the largest. An incomplete list, or a cut, uses E in double-double.
   Where B_j is small at all nodes (He_2 near 1 and -1, B_2 near its roots) its column is a small difference of large terms and has fewer digits than double-double. How many is found by a second run with every term changed by about 2^-80 of itself; that error of the matrix goes, times the condition number (squared for the part of y that isn't fitted), into `coef_error`,
   into `precise` and into the decision about the rank, and so to the long arithmetic. If more than 2^60 cancels, the column is evaluated again node by node, and a sum below 2^-90 of its terms is 0. Only fits to a list of degrees and cut fits use the columns for their coefficients.
   The q_k themselves are off at the nodes too (`rho` in src/space.rs, about 2^-102 over the relative distance of close nodes): that turns the space the data are projected on, and the estimate of every fit has a term for it, norm(rho) norm(w y) / sigma (sigma: the least singular value that is kept; times the gap factor if there is a cut).
5. A cut. Let U, V span the singular subspaces for the s singular values that can be above the cut. Taken from the SVD in doubles they are wrong by about 2^-52 / sigma_s. With S = U* N V, the residuals E = (I - U U*) N V and F = (I - V V*) N* U, computed in double-double, vanish exactly when the subspaces are right; to first order
   the corrections P, Q solve P S - N Q = E, Q S* - N* P = F, which in the singular vectors at hand is one division per entry. Two to five rounds reach 2^-100. Then only S (s x s) is left, for the Jacobi method in double-double if a singular value is near the cut, and the least-norm solution is V S^-1 U* b.
   The rest, N - U U* N, gives the other singular values, and they are checked to be below the cut. If they aren't, or the rounds don't converge, or the cut is below 16 * 2^-52, or the matrix is small, the Jacobi method in double-double does everything. Rows of M that are below 2^-108 are left out first.
6. Covariance: C (I - E) C*, no inversion of a normal matrix. E comes from double-double inner products, so the covariance and R*R are right to a few units of 2^-53, whatever m and the condition number are (rows of R alone: difference 7).
   (Up to round 3 E was summed in doubles, and the text here said that costs sqrt(m) 2^-53. That was false: where the terms are equal, as for q_0 without weights or for few distinct nodes, so are their rounding errors, and the error grows like m; it was 2e-11 at 10^7 points.) The norms of the q_k, which `r_poly` returns as norm2, are summed in double-double for the same reason.
7. Long arithmetic: the basis matrix itself in 1280 bits, pivoted Householder QR, back substitution or the Jacobi method; the errors from the norms of R^-1, and no result if they exceed 2^-60.

Cost: real x, O(m n) double-double operations + O(m n^2) double-double additions and multiplications for E (and as many double ones for the orthogonalisation) + O(n^3) for the small matrix. Complex x: O(m n^2) double-double throughout. Memory: 2 m (n+1) scalars for the q_k; 2 m for work and about 5 m for the pack's own copies of x (as given, as real numbers and scaled), of w and of each right-hand side, besides the caller's data; and up to about 12 arrays of (n+1)^2 double-double numbers (190 MB at m = 1500, n = 1000 with the MATLAB rule, 90 MB with NumPy's);
in long arithmetic about 4 m p numbers of 176 bytes (complex: twice that): 0.1 GB for 25 coefficients at 7000 nodes, but up to 3 GB for the one coefficient of 4 million nodes. `need` in engine/algos-polyfit/src/lsq_polyfit.rs has the bound, checked against the peak of 1300 random fits (at most 0.86 of it).
Measured times in ms, one thread of a shared n2-standard-16, x uniform on [-1, 1], defaults (best of 21; the comparison with NumPy is in RESULTS.md):

| m, degree | `numpy_polyfit` | `matlab_polyfit` (normalized) | `orth_fit` | `r_poly` | `orth_fit`, complex |
|---|---|---|---|---|---|
| 100, 3 | 0.056 | 0.064 | 0.043 | 0.039 | 0.12 |
| 1000, 10 | 0.83 | 0.89 | 0.74 | 0.86 | 3.8 |
| 10^5, 5 | 39 | 53 | 40 | 38 | 151 |
| 10^6, 3 | 262 | 358 | 269 | 210 | 929 |
| 300, 40 | 8.1 (cut) | 2.8 | 1.6 | 2.7 | 15 |
| 2000, 100 | 78 (cut) | 52 | 41 | 84 | |
| 1000, 200 | 227 (cut) | 186 | 90 | 162 | |

The last rows show the term m n^2 for E: up to round 3, in doubles, `orth_fit` took 11 ms at 2000, 100 and 21 ms at 1000, 200.


## Bounds of the double-double operations
u = 2^-53. src/dd.rs has proved bounds for the relative error of one operation: sum 3 u^2 (+ 13 u^3), with a double 2 u^2; product 5 u^2, with a double 1.5 u^2 (+ 4 u^3); quotient 9.8 u^2, by a double 3 u^2; square root 3.125 u^2. For complex numbers a product is then within 2^0.5 (5 + 3) u^2 = 11.4 u^2 of |a b|, with a complex double 6.4 u^2.
The error estimates here take **2^-102 = 16 u^2** for one operation, which is above all of these, and 2^-101 or 2^-98 for a step or a small group of them. A long sum can lose more than that in the worst case (PROVENANCE.md has the bound of the compensated sums), so the estimates stay estimates.

The bounds need operands that are normalised pairs, no overflow, and products, quotients and roots in the range 2^-900 to 2^1021. Below about 2^-969 a product can miss its bound without a sign. Where that is met and where not:
- Nodes and weights are scaled by powers of 2 to at most 1, right-hand sides too, and the q_k have norm 1. At nodes of very small weight (below about 2^-900 of the greatest) their values leave the range; the error is then at most about 2^-1074, to be compared with a norm of 1.
- Columns of M and rows of C carry their own exponents. The norms of vectors outside 1e-100 to 1e100 are computed scaled.
- `polyval`, `series_eval` and `polyval_delta` take numbers as they come. Overflow is seen, and the first two repeat the work with more exponent. Below 2^-969 the errors are absolute, a few units of 2^-1074 at each step, multiplied by what the later steps multiply by: a value that is small because terms below 2^-969 cancel can have fewer digits, without a sign.

## Proved, and not
Proved (elementary, above): the rank count; the exact-zero residuals; the identities for R, covariance and delta; that the q_k with exact arithmetic for the stored gamma, h are a basis, so that step 2's fixed point is the minimiser.
Not proved: a rounding error bound; that `rank` is right when a singular value is within rounding of the cut (such cases are marked by `precise`); that a correction in step 5 converges (it is checked: the residuals are computed). `coef_error` is an estimate tested against exact rational solutions (RESULTS.md).
