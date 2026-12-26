# nu.ode-adams-pece: y' = f(t, y) by Adams PECE of variable order and step (the ode113 contract)

For nonstiff problems, best where f is expensive or the tolerance small. **`Ok` means that the end was reached and that every step passed the test of its local error estimate; it is no bound on the error.** Read "Not claimed".

Left out: events inside the pack, mass matrices (the caller solves M y' = f), ode113's `NonNegative` and `MinStep`, a t beyond which f may not be called
(not needed: f is never called outside [t0, tf]), and any switch to a stiff method (stiffness is reported).

## User calls served
| Call | Here |
|---|---|
| MATLAB `ode113(f, tspan, y0, options)` | `solve`. `tspan` of two elements: `Output::Steps`; more: `Output::Times`. `RelTol`, `AbsTol`: `rtol`, `atol`; `NormControl`: `Norm::Whole`; `InitialStep` (an upper bound, as documented), `MaxStep` (default a tenth of the interval), `Refine`: `first_step`, `max_step`, `refine`; `deval`: `Dense::eval`; `Stats`: `stats` |
| R `deSolve::ode(y, times, f, parms, method = "adams")` (nearest) | `Output::Times`, `Norm::Rms`; `hini`, `hmax`: `first_step`, `max_step`; `maxord`: `max_order`. deSolve's method is LSODE's Adams family in Nordsieck form; steps and errors differ |
| step by step (DE/STEP, DDEABM) | `Integrator`: `new`, `step`, `piece` |

## Input
f(t, y, out) with n >= 1 unknowns (no limit on n, on the output or on the steps but memory and the caller's own `max_steps`); t0, tf in either order, tf - t0 finite; y0 finite; rtol >= 0, atol >= 0 (a number or n numbers), all finite; `max_order` 1 to 12. Everything else is `Input(..)`, nothing computed.
`out` holds NaN on entry; what f leaves there counts as "not defined". `Err` from f ends the run and is handed on; that is also how a run is cancelled, and `Integrator::step_or_stop` takes a second function for it, which is asked before every try and, with more than 2^17 unknowns, between the differences of one. The state is then that before the step; if a try of the step had been refused already, the shorter step and lower order are kept.
Between two calls of f lies the arithmetic of one step, with two exceptions: a try whose predicted y overflows makes no call (the step is then cut to a quarter, at most about 1100 times in a row), and output times inside one step are filled without a call (8 million of them, n = 1: 2.45 s).
rtol below 100 * 2^-52 (2.2e-14), 0 included, is raised to that; `Solution::rtol` tells the value used. tf = t0: the start is returned, f isn't called. Output times may repeat and may be any of [t0, tf], tf and t0 included.
f is given only t in [t0, tf] and finite y.

## Output
y at every step (each cut into `refine` parts) or at the given times; y at the end reached; for each step its ends, order, error estimate and stiffness measure; counts; `stiff`; with `dense` a function on the whole interval. Output times don't change the steps (tested to the bit). At the end of a step the output is y itself.
Otherwise `Stopped(reason, solution so far)`:

| Reason | Meaning |
|---|---|
| `StepTooSmall` | the error test failed with a step of 4 spacings of t, or of 2.2e-308 where that is more (a pole, a jump, a time scale too short for the size of t); or `max_step` is below that |
| `NotFinite` | f, y or a value between two steps is not finite, down to the smallest step |
| `MaxSteps` | `max_steps` tries, if the caller gives a limit |
| `Stiff` | only with `stop_if_stiff` |
| `ZeroWeight` | max(rtol abs(y_i), atol_i) = 0 and y_i changes |

`StartNotFinite`: f(t0, y0).

## Formulas
Points t_n, t_(n-1), ..., step h to t_(n+1), order k. psi_j(n) = t_n - t_(n-j), psi_0 = 0, so psi_j(n+1) = h + psi_(j-1)(n). P is the polynomial of degree k - 1 through the last k values of f. With modified divided differences
phi_i(n) = psi_1(n) ... psi_(i-1)(n) f[t_n, ..., t_(n+1-i)] and phi*_i = beta_i phi_i, beta_i = prod_(j<i) psi_j(n+1)/psi_j(n), Newton's form is, for t = t_n + s h,

    P(t) = sum_(i=1..k) c_i(s) phi*_i,   c_i(s) = prod_(j=1..i-1) (s h + psi_(j-1)(n)) / psi_j(n+1),   g_i = int_0^1 c_i(s) ds.

- **Predict** p = y_n + h sum_(i<=k) g_i phi*_i. **Evaluate** f(t_(n+1), p). Let d = f(t_(n+1), p) - P(t_(n+1)); P(t_(n+1)) = sum phi*_i as c_i(1) = 1.
- **Correct** with the polynomial P + c_(k+1) d through the same points and (t_(n+1), f(t_(n+1), p)): y_(n+1) = p + h g_(k+1) d, of order k + 1. **Evaluate** again.
- **Error estimate** h (g_k - g_(k+1)) d, the difference from the corrector of order k, whose polynomial is that of degree k - 2 plus (phi*_k + d) c_k.
- **Update** phi_(k+1) = f_(n+1) - P(t_(n+1)), phi_i = phi*_i + ... + phi*_k + phi_(k+1) for i <= k.

The c_i have degree at most 12, so 7-point Gauss-Legendre (exact to degree 13) gives all g_i without a recurrence. On 0 < s < 1 every factor is positive, so no term cancels; and g_k - g_(k+1) = int c_k (1 - s) h/psi_k(n+1) ds > 0, since 1 - (s h + psi_(k-1))/psi_k(n+1) = (1 - s) h/psi_k(n+1): the estimate can't vanish
because of the coefficients. SLATEC's recurrence subtracts, and keeps tables from step to step; here nothing is kept but the times themselves, and the differences are not scaled in place, so a refused step has nothing to undo. Cost per step: a few hundred operations for the coefficients, and about 6 k n for the differences.

**Rounding.** y is a sum of many small terms: the part that rounding cuts off each time (Knuth's two-sum) is added to the next step. Always on; DSTEPS does it only near the smallest tolerance.

## Order and step
Weights, y at the start of the step: `Max` w_i = max(rtol |y_i|, atol_i), size of e: max |e_i/w_i|; `Whole` w_i = max(rtol |y|_2, atol_i), 2-norm; `Rms` w_i = rtol |y_i| + atol_i, root mean square. 0/0 counts as 0. The step is accepted if the size of the estimate is at most 1.

As in DSTEPS: errors at orders k, k-1, k-2 *as if the steps were equal* are E_j = |h| sigma_(j+1) G_j |D_j|, sigma_1 = 1, sigma_(i+1) = i sigma_i h/psi_i(n+1), G_j the constants |int_(-1)^0 s(s+1)...(s+j-1)/j! ds| (1/2, 1/12, 1/24, ...), D_k = d, D_(k-1) = phi*_k + d, D_(k-2) = phi*_(k-1) + phi*_k + d.
If max(E_(k-1), E_(k-2)) <= E_k (k = 2: E_1 <= E_2/2) the order falls by one. Otherwise, after k + 1 equal steps and only if k is below `max_order`, E_(k+1) from phi_(k+2) is looked at too: the order falls by one if E_(k-1) <= min(E_k, E_(k+1)) (k > 1), and rises by one if not and E_(k+1) < E_k (k = 1: E_2 < E_1/2).
Equal steps are counted as DSTEPS does it: the count grows by one with each, but to at most one more than the order of the step before; so after the order has risen it isn't enough for a rise at once. (DSTEPS looks at E_(k+1) at its highest order 12 as well, and can lower the order there by the first of these two rules; here, at `max_order`, an accepted step lowers it only by the rule before them.) While the start-up phase lasts, order and step (doubled) rise at each step; it ends with the first refusal, order cut or at `max_order`.
New step, E the estimate at the new order q: 2h if 2^(q+1) E <= 1/2; h if E <= 1/2; else h times (1/(2E))^(1/(q+1)) in [1/2, 0.9]. After a refusal h/2 (not finite: h/4); from the third on order 1; from the fourth h sqrt(1/(2E)) if that is smaller, at least h/100.
`max_step` is kept to rounding of t. When less than 2h is left, it is cut in two equal steps; the last step ends at tf to the bit. A step below 4 spacings of t is raised to that once; if it is refused, `StepTooSmall`.

**First step** (one value of f): h0 = 1/|y'| in the weights, at most a thousandth of the interval; an Euler step of h0 (not beyond tf; if it overflows or f isn't finite there, h = h0/4) gives |y''| = |f(t0 + h0, y0 + h0 y0') - y0'| / h0; h = sqrt(0.2/|y''|), so that Euler's error h^2 |y''|/2 is a tenth of a tolerance, at most 100 h0.
A first step longer than the solution's own time scale would pass the test if the solution had already died away at its end. For y' = -L y, h0 is a tolerance's worth of change, and h L <= sqrt(0.2 rtol) up to the terms of higher order (rtol above atol/|y0|; tested for L up to 1e9).
`first_step` is only an upper bound for that, as MATLAB documents `InitialStep`; it can't bring the step below 4 spacings of t. (As an order it was obeyed at first: a first step over the whole interval then gave `Ok` with an error of 511 tolerances.)

## Between the steps
On the step from x_1 to x_0 = x_1 + h, with phi_i at the new point and the products c_i of (x - x_0), (x - x_1), ..., y(x) = y_(n+1) - int_x^(x_0) Q, where Q = sum_(i=1..k+1) c_i phi_i - m c_(k+2)/int c_(k+2), i.e. the polynomial of degree k through f at the new point and k points before it, plus the one term that vanishes at all of them, taken so that y(x_1) = y_n:
m = y_n - y_(n+1) + int_(x_1)^(x_0) of the first sum. So y between steps has degree k + 2, meets y_n and y_(n+1), and y' = Q is f(t_n, y_n) and f(t_(n+1), y_(n+1)) at the ends: **y and y' are continuous over the whole interval**. int c_(k+2) isn't 0: on the step c_(k+2) has one sign.
Without the last term the polynomial of the queue's entry (degree k + 1) jumps by m at x_1; DINTP uses the same idea. Integrals by the same Gauss rule, exact, as the degree is at most 13. Local error O(h^(k+2)), as the step's own: Q interpolates f at k + 1 points, and m is that small too. `powers` gives the coefficients in s.

## Stiffness
Where y is smooth but |f_y| = L is large, stability holds the step of an explicit method down to h L about 1. The two values of f at the end of each step give for nothing z = |h| |f(y_(n+1)) - f(p)| / |y_(n+1) - p|, at most h times the Lipschitz constant in that norm (0 where y - p is rounding). A step of order <= 6 with z > 1/2 adds 1 to a score, any other takes off 2; at 200 the
problem is reported once, with the time (`stiff`), and the run goes on within `max_steps`; with `stop_if_stiff` it ends. The entry's rule (SLATEC's: 50 steps in a row of order <= 4) is not used, because of its false alarms: such a row occurs in 69 of the 72 stiff runs below, but also in 41 of the 96 nonstiff ones: in all 32 with an order limit of 4 or less, and in 9 others.
Measured (`examples/stiffness`), rtol 1e-1 to 1e-13, order limits 1 to 12: reported in 70 of 72 runs of six stiff problems (van der Pol 100 and 1000, decay at 200 and 1e4, 30 points of the heat equation, Robertson), sometimes late; the other two, Robertson to t = 1 at 1e-1 and 1e-2, stopped with an error after 49 and 109 steps.
Of 96 runs of eight nonstiff problems one was reported: van der Pol 5 at rtol 0.1. That is a count for these problems and no rate.
**What a report says is what the rule counts:** since the score was last 0 there were at least 200 steps of order <= 6 with z > 1/2, and more than twice as many of them as of all others. Stability is the usual reason, not the only one, and a stiff method need not be cheaper. Examples (`examples/families mild`; defaults, rtol 1e-3 and atol 1e-6, where nothing else is said):
- y' = -y, y(0) = 1, to t = 600 with atol 0 and rtol 1e-2 is reported at t = 130, though only 4 tries were refused beside 1154 steps, and the number of steps goes with the tolerance: 874, 1154, 1477, 2943 at rtol 1e-1, 1e-2, 1e-3, 1e-6 (reported at the first two). With atol 1e-6 it is 377 to 393 at all four, and all are reported. Values of f at rtol 1e-2, atol 0: 2314, SciPy's BDF 3290, Radau 3396.
- The growing spiral y1' = 0.2 y1 - y2, y2' = y1 + 0.2 y2 to t = 2000 is reported at rtol 0.1 in all three norms, with `Whole` at 1e-2 too.
- Reports come early: y' = -5 (y - cos t), y(0) = 1, on [0, 60] at t = 52.9, where |f_y| times the time passed is 264. For y' = -a (y - cos t) with a = 1.0776479940371968, rtol 0.05277649421454368, atol = rtol/1000 and the end 2000/a the product is 149 (test `an_early_report`); smaller ones may exist. With order 1 and `max_step` = 0.505/a it is 101. For one equation with constant f_y it can't be below 100 but for rounding in z: 200 steps are counted, each with h |f_y| = z > 1/2.
- Values of f here / BDF / Radau (their Jacobians by differences not counted; Radau with OPENBLAS_NUM_THREADS=1, its counts depend on that): y' = -2 (y - cos t) to t = 500: 2782 / 5720 / 5542; -5 to 200: 1762 / 2261 / 2094; -10 to 100: 1504 / 1141 / 936. All three are reported.

## Proved
- That the g_i, the gap and the interpolant's integrals are exact but for rounding (degree at most 13), positive as said above; that y and y' are continuous (up to rounding; y to the bit at the joints).
- The corrector is exact if f is a polynomial in t of degree <= k, by uniqueness of the interpolant.
Nothing is proved about the error of a run.

## Measured, not proved
- `check/reference.py` carries out this text a second time in 50 digits, sharing no code with src/: 15 runs with other norms, tolerances, limits of order and step, both directions. Counts, orders, ends, estimates, y, y', values between the steps and `powers` agree (RESULTS.md); tests/fixed.rs holds the numbers.
- Coefficients within 1.5e-15 relative of exact integer arithmetic on 20000 meshes (steps differing by up to 30, both directions). Orders k + 1 for k = 1 to 12, on equal and on uneven meshes (RESULTS.md).
- `check/src/rules.rs` replays order, step, refusals and stops from the rules above, with D_j as a distance from a polynomial: 351 runs with 125074 steps, no difference in order or end of a step (ends to 1e-6 h) except at 42 steps where rounding decides: at 5 of them two sizes compared are equal, at the others an estimate is itself near its rounding, there or one step before.
  The numbers of refused tries were compared in the 183 runs without any such step, and agree; in 15 of the other 168 they differ, by 1 or 2.
- `check/` recomputes each of 56153 steps (nine problems, 13 tolerances, three norms) from the definition: the largest difference was 3e-6 of a tolerance.
- **The error of one step can be far above its estimate.** One new value of f per step can't show what happened inside the step. Largest found, in tolerances, by 400 random runs and hill climbing per family: van der Pol with a force 147, pendulum with a force 143, Brusselator 89, softened orbits 224, a smooth but sharp switch tanh(a sin(ct)) 1383.
  A real jump of f can be worse: y' = s(t) - 3.8152376640864367 y, s = 1 and -1 by turns, changing every 2.5, has a step off by 4060 tolerances at rtol 1e-8, atol 1e-11.
  Median over runs of the worst step: 3 to 13. Mean over all steps of a run: at most 3.4. It is the method and not this code: on a grid of 200 switches DDEABM's worst steps are 310, 395 and 57 tolerances where ours are 289, 697 and 59 (rtol 1e-4, 1e-6, 1e-8), with the same number of calls.

## Not claimed
- A bound on the global error. Kepler's orbit with e = 0.9 over 10 periods at rtol 1e-6 is off by more than 1; DDEABM by the same.
- **That short pulses in f are seen.** f is looked at once or twice per step, and steps grow to a tenth of the interval by default. With y at rest square pulses of 8% of the interval were passed over in 160 of 400 places, of 5% and below in all; none of 10%. Smooth pulses exp(-((t-c)/w)^2): missed from w = 1.5% down (1 of 400), at 1% half, at 0.3% all.
  Beside an oscillation the steps are shorter and fewer are missed. With `max_step` = 2 w no smooth pulse was missed in 1000 runs (w from 3e-2 to 1e-4). For a square pulse of width w take `max_step` < w.
- **The size, or even the sign, of an unknown that was below its atol and grows again.** Nothing in the run shows it. y' = L((t - 0.3) y - y^3), t from 0 to 1, L from 20 to 1e4, y(0) from 0.001 to 2, 56 runs at the defaults: 18 end with the wrong sign, 11 with atol 1e-12, 17 with rtol 1e-6. y' = L (y - y^3) from y(0) = 1e-300 to 1e-5: 15 of 45 end near 0 instead of 1.
  With atol at the smallest |y| on the way, a hundredth of it, or 0, all 101 are right, at both rtol. Take the hundredth or 0: for the pack nu.ode-sdirk families were found where the smallest |y| itself isn't enough. It doesn't help where only the *difference* of two large unknowns is small, nor for an unknown that leaves an equilibrium other than 0: the first family moved up by 4 (z = 4 + y) ends wrong in 18 of 56 runs at rtol 1e-3 and in 16 at 1e-6, both with atol 0. There the difference from the equilibrium has to be the unknown.
  `Norm::Whole` looks at the unknowns together: one that is below rtol |y|_2 can be lost whatever its atol.
- Speed on stiff problems: y' = -1e7 y over [0, 1] is at t = 0.014 after 100000 tries.
- That a run ends where the solution does. A step can pass over a singularity; poles (y' = y^2, y' = 1/4 + 3/4 y^2) stopped the runs tried. y' = 1/sqrt|t - 0.5| from y(0) = 1 to t = 2 is crossed with `Ok`: 4.7204, 4.8592, 4.863657 at rtol 1e-3, 1e-6, 1e-9 instead of 4.863703, an error of 0.14 in the first.
- atol_i = 0 for an unknown that passes through 0: the steps shrink there, or `ZeroWeight` if it is hit exactly.
- Accuracy better than the rounding of t. At t0 = 1.7e9 (seconds of today's date) doubles are 2.4e-7 apart, so a decay at rate L = 1 is uncertain by about 1e-7; where f doesn't depend on t nothing shows this. Faster problems don't all stop. y' = -L y from t0 = 1.7e9 over 20/L, atol = rtol/1000, L = 1, 2, 10, 100, ..., 1e6 (test `unix_times`):
  rtol 1e-3 `Ok` to L = 1e4 with an error of 1.1e-4, `StepTooSmall` from 1e5; rtol 1e-6 `Ok` to 1e3 with at most 1.8e-7, `StepTooSmall` from 1e4; rtol 1e-9 `Ok` to 10 with 3.9e-10, `StepTooSmall` from 100. The largest L that ends with `Ok` is about 4.7e4, 1480 and 47. There the first step, about sqrt(0.2 rtol)/L, would be a third of 4 spacings of t (9.5e-7); raised to those it still passes, as it aims at a tenth of a tolerance, but not where L is larger. Take t from the start of the run.

## Differences from the queue's entry
The step is never "too small for the precision" in y: rtol is raised instead, and told. The stiffness rule and the interpolant are the ones above. `StepTooSmall` at 4 spacings of t, which is between 4 * 2^-53 |t| and 8 * 2^-53 |t|, but at least 2.2e-308 (near t = 0).
