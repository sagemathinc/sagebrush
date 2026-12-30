# nu.nlp-sqp-filter: nonlinear programs by a filter SQP method

## What is in our code already
`engine/` has no nonlinear programming. `lib/scipy/optimize.py` has unconstrained and bound-constrained minimisers in Python (L-BFGS-B, trust region, ...) but no method for general
constraints: the word SLSQP occurs only where bounds are converted. So nothing is covered. The quadratic programs are solved by the pack `nu.qp-active-set`, used as it is.

## Problem

    minimise f(x)   subject to   cl <= c(x) <= cu,   xl <= x <= xu,        x in R^n, c in R^m.

Infinite sides are `+-inf`, equal sides are equations. Lagrangian `L = f - y'c - z'x`. `y_i >= 0` is allowed only if `cl_i` is finite, `y_i <= 0` only if `cu_i` is; the same for `z` and
`xl`, `xu`; any sign on equations. The violation is `h(x) = sum_i max(cl_i - c_i, c_i - cu_i, 0)`; bounds on x never enter it, because every point where a function is called satisfies them exactly.

**Callbacks** (trait `Nlp`): `f`, `f'`, `c`, `c'` (m x n, row-major), and with `Hessian::Exact` the matrix `sigma f'' - sum y_i c_i''` (n x n, both triangles). They return a value, `Fail::Undefined`
or `Fail::Stop`. A NaN or infinite entry counts as `Undefined`, and so do constraint values whose violations add up to infinity. c and c' are not called if m = 0.
The Hessian may differ from its transpose by 1e-10 of its largest entry; the mean is used.

**Range.** `n >= 1`, any size that fits in memory; tolerances in [1e-14, 1]; first radius in [1e-10, 1e10].
**Errors** (values, never panics): wrong lengths, n = 0, NaN or infinite x0 or warm multipliers, NaN bounds, lower above upper, a lower bound `+inf` or an upper bound `-inf`, a bad option,
an active constraint in `Warm` that does not exist or is named twice, `Cancelled`.

## Output
| status | meaning |
|---|---|
| `Converged` | the KKT test below holds for the x, y, z returned |
| `LocallyInfeasible` | the largest violation is above `tol_feas` and x is a stationary point of h up to the test below. **Not a proof** that the problem is infeasible; x can be a saddle point of h |
| `Limit(Iterations)` | `max_iter` subproblems |
| `Limit(Objective)` | a point with violation <= `tol_feas` and f <= -1e20. The problem may be unbounded; not proved |
| `CallbackError(which)` | a callback said `Stop`, or gave no finite value at the start, or the Hessian is not symmetric |
| `Stalled` | no step was accepted down to a radius of 1e-20 or a step that no longer changes x, or 20 accepted steps in a row predicted no more than rounding errors. No claim. Seen where no multipliers exist or they grow without bound (such runs can also end as `Converged`, see the KKT test), where derivatives are wrong, where the accuracy is exhausted, where the start is so far away that the numbers of the first steps swamp the later ones (see Not claimed), and where constraints contradict each other by more than 0.1 `tol_feas` but less than `tol_feas` |

**KKT test** (`Converged`). `max |f' - c'^T y - z| <= tol_stat (1 + max |f'|)`; the largest violation of one constraint `<= tol_feas`; `|y_i|` times the distance of `c_i` from the bound its
sign belongs to, and the same for `z_j`, `<= tol_comp` (inequalities only); no multiplier has a sign its bounds do not allow. All defaults are 1e-8. The test is made with the numbers returned by the
callbacks at x, in double precision: a true statement about these numbers up to the rounding errors of the sums. Rounding errors of the callbacks count: they are multiplied by y. Where the
constraint gradients become dependent or vanish, y grows without bound and the test can hold for the computed numbers though no exact multipliers exist: `min f` with `cos(x^2) >= -1` ended with y = 1.9e9 at a point where the exact residual
is 3e-4. The same happens where no multipliers exist at the solution, as for `min x` with `x^2 <= 0` (y = -4.5e161 from 1) or `min x1 + x2` on the unit circle and its tangent `x1 = 1`: such runs often end as `Converged`, with the exact Hessian mostly with `strict` true.
A large multiplier is a warning, but there is no threshold: on the circle and tangent, BFGS runs ended with y of only 1e4. Neither `Converged` nor `strict` rules this case out. The tolerances are absolute in c, x and y, so scaling a constraint or a variable changes what they mean.
`z_j` is the whole of `(f' - c'^T y)_j` where `x_j` is at a bound that allows its sign, or where it is more than the stationarity tolerance and the complementarity test allows it; elsewhere it is 0 and the number counts as residual. A sum that is infinite or NaN is never a `z_j`: `z_j` is 0 and the stationarity infinite, also at a bound and for a fixed variable.

**Stationarity of h** (`LocallyInfeasible`). `nu` and `z` with `max |c'^T nu + z| <= tol_stat (1 + s)`, s the largest entry of the gradient of the sum of the violated constraints (violation above `tol_feas`);
`nu_i = 1` for a constraint violated at its lower side, `-1` at its upper side; `|nu_i| <= 1`, and `|nu_i|` times the distance from the bound its sign belongs to `<= tol_comp` for the others; `z` as above.
With zero tolerances this says: 0 lies in the subdifferential of h plus the normal cone of the bounds, for h with c linearised at x. The 1 in `1 + s` is absolute: a constraint with gradients below 1e-8 looks stationary everywhere.

**Other fields.** `objective`, `c`: values at x; NaN if they were not obtained (a callback that fails at the start, f in the restoration phase), and then `residuals.violation` is NaN for a missing c. `active`: constraints active in the last subproblem (j < n: variable j; n + i: constraint i), without those of the trust region; the side of an equation is `Equal`.
`residuals`: the three numbers of the KKT test at x, y, z, whatever the status; after a run that ends inside the restoration phase, once that has moved x, f' is not known, y = z = 0, `active` is empty and `stationarity` is NaN. `counts`: calls of each callback,
quadratic programs, reused active sets, corrections, restoration phases, iterations. `filter`: the entries (h, f) at the end. `history`: one record for the start and for each accepted step; where only rounding errors are left, a corrected step of length 0 can be accepted, and the same point then has several records. `radius`: trust region at the end.
`strict`: `Converged`, exact Hessian, and `v'Wv > 0` for all v != 0 orthogonal to the gradients of the equations and of the constraints whose multiplier term in the gradient (`|y_i| max|c_i'|`, `|z_j|`) exceeds `1e-6 (1 + max|f'|)`;
decided by a Cholesky factorisation of the reduced matrix with pivots above 1e-10 max|W|. At an exact KKT point with f, c twice continuously differentiable, that is the strong second-order sufficient condition (Herzog, Definition 11.12), so x is
then a strict local minimiser. Here x is a KKT point only up to the tolerances, so `strict` is evidence, not a proof: `min x^3` from 1 ends at x = 3.1e-5 with `strict` true, though it has no minimiser, and HS26 gives true though the reduced
Hessian is singular at the exact solution. `false` says nothing. Where rows are dependent (sine below 1e-9), only the first ones count.

## Method
Fletcher and Leyffer's filter method; the form is that of the survey by Fletcher, Leyffer and Toint (Definition 2.1, Algorithm 1) with the switching condition of Fletcher, Gould, Leyffer, Toint and Wächter (2.19), psi = 2.
1. **Subproblem** at x: minimise `g'd + d'Wd/2` subject to the linearised constraints, the bounds and `max|d| <= radius`. First the active set of the last one is tried: its constraints as equations, one QR and one Cholesky factorisation. The answer is
   taken if all other constraints hold, the signs are right and the reduced Hessian is positive definite, so it is a strict local minimiser of the subproblem (`reused`). Otherwise `nu.qp-active-set` solves it from d = 0 (`qp`); for an indefinite W it gives a local minimiser.
   If the linearised constraints are incompatible, but by a lower bound of no more than 0.1 `tol_feas` for the largest violation, or if the solver does not vouch for its answer (`Unresolved`, usual for repeated equations and for vertices with more constraints than variables, whose rows disagree by rounding errors),
   the program is solved again with each side of each row loosened by 1e-6 `tol_feas`, then by 0.1 `tol_feas`, until an answer is vouched for. If none is, the first answer that has a point is still used as a trial step, because the filter judges it by the true functions;
   if it has none, or if that answer predicts no decrease and is shorter than 1e-8 of the radius, W is replaced by the diagonal matrix of its absolute row sums and all is tried again.
2. If x with the new multipliers passes the KKT test, that is the end, without another call of f.
3. **Acceptance** of x + d with values (h1, f1): h1 <= 10 max(1, h(x0)); for each filter entry and for the present point, `h1 <= 0.999 h_j` or `f1 <= f_j - 0.001 h1`; and if the predicted decrease q of f exceeds `1e-4 h^2`, or h = 0, `f - f1 >= 0.1 q` (kind `Descent`).
   Otherwise (kind `Feasibility`) the present (h, f) enters the filter and entries it dominates leave. A pair with h = 0 is never entered. Comparisons of f allow for `10 eps max(|f|, |f1|)`, those of h for the like of the constraint values.
4. **Second-order correction**, once, if a step with h1 > 0 is refused: the active constraints again as equations, with the values found at x + d; variables at a bound or held by the trust region stay. It has to pass the same test with the same q.
5. Refused: radius := half of the smaller of radius and `max|d|`. Accepted with `max|d|` = radius: doubled. After an accepted step the radius is at least `1e-6 max(1, max|x|)`. The first is `max(1, max|x0|)`; no radius is larger than 1e20, also not the first.
6. **Restoration phase**, if the linearised constraints have no common point in the trust region: (h, f) enters the filter, then h is minimised by the same scheme: minimise `sum t_i + d'Wd/2` with `t_i >=` the violation of the linearised constraint i, W the Hessian of `-nu'c`; accepted if h falls by
   0.1 of the prediction. It ends when a point is acceptable to the filter and its linearised constraints have a common point in the trust region, up to a sum of violations of `max(0.1 tol_feas, 1e-10 h)`; the multipliers start from 0 again. Before `LocallyInfeasible` is said, W is formed again with the new nu, so that a direction of negative curvature found by the subproblem is still used.
7. `Hessian::Bfgs`: W starts as the identity, is scaled by `q'q/s'q` before the first update, and is updated by Powell's damped formula (threshold 0.2) with q the difference of `f' - c'^T y` for the new y. The restoration phase has its own matrix, 0 at first.

Differences from the entry: `Stalled` is an additional status, for runs that can't go on and pass none of the tests: where a point has no multipliers (HS13 as it is written in `check/`; with the cubic multiplied out it ends as `Converged` with y = 2e10) or the accuracy is exhausted. The margin in f uses h1, as in the entry. The test for `Descent` also applies when h = 0 and q <= 0: a reused active set can lead to a local minimiser of the subproblem that lies above d = 0, and the filter alone would take that step.

**Order.** The solver makes no random choice, reads no clock and uses one thread; the same calls with the same values give the same answer on the same platform (on wasm32 a reviewer found other last digits than on x86-64, and the same statuses).
**Warm start**: `Solution::warm()` gives y and the active set; pass x as x0. If the old x, y pass the test for the new problem, one call of each callback is made and no subproblem is solved.

## What is proved
- x satisfies its bounds exactly, at every call of a callback and at the end: each point is clamped.
- No two filter entries dominate each other, and every accepted point outside the restoration phase was acceptable, up to the rounding terms above. Proof: `add` refuses a pair that an entry dominates and removes those the pair dominates; `attempt` is the only place
  where such a point is accepted, `resume` the only way out of a restoration phase, and both ask the filter. `check/` replays this from `history` alone.
- Termination: each pass of a loop counts one subproblem and `max_iter` bounds them; a pass that is not counted is the return from a restoration phase, and a phase returns only after an accepted step of its own, whose pass was counted.
- The status `Converged` implies the inequalities of the KKT test in floating point, with finite y and z, since they are evaluated before it is given and a sum that is not finite fails them.

## Known theorems, not proved here
- Local convergence of SQP (Herzog, Corollary 11.15): if f and c have Lipschitz continuous second derivatives near a KKT point where the active gradients are linearly independent and the strong second-order condition holds, the iteration with exact W and **full steps** converges quadratically from a near
  start (x and multipliers), if the subproblem's solution nearest to d = 0 is taken. This is a theorem about the iteration without filter and trust region. That the filter accepts the full or the corrected step near a solution is known for related methods (Ulbrich; Wächter and Biegler, both cited in the survey, section 2.1.4) whose conditions differ from ours. Here it is only observed (RESULTS.md).
- Global convergence (survey, section 2.1.3): with iterates in a compact set, bounded W and **global** solutions of the subproblems, the method ends in the restoration phase, or at a stationary point, or has a feasible accumulation point that is stationary or fails the Mangasarian-Fromowitz condition. For an indefinite W our subproblems are solved locally, so the hypothesis is not met.

## Not claimed
A global minimum; that a `Converged` point is a local minimiser (HS41 ends at a point that is not one, and a start at a KKT point stays there: HS45); that infeasibility is proved; anything about convergence with BFGS; that the iterates satisfy c; that a feasible point is found if there is one, or kept: a run that starts at a feasible point can end as `LocallyInfeasible` elsewhere.
That a `Stalled` run could not have gone on. HS80 (exact Hessian) from (-2.3, 2.3, -3.2, -3.2, -3.2), where f = 1.9e75, stalls after 8 iterations (other callbacks for the same formulas, which round differently, gave 7 to 67) at a feasible point that is not stationary: the first steps give multipliers
of 1e43, these dominate W, and the step no longer changes x. Bounded multipliers would do there. A new run from the x returned, without `warm` (so y = 0), converges in 7 iterations. That is worth a try after `Stalled` with a large y.
That BFGS reaches the tolerances where f is a small difference of large terms: if a strictly convex quadratic is written out with a constant term of some thousand, so that f = 0 at the minimum, about two runs of three end as `Stalled` within 1e-6 of the solution; without the constant all converge (RESULTS.md).
**So leave large constants out of f**; the exact Hessian does not mind them. That a problem which gives one row three times is solved: the subproblem's solver often does not vouch for its answers there, and half of the linear programs with an equation given twice and a third time multiplied by 0.1 end as `Stalled` or at `max_iter`. Given twice, it did no harm.
That a warm start with multipliers of absurd size converges: HS71 with the exact Hessian and all y = 1e300 stalls, as HS80 does with those of its first steps; with y up to 1e250 it converges.
That an unbounded problem ends with `Limit(Objective)`: where x grows beyond 1e8 or so, rounding errors of c exceed `tol_feas`, and the run goes on to `max_iter` (`min -x1` with `0.3 x1 - 0.7 x2 = 0.1` does).
That the answer does not depend on the scaling: h adds the violations as they are, and constraints whose sizes differ by many powers of ten make the restoration phase slow (RESULTS.md).

## Cost
Each iteration: one call of f and c (two with a correction), one of the derivatives if accepted, and the subproblem: `O(n^3)` for a reused active set, else that of `nu.qp-active-set` from a cold start (up to three times with loosened rows, and up to three times more if W has to be replaced), `O(n^2 + mn)` for each of its iterations and a few `O(n^3)`. The restoration phase solves programs in up to n + m variables
with up to 2m rows, from a cold start each time; it is much slower than the other phase for large problems. Memory: a small multiple of `(n + m)^2` doubles in the restoration phase, of `n^2 + mn` otherwise; `history` and `filter` get at most one entry for each iteration, so only `max_iter`, which has no upper limit, bounds them. Before each program of the restoration phase `Nlp::room` is asked with its size, that is n and the constraints a step can violate, so a caller whose memory is bounded needs to hold ready only what the steps take. With `Options::history` off only the last record is kept. A small problem that runs into `max_iter` = 1000 takes seconds, not milliseconds (RESULTS.md): give a smaller `max_iter`, or use `cancel`. `cancel` is asked before each callback, for each Householder reflection, for every 32nd row of a Cholesky factorisation, and by the quadratic programming solver.
