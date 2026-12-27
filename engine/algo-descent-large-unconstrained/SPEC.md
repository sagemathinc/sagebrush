# nu.opt-large-unconstrained: smooth minimisation with derivatives

Minimise f: R^n -> R, twice differentiable, with gradient g, optionally with a Hessian (dense, sparse, or only as
a product H v), optionally in a box l <= x <= u. The result is a point, a status that says why the run stopped,
and evidence that a caller can check without trusting the run.

## What already exists in our code

No Rust. In Python, `lib/scipy/optimize.py` has ports of SciPy's BFGS, CG, Newton-CG, trust-ncg, trust-exact
(tridiagonal Hessians only) and L-BFGS-B that keep SciPy's order of evaluations, and `lib/_matlab_optim.py` has
`fminunc` by BFGS. Not there: a dense or sparse trust-region Newton method, the hard case for a dense matrix,
Lanczos subproblems, cubic regularisation, projected Newton, the gradient check, the second-order check. This pack
is a compiled kernel with its own iteration paths. It doesn't reproduce SciPy's iterates and is no drop-in for them.

## Interface (crate `nu_opt_large_unconstrained`)

`minimize(problem, x0, bounds, options, hooks) -> Result<Report, Error>`

`Problem` is a trait: `dim`, `value(x)`, `gradient(x, g)`; optional `value_gradient`, `hessian(x)` (dense row-major
or compressed sparse rows, the full symmetric matrix) and `hess_vec(x, v, out)`.

| `Method` | what it is | second derivatives | bounds |
|---|---|---|---|
| `TrustExact` | trust region, subproblem by Cholesky | `hessian` required, held dense | no |
| `TrustSteihaug` | trust region, truncated CG | H v | no |
| `TrustLanczos` | trust region, generalised Lanczos | H v | no |
| `TrustDogleg` | trust region, dogleg; a Steihaug step where H isn't positive definite | `hessian` required, held dense | no |
| `Cubic` | adaptive cubic regularisation; Cholesky if `hessian` exists and 6 n^2 <= `max_doubles`, else Lanczos | either | no |
| `Bfgs` | line search, inverse BFGS matrix | none | no |
| `Lbfgs` | line search, two loops, `memory` pairs (default 10) | none | no |
| `NewtonCg` | line search, truncated Newton, negative curvature | H v | no |
| `CgHagerZhang`, `CgPolakRibiere` | line search, nonlinear CG with restarts | none | no |
| `LbfgsB` | L-BFGS-B | none | yes |
| `ProjectedNewton` | two-metric projection, truncated Newton on the free variables | H v | yes |

"H v" means: `hess_vec` if the problem has it, else the matrix of `hessian`, else a forward difference of two
gradients (reported in `Report::hv_by_differences`). With bounds the point of the difference stays in the box. Its step is
sqrt(eps) max(1, |x|_inf): with x of size 1e-9 and less these products are bad and a run can end at a limit or with `LineSearchFailed`.

The subproblem solvers are public too: `trs_exact`, `trs_dogleg`, `cubic_exact` (dense B), `trs_steihaug`,
`trs_lanczos`, `cubic_lanczos` (operators). So are `check_gradient`, `smallest_curvature`, `projected_gradient`,
`line_search`.

## Definitions

**Trust-region subproblem.** psi(p) = g'p + p'Bp/2 over |p|_2 <= D, B symmetric, D > 0.
`trs_exact` returns p, mu and a `Certificate`:
- `residual` = |(B + mu I)p + g|_2,
- `complementarity` = mu (D - |p|),
- `psd_shift`: a number m for which a factorisation of B + m I showed no negative pivot (equal to mu for `Boundary` and `HardCase`),
- `gap`, an upper bound for psi(p) - min psi (below). For an `Interior` answer with `psd_shift` 0 it is given as 0: there p solves
  Bp = -g up to `residual`, with B positive definite.

An `Interior` answer with a positive `psd_shift` m belongs to a B that is singular up to rounding, with g in its range up to rounding:
p solves (B + m I)p = -g with m |p| <= 1e-6 |g|, mu is reported as 0, `residual` is that of Bp = -g, and `gap` is the bound for m, up to
m D^2 / 2. For a large ball that is coarse: B = vv', v = (1, 3, 3), g = 1e-7 v, D = 100 has the value -5e-15 to full precision and
the gap 5e-11. The cubic solver has the same case, called `Boundary`.

With a loose `gap_rtol` (the outer loop uses 0.01) `residual` can be large, also for a `Boundary` answer: then `gap` alone certifies p,
not the equation (B + mu I)p = -g. With `gap_rtol` = 0 both do.

The certificate is as good as the arithmetic: B D^2 and g D are held in one unit, so where p is completed to the boundary a part of
the model below about 1e-16 |B| D^2 is lost. If entries lie very far apart the answer can be p = 0, or another point
that isn't the minimiser: then `residual` is about |g|, and `gap` is positive unless the model's values underflow to 0. If g is so small that it was
solved as 0 (below 1e-280 of that unit), |g| (R + |p|) is added to `gap`, R a bound for the minimiser's length.

`kind`: `Interior`, `Boundary`, `HardCase` (p was completed to the boundary with an approximate eigenvector; with a loose
`gap_rtol` that also happens where the ordinary case would do), and for the iterative solvers `NegativeCurvature` and `Limit`.
`Limit`: the steps ended before the solver was done; for the Lanczos solvers with `restart` this includes the search for the lowest
eigenvalue, so p may then be right without being shown to be. `work` counts factorisations, or products with B. In the hard case there are two minimisers; which one is returned isn't specified.

**Cubic subproblem.** g's + s'Bs/2 + (sigma/3)|s|^3, sigma > 0. Same certificate with mu = sigma |s|, `complementarity` 0,
and `psd_shift` the shift that was factorised (equal to mu up to the stopping rule, or up to rounding of |B| for a singular B as above).

**Projected gradient.** (Pg)_i = min(g_i, x_i - l_i) if g_i > 0, max(g_i, x_i - u_i) if g_i < 0, else 0. This equals
x - P(x - g), formula (6.1) of Byrd, Lu, Nocedal and Zhu, without forming x - g, which would lose a gradient that is
small against x. Without bounds Pg = g. `Report::pg_norm` = |Pg|_inf. A component of Pg is a gradient or a distance to a bound, so
it is never longer than the box is wide: with bounds gtol must be small against the widths too.

**Active set.** `active[i]` = -1 if x_i = l_i, +1 if x_i = u_i (exact equality), 0 otherwise; -1 for l_i = u_i.
The multiplier of an active bound is g_i.

**Strong Wolfe conditions** for a step a along d, phi(a) = f(x + a d):
phi(a) <= phi(0) + c1 a phi'(0), |phi'(a)| <= c2 |phi'(0)|. c1 = 1e-4; c2 = 0.9, and 0.1 for the two CG methods.
Every accepted step of a line-search method is logged with one of these labels:
- `Strong`: both conditions hold.
- `Approximate`: |phi'(a)| <= c2 |phi'(0)| and values that can't be told apart (after Hager and Zhang's condition T2): both
  |phi(a) - phi(0)| and the decrease asked for, c1 a |phi'(0)|, are at most noise |phi(0)|. `noise` is an option, default 1e-13.
- `AtBound`: the longest step the box (or `max_step`) allows, with sufficient decrease and phi still falling.
- `Decrease`: sufficient decrease only (40 evaluations or the limit used up, the bracket at rounding size, or f isn't finite just beyond).
  Once a bracket is known the decrease must be more than noise |phi(0)|; a smaller one is no evidence and the search has failed.
- `Projected`: `ProjectedNewton`'s decrease condition (37) of Bertsekas, along the bent path P(x + a d); or f can't decide
  (|f_new - f_old| <= noise |f_old|, and f may rise by that much) and |Pg|_inf has fallen below 0.9 of its old value. If it hasn't and the
  slope promises a decrease above 100 noise |f_old|, a shorter step is tried.
- `Ratio`: a trust-region or cubic step, accepted by its ratio.

`Step::alpha` and the slopes belong to the direction d as the method forms it. Where d is a combination of gradients (steepest descent,
CG) these are the gradients in the unit of the run (below), so only alpha times slope has a meaning without that unit. In `ProjectedNewton`
d is a length in every component.

**Statuses.**
- `GradientSmall`: |Pg|_inf <= gtol at the returned point, with the gradient the caller's code gave there.
  This is the only status that claims a first-order certificate.
- `FunctionConverged`: ftol > 0 and the last decrease was <= ftol max(|f_old|, |f_new|, 1).
- `StepSmall`: xtol > 0 and the last step had |s|_inf <= xtol max(1, |x|_inf).
- `NoProgress`: no acceptable step was found, and either the last trials (up to three in a line search and in `ProjectedNewton`, else one) changed f by at most
  100 max(noise, 2^-52) |f|, or the largest component of g has fallen to 1e-8 of its first value. With bounds the components that push x against a bound it lies on
  don't count, neither now nor at the start: they needn't fall. The last step of the trust-region and cubic methods can be too short to be
  a trial, and at a minimum with active bounds `LbfgsB` and `ProjectedNewton` may have none; then one more point is tried,
  1e-7 max(1, |x|/100) down the gradient (without those components). `NoProgress` says how the run ended, not that x is a minimiser.
- `LineSearchFailed`: no acceptable step was found and `NoProgress` doesn't apply: f changes visibly, or (methods without bounds) no
  finite trial point differed from x, for example with a tiny `max_step`, or a product H v isn't finite, or the subproblem has no answer in
  doubles; or the gradient check fails.
- `WrongGradient`: option `check_gradient` was on and the check failed at x0; nothing was minimised.
- `Unbounded`: f < -1e300, in the caller's unit or in the unit of the run (below), or |x|_inf grew over `x_limit` max(1, |x0|_inf) (default 1e50).
  A finite `max_radius` can keep a trust-region run from getting there within its iterations.
- `IterationLimit`, `EvaluationLimit` (also if the extra point above would be one call too many), `Stopped` (the callback returned
  `false`), `Cancelled`.

For `NoProgress` and `LineSearchFailed` the gradient check is run at the last point (up to `check_components`
components, those with the largest |g_i| first) and returned in `Report::gradient_check`.

**Unit of a run.** f, g and H are divided by 2^k, k = floor(log2 |g(x0)|_inf), kept within +-800 and raised where |f(x0)| 2^-k
would exceed 2^900. So f times a power of two gives the same points to the last digit (while nothing leaves the range of doubles
and a given `sigma` is scaled too). All reported numbers and all tolerances are in the caller's units; if a number lost digits in the
scaling, f and g are asked for once more at the final x (counted in `check_f`, `check_g`), so `Report::f` and `Report::g` are always
what the caller's code gives there. Numbers in the log and in callbacks may underflow to 0 then.

**Gradient check.** For component i, central differences with steps h and h/2 (one-sided second-order ones where the
box leaves no room), h = eps^(1/3) max(1, |x_i|). The tolerance is 1e-6 max(|g_i|, |d|) + 5 |d_h - d_(h/2)| +
20 eps F/h, with F the largest |f| met. A component is wrong if |g_i - d| exceeds it. `worst` is the component with
the largest ratio of the two; `checked` counts the components for which a difference could be formed.
Before a component is called wrong, h is divided by 8 again and again, while the rounding term stays below a tenth of the error found.
Agreement within a tolerance of at most a tenth of that error clears the component. So f may change its shape over a length
much shorter than the first h. The same is done if d_h and d_(h/2) differ by more than 0.1 % (unless the slope is below 1e-4 of its
own change over h, as at a minimum), and for a first h at which f isn't finite. The worst component is the first one in the order of the
first ratios that isn't cleared.
It is a test, not a proof: an error below the tolerance passes; a function that isn't smooth at x, or changes its shape over
a length too short for differences (a steep part under a large constant), can fail it. So can a right gradient close to a minimum where f is a sum of terms that cancel: the
rounding of f is then larger than 20 eps F, which knows only the size of f itself. (A review saw this for 2 to 3 % of least-squares
problems at 1e-8 from the minimum, for none at 1e-3.) A run that ends there says `LineSearchFailed` instead of `NoProgress`.
So can a right gradient at a large x in a very narrow box, where the rounding of x + h counts (a review: 6 of 60000, |x| from 9e4 to 3e6, boxes 1e-6 to 1e-4 wide).

**Second-order check.** At the end, if H v is available (`SecondCheck::Auto`; `Always` also uses differences of
gradients; `Never`), Lanczos with full reorthogonalisation from a fixed pseudo-random start, on the variables that
aren't at a bound, at most `second_steps` (default 60) products. `lambda` is the smallest Ritz value, `residual` its
residual norm, `direction` its vector, of length 1 for every size of H, also for H = 0. `tolerance` = 1e-7 times the largest |H q| met over the unit Lanczos vectors q (1e-6
if H v comes from differences). The public `smallest_curvature` takes this factor as `rel_tol`.
- `Saddle`: lambda < -tolerance.
- `Minimum`: lambda > tolerance.
- `Degenerate`: in between.
- `NotChecked`: not run (`Never`, no products under `Auto`, or status `Cancelled`, `Unbounded`, `WrongGradient`), or
  stopped by a non-finite product or by `cancel` (the status stays as it was then).
- `NoFreeVariables`: every variable is at a bound.

`tolerance` doesn't include the rounding of g in a difference of gradients: with `Always` the verdict can be wrong where that is large
against the curvature (|x| about 1e7, or a curvature near 1e-5 beside a gradient of size 1). On badly scaled matrices the iteration
can also stop at a Ritz value above the smallest one (a review saw 21.8 for 0.979 beside entries up to 1e5).

**Counts.** `f`, `g`, `hv`: calls made by the minimisation. Those of the two checks are in `check_f`, `check_g`,
`check_hv`, which no limit covers. `h` counts all calls of `hessian`, also the one that the second-order check makes at the last point (so `Lbfgs` reports 1
for a problem with a `hessian`, and 0 with `SecondCheck::Never`). A difference for H v counts as one g and one hv. The first use of H v makes one call of `hess_vec` with a
unit vector to find out whether there is one; it is counted if there is. `f` never exceeds `max_evaluations`, but one call at the start is always made.

**Warm start.** `Report::warm` holds the last trust radius, cubic weight, pairs (s, y) and inverse BFGS matrix.
Passed in `Options::warm`, each part is used by the methods that need it. A pair with s'y <= eps sum |s_i y_i| is refused.
An inverse BFGS matrix is only tested for its length and finite entries, not for being positive definite; a direction from it that
doesn't descend is replaced by -g. A part of `Report::warm` that a later run would refuse (a radius that went to 0, numbers that
overflow or vanish in the caller's unit) is left out. A given radius too short to move x (or a sigma so large; 1e-300 and 1e300, say)
isn't refused: the run ends at its start with `LineSearchFailed`.

## Input range and errors

n >= 1; x0 finite; l_i <= u_i, l_i < +inf, u_i > -inf, not NaN. A start outside the box is projected
(`start_projected`). f may return NaN or +inf at a trial point: the step is shortened. At the start NaN and +inf, or a gradient that isn't finite, give
`NonFiniteStart`; -inf ends the run there with `Unbounded`, as at any other point.
`Error`: `Dimension`, `NonFiniteInput`, `BadBounds(i)`, `BadOption(name)`, `NonFiniteStart`, `HessianMissing`,
`BadHessian(why)` (wrong length, a non-finite entry, not symmetric to 1e-8 of its largest entry), `BoundsUnsupported`,
`TooLarge`, `BadWarmStart`, `Cancelled` and `OutOfRange` (subproblem solvers only: the answer isn't a double), `NotConverged`
(subproblem solvers; `minimize` ends with `LineSearchFailed` instead; no case is known for finite data in which the entries lie within 1e280 of each other: none in 320000 random calls). `value` may overflow to -inf or underflow
to 0 where the true number does; the exact and the Lanczos solvers, whose value has an error of about 1e-16 |B| D^2 (above), can also say -inf where that error alone is beyond doubles.
`mu` may underflow to 0; where it is beyond doubles these solvers answer `OutOfRange`, also if p is a double (only a Lanczos solver may say +inf, where |g|_2 overflows). The Lanczos solvers and `smallest_curvature` answer `NonFiniteInput` also if B q for a unit vector q is
finite but its length overflows. `trs_steihaug` answers it
if an entry of B d overflows, where the largest entry of d is between 1 and 2 at the start: B = [1e308], g = [1.9] is refused, g = [1] is not. `trs_steihaug` has no certificate: with entries more than 1e300 apart a curvature can underflow, and the
point can have a positive model value; and a step shorter than about 1e-450 of the radius loses digits or becomes 0. Where the
curvature is negative and |B| D / |g| is above about 1e157 its `value` is -inf though the true number may be a double (B = [-1], g = [1e-6], D = 1e153: -5e305);
point and `kind` are right. `trs_dogleg` works with B divided by a power of two
of its largest entry: where entries lie more than about 1e300 apart it can answer `None` for a positive definite B, or lose digits;
above about 1e307 its `value` can be NaN beside a right point.
The largest arrays of a method are added up with checked arithmetic and refused above `max_doubles` (by default only what no array can hold) before
they are allocated. It is no exact limit: smaller vectors, the second-order check and a few MB for the factorisation come on top
(reviews measured peaks of 1.0 to 2.0 times the limit for n >= 400, and 2.5 times for `LbfgsB` with n = 30). A matrix that `hessian` returns isn't counted where it
is only used for products: in `TrustSteihaug`, `TrustLanczos`, `NewtonCg`, `ProjectedNewton`, in `Cubic` with Lanczos, and in the second-order check of every method.
These keep one copy and make another when the next matrix arrives: up to 2 n^2 numbers (for a sparse one twice its entries) beside the caller's own n^2.
Whoever needs a strict limit gives `hess_vec` instead, or sets the second-order check to `Never` for a method without second derivatives. `smallest_curvature` keeps a vector for each of its steps.
`trs_exact`, `cubic_exact` and `trs_dogleg` need a few copies of the caller's matrix and have no limit of their own. No input makes the crate panic; a panic inside the caller's own functions passes through.
Sparse Hessians hold both triangles; repeated columns are added; symmetry is tested with one pseudo-random vector.
The unit of f doesn't matter (above). x should be of size about 1 or more: the first trials are at least 1 long.
Variables whose units differ much also cost: with columns scaled by factors from 1e-2 to 1e2 and more a review saw the CG methods and those with
differences for H v use up their limits often, and `Cubic` with differences end with `LineSearchFailed`.

## Options and their defaults

gtol 1e-5; ftol, xtol 0 (off); max_iterations 15000; max_evaluations 50000; noise 1e-13; c1 1e-4; c2 0.9 or 0.1 (CG);
max_step infinite (line searches only; for the others `max_radius`); memory 10 (at least 1); initial_radius max(1, |x0|/10); max_radius 1e100; x_limit 1e50; check_gradient off;
check_components 1000; second_check Auto; second_steps 60; inner_steps 2n, at most 1000 (Lanczos 300; a given number has no upper bound, and CG with a product H v that
isn't symmetric can use up all of them: `cancel` is asked at each); keep_log off;
max_doubles without a limit; warm none.

## Algorithms and sources

Sections and formulas are listed in PROVENANCE.md. What we chose ourselves:

1. **`trs_exact`, `cubic_exact`.** The data are scaled by powers of two. A bracket [L, U] for mu starts from
   |g|/D - hi <= mu <= |g|/D - lo with Gershgorin bounds lo, hi of the spectrum. Each step factorises B + mu I. A failed factorisation
   gives a vector v with v'(B + mu I)v <= 0 and raises L. After a success comes the Newton step for 1/|p| (Hebden, Reinsch,
   Moré and Sorensen) and, when |p| < D, a vector z by inverse iteration that raises L and completes the step to the
   boundary (the hard case). The Moré-Sorensen paper itself was not available to us; the stopping rule here is the
   duality gap below, which we prove. `gap_rtol` = 0 iterates to rounding level; the outer loop uses 0.01.
2. **`trs_lanczos`, `cubic_lanczos`.** The Lanczos vectors are kept and reorthogonalised. The tridiagonal problem is
   solved by the same code as the dense one at every step. (If |g|_2 overflows though g is finite, g, B and sigma are divided by 2^40 first.) Stop when gamma_(k+1) |h_k| <= tol |g|. The iteration also ends when the
   next off-diagonal entry is below 1e-12 of the largest entry of the tridiagonal matrix. Without `restart` that is the answer: the minimiser
   over the Krylov space of g. With `restart` (the default) and unless that space is everything, a second Lanczos iteration, from a
   pseudo-random vector, looks for the lowest eigenpair (lambda, u) of B, until its residual is below 1e-12 |B|, or below both 1e-9 |B| and
   (lambda + mu) / 1000. |B| here is the largest |B q| met. If lambda >= -mu (up to 1e-14 |B|) the answer stays.
   Otherwise the problem is solved once more, with u split off: Lanczos starts from the part of g orthogonal to u, stays orthogonal to
   u, and the matrix of the model is lambda beside the tridiagonal one. `max_steps` counts the products of all three parts, each of which
   needs at most n; it is kept at 300 by default, so for large n the answer can be `Limit` where the lowest eigenvalue is hard to separate.
3. **Trust region.** First radius max(1, |x0|/10). Ratio r = actual / predicted decrease. r < 0.25: D := |p|/4. r > 0.75 on the boundary: D := 2D.
   Step accepted if r > 1e-4. If the predicted decrease is below 10 eps |f|, r isn't used: the step is accepted
   when f doesn't rise by more than 10 eps |f| and |g| falls below 0.9 of its old value; otherwise the run ends. (With "falls" alone a wrong
   gradient let the run creep on by steps of 1e-16.) It also ends when the radius has gone down to 0, as at x = 0 with f = 0 and a
   wrong gradient, where nothing says which step is short. The inner iterations of `TrustSteihaug`
   and `TrustLanczos` stop at |residual| <= min(0.1, sqrt|g|) |g|. Here and in 6 and 8 the |g| under the root and beside eta is in the
   unit of the run.
4. **Cubic.** Starts with sigma = 0.1 |g(x0)| / R^2, R = max(1, |x0|/10). Accepted if r > 0.1; r > 0.9: sigma := min(sigma/2, |g| / R^2); rejected:
   sigma := 2 sigma, or 16 sigma where f isn't finite.
5. **Line search.** Moré and Thuente's algorithm with their four trial cases. While no bracket is known the trial moves
   between 1.1 and 4 times the last advance, to the farther of the cubic and the secant step, or as far as possible if the cubic
   falls for ever; the paper's text takes the nearer one, but the counts in its Tables 5.1 to 5.6 agree better with this (PROVENANCE.md). Where values differ by less
   than `noise`, the interpolation uses the slopes only, provided the change they promise (trapezoidal rule) is at most 100 max(noise, 2^-52) |f|;
   equal values with steeper slopes are taken as they are, since phi has fallen and risen between them. A non-finite value closes the bracket; the step is then cut to a
   quarter, after four of them faster and faster (4^-2, 4^-3, ...). Along -g without a model the first trial has the length R = max(1, |x|/100),
   later that of the last step if shorter. For CG the first trial repeats the first-order change of the last step.
6. **`NewtonCg`, `ProjectedNewton`.** CG stops at |residual| <= min(0.5, sqrt|g|) |g|. At a direction of curvature <= 0 the
   step |r|^2/|d'Hd| is taken along it, at most 1000 max(|p|, |x|, 1) long. `ProjectedNewton` treats variables within
   min(1e-3, L, a quarter of the box) of a bound as fixed if the gradient pushes outwards, L = |x - P(x - t g)|_2 with t = 0.1 s'y/y'y of the last
   step with s'y > 0 (at first 0.1 R/|g|, without the g_i that push against a bound x_i lies on); so the unit of f doesn't matter here
   either. Such a variable moves towards its bound by 10 t |g_i|, or to the bound if that is nearer; a step length of its own (a
   diagonal of the matrix D in Bertsekas's paper), so that a large multiplier elsewhere doesn't shorten it. Without a Newton direction the other
   variables move along -g with the first trial length of 5. The step is doubled while f falls if the curvature was <= 0.
7. **`LbfgsB`.** The 1995 algorithm with the direct primal subspace step. The subspace minimiser is projected into the box if
   that point lies downhill, else truncated (Morales and Nocedal 2011). If the
   Cauchy point touches no bound, the subspace is everything and its minimiser is x - H g, which the two loops give with fewer lost digits.
   Without pairs theta = |g|/R. `Bfgs` and `Lbfgs` forget their matrix after a step longer than d that gave no pair.
8. **CG.** Restart by -g after max(n, 20) steps, after a failed search, or if d doesn't descend. Hager and Zhang's beta is truncated
   with eta = 0.01; Polak-Ribiere's at 0.

## What is proved

**Gap.** Let mu >= 0, B + mu I = R'R, (B + mu I)p = -g, LB = -|Rp|^2/2 - mu D^2/2. For every w,
psi(w) + mu |w|^2/2 = |R(w - p)|^2/2 - |Rp|^2/2 (expand the square). So |w| <= D gives psi(w) >= LB. For any z, w = p + t z
with |w| = D has psi(w) - LB = t^2 |Rz|^2/2. So a returned p has psi(p) - min psi <= psi(p) - LB, the `gap`.
For the cubic problem LB = -|Rp|^2/2 - mu^3/(6 sigma^2), because sigma r^3/3 - mu r^2/2 is smallest at r = mu/sigma.
LB doesn't depend on which p is returned, so it also serves for a p inside the ball beside a mu > 0 (singular B, above).
Where the cubic term at the minimiser p of the quadratic part is below rounding, p is returned with `gap` = sigma |p|^3 / 3: the least value
isn't below that of the quadratic part.
This holds in exact arithmetic; the number returned is computed in doubles and is no enclosure.

**Brackets.** If v'(B + mu I)v = -e <= 0, then -lambda_1 >= mu + e/|v|^2. If |z| = 1, then
-lambda_1 >= mu - |Rz|^2 (Rayleigh quotient).

**The box.** Every point x given to `value`, `gradient`, `hessian` and `hess_vec`, checks included, satisfies
l <= x <= u exactly: each is the result of a componentwise clip. Every such point is finite: each trial is tested before the call. (The v of `hess_vec` is a direction, not a point.)

**Curvature.** A pair (s, y) is stored only if s'y > 4 eps sum |s_i| (|g_i| + |g_i new|), that is, beyond the rounding of
y = g new - g. The test is the same in any unit of f, x or a single variable (the papers' s'y > eps |y|^2 isn't). So s'y > 0, and the BFGS and L-BFGS matrices are positive
definite in exact arithmetic (unless `Options::warm` brought an inverse matrix that isn't). (`Step::sy` is in the caller's units and may underflow to 0.)

**Descent.** Hager-Zhang directions satisfy g'd <= -(7/8)|g|^2 (their Theorem 1.1). For the truncated Newton direction at negative
curvature, p_j + a d_j with a = |r_j|^2/|d_j'Hd_j|, both terms are descent directions, since g'd_j = -|r_j|^2.
Every line-search direction is tested before use and replaced by -g (with bounds: the projected gradient) if it doesn't descend.

**`Saddle`.** lambda is a Rayleigh quotient of H, so H has an eigenvalue <= lambda, up to rounding and
the error of H v.

## What isn't proved

- No status claims a global minimum. `GradientSmall` is a statement about one gradient.
- `Minimum` is an estimate: the smallest Ritz value lies above the smallest eigenvalue, and Lanczos can miss an
  eigenvector that the start is nearly orthogonal to.
- That the Lanczos solvers with `restart` always find the least value: the lowest Ritz value lies above the smallest eigenvalue, and the
  second iteration can miss an eigenvector that its start is nearly orthogonal to. They return no certificate.
- `trs_steihaug`, `trs_dogleg` and `trs_lanczos` without `restart` don't claim the global minimiser.
- A function without a lower bound isn't always recognised: `Unbounded` needs x or f to grow beyond the limits within the run. Known: for
  -x + y^2 `TrustLanczos` ends for most starts with `LineSearchFailed` or at the iteration limit, since |B| D^2 swamps the slope of the
  model, and `CgHagerZhang` for about half of the starts, `CgPolakRibiere` for some, with `LineSearchFailed` or at the evaluation limit.
- Near rounding level the line-search methods can creep on until a limit instead of ending with `NoProgress`, above all with gtol = 0 or
  with f in large units.
- That every method gets on: far from the minimum of sqrt(1 + (x - 1e6)^2) + sqrt(1 + (y - 1)^2) `TrustSteihaug` and `TrustDogleg` creep and stop at the iteration limit
  (a review; SciPy's trust-ncg and dogleg do the same), and `Lbfgs` and `LbfgsB` reach a limit on a diagonal quadratic with condition number 1e8. The status says so.
- That a wrong gradient is always found out: a run whose wrong gradient still leads to a point where it is small ends with
  `GradientSmall` (an error of 10 % in one component often does); option `check_gradient` looks at the start only.
- `TrustExact` on a singular Hessian (rank-deficient least squares): with a large first radius (1e3) and gtol 1e-8 a run can end with
  `NoProgress` or `LineSearchFailed` above gtol, since the first step can go to the boundary along the null space and the digits of g are lost at
  that length. RESULTS.md has counts; the CG and Lanczos variants didn't show this.
- No convergence theorem is claimed for our variants. The papers' theorems are for their own rules.
- Evaluation counts and iterates can differ between machines: the dense kernels use fused multiply-add where it exists.

## Cost

Per iteration, apart from the caller's functions: `Lbfgs` O(m n); `LbfgsB` O(m n + m^2 t + m^3) and O(m^2 + log n) per
breakpoint, t the smaller of the numbers of free and of bound variables; `Bfgs` O(n^2); exact subproblems O(n^3) per factorisation;
Steihaug O(n) and one H v per inner step; Lanczos O(k n) at step k and k n numbers of memory.

## Stopping

`cancel` is asked at each step of every loop, and inside the two parts of a step that can take long: a Cholesky factorisation of more than 512
columns goes by blocks of 128 columns and asks between two blocks, and the reorthogonalisation asks after about every 2^23 numbers. Not
interrupted: the caller's own functions.

## Not included

Preconditioners, general constraints, partial separability, sparse Cholesky (a sparse Hessian is made dense for the
exact methods), parallel evaluation, derivative-free use.
