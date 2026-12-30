# nu.ode-dde: delay differential equations with constant lags

## Problem
y'(t) = f(t, y(t), y(t-L_1), ..., y(t-L_m)) for t0 <= t <= tf, y(t) = phi(t) for t < t0 (and at t0 unless another
start value y0 is given). n >= 1 real equations; lags L_j > 0 constant, in any order; m = 0 gives an ordinary equation.

## User calls served
| call | here |
|---|---|
| MATLAB `dde23(ddefun,lags,history,tspan,options)` | `solve(Rhs::Lagged(f), problem, options)`; `Z(:,j)` is `z[j*n..(j+1)*n]` |
| history: constant, function, or an earlier `sol` | `History::Constant`, `History::Function`, `Problem::prior` |
| `ddeset` RelTol, AbsTol (scalar or vector), NormControl, MaxStep, InitialStep, InitialY, Jumps, Events, OutputFcn, Stats | `Options`, `Events`, `Problem::on_step`, `Solution::stats` |
| `sol.x, y, yp, xe, ye, ie` | `mesh`, `events` (`ie` counts from 0 here) |
| `deval(sol, x, idx)` with yp | `Solution::eval_many`, `Solution::eval` |
| R `dede(y, times, func, parms)` with `lagvalue(t - tau, nr)` | `solve(Rhs::Past(f), ...)`, `Past::value`; the values at `times` from `eval_many` |
| Python | either form; SciPy has no solver to compare with |

The caller parses names and turns OutputSel and the text of Stats and warnings into MATLAB's form.

## Method
1. **Breaks.** A jump in y^(q) at p gives at p + L_j a jump in y^(q+1) at the earliest. Order at t0: 1, or 0 if y0
   differs from phi(t0), or if phi is declared to jump at t0. User `jumps` have an order: 0 or more up to t0 (0: phi
   itself jumps; at t0 its limit from the left is then used for the delayed values); after t0 at least 1
   (a jump of f in t has order 1; a 0 there is read as 1, because y is continuous inside a run). Points of order <= 2
   are propagated and points of order <= 3 are kept. Two points at most 8 eps S apart are one ("Times that count as one"), S being the largest
   magnitude met while computing them; t0 and tf win over a user's point, that over a computed one, and the lowest
   order is kept. Every kept point is a mesh point, exactly.
2. **Step.** The (2,3) pair of Bogacki and Shampine; the third-order value is kept, and the solution on the step is the
   cubic Hermite interpolant of the values and slopes at its two ends.
3. **Delayed values** come from phi and these interpolants. Between two breaks t - L_j stays between two neighbouring
   points of order <= 2 (up to rounding). It is clamped to that range, and at its ends the limit from inside is
   taken. So no stage uses the wrong side of a jump, even if t - L_j is rounded over it. phi at one of its own
   declared jumps, and f at a declared jump, are evaluated one double inside the range.
4. **Steps longer than a lag.** If a delayed time falls into the current step, the step is implicit. Fixed-point
   sweeps start from the last interpolant, extrapolated (in the first step of a piece: from Euler's step), and stop when the change
   |dy| + (4/27) h |dy'| at the step's end is at most 1/8 in the error norm and, from the second change on, at most half
   the change before; after 4 sweeps h is halved.
   *The change bounds that of the cubic on the whole step:* in x = (t - a)/h two cubics with the same start values differ by
   dy (3x^2 - 2x^3) + h dy' (x^3 - x^2), and on [0, 1] the first factor is at most 1, the second at most 4/27 (at x = 2/3) in size.
   *The limit 1/8:* if every further sweep at least halves the change, the distance R to the solution of the implicit
   formula is at most the last change (all in the error norm with the weights of the last sweep). Write dk_i for the change of stage i up to that solution;
   dy = h (dk2/3 + 4 dk3/9) and dy' = dk4. The pair's estimate e1 (5) changes by h (6 dk2 + 8 dk3 - 9 dk4)/72 = dy/4 - h dy'/8, and (1/8)/(4/27) = 27/32, so
   **e1 is off by at most 27/32 R**. Steps aim at an estimate of 0.9^3 = 0.729, and 0.729 + (27/32 + 1) R <= 1 gives R <= 0.147. Rounding this down to 1/8 is
   our choice. As far as e1 goes, a step accepted with an estimate of 1 can be off by 1.23 tolerances in this sense. After a single change no rate is
   known; the premise is then assumed.
   *The second estimate has no such bound.* e2 changes by h (3 dk2 - 2 dk3)/36 = dy/4 - h dk3/6, and R contains dk2 and dk3 only as the sum in dy: with dk3 = -(3/4) dk2, dy is 0 and e2 changes
   by h dk2/8. So 1/8 is justified by e1 only. There is a bound with the size of f's coefficient: for one equation y' = c(t) y(t - L) + g(t), k2 and k3 of the
   last sweep come from the cubic before it, which is at most (last change) + R <= 1/4 away. So e2 is off by at most h (|c2|/12 + |c3|/18)/4 <= (5/144) h |c|, with c at stages 2 and 3
   and |c| the larger. That is no more than 27/32 of 1/8 if h |c| <= 3. *What follows:* a step can be rejected though both estimates of the implicit formula are <= 1, or
   accepted though its e2 is above 1. Measured (examples/settled.rs; only attempts whose further changes all halve):
   - whole runs, 40000 random equations of this form: of 1404845 settled attempts e2 was off by more than 27/32 R in 1002, by at most 0.023 tolerances; 43 needless rejections, 98
     steps accepted with an estimate above 1 at the solution of the implicit formula;
   - 400000 single steps built to settle with h |c| from 3 to 3000 (c changes sign between the stages), exact solution a polynomial: 27860 did settle, e2 off by up to 31 tolerances; 115
     needless rejections; 232 accepted with an estimate above 1, their true errors at most 1.26 tolerances (all 23401 accepted steps: at most 2.27);
   - 40000 such steps with free values of g: 183 of 11262 accepted steps had an estimate above 1. Here true errors have no limit, since the solution can grow by any factor inside
     the step: 1730 steps were wrong by more than 10 tolerances, but 1596 of them had both estimates of the implicit formula <= 1. Three stages can't see such a c (see "How far the
     error can be from the tolerance"). tests/numbers.rs keeps one, with max_step and initial_step set to 1: y(5) = -0.23 for -1064 at a tolerance of 1, status `Done`.

   *4 sweeps* are our choice: a first change of one tolerance, halved each time, is at 1/8 in the fourth. RESULTS.md has
   measurements: between 2 and 8 sweeps, and limits from 1/32 to 1, the error hardly depends on the choice, and the work changes by a
   factor of at most 1.7.
5. **Error control.** Two estimates of the error of a step are made from its four stages:
   - e1 = h sum (b_i - bhat_i) k_i = h (-5 k1 + 6 k2 + 8 k3 - 9 k4) / 72, the pair's own;
   - e2 = h (3 k2 - 2 k3 - k1) / 36, ours.

   A step is accepted if err, the larger of their two norms, is <= 1:
   - `Norm::Max` (default, MATLAB): max_i |e_i| / max(rtol Y_i, atol_i), Y_i = max(|y_i|, |ynew_i|);
   - `Norm::Two` (NormControl): |e|_2 / max(rtol max(|y|_2, |ynew|_2), atol_1);
   - `Norm::Rms` (SciPy): sqrt(mean((e_i / (atol_i + rtol Y_i))^2)).

   *Why two.* For y' = A y and Z = hA the stages give e1 = -Z^3 (1 + Z) y / 48 and e2 = -Z^3 y / 48 (multiply out; a unit test does it). So
   for y' = -L y the pair's estimate is 0 at h = 1/L, where the step returns 1/3 for exp(-1) = 0.368. This is not a rare accident: the rule for
   the first step ends exactly there for large L (it allows 100 h0, h0 = 0.01 |y|/|y'|), and with only e1 the default tolerances
   accepted an error of 104 tolerances. For a system some eigenvalue may meet h = 1/L at any step. e2 can't vanish so: if it is 0, then Z^3 y = 0, all later terms are 0
   too, and the step is exact.
   *What it gives.* The error of the step is sum_(k>=4) Z^k y / k! = Z (I + Z/5 + Z^2/30 + ...) (Z^3 y / 24), that is 2 Z (I + Z/5 + ...) times
   e2 up to sign. In a norm with |Z| <= 1 that is at most 2.5 |Z| times the norm of e2 (sum_(k>=4) 24/k! = 1.24). For one equation: at most
   2 |Z| times e2 for Z in [-1, 0], where the terms alternate and fall, and at most 1.24 times e1 for Z in [0, 1]. **So an accepted step with |Z| <= 1
   of a linear equation y' = A y is wrong by at most 2.5 tolerances** (one equation: 2), measured with the weights of that step.
   *Where the factor 1/36 comes from.* k1, k2, k3 have one combination, up to a factor, that is 0 for slopes linear in t: 3 k2 - 2 k3 - k1. 1/36
   makes its leading term that of e1 for y' = A y. For y' = g(t) it is then a quarter of e1 and decides nothing. *Price:* where e2 decides,
   steps of a decay are shorter by the factor (1 + Z)^(1/3), at 1e-3 about 0.86.

   Next h = h clamp(0.9 err^(-1/3), 0.2, 5), not larger after a rejection. After a step that a break or the end of a piece cut short, the length
   planned before the cut still counts unless err asks for a shorter one (our decision: a short step says little about the next).
   The first h: SciPy's rule for solve_ivp (one more call of f; there in the norm chosen here), or `initial_step`; never beyond the first break.
   `max_step`: default (tf - t0)/10.
   The smallest step from a is 8 eps |a| (next to 0: 8 times the least double). A stage time is rounded by at most eps |a| / 2, and the closest stages are h/4
   apart. In a step of 4 eps |a| that is eps |a|, so each stage is still at least as near to its own place as to its neighbour's. A rest that is longer than one smallest
   step may be halved, so the smallest step is twice that. (In a random search stages coincide up to 3 eps |a|: scripts/times.py.) Shorter steps occur only where less than
   two smallest steps are left before a break.
   A smaller `max_step` or `initial_step` is raised to the smallest step. If a step of the smallest length fails, the run ends with `StepTooSmall`
   (or `NonFinite`). From t0 = 0 with an f that is never usable after 0, a first step H is halved at most N = ceil(log2(H) + 1071) times (8 times the least double is 2^-1071; one time less where
   the last halvings, among the subnormal numbers, are rounded down to it): at most N + 1 attempts
   of 3 calls, 1 call at 0, and 1 for the rule of the first step. That rule gives H <= 0.01 (1/rtol)/1e-5, that is 1e6 at the default rtol: up to 3278 calls (3200
   for y = y' = 1). With `initial_step`, H can be (tf - t0)/10 < 2^1020.7 at the default `max_step`: up to 6280 calls; with a `max_step` as large as tf, H < 2^1024: 6289.
   An f that is usable but fails the error test can take longer, because a rejection may shorten a step by little more than a factor 0.9: y' = sqrt(t), y(0) = 0 with atol 0
   takes 5294 calls to t = 1, most of them near 0.
   A piece with less than 2h left is halved, not cut to a sliver.
6. **Events.** Zeros of g(t, y, Z) are looked for by a change of sign between consecutive mesh points and between the
   two sides of a break, then bracketed on the interpolant by bisection down to 4 eps max(|a|, |b|), 4 to 8 spacings of doubles (about 45 calls of g); the end
   on the far side is returned, so a restart there starts with the new sign.
   A zero at t0 is reported and never terminal; one found within 8 eps |t0| of t0 doesn't end the run either. If a direction is asked for, a zero at t0 is
   reported if g has the wanted sign at the end of the first step (our decision: before t0 there is nothing to compare with). After a terminal event the last step is cut there, and the
   solution before it is unchanged.

## Times that count as one
Two computed times are taken for the same if they are at most 8 eps S apart, S the largest magnitude met on the way. Rounding alone can put this much between them, in eps S:

| what | bound | largest found |
|---|---|---|
| two breaks, each a start plus up to three lags | 7: four inputs and three additions, half an eps each, twice (6 if both have the same start, whose rounding they share). Two starts: t0 and an earlier jump of phi | 2.3; 2.0 with the same start (scripts/times.py) |
| t - s and a declared lag, in `Past::value` | 5.5: 1 for the next double at a declared jump, 1/2 the caller's difference, 1 ours, 3 for a lag the caller writes as a sum (0.1 + 0.2 for 0.3) | 2.0 without such a sum (scripts/times.py) |
| t0 and a zero of g there | 5: 4 for the bracket, 1 for the rounding of t0 and of the constant in g | 4.0 for the bracket alone (tests/numbers.rs) |

8 covers all three, and breaks that are kept apart leave room for a smallest step. In a run continued with `prior` S starts anew: a break of the earlier run counts with its own size only.

## Input rules (`Error`)
Refused: n = 0; tf <= t0 or not finite; a lag <= 0, not finite, or <= 100 eps max(|t0|, |tf|) (t - L could not be told
from t); wrong lengths; rtol or atol negative or NaN; rtol = 0 together with an atol = 0; steps <= 0; y0 not finite;
a jump that isn't finite; more than `max_breaks` distinct breaks, after merging and with the
user's points before t0 (if the caller gave that bound; none by default); sizes over `max_stored` (the same); a prior solution with
another n, or whose range doesn't contain t0; a `Past::value` argument s later than t or not finite (up to 8 eps max(|t|, |s|) after the next double
after t, s counts as t; the next double is what f is told at a declared jump).
0 < rtol < 100 eps is raised to 100 eps (as in SciPy, which raises rtol = 0 too; here 0 stays 0), with `stats.rtol_raised` set.
An `Err` of a user function ends the run and comes back unchanged as `Error::User`.

## Output
`Solution`: a status, the steps (each with its own values and slopes at both ends), the breaks with their orders, the
events, counters. Statuses: `Done`; `TerminalEvent`; `Stopped` (by `on_step`); `MaxSteps` (attempts, if the
caller gave that bound); `StepTooSmall`; `NonFinite` (f gave NaN or infinity and no shorter step helped, or at t0 at once; y, y' or h y' above 1e300 count
as infinite, because the interpolant could overflow);
`NonFiniteEvent`; `MemoryLimit` (the caller's bound on stored numbers, none by default: 4n + 3 for each step, n + 2 for each event, a
prior solution's included). In all of them the part computed before is returned
and valid. Only `Done` means that tf was reached. A delayed value that isn't finite is passed on to f: it matters
only if f uses it.

`eval(t, side)`: t must lie in [start, end]. At a mesh point `Side::Right` (default in `eval_many`) gives the values
after a jump, `Side::Left` those before.

Cancel: `Problem::stop` is asked before every attempted step, at every halving in the search for an event, for every point whose breaks are being computed, and every 2^15
points while they are sorted and merged. When it says true, the run ends with `Error::Cancelled`.

**Pausing.** With `Options::pause` a run ends as `Paused` before the first attempt after its new steps and events have taken that many numbers (4n + 3 for a step, 2n + 19 for
an event); it may be exceeded by one step and 4 events for each event function. Given back as `prior`, with the same problem and options, it goes on: the steps, the events, the
counters and the calls of f, g and phi are those of a run that didn't pause, bit for bit (tests/pause.rs). `into_parts` and `from_parts` make plain arrays of a solution and
back. So a caller can bound the memory of each call, though nobody knows a run's length before.

**Continuing (`prior`).** The run starts from the prior solution at any t0 of its range; what lies after t0 is dropped,
and its breaks are kept. The start value is y0 if given, else the prior solution's value at t0 from the right: after a
jump of y there, and also if that run stopped at t0 without a step. The history argument is used only before the prior
solution's start. A run without a step keeps its start value and slope (perhaps not finite) as the values at its end
from the right.

## Claimed
- If phi and f are smooth between the declared points, the mesh values and the interpolant have global order 3 as the
  largest step goes to 0. Tested, and it is the known theory for continuous Runge-Kutta methods; no new proof.
- Every break up to order 3 is a mesh point. Every accepted step passed the test in 5 (and 4) on the values returned.
- With m = 0 it is the plain (2,3) pair with the second estimate.

## Not claimed
Any bound of the global error (see the next section); stiff problems (it works, with very short steps); events that come in pairs between
two mesh points; an event in a step at whose end g is NaN; `Past` with lags that are not in `lags`: their jumps are not tracked and only the error control sees
them (`dede` does the same).

## How far the error can be from the tolerance
The two estimates in 5 are a measure of the third-order terms of one step, not a bound for a nonlinear or time-dependent f; and errors of many steps add up. Measured:
- Define a step's defect as y1 - y0 minus the integral of f along the returned solution, in tolerances. It was at most 0.96 in the 800 runs of
  check/ on 400 random delay problems; the largest error of these runs was 6.0 tolerances. Those problems are mild. For y' = -L y, y(0) = 1, t from 0 to 3,
  it is up to 6.0 for L = 10, 30, 100 and 300; over all whole L from 10 to 300 up to 6.3 with `Norm::Max` and 9.5 with `Norm::Rms` (L = 61, tolerance 1e-7) (examples/margins.rs). Other fast decays have more: the same equation with L = 30, y(0) = 0.1, t from 0 to 4, both tolerances 1e-6 and `Norm::Rms` has 10.2.
  This is no bound.
- examples/margins.rs, y' = -L (y - s(t)) + s'(t), L from 0.1 to 300, 8000 problems at each of the tolerances 1e-3, 1e-5 and 1e-7: the error at the end was 0.2 to 1.1
  tolerances in the median and at most 3.0, that of the worst mesh point 1.8 to 2.1 in the median and at most 4.3. (With e1 alone: up to 309 and 1442.)

Problems that amplify errors have larger ones: the epidemic at the default tolerance is off by 0.17 with values up to 6 (RESULTS.md). **To check a result, solve again with a
tolerance 10 times smaller**, or set `max_step`.

Large times: the solver computes with t itself, so t - L and the mesh times are rounded to the spacing of doubles there. With t0 = 1.7e9 (seconds) the problems of
margins.rs, whose y' is up to about 300, had errors of up to 4.3 tolerances at 1e-3 and 3.4 at 1e-7. An error of about that spacing (2.4e-7 at 1.7e9) times |y'| is to be expected, whatever the
tolerance; counting time from t0 avoids it.

## Not done
Neutral equations, so also R's `lagderiv`; time- and state-dependent lags as a claim; tf < t0; complex y; stiff
methods (`dede` has them).

## Differences a user can see
From MATLAB (documentation only; MATLAB itself was not available, so meshes and last digits will differ):
1. At a break y' may have two values. Both are kept; `mesh` and `eval_many` give the right one (at the end there is only
   the left one, except after a run without a step: see Output).
   The delayed values and f are taken on the correct side; MATLAB's documentation says nothing on this.
2. Y_i is the larger value of the two ends of the step; the documentation writes only y(i). A second error estimate is used (Method 5), so there are a few more steps.
3. After an event that stopped a run, a restart does not report the same zero again unless g is exactly 0 there.
   The tutorial shows the zero twice when InitialY sets g to exactly 0; that is the same here.
4. y' at a point where an event stopped the run is the slope of the interpolant.
5. An unfinished run has a status; the caller turns it into MATLAB's warning.
6. isterminal and direction are fixed for a run.
7. The restart times printed in the dde23 tutorial for the Marriott-DeLisle problem (14.0, 24.9, 68.1, 75.7, 118.9) are
   not those of the equation printed there: this solver, a Runge-Kutta 4 with step 0.001 (scripts/marriott.py) and
   `dede` give 14.016, 24.493, 67.547, 75.181, 118.436, to 0.001. Its other printed values are reproduced.

From R's `dede`: `lagvalue(s)` for s < t0 is an error there and gives phi(s) here; the method has order 3, where
`dede` uses variable order up to 12, so at tight tolerances it needs many more calls of f (RESULTS.md).

## Cost
Calls of f in a run that is `Done`: 3 (steps + rejected + failed + sweeps), the counters of `Stats`, plus 1 at t0, plus 1 at each break between t0 and tf that has order 1 or is at a
declared jump, plus 1 for the first step's length if `initial_step` isn't given. Memory: 4n + 3 numbers a step.
A lookup starts from the last one for the same lag and falls back to binary search. Breaks for one seed: at most
C(m+3, 3).
