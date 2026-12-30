# sp.scipy-splines: the spline functions of scipy.interpolate

A Rust crate (`sagebrush-scipy-splines`, library `splines`; std and the pack `sp.bspline` only, no `unsafe`): evaluation and calculus of splines, interpolation, least
squares, smoothing with automatic knots in one variable, on closed curves, on grids and for scattered points, the cubic smoothing spline, and roots.

## 1. What our library has already, and where this goes
All in Python, none in Rust, so the pack isn't covered: `lib/scipy/_bsplines.py` (BSpline with derivative, antiderivative, integrate, design_matrix;
make_interp_spline, make_lsq_spline, splev, splint, splder, splantider), `lib/scipy/_fitpack.py` (splrep, splprep, sproot, insert; `NotImplementedError` for task=1 and for periodic data with
smoothing or given knots), `lib/scipy/interpolate.py` (PPoly with roots, solve, from_spline). Missing there: make_smoothing_spline, the UnivariateSpline family, RectBivariateSpline, bisplrep, bisplev.
This pack holds the kernels for all of them. The Python classes on top (argument shapes, warnings, `tck` padding) are glue in `lib/scipy/interpolate.py` and `_fitpack.py`, to be written at the merge; no Python is in this pack.

| SciPy | here |
|---|---|
| BSpline(x, nu, extrapolate), splev(ext) | `BSpline::eval(xs, nu, Beyond)`: True/ext=0 `Extrapolate`, False `Nan`, 'periodic' `Periodic`, ext=1 `Zero`, 2 `Raise`, 3 `Boundary` |
| spalde; derivative, splder; antiderivative, splantider | `derivatives`; `derivative`; `antiderivative` |
| BSpline.integrate, splint | `integrate(a, b, Extent)`: `Extrapolate`, `Zero` (False, splint), `Periodic` |
| BSpline.design_matrix | `bspline::Knots::design` of sp.bspline, nothing here |
| make_interp_spline(bc_type), make_lsq_spline | `make_interp_spline(.., Boundary)`, `make_lsq_spline`; `periodic_knots` |
| make_smoothing_spline(lam) | `make_smoothing_spline(.., Lambda)`: a number `Value`, None as SciPy `GcvBounded`, or better `Gcv`; `gcv_score` |
| splrep, splprep, task=1, task=-1 | `splrep`, `splprep`, `Fit::refit_splrep`, `Fit::refit_splprep`, `FitOptions::knots` |
| UnivariateSpline, Interpolated.., LSQ..; set_smoothing_factor | `univariate`, `interpolated_univariate`, `lsq_univariate`; the same call with another s |
| sproot, UnivariateSpline.roots | `BSpline::sproot` |
| PPoly, from_spline, roots, solve | `PPoly::new`, `eval`, `from_spline`, `roots`, `solve` |
| RectBivariateSpline | `rect_bivariate`, then `Bivariate` |
| bisplev, .ev, .integral, partial_derivative | `Bivariate::eval_grid`, `eval_points`, `integrate`, `derivative` |
| bisplrep, task=1, task=-1 | `bisplrep`, `Surface::refit`, `SurfaceOptions::knots` |

`splines` with several components keep them side by side: `dim` numbers per coefficient, per datum and per point. `insert` isn't in the entry and isn't here.

## 2. Splines
Knots t_0 <= .. <= t_{n+k}, degree k (at most what sp.bspline takes), s = sum_i c_i B_{i,k} with the B-splines of sp.bspline (SPEC.md there): limits from the right at knots, from the left at t_n. The interval is
[t_k, t_n], t_k < t_n. For k = 0 the value at t_n and beyond is the last coefficient c_{n-1}, as in SciPy, also if t_{n-1} = t_n (then only the integral with `Extrapolate` sees that function, beyond t_n;
`antiderivative` can't show it: beyond t_n it continues its last piece of positive length).

**eval.** The derivative of any order. Outside the interval the policy `Beyond` decides; `Boundary` moves the point to the nearer end for the value, and continues the polynomial for derivatives,
as FITPACK's splder does. `Periodic` uses [t_k, t_n), so t_n gives the value at t_k. A NaN point gives NaN, and so does a value (or basis function) that is too large for a double: no infinities come out.

**derivative(nu)**, nu <= k: by differences of the coefficients. `NotDifferentiable` if more than k-nu+1 of the knots t_nu, .., t_{n+k-nu} coincide. That is an inner knot where a
needed derivative jumps, or t_k or t_n itself, repeated in that range; in the second case `eval` still gives the derivative on the interval.
**antiderivative(nu)**: nu copies of each end knot are added; the new coefficients are sums of c_i (t_{i+k+1}-t_i)/(k+1), the first is 0, so it is 0 at t_0.

**integrate(a, b)**: with `Zero` the function counts as 0 outside [t_k, t_n]; `Extrapolate`; `Periodic`: whole periods and a rest. b < a changes the sign.
Method and proof: on a piece [u, v] let F be the polar form of the polynomial p there (symmetric, affine in each argument, F(x,..,x) = p(x)). The Bezier coefficients of p on [u, v] are F(u,..,u,v,..,v)
with 0..k arguments v, and each Bernstein polynomial of degree k has the integral (v-u)/(k+1); so the integral is (v-u)/(k+1) times the sum of the k+1 values. The values of F for all B_{i,k} come from de Boor's
recursion with one argument per step. For [u, v] inside the piece all its factors are >= 0: nothing cancels, and each basis function's integral has a small relative error. A function whose support is
inside [a, b] has the integral (t_{i+k+1}-t_i)/(k+1). When extrapolating, factors of both signs occur and this sentence doesn't hold.

## 3. Interpolation and least squares
`make_interp_spline(x, y, dim, k, t, boundary)`, x strictly increasing, at least k+1 data, and at least 2. Without `t`: k = 0, 1: the data themselves are the coefficients (for k = 1 up to one unit in the last place, because the system is solved all the same); for k = 0 the knots are the sites and the last site once more, s = y_i on
[x_i, x_{i+1}), and y_m from x_m on (section 2). `NotAKnot`: for odd k the inner knots are x_i, (k+1)/2 <= i < m-(k+1)/2;
for even k the midpoints of neighbouring sites without the first and last k/2. `Natural`, `Clamped` (only k = 3), `Derivatives`: inner knots at all inner sites; the lists must supply the missing conditions; with two empty lists it is `NotAKnot`. `Periodic`: the knots
of `periodic_knots`; the first and last ordinate must agree up to 1e-15 + 1e-5 |y| (SciPy's tolerance), and the last isn't used.
The linear system is solved by the scaled LU of sp.bspline, the periodic one by a cyclic QR factorization. With conditions at the ends two steps of iterative refinement follow, with residuals in doubles: several derivatives at one end make the system badly conditioned, and without
these steps errors up to 1e-4 were seen (`tools/end_derivatives.py`).
Then every equation is tested: `Singular(i)`, i the equation that is furthest off, if row i times the coefficients misses its right-hand side by more than 1e-6 S times the sum of the absolute values in the row; S is the largest
right-hand side, each divided by that sum for its own row. At a site this is 1e-6 of the largest ordinate (when there are no conditions at the ends). The test is made in doubles, so that the true error can be a little larger (1.8e-6 was seen). It strikes many derivatives at one end (then the coefficients are so large that their rounding alone misses the data by about that much), large
degrees with rough data (random ordinates at 101 equal steps, k = 61) and very uneven sites from degree 4 on (powers of 10 from 1e-8 to 1e3).

`make_lsq_spline(x, y, dim, t, k, w)`: minimizes sum_i w_i^2 |y_i - s(x_i)|^2, x not decreasing, any finite w (for the accuracy with very different weights see below). It has one solution exactly when each B_j can be given its own site, in order, with w != 0 and B_j(site) != 0
(Schoenberg and Whitney). `unsupported` tests that from the knots alone, giving each function the first free site in its support. This is right: supports move to the right with j, so exchanging a given assignment for the
earliest one never takes a site from a later function that needs it. Equal sites count once. Failure is `SchoenbergWhitney(j)`, j the first function without a site, before any elimination. QR by Givens rotations, one row at a time.
The data at one site are first joined into one row: the weight W = (sum w_i^2)^(1/2) and the weighted mean of the ordinates. sum w_i^2 (y_i - v)^2 = W^2 (mean - v)^2 + sum w_i^2 (y_i - mean)^2 for every v, so the minimum is the same, and the last sum is added to
fp. Rotated one by one, equal rows with large weights leave rounding errors that outweigh data with small weights.
If the sum of squares left by the rotations and that of the solution's own residuals differ (their roots by more than 1e-6 of the norm of the weighted data), rounding errors have decided the solution: `Singular`. This happens when sites differ by about a rounding unit. `Singular`
also if at some datum the sum of |c_j B_j| is so large that one rounding unit (2^-53) of it is more than 1e-6 of the largest ordinate: then the values of the spline at the data aren't known that well. Both tests see only what is visible next to the largest weights and ordinates.
**Very different weights.** No test covers this. The error of the coefficients grows with the ratio of the largest to the smallest weight. Measured with random sites, one datum each (`tools/weights.py`), the largest relative error was 8e-12 for a ratio of 1e3, 2e-10 for 1e6, 5e-8 for 1e9
and 9e-5 for 1e12, about as in SciPy; the medians were below 1e-13. Two heavy sites at a distance d (knots 1 apart) cost a relative error of up to about 5e-16/d, for d from 1e-3 to 1e-12.

## 4. Smoothing with automatic knots
`splrep` (one ordinate), `splprep` (a curve, 1 to 10 components; u from the chord lengths, scaled to [0, 1], if not given), degree 1 to 5, following FITPACK (NAG documents the same criterion for E02BEF):

    fp = sum_i w_i^2 |y_i - s(x_i)|^2,   minimize  fp + (1/p^2) sum_l |d_l|^2   on given knots,

d_l is the jump of the k-th derivative at the inner knot t_l, times (mean length of a knot interval)^k / k!. The scaling makes the result independent of the units of x; the products are formed
in a unit near the length of the interval, so that none leaves the doubles on the way. Tested for all fits of this section and of section 7, x in [0, 1] times a unit: the same bits from 2^-600 to 2^800, and the same up to 1e-12 for 2^-1000 and up to 2^1022, where sp.bspline computes differences by another formula. p is
searched with |fp - s| <= 0.001 s, at most 20 steps, by rational interpolation of fp(p). For periodic data the jump at the join t_k = t_n isn't in the sum: that is what fpperi and fpclos do, and it is kept.

Knots: start with none (periodic: one, at the middle datum). While the least-squares spline has fp > s, add knots: how many follows from the last reduction of fp, each at the middle datum of the interval with the largest
sum of squares; if the site of that datum is a knot already, at the nearest one in the interval that isn't. When the number for interpolation is reached, use those of `NotAKnot` (periodic: the sites or midpoints), unless sites are repeated. A periodic fit with 3 points and even k starts with that number already, but with a site as knot, not the midpoint: `Singular` can be the answer for s > 0. This is a heuristic: the knots aren't optimal in any sense and none is claimed.
`knots`: the least-squares spline on these inner knots, whatever s is.

Defaults as in SciPy: splrep s = 0 without weights, else m - sqrt(2m); splprep m - sqrt(2m); degree 3. `univariate`: s = m, first with at most max(m/2, 2k+2) knots, and from the start with m+k+1 if they don't suffice.
`refit_*` start from the knots of the earlier fit if s is below its polynomial's fp; the result can differ from that of a fresh fit. Its data must be those of the first fit.

`Status` (FITPACK's `ier`): `Fitted` 0: |fp-s| <= 0.001 s or given knots; `Interpolating` -1; `Polynomial` -2: no inner knots needed (periodic: a constant); `KnotLimit` 1; `Impossible` 2: a value of fp(p) in the search wasn't between those of its two neighbours, because of
rounding errors: s is very small, or the sites are very uneven (then fp can be far from s, also for an s that SciPy reaches, and the other way round); `Iterations` 3; `TooManyCoefficients` 4 (surfaces); `NoKnot` 5. With 1 to 5 a spline is returned, and fp is what it has, but not s (a surface that is worse than the polynomial is an error, section 7). So `Ok` alone doesn't mean fp <= s: look at the status.
fp of an interpolating spline is the sum of the squared residuals that rounding leaves (SciPy says 0); it can be larger than an s near rounding level. If it has no double, as for ordinates of 1e170, the answer is `Overflow`.

Accepted: `splrep` sites that don't decrease and weights >= 0; `splprep` and periodic sites that increase and weights > 0. In a periodic fit the last point counts as the first one: its ordinate and its weight are not used and only have to be finite. `splprep` takes `bounds` only together with u (`Option` otherwise).

**Repeated sites, weights 0.** If at most k different sites have a weight that isn't 0, no polynomial of degree k is determined: `SchoenbergWhitney`. Otherwise the smoothing spline is unique for every finite p (a spline without jumps is a polynomial, and one that
is 0 at k+1 sites is 0), but the least-squares spline on the knots chosen need not be. Then the functions that `unsupported` leaves without a site get the coefficient 0. Its rule finds as many pairs as possible, and in a square part of the matrix with more
rows some diagonal entry is 0, hence a block of zeros that makes it singular (as in Schoenberg and Whitney's condition). So the rank isn't larger than the number of functions kept; if these have no zero pivot, they span everything, and fp and the fitted values are
those of every solution. Such a spline is only a step: it is never returned. If no more knots can be added and fp is still above s, for instance because s is below the scatter of the data at equal sites, which no function can go below, the result depends on the last
least-squares spline: if functions were left out, it isn't the only one, and the result is `SchoenbergWhitney`; otherwise it is returned with its fp and the status `NoKnot` (or `KnotLimit`). Example: x = 0,0,1,1,2,2, y = 0,1,0,1,0,1, k = 1, s = 0.1 gives
`NoKnot` with fp = 1.5. With s = 0 all sites with weights must be different and no weight 0. Joining equal sites and the tests of section 3 hold here too, also for periodic fits (`Singular`); the second one is made for the spline that is returned.

## 5. The cubic smoothing spline
`make_smoothing_spline`: n >= 5 sites, strictly increasing, w > 0: the f that minimizes sum_i w_i (y_i - f(x_i))^2 + lambda * integral of f''^2, lambda >= 0. It is a natural cubic spline with knots x_i (Reinsch 1967, section 3). Returned
in B-splines on x with the ends four times; the coefficients are polar form values, c = f_i + f_i' (a+b)/3 + f_i'' ab/6, a and b the neighbouring knots minus x_i (a <= 0 <= b).
Score: V(lambda) = (1/n) sum_i (y_i - f(x_i))^2 / (1 - tr S/n)^2, f = S y. As in SciPy the squares carry no weights.

Let g be the f''(x_i), i = 1..n-2, h the gaps, R tridiagonal (h_i+h_{i+1})/3, h_{i+1}/6, Q the second divided differences (columns 1/h_i, -1/h_i-1/h_{i+1}, 1/h_{i+1}), K = Q'W^-1 Q. Reinsch's equations: (R + lambda K) g = Q'y,
f = y - lambda W^-1 Q g. The sites are first divided by a power of 2 near the mean gap.

**Small lambda** (lambda * max K_jj/R_jj <= 1000): LDL' of A = R + lambda K. tr(I - S) = lambda tr(W^-1 Q A^-1 Q') = lambda tr(K A^-1), and only the band of A^-1 is needed: L'A^-1 = D^-1 L^-1 is lower triangular with diagonal 1/d_i, so for
j >= i: (A^-1)_ij = delta_ij/d_i - L_{i+1,i} (A^-1)_{i+1,j} - L_{i+2,i} (A^-1)_{i+2,j}. I - S is never formed as a difference.

**Larger lambda** (a square-root information filter, as in Osborne and Prvan 1988, section 4): K has a condition number that grows like (1/gap)^4 and worse, and solving with A loses all digits for uneven sites. Instead: on a gap of length h write f'' = m + sqrt(3) s r, r from -1 to 1. Then the integral of f''^2 is h (m^2+s^2),
and with e_1 = sqrt(lambda h) m, e_2 = sqrt(lambda h) s, g = sqrt(h/lambda):

    f'_i = f'_{i+1} - g e_1,    f_i = f_{i+1} - h f'_{i+1} + (g h/2) e_1 + (g h/(2 sqrt 3)) e_2

(integrate f'' twice). The minimum is that of sum w_i (y_i - f_i)^2 + sum (e_1^2 + e_2^2) over all f_i, f_i', e. A QR factorization eliminates e of one gap after the other: 4 rows by 4 columns each, then the row of the next datum; back
substitution gives f, f', f''. No quantity in it grows with 1/h or lambda. The covariance of the state follows backwards from the same factors, C_i = J C_{i+1} J' + L L', and tr(I-S) = sum (1 - w_i C_i[f,f]). In this range the largest
eigenvalue of (lambda K, R) is over 1000, so tr(I-S) > 0.99.
*The trace isn't always known.* C_{i+1}[f',f'] is of size 1/h^2 for a small gap, and is multiplied by the square of J[f,f'], a difference of terms of the size of the next gap. If that gap is many decades larger, what rounding leaves in 1 - w_i C_i[f,f] can be far above 1.
So the rounding errors are estimated: E_i = J E_{i+1} J' + (what one rounding unit of each term in J and in the products can change). The score counts as unknown if sum w_i E_i[f,f] > 1e-7 tr(I-S), and always if the largest gap is more than 1e9 times the smallest, because there the estimate was seen to miss cases.
Then `gcv_score` is `Singular(i)`, i the site with the largest term; `Gcv` and `GcvBounded` are `Singular` as soon as their search meets such a score, for with it the minimum isn't known either; with `Value` the spline is returned, and the score is NaN. The estimate isn't a bound, and it is one for the score only, not for the spline. Small lambda needs none of this, so `gcv_score` answers there for any gaps.
**Limit:** `Gcv` refuses all sites whose gaps span more than 9 decades, some from 8 on, and with very different weights some from 5 decades on (weights 1e-4 to 1e4) or at any gaps (1e-8 to 1e8), also where the answer would have been right. Random sites with all their digits reach 9 decades when there are many of them, because the smallest gap shrinks: lognormal and exponential ones sometimes from 10^4 sites on, normal ones from 10^5 on. Rounded to 6 decimals none was refused (`tools/refusals.py`). `Value` answers there. Measured (`tools/uneven_score.py`, RESULTS.md): scores that are returned had errors up to 1e-6.

**Very uneven sites: the spline.** In c = f_i + f_i' (a+b)/3 + f_i'' ab/6 the slopes and second derivatives are multiplied by the neighbouring gaps. Next to a gap many decades larger than the smallest, an error of f_i' in the last digits of a double becomes an error of c far above the ordinates.
So where the largest gap is more than 10^4 times the smallest and lambda > 0, the same factorization and back substitution are made again in numbers of twice the length (`dd.rs`: a sum of two doubles, about 32 digits), from the sites and weights as given, with the gaps and the roots of the weights in that length too, and c is rounded to doubles at the end.
If the first result agrees with the second in every coefficient up to 1e-10 of the largest ordinate, the first is returned (B-splines are nonnegative with sum 1, so the two splines differ nowhere by more than that); otherwise the second. Measured, not proved: up to 16 decades between the gaps, with weights that span up to 50 decades, the second has every coefficient right to about one rounding unit of the largest of itself, its neighbours and the ordinates (against 400 digits).
*What is refused.* Beyond 16 decades the second result isn't trusted: `Singular(i)`, i the left end of the smallest gap, if the two don't agree. And doubles can't always hold the answer: the exact coefficients can be 1e10 times the ordinates, and rounding them alone then moves the values at the sites.
So wherever the largest gap is more than 10^4 times the smallest, also for lambda = 0, the spline that is to be returned is evaluated at the sites; `Singular(i)`, i the first such site, if a value there is off by more than 1e-6 of the largest ordinate. This was seen from 9 or 10 decades on, for `Value`, `Gcv` and `GcvBounded`. It says nothing about the score, which is computed as before.
Close to that limit the values at the sites carry an error up to 1e-6 of the largest ordinate. Example: gaps 10, 1, 1, 1e5, 10, 1e11, 1, 1e12, y = 1 2 2 0 2 0 1 3 4, lambda = 6312.995200834614 has 2.999999482 at site 7 (from 0), but coefficients up to 6.7e11; the spline returned, whose coefficients are right to the last digits, gives 3.000000000 there. SciPy gives the same.
Splitting the data at the large gaps, or joining sites that are very close, helps where a spline is refused; another unit of x doesn't, because the quotient of the gaps stays the same. Measured by decades in `tools/uneven_spline.py`, RESULTS.md. The cost of the second computation is in RESULTS.md too.

**Check for large lambda, proved.** w = 1, D = x_n - x_1, l the least-squares line, r = y - l. Then |f(x_i) - l(x_i)| <= |r|_2 n D^3/(3 lambda). Proof: let u = f - l. The minimum property gives sum (f-y) v + lambda int f'' v'' = 0 for all v.
With v = u: sum u^2 + lambda |u''|^2 = sum r u, since sum r l' = 0 for lines l'. For the tangent T of u at x_1, |u - T| <= |u''| D^{3/2}/sqrt 3 by Taylor and Cauchy-Schwarz, and sum r u = sum r (u-T) <= |r| sqrt(n) |u''| D^{3/2}/sqrt 3.
So |u''| <= |r| sqrt(n) D^{3/2}/(sqrt 3 lambda). With v a line: sum u v = 0, so sum u^2 <= sum (u-T)^2 <= n D^3 |u''|^2/3. Insert. SciPy 1.18.1 breaks this bound by factors above 300 (RESULTS.md); here it is a test.

**Lambda::Gcv**: V on a grid of 0.6 in log lambda from where S is nearly I to where S is nearly the projection on lines, then 45 golden sections. It doesn't depend on the units of x. V can have several minima: the golden sections are made around the three lowest places of the grid that are lower than their neighbours, and the best result counts. Minima that the grid doesn't show, or a fourth one, are missed: a global minimum isn't proved. The search is made for y times a power of 2, so that it also
works where y^2 has no double (y near 1e-170); the score itself is then 0. When V falls towards 0
or infinity, the lambda returned is near the end of the grid and has no meaning beyond that. `GcvBounded`: SciPy's search in [0, n], tolerance 1e-5 absolute, so it depends on the units. `Overflow` if lambda has no double. Both searches are `Singular` for very uneven sites (above).

## 6. Piecewise polynomials and roots
`PPoly`: c[(j pieces + i) dim + d] is the coefficient of (x-x_i)^{k-j} on [x_i, x_{i+1}), as in SciPy. `solve(y, jumps, extrapolate)`: for each component the x with p(x) = y in increasing order. A piece equal to y gives its left end and a NaN. With
`jumps`, breakpoints where p goes from one side of y to the other. If p jumps at a breakpoint (by more than the 256 bounds below) and the piece to the left ends at y up to its rounding bound, that breakpoint is returned with and without `jumps`, although p has the value of the right piece there; SciPy does the same. Method: the zeros of the derivative, recursively, cut a piece into monotone parts; one with a change of sign holds exactly one zero, found by Newton steps
inside a bisection. Outside, the reversed polynomial in 1/u. A zero without change of sign counts when the value at an extremum inside a piece is at most the rounding bound 4(k+1) 2^-53 sum |a_j u^j|. At a breakpoint where the pieces agree it counts when the common value
is at most that bound of the piece to the left plus the difference of the two values, both pieces have a coefficient of a higher power above that, and no zero was found so near that p stays that small halfway to it. So zeros that are closer than rounding can
separate can come out in a wrong number: two as one, two or none, and several fourfold zeros near each other with extra ones between them. Zeros far outside are found as well as doubles allow: after 100 steps the interval is halved in the order of the doubles. One whose place has no double is left out. A value at a breakpoint is shared by both pieces when they agree up to 256 such bounds. A double zero has the accuracy that its condition allows, about 1e-8 relative to the piece, no better.
Two zeros of a piece, or of two neighbours, are one only if they are some rounding units apart and the polynomial is 0 up to its rounding bound between them (or if their places are the same double): the distance alone doesn't say it, since with sites of 1.7e15 or a piece of length 1e16 many zeros lie that near.
At the left end of a piece the value is c - y, which counts as it is: only a zero that lies within 8 rounding units of the first site (and of 1) is given as that site. At the right end of the last piece a value within the bound counts as y. A piece of length 0 at the end of the breakpoints says what the function is outside them (and at the last one), as in `eval`; between others it says nothing.
**Where large coefficients cancel**, values in doubles are below their rounding bounds and say nothing: the Taylor polynomial of sin(40u) to degree 99 has 14 zeros on [0, 1], and doubles alone find 4. So the search in doubles counts only if it can't have missed a zero:
- A zero z of a derivative p' is as good as exact if p can't change by more than its own rounding bound E while p' is below its bound E' around z. That is asked at z - w and z + w, w = E / (2 E'): |p'| must be above its bound there. (Less than 2^-900 of the size of p counts as nothing.) The same at an end of the interval where p' is below its bound.
- For p itself, an extremum or an end below the bound must be clear of it 1/1024 further on both sides; else two zeros could lie there that aren't one.

Otherwise the whole search is made again with fixed-point numbers of 128, 256, 512, 1024 and 2048 bits (`fixed.rs`), from the coefficients, y and the length of the piece as they are given, with the errors counted in units of the last place, and the same two questions. An extremum u where p isn't 0 counts there as a zero without change of sign in two cases, both only if |p(u)| is at most 2^-53 sum |a_j u^j|, what half a unit in the last place of each coefficient can change:
- the neighbouring extrema are clear of that sum, and p is below it no further than 1/1024 around u;
- |p(u)| is at most what the rounding of the place changes: |p(u) - p(u +- 8 2^-53 u)| for one of the two signs. The place is a double, so p is seldom exactly 0 at it, and where the coefficients are large no neighbour is clear: T_28(2x-1) = -1 has 14 double zeros on [0, 1] and the first case alone finds 6. At a zero of any multiplicity p changes by more than |p(u)| on that length, since u lies within a unit of the last place of it. The same is asked at the right end of the last piece (and, when extrapolating, one length of the first piece to the left of it, where the search is divided), if none of the zeros found is that one: within 1/1024, with p at most its rounding bound halfway.
Where the errors of the fixed-point numbers themselves are larger than that sum, at an extremum below them or at a zero that was found, the next length is taken: else two close zeros would come out as one. So it is if p is below its errors at two extrema, or an extremum and an end, less than 1/512 but more than 8 rounding units apart (not at an end that two pieces share): one zero of high multiplicity would come out twice. With 2048 bits this last question isn't asked.
So the zeros with change of sign are those of the polynomial with exactly these coefficients, up to the errors of numbers of that length. A zero without change of sign can stand for two zeros near each other or for none, where half a unit in the last place of the coefficients or of the place decides between these; at the right end of the last piece the value counts as y within the bound of doubles. If 2048 bits aren't enough, the answer is the error `Cancellation`. The places of zeros that doubles could tell apart are as exact as doubles make them (T_18(2x-1): 2e-6).

`sproot`: k = 3, one component, all zeros in [t_3, t_n]. A stretch of pieces that are 0 everywhere is reported by those of its ends that border on another piece; so a spline that is 0 everywhere gives an empty list. A zero at an end of the interval is found only if the coefficient there is 0 or the sign fits: after a fit that goes through y = 0 at the first site, c_0 can be -8.6e-19 instead of 0, and that spline has no zero there
(x = 0, .25, .., 1.5, y = 0 -2 -2 -1 -1 0 -2, `splrep` with s = 0: 1.25 and 1.3185, not 0). `PPoly::solve` has a tolerance at the ends of its pieces and reports 0 too. A piece whose 4 coefficients have one strict sign is skipped: the B-splines are >= 0 and have sum 1, so there is no zero.
**Scales.** With the piece scaled to [0, 1] the coefficients are a_j = c_j h^j. `Overflow` if the length h or some a_j has no finite double, and also if an a_j is lost because it is too small while all of them are below 1e-290. Derivatives and bounds are computed in a unit in which they
don't overflow.

## 7. Surfaces
`Bivariate`: sum c[i ny + j] B_i(x) B_j(y). Points outside count as the nearest point of the rectangle, also for derivatives, as in FITPACK; `integrate` takes 0 outside. Derivative orders and the order of the points aren't limited.

`rect_bivariate`: data on a grid, degrees 1 to 5, x and y strictly increasing, no weights. With G(p) = A'A + D'D/p^2 in each variable (A the values of the B-splines at the sites, D the rows d_l of section 4), the spline for p has
the coefficients C = G_x^-1 A_x' Z A_y G_y^-1; fp is the sum of the squared residuals, also with status `Interpolating`, where it is what rounding leaves. This is FITPACK's regrid; for finite p it isn't the minimum of one simple sum. Knots are added in the direction that needs fewer.
`Singular(i)`, i a row of the grid, if at some point of it one rounding unit (2^-53) of sum |c_ab B_a B_b| is more than 1e-6 of the largest |z|, or if a surface with status `Interpolating` misses the data by more than that. This happens for uneven sites and degrees from 4 on: the errors of
both directions multiply. Example: sites 0, 1e-3, 1e-2, .., 1e3 in x and y, degrees (5, 5). A smaller degree helps.

`bisplrep`: scattered points, degrees 1 to 5, w > 0, m >= (kx+1)(ky+1): minimizes sum w_i^2 (z_i - s(x_i,y_i))^2 + (1/p^2) (sum of the squared jumps in x for every j and in y for every i). One knot at a time, at the centre of gravity
of the squared residuals of the strip with the largest sum, unless it is 10 times closer to one neighbour. `Surface::refit` starts from the knots of the earlier fit and compares with its polynomial: the data, weights and bounds must be the same. A diagonal entry of the triangular factor counts as 0 if it is at most sqrt(eps) times the largest; then `rank` is less than the number of coefficients,
these are the damped solution below, and `rank` is the number of entries that are larger when what is left of a row with a smaller one goes into the rows below, as in FITPACK's fprank. `code()` is then -rank for given knots and where |fp - s| <= 0.001 s, otherwise the number
of the status, for example 1 for `KnotLimit`, as in FITPACK: look at `rank`.
**Damped solution.** Let R c = g be the triangular system (for finite p with the rows of the jumps), T the largest diagonal entry of R, mu^2 = eps T^2. c_1 minimizes |R c - g|^2 + mu^2 |c|^2; then four times c_{j+1} = c_j + d, where d minimizes |R d - r_j|^2 + mu^2 |d|^2 for
what is left, r_j = g - R c_j. This is the stationary iterated Tikhonov method (PROVENANCE.md). Each step is a QR factorization of the rows of R and mu I, taken in by columns, so that the band doesn't grow. Let F(c) be the sum that is minimized: fp, for finite p with the jumps.
*Claim:* in exact arithmetic, F(c) <= F(v) + eps T^2 |v|^2 for every surface v on the same knots, |v|^2 the sum of its squared coefficients. *Proof:* the rotations leave F(c) = rest + |R c - g|^2 with a rest that doesn't depend on c (pivots that count as rounding, below, are left aside). c_1 minimizes |R c - g|^2 + mu^2 |c|^2, which gives the claim for c_1.
And r_{j+1} = mu^2 (R R' + mu^2 I)^-1 r_j, a matrix with eigenvalues in (0, 1], so |r_{j+1}| <= |r_j|. T is at most the largest norm of a column of the weighted matrix, because rotations keep norms.
With v = 0: fp is never above that of the surface 0. A surface with moderate coefficients can't be much better than the one returned; one with |v| near 1/(sqrt(eps) T), 1e8 with the default eps and T = 1, can. So with s = 0 and scattered points, where such coefficients would go through
all points, fp need not come near 0 (RESULTS.md: a root mean square of the residuals of up to 3.5 % of that of z where a better surface was found); the status is then `TooManyCoefficients` and the rank less than the number of coefficients.
If R is singular exactly and its other singular values are far above mu, c is near the solution of smallest norm, to which the iteration converges.
*Not known well with a deficient rank: c, and also fp and the values at the data.* If the matrix is singular, some pivots are 0 in exact arithmetic and 0 or about 1e-17 in doubles. That changes which later pivots are left, and so T, mu and
sometimes the rank: the definition itself jumps. So one rounding unit in the data, or another order of the points, can change fp and the values by a few per cent or more, and coefficients by many times the largest |z|, also with the default eps and on the same knots; knots chosen afterwards can then differ too.
How often and how far is measured in RESULTS.md (`tools/point_order.py`). What holds for each of these answers: fp is that of the coefficients returned, and the claim above with the T found, which is at most the largest norm of a column.
If all diagonal entries are above the bound, c is the solution of R c = g without damping.
**Refusals.** `Singular(i)`, i a point, is the answer if one rounding unit (2^-53) of sum |c_ab B_a B_b| at that point is more than 1e-6 of the largest |z| (seen with an eps far below the default, and rarely where all pivots are a little above the bound), or if fp is above that of the polynomial with which the fit began
(roots compared, up to 1e-6 of the norm of the weighted data; seen for eps from 0.5 on, where damping does much). fp is always that of the coefficients returned. With the default eps data whose weights are 1e8 times smaller than the largest can count as nothing; the rank says so.
Equal points are joined into one as in section 3. Rows with large weights can still depend on each other (several points on a line), and what is left of them after the rotations is rounding error. So the rows are taken in by weight, in steps of 1024 from the largest, and a pivot of at most 256 * 2^-52 times
the size of the numbers it was computed from counts as 0. That is an estimate, not a bound. It is measured, not proved, that it suffices: `tools/weights.py`, RESULTS.md. Default: at most k + sqrt(m/2) knots per direction (at least 2k+3), sqrt(3m) for s = 0.

## 8. Errors, sizes, cancelling
No panic is known for any input, as long as there is memory for it and the work arrays (`make_smoothing_spline` with 2^23 sites was seen to need 12 times its input; for very uneven sites it is about 25 times, measured with 200000); errors are values: `Degree`, `Length`, `TooFew`, `NotFinite(i)`, `NotIncreasing(i)`, `Weight(i)`, `Smoothing`, `Bounds`, `InteriorKnots`, `SchoenbergWhitney(i)`, `Singular(i)`, `KnotLimit` (a limit below 2k+2, or
too small for s = 0), `NotPeriodic`, `NoLength`, `NotDifferentiable`, `Outside(i)`, `Option`, `Overflow` (a result, or a number on the way, isn't a finite double: a finite result can be refused for that), `TooLarge` (an array that can't be: more bytes than an isize counts, or no memory for it; there is no limit of ours, but sp.bspline has its own),
`Cancelled`, and `Basis(e)` from sp.bspline.

**Cancelling.** Every function that loops over data takes a callback, asked at the start and then after each 2^16 or so units of counted work (a unit is about one multiplication); true stops it. What is done for one datum, or one row of a matrix,
with all its components can be counted in one step: in a QR factorization or back substitution up to about (k+1)(k+1+dim) units, elsewhere (k+1) dim or less. So with very many components more than 2^16 units can lie between two questions. Not counted, so without a question, are plain passes over whole arrays: copying, clearing, testing
that numbers are finite or in order, validating knots, sorting, adding up. Between two questions there can be a few of these, and one basis routine call or Bezier sum (at most about k^3). Their time grows in proportion to the size of the arrays; measured pauses are in RESULTS.md. `new`,
`derivative`, `periodic_knots` and `derivatives` take no callback; their cost is their output times k at most, and k^3 for `derivatives`.

## 9. Cost
m data, n coefficients. eval k^2 per point (and log n to find the interval when points aren't in order). integrate n + k^3 per cut piece. Interpolation and least squares m k^2. One fit: m k^2 for each knot set and n k^2 for each p. Smoothing spline: n for one lambda, about
150 values of lambda for `Gcv` (up to 250 with several minima), at most 500 for `GcvBounded`. Roots: k^3 per piece at most, times the steps of Newton's method, and up to 70 times that for each length of the fixed-point numbers; `cancel` is asked for the work really done. Grid: mx my (kx + ky) per knot set. Scattered: per knot set and per p about m b^2 + n b^2, b about kx ny + ky (the smaller of the two orders) and memory n b. With deficient rank also 5 n b^2 and up to n (n - rank) b.

## 10. Where the answers differ from SciPy 1.18.1, and why
1. *RectBivariateSpline, knots.* In fpregr, when the x knots reach the number for interpolation, a jump to label L10 is meant to set only the x knots (flag onlyxknots). For odd kx, or mx = kx+1, the flag isn't tested, and the code overwrites the y knots with
   the first interpolation knots, without changing their number: the y knots chosen before are lost, and the new ones can be out of order. Here only x is set. Shown by `tools/grid_knots.py`: with that test added to the C file, all knots agree.
2. *make_smoothing_spline, large lambda.* SciPy's answer can be far from the solution (section 5, proof; RESULTS.md).
3. *bisplrep, rank deficient.* FITPACK corrects fp by a formula that can be far off: for the ten points IN_BX, IN_BY, IN_BZ of the tests, `LSQBivariateSpline` with the inner x knots .35, .5, .65, none in y, the box [0, 1]^2 and degrees 2 and 1 has the residual -1e-16, and the true one of its own coefficients is 0.191. Here fp is computed from the residuals, by its definition. Knots chosen afterwards can differ for that reason.
4. *BSpline.integrate(extrapolate=False)* with a and b on the same side outside: SciPy gives 0 if the coefficients are a vector and NaN if they are a matrix. Here 0: the function counts as 0 there.
5. *PPoly.solve*: always in increasing order; SciPy's sometimes isn't.
   An empty piece (length 0) that isn't the last one, or the first one when extrapolating, isn't a part of the function: SciPy gives its breakpoint where that piece's own constant is y or lies on the other side of y; here it isn't given.
6. *splrep(task=1)* and *splprep(task=1)* without u raise UnboundLocalError in SciPy, *bisplrep(task=1)* raises ValueError ("wrk array too small"), and *bisplrep(task=-1)* with the full knots raises ValueError or ends the process. *splrep(task=-1)* works. Here all of them do what the documentation says; compared with FITPACK's C file directly.
7. *Repeated sites* with given knots: FITPACK's fpchec counts them as different data, and SciPy can return NaN coefficients (`tools/differences.py`). Here `SchoenbergWhitney`.
8. *fpknot* without an eligible interval reads uninitialized indices. Here `NoKnot`.
9. *Overflow to infinity* is an error or NaN here.
10. *No unique solution.* With at most k different sites (weights not 0) SciPy returns coefficients made of rounding errors and an fp below what any function can reach, without a warning; here `SchoenbergWhitney`, or `Singular` when sites differ by rounding units only.
11. *Repeated sites, automatic knots.* SciPy can put two knots on one site and return NaN; here a site becomes a knot once (section 4).
12. *sproot.* SciPy leaves out some zeros, at the left end of the interval and at inner knots, and gives some zeros at knots twice; here each is given once.
13. *An end knot repeated from inside*, t_{n-1} = t_n < t_{n+k}, k >= 1: SciPy takes the empty last interval and gives 0 from t_n on; here the limit from the left (section 2). In the same way it gives 0 to the left of t_k when t_k = t_{k+1}; here the first piece of positive length continues.
14. *make_interp_spline, periodic, k = 1*: the two outer knots are a period away, as for every other k; SciPy repeats the ends. The function on the interval and the coefficients are the same.
15. *splprep* without u ignores `ub`, `ue` in SciPy. Here `bounds` without u is an error. Chord lengths are right for points of every size (SciPy's squares under- or overflow); fp must still have a double.

16. *fp of interpolating splines and surfaces* is the residual that rounding leaves; SciPy returns 0, also where its surface misses the data by far (section 7).
17. *Values made of rounding errors.* Where large coefficients cancel (sections 3 and 7), SciPy returns the spline or surface without a warning; here `Singular`. It can strike a cubic fit to random sites with s near 0: between 1 in 1000 and 1 in 150, depending on the data, for instance 1 of the 150 random fits of `tools/compare_scipy.py 21 150 fits` with DFITPACK set (without it the data are others); there
    SciPy's coefficients reach 3.5e13 for ordinates below 2, and its values at the data have errors up to 2.3e-5.
18. *bisplrep, low rank.* SciPy leaves out the small pivots; its surface can be far worse than the surface 0 for points on a line, with an fp that isn't its own (point 3). Here the solution is damped, with the bound of section 7. Where the matrix is singular exactly and its other singular values are far above mu, the coefficients agree; otherwise, and for a
    large eps, they can differ much, and knots chosen afterwards too. For some scattered points with s = 0 SciPy's fp is smaller.
19. *Large weights at equal sites or points* (sections 3 and 7): SciPy's coefficients have errors up to 5 % at equal sites and 100 % at equal points for a ratio of 1e7, without a warning (`tools/weights.py`).
20. *bisplrep, ties.* On symmetric data on a lattice, two strips can have the same sum of squares up to rounding, and rounding decides which gets the knot. sin(x^2 + y^2) at 15 x 15 points in [-3, 3]^2 with s = 0: the knots of x and y are those of SciPy exchanged, and the surfaces differ by up to 0.21 between the points.
    Both go through the data and are equally far from the function; one rounding unit in z can move SciPy's own knots by 0.32.

Points 4 to 7 and 10 to 14 are shown by `tools/differences.py`.

## 11. Not proved
- Error bounds for whole results: accuracy is measured (check/, 50 digits), not proved. The tests that end in `Singular` use fixed tolerances; they show that a result is bad, not that it is good. Smoothing fits inherit the conditioning of the knots: with nearly as many coefficients as data at random sites, coefficients of 1e10 for ordinates near 1 come with the status `Fitted`, while fp is right and the values at the data are known (a continued fit can have them where a fresh one doesn't); with s near rounding level or very uneven sites the status can be `Impossible`.
- That the search for p converges in 20 steps (status 3 otherwise), or that the knots are good ones.
- Periodic fits: the test for a unique solution (fpchep's, for given knots) is taken over, not proved. A zero pivot is an error, and so is a solution whose residuals don't fit the fp of the rotations (section 3). A matrix that is singular only up to rounding, with a moderate solution, isn't detected.
- With repeated sites: that the functions kept (section 4) are always independent; a zero pivot is an error.
- The rank found for scattered data depends on eps, on the order of the knots and, if the matrix is singular, on that of the points and on rounding, not on singular values.
