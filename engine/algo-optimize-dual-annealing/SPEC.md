# Dual annealing and basin hopping

Two random searches for a small value of $f:\mathbb R^n\to\mathbb R$ that lean on a local minimizer of the caller: `dual_annealing` in a box $lo_i\le x_i\le hi_i$, `basin_hopping` from a
start without bounds. Nothing is promised about how close `fun` is to the minimum. The result is a function of the answers of the callbacks, the options, and the numbers drawn from `source`, by the
rules below. They are the rules, and the order of the draws, of `scipy.optimize.dual_annealing` and `basinhopping` 1.18.1, except for the differences listed at the end. Each step and each decision has SciPy's value up to rounding, since
NumPy's exp and log aren't the C library's. A whole run can still take another path: the rounding error of a long step is large against a small box.

## Input and errors
| | dual annealing | basin hopping |
|---|---|---|
| start | `x0` in the box, or random | `x0` finite |
| box | finite, lo < hi, hi - lo at most half the largest f64 | none |
| temperatures | `initial_temp` > 0; `restart_temp_ratio` in (0, 1) | `temperature` >= 0; below 5.6e-309 it acts as 0, since 1/T is infinite |
| other | `visit` in (1, 3), `accept` < 1, `maxfun` >= 1 | `stepsize` from 0 to half the largest f64, `interval` >= 1, `target_accept_rate` and `stepwise_factor` in (0, 1) |

All numbers must be finite. The errors: `Shape` (no variables, or lengths that differ), `Bounds`, `Start` (`x0`), `Option` (any other parameter), `NotFinite` (no finite value of f at the start and at 1000 random points, or at those that `maxfun` allows),
`Source` (a uniform number outside [0, 1) or a normal one that isn't finite), `Memory`, `Cancelled` (a callback returned `None`).

## Dual annealing
**Law of the steps.** With $q=$ `visit` in (1, 3), a step at temperature T is $\sigma\, g_1/|g_2|^{(q-1)/(3-q)}$, with $g_1,g_2$ standard normal and
$$\sigma=\Bigl[\frac{\Gamma\bigl(\frac1{q-1}-\frac12\bigr)}{c}\Bigr]^{-\frac{q-1}{3-q}},\qquad c=\frac{\sqrt\pi\,(q-1)^{4-q}\,T^{1/(q-1)}}{2^{(2-q)/(q-1)}\,(3-q)}.$$
At q = 2 this is a Cauchy variable with scale T. For other q it has the tails of the visiting distribution of generalized simulated annealing (density of order $|x|^{-2/(q-1)}$), but isn't it.

**Temperature** in iteration k = 0, 1, ... of a cycle: $T_k=T_0\,(2^{q-1}-1)/((k+2)^{q-1}-1)$. Before an iteration with $T_k<T_0\cdot$`restart_temp_ratio` a new cycle starts (k = 0) from a random point.

**A start** (`x0`, or lo + (hi - lo) u in each coordinate): if f isn't finite there, up to 1000 random points are tried; without success the run fails with `NotFinite`; in a later cycle it goes on from the best point.

**An iteration** has 2n trials from the current point.
- Trials 0 to n-1 move all coordinates: a pair g1, g2 for each coordinate in turn, then two uniforms u, v. Steps above 1e8 become 1e8 u, those below -1e8 become -1e8 v.
- Trial n+i moves coordinate i alone: g1, g2, and only if the step is longer than 1e8 a uniform u, and the step becomes 1e8 u with its sign.
- A coordinate is taken modulo hi - lo into the box. If it is then less than $d=\min(10^{-10},(hi-lo)/1000)$ above lo, d is added. So only a start or a local search gives a point nearer than d to lo, up to rounding.
- If the value is less than the current one the trial is accepted. Otherwise a uniform u is drawn, and it is accepted if $u\le p$ and $p>0$, where $p=[1-(1-q_a)\,\Delta/T']^{1/(1-q_a)}$, or 0 if the bracket isn't positive,
  $q_a=$ `accept` < 1, $T'=T_k/(k+1)$. A value that isn't finite is never accepted.
- A value below the best one makes a new best point, which is reported (`Found::Annealing`). A start of a later cycle that is better than the best point is one too (`Found::Restart`). The start of the run isn't reported.

**Local searches**, unless `no_local_search`:
1. from the best point, if it was found in this iteration, or k = 0;
2. from the *chain point*, if there was no new best point and no such search for P iterations; P is 1000, and n after the first of these searches. Its result, or the point itself if the search found nothing better, is the new chain point. The chain point is the last trial accepted without improvement; after P idle iterations also the best current point
   (looked at after each trial that wasn't an improvement; the first such trial of the iteration always sets it if it is trial 0). The value that the search must beat is that of the last such look or search, as in SciPy; it needn't be the value at the chain point, and the caller's search is told so.

A result is used if it is finite, within the bounds and less than the value at its start; if it is below the best value it becomes the best and the current point, and is reported.

**The end.** `Completed` after `maxiter` iterations (over all cycles). `MaxEvaluations`: looked at after every trial, every local search and every start; so f is evaluated at most `maxfun` times by the annealing itself, and only a local search
can go beyond. `Stopped` if `Landscape::best` returns true. `fun` is the least finite value of all evaluations and of all local results used, and x is its point. `nit` counts finished iterations.

## Basin hopping
The minimizer is run from `x0`; its result is the current minimum. Then `niter` times:
1. If this is iteration i and i is a multiple of `interval`: the step size s is divided by `stepwise_factor` if more than the share `target_accept_rate` of the iterations (accepted so far, divided by i) was accepted, else multiplied by it.
   It stays as it is where 2s would overflow.
2. Each coordinate of the current minimum is moved by -s + 2 s u; the minimizer runs from there.
3. `Surface::test` is asked: `Force` accepts the step at once. Otherwise a uniform u is drawn, and the step is accepted if u <= p = min(1, exp(-(new - old)/T)) and p > 0 (at T = 0: if new <= old), if the minimizer succeeded or hadn't at the current minimum, and
   if the test said `Pass`.
4. An accepted step becomes the current minimum. It becomes the best one only if the minimizer succeeded there, and then if its value is less than the best or the best was no success.
   So the result is that of the first minimization if the minimizer never says that it succeeded, whatever it found later: a minimizer that always stops at a limit of its own makes all hops useless. SciPy does the same.
5. `Surface::hopped` is told, and may stop the run. If there was no new best minimum for more than `niter_success` iterations, the run ends with `NoProgress`.

A value or a point that isn't finite counts as value infinity without success. `success` says whether the minimizer succeeded at x; `failures` counts the runs in which it didn't; `nit` counts iterations begun. A step that the caller's test rejects isn't
the best even if its value is.

## Differences from SciPy 1.18.1
Each was seen by running it.
1. **`visit`** below 1.4: SciPy's product for $\Gamma(1/(q-1)-1/2)$ has the wrong sign in infinitely many intervals, and all steps are NaN there. These are the intervals from $1+2/(4k+3)$ to $1+2/(4k+1)$, k = 1, 2, ...: 1.286 to 1.4,
   1.182 to 1.222, 1.133 to 1.154, and so on towards 1. At T = 5230 its factors also overflow below about 1.012, and all steps there are infinite or NaN; from about 2.996 some steps are NaN. At 3, which its text allows, they are infinite or NaN. Here all of (1, 3) works, and 3 is refused.
   Where $\sigma/|g_2|^{(q-1)/(3-q)}$ alone overflows, SciPy's step is infinite also if the true one isn't; the cut makes the two the same in a run, unless |g1| is below about 1e-300. With `initial_temp` = 1e-310, `visit` = 1 + 1e-15 and `maxfun` = 5000 SciPy hadn't ended after 12 seconds; here such a run is an ordinary one.
2. **Not finite at the first point:** SciPy draws other points, but keeps this value as the best, and returns NaN if it was one. Here it doesn't count.
3. **A restart** that finds a point better than the best one: SciPy goes on from it but doesn't keep it as the best. Here it is kept and reported, and iterations without improvement count from there.
4. **`maxfun`** reached by a start: SciPy makes one evaluation more.
5. **Values that aren't finite.** Minus infinity is a minimum in SciPy, here not. In basin hopping SciPy accepts NaN as a step. Plus infinity with `success` counts there as a success, here as a failure; then `failures`, `success` and the acceptance of
   later steps without success can differ.
6. **Refused here, not there:** `x0` outside the bounds (or NaN), `accept` >= 1, `initial_temp` <= 0 (at -1 SciPy doesn't end), `visit` below 1 or above 3 (SciPy runs with 0.5, 3.5, 10 and infinity), `accept` minus infinity, `visit`, `accept`, `initial_temp` or `restart_temp_ratio` NaN, `initial_temp` infinite, hi - lo above half the largest f64, `maxfun` = 0. `maxiter` = 0 gives the start; SciPy doesn't end.
   In basin hopping: a `temperature` that is negative, infinite or NaN, an `x0` that isn't finite, a negative `interval`.
   Allowed here as there, against its text: `initial_temp` outside (0.01, 5e4], `accept` outside (-1e4, -5].
7. **A box narrower than 1e-7:** SciPy adds 1e-10 near lo whatever the width. In a box not wider than 1e-10 that puts every point at hi or beyond it, and in a wider one the lowest 1e-10 is never tried. Here the distance is at most a thousandth of the width.
   What stays, here as there: a long step modulo a width with few significant bits, such as a power of two, is often a multiple of it, and adds nothing. In a side of width $2^{-40}$ a fifth of the trials is at lo + d, at $2^{-60}$ nearly all are, and a minimum
   in that variable can be missed without a sign of it. Scale such a variable to a width near 1.
8. **u = 0** at probability 0: SciPy accepts, here the step is rejected (probability $2^{-53}$ a draw).
9. Basin hopping with `niter` = 0: `nit` is 0, there 1.
10. **Not here:** SciPy's local minimizer L-BFGS-B, with at most min(max(6n, 100), 1000) iterations in dual annealing (the caller's part); steps by a function of the caller in basin hopping; the counts of derivatives.

## Formulas
`visiting_step`, `temperature` and `acceptance` are public. The step is computed in logarithms, so none of its factors overflows on the way; the step itself is infinite where it is beyond the largest f64 (at T = 5230 one in a thousand at `visit` 2.9685, 6 % at 2.98, 99 % at 2.99), and is then cut in a run like any long one. Where only its factor
$\sigma/|g_2|^{(q-1)/(3-q)}$ is outside the range of f64, ln |g1| is added to the logarithm first: `visiting_step(2, 1e308, 0.01, 0.1)` is 1e307. `temperature` is `initial` $(2^{q-1}-1)$ divided by the denominator, or, where that product is below 2.2e-308 or beyond the largest f64,
`initial` times the quotient; so it is `initial` at step 0 up to rounding for every `initial` (`temperature(1e-310, 1 + 1e-15, 0)` is 1e-310). Results below 2.2e-308 have fewer digits, as all such numbers.
RESULTS.md has the errors of all three. Two limits, both of `acceptance`: it loses digits where $(1-q_a)\Delta$ is below 2.2e-308 (`acceptance(0.9999, 1e-320, 1e-320)` is 1, not 0.368), which takes rises near the least f64; and it loses digits as `accept` nears 1 (at $1-2^{-53}$ it can be wrong by 0.4), since the bracket is then 1 up to rounding.

## Cost
Apart from the callbacks O(n) per trial and step, and 4 vectors of n numbers. Between two calls of the caller's functions at most O(n) work is done, so they are where a run can be cancelled (`None`). No recursion, no panic.
All counts (`maxiter`, `niter`, `maxfun`, `nit`, `nfev` ...) are 64 bits wide, on wasm32 too, so a long run isn't cut off by them.
