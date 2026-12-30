# nu.opt-derivative-free: local minimisation from function values

Minimise f(x), x in R^n, lower <= x <= upper (either bound may be infinite), by calling f only. All methods are local: none
looks for a global minimum. If f is deterministic, so is every result. Rust crate `sagebrush-dfo`, std only, no `unsafe`.

## Where it is used
The kernels of the area `descent` (`engine/algos-descent/src/derivative_free.rs`) call these functions, and
`lib/_packs/descent_derivative_free.py` gives them SciPy's names. The public Nelder-Mead stays the one in `lib/scipy/optimize.py`, which
takes SciPy's steps one by one.

## Functions
| function | method | recommended n |
|---|---|---|
| `nelder_mead` | simplex search | <= 10 |
| `pattern_search` | generating-set / mesh adaptive search, linear constraints | <= 20 |
| `powell` | conjugate directions, Brent line search | <= 20 |
| `minimize_quadratic` | quadratic models, m interpolation points, bounds (type BOBYQA) | <= 100 |
| `minimize_constrained` | linear models, c_i(x) >= 0 and h_j(x) = 0 (type COBYLA) | <= 20 |
| `least_squares` | Gauss-Newton on linear models of the residuals | <= 20 |
| `estimate_noise` | noise level from equally spaced values, at least 5 | |

"Recommended" is advice, not a tested limit; RESULTS.md says up to which n each method was run. **Nothing is refused for its size**: only
memory and the range of an address end a large problem. What it costs is under "Cost", and `cancel` ends any run.

## Input common to all methods
`Problem`: `x0` (finite; moved into the box first, coordinate by coordinate), `lower`, `upper`, `scale`.
- A variable with lower = upper is fixed: it keeps that value and leaves the problem. n below counts the free variables.
- `scale`: a typical size of each variable, in [1e-150, 1e150], rounded **down to a power of two**, so scaling is exact
  unless a number leaves the normal range. The methods work in u_i = x_i / scale_i; every radius, step, `xatol` and the
  noise spacing are in these units. Without `scale` u = x.

`Common`:
- `max_evals` (0: 1000 (n_all + 1)): calls of f, all included. `max_iters` (0: 10000 (n_all + 1)).
- `target`: stop at the first evaluated point with f <= target (and violation <= ctol).
- `trace`: keep the first `trace` evaluated points.
- `noise`: see "Noise".

Defaults of the other options: `nelder_mead` xatol 1e-4, fatol 1e-4, adaptive off, restarts 5, theta 1e-5 (must be in [0, 1)), confirm on; `pattern_search` Halton, step 1, step_tol 1e-6, max_step 1e6, f_tol 0, forcing 0,
opportunistic and success_first on; `powell` xtol 1e-4, ftol 1e-4; `minimize_quadratic` 2n + 1 points, rho_begin 1, rho_end 1e-6; `minimize_constrained` and `least_squares` rho_begin 1, rho_end 1e-6, ctol 1e-6; noise: repeats 1, level off, factor 4.

`cancel` is asked before every call of f, at every iteration, and inside the longer algebra (projections, steps of the trust-region solver, repair of the
interpolation set, every row and candidate edge in the listing of cone generators, every poll direction). Longest gaps measured near the limits: RESULTS.md. Once it has
said yes the run ends as `Cancelled`.

**Watching a run**: `powell_watched`, `minimize_quadratic_watched` and `minimize_constrained_watched` take one more function. It is called after every
iteration with a `Progress` (best point so far, its value and violation, calls and iterations so far); when it returns true the run ends as `Stopped`, with
the best point as its result.

### Values that are not finite
A value NaN, +infinity or **-infinity** counts as +infinity: the point is never accepted as a result. (So a function that
really falls to -infinity is followed only through its finite values.) A constraint or residual that is not finite (also c_i = +infinity) makes the
whole point count so. At the start this is the error `StartNotFinite`.

### Errors
`Dimension` (n = 0, lengths differ, no residuals), `TooLarge` (the number of entries of a table does not fit into an address), `BadOption(name)` (`x0`: a start that is not finite), `BadBounds` (NaN, lower > upper,
lower = +inf, upper = -inf; for the three model methods also a gap that cannot be halved, that is one unit of the subnormal numbers), `StartNotFinite`, `StartInfeasible` (linear constraints), `DegenerateSimplex`,
`Cancelled` (before the start has its value, all repeats included). `BadOption("max_evals")`: the budget does not even cover the start with its repeats.

## Output
`x`, `f`, `violation`, `values` (constraints c then h, or residuals, at x), `status`, `evals`, `iters`, `restarts`, `f_start`,
`radius` (last simplex size, poll step or lower radius bound rho; for Powell the largest move of the last round; +infinity if a simplex near the end of the range of a double has a size beyond it),
`noise_level`, `trace`, `directions` (`powell`: the n directions after the last round, as rows).

**What holds for every run**, by construction (one function, `Ev::at`, makes every call and keeps the best point):
1. Every x passed to f satisfies lower <= x <= upper exactly, in floating point. (The noise samples go through the same clipping.)
2. x is a point that was evaluated and f its value (the mean, with repeats). Among all points used by the method it is best in
   this order: violation <= ctol before others; then lower f; among points with violation > ctol the lower violation, then f.
   Without constraints: f <= f_start, and no evaluated point is better. The seven noise samples do not take part.
3. evals <= max_evals, iters <= max_iters.

**Status**
- `Converged`: the stopping test of the method holds (below). It is a statement about step sizes and values, **not a proof of a
  minimum**. What it does imply is listed for each method.
- `NoiseLevel`: the values of the current sample set differ by at most factor * level / sqrt(repeats).
- `EvalLimit`, `IterLimit`, `Target`, `Cancelled`, `Stopped` (the function that watches the run said so).
- `Stalled`: the method cannot go on, or its own tolerance test is not confirmed: a simplex that is collapsed or not confirmed at the end without restarts left (see `nelder_mead`), an
  interpolation set that cannot be repaired, not one finite value at another point in the last sample set (the confirmation of `nelder_mead`, which must be on; the last poll; the interpolation set), a direction that was not tested in the last round of `powell` (see there), a list of cone generators that was incomplete or a generator blocked by rounding, a projection that failed, a step of a model with a number that is not finite, values without digits
  (squares of residuals with f < 1e-292, or a run in which the fall of f, or the largest |f - f_start| seen, lies between 0 and 1e-292), or a step below the rounding unit of x. x is still the best point, and it can be the minimum: `Stalled` only means that this is not confirmed.

## nelder_mead
Algorithm NM of Lagarias, Reeds, Wright and Wright (1998), section 2, with reflection 1, expansion 2, contraction 1/2, shrinkage
1/2, expansion accepted if f_e < f_r, outside contraction if f_c <= f_r, inside if f_c < f_{n+1}. `adaptive`: 1, 1 + 2/n,
3/4 - 1/(2n), 1 - 1/n (Gao and Han, as documented and coded in SciPy). For n = 1 the last
  would be 0, which ends the search, so n = 1 uses the values of n = 2: 1, 2, 1/2, 1/2 (a difference from SciPy).
- **Ties**: a new vertex goes behind older vertices of equal value; after a shrink the sort is stable.
- **Initial simplex**: x0 and x0 with one coordinate times 1.05, or set to 0.00025 if it is 0 (in scaled variables), mirrored at
  the upper bound, then clipped. If the bounds leave no change in a coordinate, the farther bound is used, or 0.95 x0 (0.00025 if |x0| <= 1) if that
  bound is infinite, so the simplex is never flat (SciPy keeps a flat one). Or `simplex`: n + 1 given points; the first replaces x0; not together with fixed variables.
- **Bounds**: new points are clipped coordinate by coordinate.
- **Tolerance test**: all vertices within `xatol` of the best (largest coordinate) and all values within `fatol`.
- **Collapse**: with E the edges at the best vertex in units of the initial edges and d the longest of them, the simplex counts as
  collapsed if |det E| < (theta d)^n. The test does not change under invertible linear maps of x applied to the initial simplex too.
  It runs every n + 1 iterations and when the tolerance test holds. theta = 0 turns it off.
- **Confirmation** (`confirm`, on by default): when the tolerance test holds, the 2n points x +- h e_i, h = max(32 xatol, 1e-15 |x_i|,
  1e-300), are evaluated. If one is lower by more than fatol, the run goes on from there.
- SciPy counts iterations from 1, we from 0. With `theta` = 0, `confirm` off, `restarts` = 0 the points are SciPy's, ties apart.
- **Restart**: a new simplex at the best vertex along the initial edges, with alternating sign. After a collapse its size is the
  present one and the edges keep their proportions; after a failed confirmation every edge gets length 8h. At most `restarts`. With none left the run
  goes on; at the tolerance test it is then `Stalled` if the confirmation fails, or if `confirm` is off and the simplex is collapsed.

`Converged` with `confirm` implies: f(x* +- h e_i) >= f(x*) - fatol for the 2n clipped points, where x* is the best vertex. (`outcome.x` is the best point evaluated: it can be one of these 2n points, lower
than x* by at most fatol, and nothing is claimed about its own neighbours.) So for points that no bound cuts, on a differentiable f with
bounded curvature M, the i-th slope is at most fatol/h + M h/2. With `confirm` off only the tolerance test (and, if theta > 0, no
collapse) is behind it, as in SciPy; that can be a point on a slope.

**In a box** the simplex can end as `Stalled` far from the minimum, even for f = |x - c|^2 / 2 in [-1, 2]^n: an independent check found 2 to 4 percent of 1000 runs, n = 2 to 5, and 8 to 13 percent with starts on the lower bound. Use `minimize_quadratic` for problems with bounds.

*Not proved*: convergence. Lagarias et al. prove it for strictly convex f in dimension 1 and weaker facts in dimension 2; McKinnon (1998) gives
strictly convex functions in the plane where the simplex converges to a point that is not stationary. On his example (3.1) with (tau, theta,
phi) = (2, 6, 60) the plain method, and also the defaults with `confirm` off, end as `Converged` at (0, 0) with f = 0; with the defaults the run ends at the minimum -1/4.

## pattern_search
Generating set search, Kolda, Lewis and Torczon (2003), Algorithms 3.2 and 8.2. At centre x with step D, poll x + D d for d in G. A point is
accepted if f < f(x) - forcing * |step|^2.
- **Directions G**. `Coordinate`: +e1, -e1, ..., +en, -en. `Halton` (default): the columns of I - 2 v v^T and their negatives, each column followed by its
  negative, entries rounded to multiples of 2^-(4 + ceil(log2 n) + L), at most 2^-40. v = (2 h_1 - 1, ..., 2 h_n - 1) normalised, h_i the radical inverse of the poll number
  in the i-th prime base; numbers with |v| <= 1e-3 before the normalisation are passed over (so the first one if n = 1). L = max(0, halvings - doublings). Everything is fixed: no random numbers.
  *G spans R^n positively*: the unrounded matrix is orthogonal; rounding changes each entry by at most 2^-(5 + log2 n) = 1/(32 n), so the error matrix has
  Frobenius norm at most 1/32 < 1 and the rounded columns are still a basis; a basis with its negatives spans positively.
- **Near constraints**: for bounds and rows of `linear` (A x <= b) within distance D of x, G also gets generators of the cone {d : a.d <= 0 for the near rows} and, for
  independent rows, their opposites. Independent rows V: generators are -V (V^T V)^-1 and +- an orthonormal basis of the complement. Dependent rows: every edge
  of the cone is orthogonal to rank - 1 independent rows, and all choices are tried, up to 2000; above that, or if rounding hides whether a row is independent of others or whether a candidate is an edge, the list is incomplete.
  (A unit row counts as dependent if its remainder is at most 64 n eps, as independent if it is above 64 n eps / (least pivot so far); between the two that cannot be told.) An edge between two rows at an angle e to each other or to
  opposite rows is known to about 1e-15 / e only: at e = 1e-12 a direction that goes down by 1e-4 of the step times the slope can be missed.
  A generator is left out only if another *generator* lies within 1e-13 of it (the same edge found from two choices of rows). Near rows at an angle below 1.4e-7 to each other count as one in
  the list; a generator that breaks the row left out is then blocked, and `conforming` is false. An opposite is left out if any listed direction is within 1.4e-6 of it.
  With `Coordinate` and a complete list the cone generators replace the coordinate directions. **If two near rows are almost parallel**, the cone is almost a half-plane and its edges give almost
  no descent: from (0, 0), f = (x + 1)^2 + y^2 with rows (1, 1e-5) and (1, -1e-5) ends at f = 1 (minimum 0) as `Converged` for `step_tol` 1e-4, and at the evaluation limit for 1e-6. `Halton`, the default, finds the minimum in both cases.
- **Constraints cut the step**: the longest feasible part of D d is taken. A step cut at a bound lands exactly on it. Every evaluated point satisfies a.x <= b up to
  8 (n + 1) eps (|a|.|x| + |b|) (rows normalised). Linear constraints are thus kept to rounding only, bounds exactly. This holds for the noise samples too (see "Noise").
  It needs coefficients, products a_i x_i and b that stay in the normal range of a double after scaling and division by the row's norm. With scales far apart a coefficient can become 0, and the row then has no effect in that variable
  (for instance the row (1e68, 1e8) with scales (1e147, 1e-124)). A row whose slack is within this tolerance has slack 0.
- **Generators are never cut**: a unit generator breaks no near row, and the other rows are farther away than D, so in exact arithmetic it is feasible at the full step. In floating point a.d is 1e-17 instead of 0. So |a.d| <=
  1e-12 |d| counts as 0, and a point that breaks rows or bounds afterwards gets the shortest correction that meets them (at most 1/1000 of the step); components of a unit generator below 1e-15 are set to 0. If a generator is still
  blocked, `conforming` is false.
- **Order**: with `success_first` the directions are sorted by the angle to the last successful one (stable). `opportunistic`: take the first success, else the best of the poll.
- **Step**: doubled after a success that was not cut (not above `max_step`), halved after a failed poll.
- **Barrier**: f = +infinity where it is not finite.
- `Converged`: a poll failed and D/2 < `step_tol`, or (if `f_tol` > 0) all its values are within f_tol of f(x).

`PatternOutcome` returns the last failed poll: `center`, `center_f`, `poll` (its points), `poll_step`, and `conforming`: the list of generators was complete and each generator was tried at the full step (true if no poll failed).
`Converged` implies `conforming`, that no point of `poll` is lower than center_f - forcing |step|^2, and that the directions contain a positive spanning set (no constraint near) or all generators of the cone of the near constraints, up to the
rounding described above. Other directions blocked by a constraint have no point, so `poll` can be empty if the near constraints leave no direction at all. `outcome.x` can be lower than `center` if forcing > 0.

*Published convergence, not about this code*: for continuously differentiable f with Lipschitz gradient and bounded iterates, the smallest limit of the
stationarity measure is 0, if steps satisfy a sufficient decrease condition or stay on a rational lattice (Kolda, Lewis, Torczon: Theorem 3.11 without constraints, Theorems 8.3, 8.10 and 8.11 with linear ones, under their hypotheses).
With forcing = 0 and Halton directions, or with cut steps, we claim nothing. For functions that are not smooth, poll failures say only what they say: compass search can stop
at a kink of max(|x|, |y|)-type functions. The Halton directions make that rarer, not impossible.

## powell
Powell's 1964 method as in SciPy: each round searches along n directions, then possibly along the total move, which replaces the direction of the largest
decrease if f2 < f0 and 2 (f0 + f2 - 2 f1) (f0 - f1 - D)^2 < D (f0 - f2)^2, where f0 and f1 are the values before and after the round, D its largest decrease along one direction, and f2 the value at x1 + min(1, t_max) (x1 - x0), t_max the
largest step inside the box. Line search: bracketing by parabolas and golden sections, then Brent's method with relative
tolerance 100 xtol; with bounds, Brent's bounded method, on atan(t) if one end is infinite. `directions`: n independent rows (free, scaled variables).
**Difference from SciPy**: if a line search ends at a value that is not lower, x stays. SciPy moves there anyway, so its f can rise between rounds; here it never does. Two more differences, for lines with a bound:
(1) If a line search sees no finite value at another point (f is finite only on a small part of the box, or overflows), it is done again on a shorter interval: each end, seen from x, is
halved until f is finite there. The number of halvings is doubled until this holds and then bisected, so if the finite values lie around x without a gap, the end is the first of the halved ones that is finite. On one example SciPy returns f = nan without success, or f = infinity with success if f gives infinity instead of NaN.
(2) `Converged` needs that every direction was tested, see below. Apart from these, from
the stopping test where |f_old| + |f_new| overflows (SciPy's is then always true), and from the middle of an interval whose ends have a sum that overflows, the method is SciPy's; rounding can still change points and counts (an independent check: the same number of values and points within 1e-6 in 343 of 600 runs). The returned x and f are those of the best point evaluated; SciPy returns the end of the last round, which with bounds can be higher.
**With bounds** the method often says `Converged` at a point that is not a minimum, as SciPy's does: an independent check found 156, 367 and 440 of about 1000 such runs more than 1e-3 above it, on convex quadratics of condition 10, 100 and 1000 (see also RESULTS.md). Once a variable is on its bound the coordinate searches cannot follow a coupled valley. Use `minimize_quadratic` for problems with bounds.
**With one infinite bound** the search in atan(t) is too coarse far from the start: (x - 1)^2 + (y - 1)^2 with lower bounds 0 is solved from (1e4, 1e4), but from (1e5, 1e5) it ends as `Converged` at f = 198, and from (1e10, 1e10) it hardly moves. SciPy gives nearly the same. With the finite upper bounds (2e5, 2e5) and (2e10, 2e10) the same runs find the minimum; `scale` does not help.
**The limit of iterations** is tested where SciPy tests it: after the round, before the point beyond its end is tried.
**Very wide boxes**: a line search takes at most 500 values (SciPy's limit). From a width of about 1e100 on that can be too few; the run then ends as `Stalled` (or at a limit), and x can be far from the minimum.
`Converged`: a round lowered f by at most ftol (|f_old| + |f_new|)/2 + 5e-21 (formed so that the sum cannot overflow), and along **each** of the n directions of this round f was finite at a point other than the
start of the line and a line search with a bound met its tolerance. Otherwise the run is `Stalled`: a direction was not tested, because no other finite value was found on it, or the box leaves no room, or the steps are below the rounding unit of x. The absolute part means: a function whose values are all below about 1e-20 stops at once.
**Without bounds** it can use up its evaluations on a quadratic in the plane, SciPy's method on the same ones: of 200 random ones (an independent check) 33 for condition 100 and 49 for condition 1000 (ours, other random numbers: 37 and 46; none for 1 and 10), up to 0.13 and 0.93 above the minimum.
**A large constant in f** stops it early, because `ftol` is relative: 1e8 + (x - 1)^2 + 3 (x + y)^2 from (-2, 2) ends as `Converged` at (-1.25, 1.25), 5.06 above the minimum at (1, -1), as in SciPy. Subtract the constant, or lower `ftol`.
*Not proved*: anything about the limit; the directions can become dependent. If f has no minimum, the run can end with any status at a huge x, `Converged` included (exp(-x), for instance).

## minimize_quadratic
From Powell's report NA2009/06; equation numbers are his. m = `points` in [n + 2, (n + 1)(n + 2)/2], default 2n + 1 (3 for n = 1).
  The memory grows with m (m - n - 1): 32 MB for a complete set with n = 62.
- **Model**: Q interpolates f at m points; at each replacement the new Q is the one with the least Frobenius norm of the change of the second derivative matrix. H, the inverse
  of the matrix of that problem, is kept as (Xi, Upsilon) and Omega = Z Z^T, updated by (4.9)-(4.14); the denominator must exceed tau^2/2.
- **Trust-region step**: truncated conjugate gradients with an active set of bounds, then moves on the boundary of the ball (section 3): approximate.
- **Radii**: (6.4) for Delta, (6.6) for rho. The last case of (6.6) is printed as 0.1 rho_end; that would be below rho_end. We read 0.1 rho_k, as the text before (6.2) says.
- **Geometry**: the farthest point is replaced by the better of a step on a line through x_k (3.11) and a constrained Cauchy step (3.12)-(3.15).
- **Repair**: section 5, if a denominator is too small. If a repair changes no point and the trouble is back at once: `Stalled`.
- Q^alt replaces Q after three successes of the test in section 6. The origin is shifted by (6.14)-(6.16).
- **Differences from the report**: `rho_begin` is lowered to half of the narrowest bound gap; x0 is not moved, instead the first points are placed as in the repair section
  (steps that fit into the box from any x0); an infinite value is replaced by best + 8 * (spread of the known values), or by best + max(1, |best|) if that spread is 0.

`Converged` means: rho has reached `rho_end` and the last short or failed step could not improve the model. **It implies nothing about f** beyond that. For a quadratic f with a complete set
(m = (n+1)(n+2)/2) the model equals f up to rounding, so the steps are trust-region steps on f itself.
With the complete set a run can end as `Stalled` **at** the minimum, because only rounding is left in the values: on f = |x - c|^2, n = 8, 47 of 200 runs did (an independent check: 55 of 200), all with f - f* below 1e-27; for n = 2, 3 and 5 none.

## minimize_constrained
Linear interpolation of f, c, h on n + 1 points, in the manner of COBYLA. Powell's 1994 chapter could not be obtained; the method follows its published description by Ragonneau (thesis, section 3.2.2)
and, for the penalty parameter, his Algorithms 4.3 and 5.5.
- Constraints: c_i(x) >= 0 (first `n_ineq` outputs), h_j(x) = 0. violation = max(0, -c_i, |h_j|). They may be violated at evaluated points; **bounds never are**.
- **Step**: d inside the box and the ball (|d| <= radius up to 1e-9 of it) with (a) the least violation t* of the linear models, then (b) the least model of f among the points of violation t*. Found by projections: the shortest
  point of violation <= t has a length that falls with t, so t* is a root; the nearest point to -s g among them minimises g.d for its own length, whose length grows with s. The
  projection onto a polyhedron is a dual active-set iteration; its result is accepted only when all rows hold to 1e-13 (|d| + |b|) (+ 1e-28 |p| for the rounding of the projected point p), and then, up to rounding, d = p - sum u_i a_i with u >= 0 on active rows, which are the KKT
  conditions of the (strictly convex) projection problem. Roots are taken to relative 1e-9.
  If a projection fails, the step of stage (a) is used alone, and a run whose last step was such a one ends as `Stalled`.
- **Merit** f + mu * violation, compared by differences (f_a - f_b) + mu (v_a - v_b); mu is raised to 2 r when below 3/2 r, r the ratio at which the step does not raise the model merit; lowered with rho by Algorithm 5.5.
  Three rules of ours, because r comes from the models. (1) If mu = 0, the model of f does not change along the step and the violation falls, the step is judged by the violation (predicted against
  actual decrease; a step that raises f fails). (2) If at the end of the work for one rho a step of length rho/2 to rho is refused, although the violation fell by at least a tenth of the prediction v and the models leave more than v/1000 of it, then
  mu becomes 2 (rise of f) / (fall of the violation), and the step is taken.
  (3) If a step lowers the merit although the violation rose, by more than 0.2 |g| |d| with g the gradient of the model of the constraint that is broken most after the step, mu becomes 2 (fall of f) / (rise of the violation). The step then
  counts as failed, and the radius shrinks. The models never predict a rise, so they are wrong at this length: a curved constraint. This does **not** catch every runaway: near a ball the violation rises by |d|^2 beyond the model
  while |g| is about 2 |x|, so the rule needs |d| above about 0.4 |x|. If the first radius is small against the feasible set, the steps out of it are shorter, f alone accepts them and the radius doubles: see "A small first radius" below. The constant 0.2 is ours, found by
  trial: in an early version of this rule 0.05 to 0.3 solved all of 560 problems with curved constraints, 0.5 solved 553, and with 0 most runs for n >= 6 on balls used up the evaluations. If the new mu would leave the range of a double, it is not changed.
- **Geometry**: points farther than 2.1 Delta or with height below Delta / (4 sqrt(n)) are replaced by the point that maximises their Lagrange function in ball and box. These two constants are ours.
- `ctol`: violations up to ctol count as none in the choice of the result and for `target`; the iteration does not use it.
  **It is in the units of the constraints.** If it is too small for them, points near the minimum count as broken and the result is an older point, perhaps far above the minimum. Example: 1e6 (1 - |x|^2) >= 0 with ctol 1e-6 asks for |x| to about 1e-12.
  If the run ends at a point with violation > ctol, and the result differs from it in a coordinate by more than 100 rho (scaled variables), the status is `Stalled`. A ctol too large lets broken points count, with f below the minimum.

`Converged`: rho reached `rho_end`, the last projection did not fail, the result is not far from the end as just said, and the last step was not one that the models say lowers the violation but that was refused because mu would have to be larger than a double holds (then `Stalled`).
**It proves neither a minimum of f nor a feasible point: look at `violation`.** With violation > ctol the constraints may have no common point, or the run ended at a local minimum of the violation (constraints that are not linear). Tested,
not proved: with random linear constraints and an f that is constant, constant up to rounding, flat near the start or least at the start, every `Converged` run (598 of 600) had the least violation possible, found by linear programming
(check/check_properties.py, section 14).
Without active constraints the linear models can stop early on badly conditioned f: of 200 convex quadratics each with n = 2 to 5 and defaults,
`Converged` came more than 1e-3 above the minimum in none of 200 runs that ended so for condition 1e2, none of 69 for 1e3, none of 1 for 1e4, 5 of 7 for 1e5 and 35 of 36 for 1e6 (examples/rates.rs); the other runs used up the evaluations.
If f is not smooth, the linear models can stop on a slope at any condition: for f = sum |x_i - c_i|, n = 2 to 4, 55 of 200 runs said `Converged` more than 1e-3 above the minimum. The other methods can do so too: on fits sum |a_i.x - b_i|, n = 1 to 4,
an independent check found `Converged` more than 1e-2 above the minimum, of 300 runs each, for `pattern_search` 44, `nelder_mead` 57, `minimize_quadratic` 93, `powell` 145, `minimize_constrained` 165.
**A small first radius.** With linear f and one ball |x| <= R the search can run away to |x| = 1e154 if `rho_begin` is small against R, and use up its evaluations there. The status is then `EvalLimit` or `Stalled`; no such run in two independent checks or in our own said `Converged`.
Runs solved (f within 1e-4) of 200 per cell, defaults, c normal, start at R/2 (an independent check's table; our own runs with other random numbers gave rates within 7 percentage points of it):

| R / rho_begin | n = 2, 3, 4 | n = 5 | n = 6 | n = 10 |
|---|---|---|---|---|
| 10 | 200 | 200 | 199 | 198 |
| 20 | 200 | 179 | 173 | 180 |
| 30 | 200 | 138 | 129 | 124 |
| 50 | 200 | 118 | 103 | 92 |
| 100 | 200 | 84 | 70 | 55 |
| 1000 | 200 | 9 | 4 | 0 |

(We had 199 of 200 in one cell of the second column: n = 4, ratio 1000.) A second independent check, with integer c, n = 2 to 10 and starts up to 0.95 R, had 1 of 400 runs unsolved at ratio 10, 103 of 400 and 82 of 300 at 30, 139 of 300 at 100. Also where the minimum is found (n = 3 and 4), many runs go beyond 1000 R on the way.
**Advice: take `rho_begin` about a tenth of the size of the feasible set, or more, or set `scale` to that size.** The unsolved examples of both reviews are then solved in 141 to 214 values (tests/guarantees.rs). SciPy's COBYLA fails on such problems too.
*Tested, not proved*: linear f with a ball, a sphere, an ellipsoid or two balls as constraints, n = 2 to 15, size of the set at most 10 first radii: RESULTS.md, check/run_balls.py.
If a constraint has no interior and its gradient vanishes at the solution, `Converged` can come above the minimum: x + y^2 with -x^2 >= 0 ended at f = 0.0015 and 0.0048 from (1, 1) and (2, 1) (minimum 0). Constraints that only just rule out a direction do not do so within `ctol`: x + y with
x y >= 1 and x >= 0 as a constraint goes to y = -9e157 at x = -1e-15, a point that counts as feasible, and ends as `Stalled`. Give such a condition as a bound, which is kept exactly.

## least_squares
f = sum r_i(x)^2 (no factor 1/2). Linear models of the m residuals on n + 1 points give g = 2 J^T r, H = 2 J^T J; the step is the trust-region step above, with bounds; same geometry rules as
`minimize_constrained`. This is the Gauss-Newton idea of Cartis, Fiala, Marteau and Roberts (2018), section 2; radius and geometry rules are ours, their convergence theory is not claimed. If the residuals are linear, the model is exact up to rounding; its first step after the simplex goes
towards the solution, if that lies in the trust region and at least rho/2 away (shorter steps wait until rho is smaller). The conjugate gradients stop early, so this step is approximate: in 280 cases of an independent check up to 7 percent of f was left. `values` = residuals at x. `Converged` as above.

## Noise
- `repeats` r: every value is the mean of r calls (each counts, also the last ones if `max_evals` ends a mean halfway; those give no value). The sum is formed first: values above about 1e308 / r give +infinity.
- `level`: standard deviation of one value: `Given`, or `Estimate(h)`: 7 single calls from the start at spacing h (scaled) along (+-1, ..., +-1)/sqrt(n), towards the farther bounds, shortened to fit into the box; if the estimate fails, the level is 0 and the test is off. `noise_level` returns it.
  With linear constraints (`pattern_search`): if that line breaks a row, the samples go along the sum of the generators of the cone of the rows and bounds within 6h, or along one generator (up to the rounding correction of the poll points); if no such
  direction exists or the list of generators is incomplete, h is halved, at most 19 times. If nothing fits, or f is not finite at a sample, the estimate has failed.
- **Stop** when the values of the current set (simplex; values of a failed poll; ends of the line searches of one round; interpolation set) differ by at most factor * level / sqrt(r). Powell's method
  tests `ftol` before the noise; the other methods test the noise first.
- For `least_squares` the level is that of the sum of squares. `minimize_constrained` looks at f only, so where f is flat it can stop as `NoiseLevel` while a constraint is broken.

`estimate_noise` (More and Wild, "Estimating computational noise", section 3): sigma_k^2 = (k!)^2/(2k)! * mean of the squared k-th differences; the least k is taken with sigma_k, sigma_{k+1}, sigma_{k+2} within a
factor 4 and k-th differences of both signs; k is at most 28 (differences up to order 30). `None` if there is none, also if the differences leave the range of a double (1e308, -1e308, 1e308, ...). A later sigma that overflowed to
"not a number" is passed over in the comparison. If the estimate is 0: `None`. An estimate, not a bound.

## Invariance
Adding a constant to f, or multiplying it by 2^k, changes no evaluated point as long as the values are computed without new rounding and
- no absolute tolerance in f decides: fatol, f_tol, forcing, target, a noise level, the 1e-20 and the 1e-21 of Powell's method, the max(1, |best|) for infinite values in `minimize_quadratic`; for the constant also not the relative ftol, and no
  infinite value is replaced in `minimize_quadratic`;
- all values, and what the methods form from them, stay in the normal range of a double.

The reason: apart from these places the methods only compare values of f or subtract two of them, and both give the same result for f + C if f + C is exact. For `minimize_constrained` this holds since round 3, when the merit function
came to be compared by differences. For `least_squares` the statement is about the factor 2^k on the residuals, not about a constant.

**Ends of the range.** The trust-region steps are computed in units (powers of two) in which the radius and the gradient are near 1; `minimize_quadratic` works in units of its first radius if that rounds no bound and no start. So radii far from 1 do no
harm: with f of size 1, radii from 2^-1000 to 2^1000 end as `Converged` at the minimum of a quadratic. Factors 2^k on f were tested for k from -900 to 900 (`least_squares`, where f has the
square of the factor: -300 to 400). In a grid of 11726 runs on one convex quadratic with values from 1e-320 to 1e305 and lengths from 1e-150 to 1e150 (examples/range_grid.rs) no `Converged` was wrong, except for `powell`, which stops at once on
values below 1e-20 (see there). That is a test, not a proof. The grid gives `nelder_mead` and `powell` the length as `scale`. **`powell` needs that**: its line searches have an absolute constant 1e-11 (SciPy's), so without `scale`
`Converged` can come far from the minimum for lengths of 1e-11 and below, for 1e-12 without having moved, as in SciPy.

In `minimize_constrained` a factor 2^k on the constraints changes no point either, if f has the same factor, but `ctol` is absolute. Scaling x by powers of two through `scale` changes no point either.

## Cost
Besides f, per iteration: Nelder-Mead O(n^2) and O(n^3) every n + 1 iterations; pattern search O(n^2 * rows) per poll (n = 500 with 10000 rows: 1e10 operations and more, seconds to minutes per poll) plus O(n^3) for the cone, or up to 2000 candidate edges at O(n * rank^2 + n * rows) each for dependent rows; Powell O(n) per value; quadratic models O(m (m + n)) per
update (the matrix Z has m (m - n - 1) numbers; for m near 2n this is O(n^2)), O((m + n) n) per product with the model's second derivative matrix, O(m^2 n) for shifts; a repair makes up to O(m^2) trials of O(m (m + n)) each, slow for large m, and a run with the complete set often makes one (n = 62, m = 2016: an independent check measured about 3 minutes for a simple quadratic, nearly all of it in that repair; `cancel` is
asked between trials); linear models O(n^3 + n^2 * outputs) plus projections. Memory O(n^2), O(m n + n^2), O(n * outputs).

## Not done, known limits
- Linear constraints only in `pattern_search`; `minimize_quadratic` takes bounds only.
- `minimize_constrained` with linear f and a curved constraint runs away if `rho_begin` is small against the feasible set (ratio 20 and more, n of 5 and more): it ends as `EvalLimit` or `Stalled` far from the minimum, after values of f at |x| up to 1e154. Take `rho_begin` about a tenth of the size of the set, or set `scale`; rates in the section on the method.
- A slow tail: `minimize_constrained` has linear models and needs thousands of values on curved valleys (Rosenbrock), like COBYLA.
- Tolerances below about sqrt(eps) in x cannot be met by comparing values of a smooth f; runs then end by limits, `Stalled`, or by rounding noise.
  `nelder_mead` with `fatol` below the rounding of f (1e-15 with f near 10, say) can evaluate the points of a simplex of that size again and again until the limit; SciPy does the same.
- `powell` stops by a relative test on f: on long valleys that can be far from the minimum (Rosenbrock with n = 500 from (-1.2, 1, -1.2, 1, ...): `Converged` at f = 481.5).
- Two runs on machines with different sin, cos, atan2 can differ in the last digits (trust-region step, Powell with one infinite bound).
