# nu.ode-sdirk: stiff systems M y' = f(t, y) by TR-BDF2 and ESDIRK pairs of orders 4(3) and 5(4)

Left out: M that depends on t or y; banded or sparse matrices; events (use the dense output); consistent initial values (a bad start is refused);
other pairs of the paper; a mesh that must hit given times.

## User calls served
| Call | Here |
|---|---|
| MATLAB `ode23tb(f, tspan, y0, options)` | `solve` with `Pair::TrBdf2`. `tspan` of two elements: `Output::Steps`; more: `Output::Times`. `RelTol`, `AbsTol`: `rtol`, `atol`; norm: `Norm::Max`; `Jacobian` (function): `jacobian`; constant `Mass`: `mass`; `InitialStep` (an upper bound), `MaxStep` (default a tenth of the interval): `first_limit`, `max_step`; `deval`: `Dense::eval`; `Stats`: `stats` |
| MATLAB `ode23t`, `ode15s` on stiff problems | the same call; `Esdirk43`, `Esdirk54` for tolerances below about 1e-4 |
| SciPy | no such method in `solve_ivp`; `Norm::Rms` is its norm |

Differences from ode23tb: the interpolant is cubic Hermite and the error estimate is not filtered (below), so steps and output differ within the tolerance;
a failure is a `status`, not a warning; the tolerance of y_i is rtol |y_i| + atol_i, where MATLAB documents max(RelTol |y_i|, AbsTol_i): with half of each here, a step that passes meets that test too; f that is undefined at the end of a step makes the step smaller.

## Input
y0 in R^n, n >= 1; f; df/dy or none (then differences of f, n + 1 calls); M, n by n, constant, or none for the unit matrix; times in either direction, finite, |tf - t0| finite;
rtol in [0, 1], atol >= 0, each a number or n numbers, rtol_i >= 1e-14 where atol_i = 0. Anything else: `Err` (`Size`, `NotFinite`, `Times`, `Tolerance`, `Options`), nothing computed.
tf = t0: the start is returned, f is not called. Repeated times are allowed.

## Output
y at the ends of all steps, or at the given times (y itself where a time is the end of a step, else the interpolant); `status`; `reached`; the error estimate of each step in tolerances;
counts; with `dense` a function on the whole interval, None outside. If `status` is not `Done`, what was reached before is returned:

| Status | Meaning |
|---|---|
| `Done` | the last time was reached; every step passed the error test, and its iterations the convergence tests below (measured evidence, not a proof that they converged). It doesn't mean that an unknown far below its atol was followed: its size and sign can be lost ("Not claimed") |
| `StepTooSmall` | the step had to go below 16 rounding units of t |
| `NonFinite` | the same, the last failure being f, y or the interpolant not finite; or f(t0, y0) |
| `MaxSteps` | `max_steps` tries, if the caller gives that option (no limit without it) |
| `Ended`, `Cancelled` | `watch` or `cancel` of the problem said so |
| `JacobianNotFinite` | the caller's Jacobian |
| `Inconsistent` | M singular, y0 off the algebraic equations by more than a tolerance |
| `HigherIndex` | M singular, index 2 or more at the start, or a singular pencil; or a J too inaccurate to tell ("Singular M") |
| `Iteration` | only with `fixed_steps` |
| `User(E)` | the caller's f or Jacobian returned E |

**Steps as they come.** `watch` gets each step taken, with y at its end and the interpolant, and can end the run there (a terminal event). Then nothing is kept, and the memory of a run doesn't depend on its length.

**Stop.** `cancel` is asked at each step, at each output time, at each column of differences, after about 4 10^6 multiplications of a factorization, and at each pivot, null vector and row of T for a singular M; between two questions lie at most a few n^2 more, or one step's calls of f and solves.

## Definitions
Tolerance of y_i: w_i = rtol_i max(|y_i| before, after the step) + atol_i; inside the iteration, y before. Size of e: `Max` max |e_i / w_i|; `Rms` the root of the mean square.
**The default is `Max`** (the queue's entry says rms): with n unknowns, one bad one is divided by sqrt n in the mean; measured for n = 300, one active: error 1.2e-2 with `Rms`, 1.3e-3 with `Max`, at 1e-3.

## Method
Stages, i = 2..s (k_1 is k_s of the last step), g the diagonal coefficient:

    M z_i = h sum_(j<i) a_ij M k_j + h g f(t + c_i h, y + z_i),   M k_i = (M z_i - h sum_(j<i) a_ij M k_j) / (h g),   y_new = y + z_s.

M k_i comes from the stage equation, not from f(y + z_i): there an error of z_i would be multiplied by the size of J. With M singular k_i itself (needed for the estimate and the interpolant) follows
from the same recursion without M. It needs k_1 of the first step, whose algebraic part is unknown: there the slope at 0 of the parabola through y, stage 2 and the end is used. An error in
the algebraic part of k_1 doesn't reach k_s: the last entry of the solution of A k = 0 with k_1 given is 0 when R(infinity) = 0.

| `Pair` | stages | orders | g | f called up to |
|---|---|---|---|---|
| `TrBdf2` | 3 | 2, estimate h^3 | 1 - sqrt(2)/2 | t + h |
| `Esdirk43` = ESDIRK4(3)6L[2]SA | 6 | 4, h^4 | 1/4 | **t + 1.04 h** |
| `Esdirk54` = ESDIRK5(4)7L[2]SA | 7 | 5, h^5 | 23/125 | **t + 1.04 h** |

So the two ESDIRK pairs call f beyond tf. If f ends or jumps at tf, use `TrBdf2` (else: over 1000 tiny steps, or `NonFinite`; tests/traps.rs, `calls_of_f`).

**Interpolant.** `TrBdf2`: cubic Hermite, local error h^3 at worst. The others: the paper's polynomials of degree 4 (Appendix B). For 5(4) these don't end at y_new: their weights at 1 are other weights of order 4,
off from b by up to 0.17. We add x^5 (b - b*(1)). The difference satisfies all conditions to order 4, so the order stays and the interpolant is continuous. The paper's eq. (59) states b*(1) = b, which its own table for 5(4) contradicts.

**Newton.** (M - h g J) d = residual; J at the start of a step, kept while the rate is below 0.15. First guess: the last interpolant, extended to at most x = 3; else c h k_1; if f is not finite there, the iteration starts once more from y. At most 10 iterations.
kappa = 0.03 tolerances, and 3e-4 if M is given: what is left in an algebraic equation enters the error estimate times a constant that no smaller h reduces. The constant is moderate: errors of one tolerance in every stage give at most |d A^-1|_1 = 2.6, 5.1, 4.0 (in the order of the table; k_1 taken as exact; tools/estimates.py). So 3e-4 is stricter than this needs; it is kept because diode circuits of index 1 fail with 3e-3 (`rectifiers_loose`).
Rate q: the largest |d_new| / |d_old| since J was formed or an iteration failed. (One ratio alone can mislead: after a bad guess the first was 0.005 where the true rate was 0.5.) A stage is accepted if all hold, after at least two iterations:
1. q < 1, |d| <= 0.03 and |d| q / (1 - q) <= kappa;
2. the same unknown by unknown, with the unknown's own rate (an unknown that hardly moves is far from its solution);
3. no residual stands still: each one has halved since the last iteration, or is below kappa |M| w, or is rounding.
Or, also after one iteration: all residuals are rounding and |d| <= kappa.
Tests 2 and 3 are there for wrong Jacobians and for f that grows by orders of magnitude within a tolerance (Traps). *Rounding* is measured, not estimated from |J| |y|, as J can be far too large: f is called again (at most twice) at y + z moved by up to 8 eps in each unknown; a residual counts as rounding if it is at most 4 h g times
the change of f plus 10 eps times the size of the terms q, M z, h g f.
If it fails: J again if it is old; else h/4 and iterations that start from y instead of the extrapolated guess, and J again with the next increment of the cycle below.

**Differences.** Increment of y_j: the larger of 0.01 w_j and sqrt(eps) |y_j|, in the direction of y'_j. When the iteration fails with a fresh J, 0.01 becomes 1e-4, 1e-6, 1 (with 1.5e-6 |y_j|), 0.01 in turn: far below its tolerance y_j needs small increments (Robertson at t = 1e9: y_2 = 1e-13, atol 1e-6), beside large constants big ones. The small ones stay until the next failure, those of a whole tolerance serve one step only:
kept, they turned exponentials into slopes of 1e80. If f isn't finite there, the other side, then 1/100 and 1/10^4 of it. A column that can't be found stays 0; the iteration must then converge without it.

**Error estimate.** |h sum d_i k_i|, d = b - b^; for `Esdirk43` the larger of two (below). *Not filtered* by (M - h g J)^-1, against the queue's entry, for two reasons:
- The filter hides errors. On one step of y' = z y, on a grid with |z| = 0.03 to 1e4 in the left half-plane (tools/estimates.py), the ratio error/estimate is at most 1.02 for `TrBdf2` (filtered 1.6), 6.5 for `Esdirk54` (filtered 5300, as the filtered estimate goes to 0 where the error doesn't).
- It hides the error between the steps. y' = -1e6 (y - cos t) - sin t at rtol 1e-6: filtered `TrBdf2` takes 21 steps, is right at their ends, and between them wrong by 6700 tolerances with status `Done`; unfiltered 470 steps and 0.2 tolerances.
On the ordinary problems of RESULTS.md the number of steps is the same within about 10%. The estimate stays bounded because k comes from the stage equations. The price: many steps on solutions that a stiff term only tracks.

**The second estimate of `Esdirk43`.** The paper's b^ has R^(z) = O(1/z), like b, so on fast oscillations, which the step damps away, both vanish together: at z = 1e4 i the error is 1, the unfiltered estimate 3e-5, and it never exceeds 0.006 for negative z.
A small fast oscillation beside a large slow unknown would be wiped out unseen. A second d solves the six linear equations sum d_i c_i^m = 0 (m = 0, 1, 2), sum d_i c_i^3 = -6/1000 (as the paper's), and
z sum d_i k_i(z) -> 1 for z -> infinity (two equations: no term in z, constant 1), k(z) = (1 - z A)^-1 e. It satisfies the third-order conditions, as sum d_i a_ij c_j = sum d_i c_i^2 / 2. error/estimate with both: at most 3.1, and at most 0.85 where the estimate is below 0.01.

**Step size.** h_new = 0.9 h e^(-0.7/p) e_old^(0.4/p), e the estimate, but at least 1e-4, p = 3, 4, 5, factor in [0.2, 5] (after a failure at most 1; between 1 and 1.15: unchanged, to keep the factors); after a rejection 0.9 e^(-1/p), at least 0.1. The controller's characteristic
polynomial x^2 - 0.3 x - 0.4 has roots 0.8 and -0.5. The last two steps are halves of the rest if one would be too short. h is recomputed as the difference of the doubles t_new and t. Default `max_step`: |tf - t0| / 10.

**The start.** First step: the smallest of |tf - t0| / 1000, (|y''|)^(-1/2) with y'' = M^-1 (J y' + f_t) in the tolerance norm (the second-order Taylor term is half a tolerance), and a tenth of (|y_i| + 1000 w_i) / |y'_i|. For y' = -L y the second of these gives h L = sqrt(rtol + atol / |y|): 0.03 at the defaults for y = 1, but 0.32 at rtol 0.1, and 10 for y = 1e-8, which is then within its tolerance.

**Singular M** (a pivot below 100 n eps after dividing rows by their largest entries, complete pivoting). V, W: bases of the null spaces of M and M^T; T = W^T J V. The pencil has index 1 exactly if T is regular [the block of the algebraic part in Kronecker's form]. Entries of T below 1e-6 of the size of
their terms are 0, and pivots of the scaled T below 1e-6 mean `HigherIndex`. The correction -V T^-1 W^T f of y0 must be at most one tolerance, else `Inconsistent`. The slope for the first guesses is that of one linearised implicit Euler step of 1e-12 of the interval, and the first step has no bound by y''. Both tests are made at t0 only. They are numerical: of 400 random dense pencils of index 2 and 3, 1 (index 2) was let pass;
a pencil of index 1 with a scaled T of condition above 1e6 can be refused. Only rows are scaled: a regular M with columns of very different size, as [[1, 1e-16], [1, -1e-16]], counts as singular (it can't be told from rounding) and is mostly refused. Rescale the unknowns, or divide by M.
With J by differences a system of index 1 is also refused as `HigherIndex` if the atol of an algebraic unknown that starts at 0 is about 1e-14 or less beside terms of size 1: the increment, 0.01 atol, is lost in them. Example: Robertson with y1 + y2 + y3 = 1; at 2e-14 two pairs end with `StepTooSmall`. Give J (`Done` at 1e-14; at 1e-15 and below `StepTooSmall`, as rounding alone is above the tolerance), or a larger atol for that unknown: 1e-16 for y2 alone works.

**Linear algebra.** LU by rows with partial pivoting after dividing each row by its largest entry. Cost: n^3/3 multiplications per factorization, one per change of h g J; per stage and iteration one call of f and about 2 n^2. Zeros below a pivot are skipped, so a banded J is much cheaper than a full one. Memory in numbers of 8 bytes, M included: 2 n^2 without M, 4 n^2 at the start with a regular M and 3 n^2 after it, 4 n^2 + 2 d n + d^2 at the start with M of rank n - d; and the output.

## Proved (check/, exact arithmetic over Q(sqrt 2))
- TR-BDF2 and the main 4(3) method satisfy all order conditions, stage order 2 and row sums exactly; the 5(4) method and both b^ of the paper up to 1e-24 (the paper's fractions are rounded). The doubles in src/, with the dense output and the second estimate, satisfy them up to 1e-13.
- A-stability: |Q(iy)|^2 - |P(iy)|^2 = x^m p(x), x = y^2, with p > 0 for x > 0 by Descartes' rule on a subdivision, and g > 0; R(infinity) = 0. Exact for the first two; for 5(4) after dropping coefficients below 1e-24.
Not in check/, but computed in 50 digits (tools/tableau.py): the paper's dense output satisfies the conditions of order 1 to 4 up to 1e-24.
These are statements about the formulas, not about rounding in a run.

## Measured, not proved
- Orders 2, 4, 5 and estimates 3, 4, 5; local errors of steps against Radau IIA on six problems and, for van der Pol 1000, 40 tolerances from 1e-3 to 1e-5: at most 1.1 tolerances for `TrBdf2` and 0.9 for `Esdirk43`, but 7.9 for `Esdirk54`. On a relaxation problem of our own with jumps (tests/traps.rs, `relaxation`), 20 tolerances from 1e-3 to 1e-4: 1.1, 0.9 and 13.9. **For `Esdirk54` 153 has been seen**, with an estimate of 0.26: a jump of FitzHugh and Nagumo's equations (tests/traps.rs, `fitzhugh_nagumo`), where the estimate passes through 0; it is the method's own error. Where single steps must be trusted, use `Esdirk43` (1.1 at most, there and here). A stirred reactor (tests/traps.rs, `reactor`) 10.7 at the defaults, 16 at 1e-4/1e-6, 22.4 at 1.8e-5/1.8e-8, in one or a few steps of a run; the other pairs at most 1.5 in the review's search; at most 0.81 found by hill climbing over damped oscillators; every error/estimate ratio above (a grid).
- `Done` means that each step's estimate passed. That is evidence, not a bound.

## Not claimed
- A bound of the global error. Local errors add up: with `TrBdf2` the global error goes like tol^(2/3), so in tolerances it grows as tol^(-1/3) (van der Pol 1000 at 1e-6: 40 tolerances at the end). Use `Esdirk43` or `Esdirk54` for small tolerances.
- The classical order on stiff problems. Prothero-Robinson with L = -1e6: order 2 for all three pairs.
- That features narrower than the steps are seen: with default options up to about **6% of the interval**, with `Done`. y' = -L (y - pulse), square pulses at many places (the review's runs): `TrBdf2` missed 54 of 450 at 5%, 4 at 5.8%, none from 6% on; `Esdirk43` and `Esdirk54` none from 4.5% on, but 37 and 31 of 60 at 1%. Day and night in a 30-day run (measured before the last changes): 3% error. Give `max_step`, or split the interval at known times.
- **The size, or even the sign, of an unknown that was far below its atol and then grows.** It can end near 0, or on another branch with the other sign, with `Done`; the start need not be small. Each step is within its tolerance, so nothing in the run shows it. Two families, default options:
  - y' = L ((t - 0.3) y - y^3), t in 0..1, L from 200 to 1e4, y(0) from 0.001 to 0.5: y falls to 1e-10 or less and grows again. Wrong sign at the end in 14 of 28 runs (`TrBdf2`), 2 (`Esdirk43`), 13 (`Esdirk54`); for L = 500, y(0) = 0.5 `TrBdf2` gives -0.836 for +0.836. SciPy's Radau has it too (14 of 28); BDF and LSODA mostly stay near 0 (23 and 22 of 28; BDF has one wrong sign, the others are right).
  - y' = L (y - y^3), y(0) from 1e-9 to 1e-5, L from 100 to 1e6: near 0 instead of 1 in 6, 2, 2 of 25 runs, and -1 in one (`Esdirk43`, L = 1e4, y(0) = 1e-9).
  - *What helps* at rtol 1e-3 or below: atol of that unknown a hundredth of its smallest |y| on the way, or 0 (steps shrink if it passes through 0). On both families the smallest |y| itself was enough for the sign (all right), but not always for the size: a laser that switches on (n' = L (N - 1) n, N' = 2 - N - N n; 48 runs a pair, rtol 1e-3) had n off by over 10% in 24, 25, 4 runs with atol = smallest n, in 12, 6, 0 with a hundredth of it or 0. At rtol 1e-2 it isn't enough for the sign either: y' = L (g(t) y - y^3) with random oscillating g gave `TrBdf2` 16 wrong signs in 1500 runs, none with a hundredth or 0. On the first family solving for ln |y| helps too. *What doesn't* (first family, wrong signs of 84): atol merely small (24 at 1e-12, 6 at 1e-100, 21 at 1000 times the smallest |y|), rtol 1e-8 (32), `max_step` 1e-2 (18, and 2 that end near 0) or 1e-3 (7).
  - **Also when only a difference of large unknowns is small**, where nothing is below its atol and atol = 0 doesn't help: two competing cells u, v = z +- x with x' = L ((t - 0.3) x - x^3), z about 1: the wrong cell won in 7, 1, 6 of 12 runs, with atol = 0 in 7, 0, 4. Use the difference as an unknown.
- That a run stops at the end of a solution. y' = -1/y^2 ends at t = 1/3 with y = 0; at 1e-2/1e-3 some runs step over it and continue on the negative branch.
- The right branch where the problem has an unstable one: the last point is such a case. A titration (tests/circuits.rs) and its variants, 69768 runs, all took the stable branch.
- Answers where doubles can't determine an algebraic unknown. A bridge rectifier of index 1 with a floating source: when all diodes block, conductances near 1e-17 stand beside 0.1; it mostly ends (34 of 36 runs) with `StepTooSmall`, `NonFinite`, `HigherIndex` or `MaxSteps`. With 1 MOhm to ground all runs are `Done`.
- That a diode circuit always ends with `Done`: 1 of 46656 runs of the scan in RESULTS.md, and 2 of 13572 with other values, stopped with `StepTooSmall` (index 1, 1e-2/1e-4, J by differences). It also happens at the defaults: a transistor stage of index 1 with a square wave, `Esdirk43`, 1 run of the review's 18396.
- Anything after an index change inside the interval, or for index 2 and above that the test lets pass.
- atol_i = 0 for an unknown that passes through 0 slowly: the steps shrink there.

## Traps
Tests for: exponentials in f (diode circuits, |y| bounded by the source; an earlier version returned `Done` with 1e17 V because of a residual taken for rounding); a stage left off an algebraic equation (transistor amplifier); first step that jumps a decay; fast oscillation damped unseen; iteration accepted under a wrong Jacobian (single entries or rows times 0, -1, 0.1 to 1e12: 288 runs, none `Done` with more than 5.1 tolerances; before test 3 one ended `Done` off by 1e25); differences beside a constant of 1e10 or at the
edge of the domain; tf = t0, backward, intervals of 1 and 20 rounding units, t0 = 1.7e9; output times on, between and next to the ends of steps; NaN and infinity, unset entries of f; blow-up; interpolation error of an algebraic unknown; a start off the constraint by 0.9 and 1.1 tolerances.
Not every guard has a test that fails without it: RESULTS.md, "Planted faults".
If `status` is `MaxSteps` after a wrong Jacobian, the part returned has the sum of many small errors (up to 227 tolerances seen).
