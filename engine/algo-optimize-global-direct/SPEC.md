# nu.opt-global-direct: global minimisation in a box

Four routines that minimise f over a box [l, u] in R^n, and the pieces they are made of. Two of them search and prove nothing; two return a proved enclosure of the minimum. Every result carries a `claim` that says which.

| Routine | Needs | `claim` |
|---|---|---|
| `direct`, `direct_polished` | values of f | `NoCertificate` |
| `multistart` | values of f | `NoCertificate` |
| `certified` | f as an expression (`Tape`) | `Enclosure` |
| `piyavskii` | n = 1, values of f, a Lipschitz constant | `Enclosure`, given the constant and `f_err` |

**What the engine had before.** No global search of any kind. `lib/scipy/optimize.py` had local methods and differential evolution; `scipy.optimize.direct` there now calls this pack (`direct_watched`, with SciPy's rules for when to stop in the binding). `engine/sym/src/interval.rs` is an internal interval type for one variable that assumes an accuracy of the platform's `exp`, `sin`, ...; this pack has its own kernels with proved bounds instead.

## Input common to all

- n >= 1; all four are meant for n <= 10, but no number of variables is refused.
- Bounds finite, l_i <= u_i. l_i = u_i fixes the variable. l_i > u_i is `CrossedBounds(i)`, NaN or infinity is `NonFiniteBound(i)`, different or zero lengths are `Shape`.
- Options out of range are `BadOption(name)`; a budget has no upper end, since what a run takes is the caller's to say; the one `TooLarge` is a Halton index that would pass 2^64 - 1:

| Routine | Ranges |
|---|---|
| `direct` | `eps` >= 0; `volume_tol`, `side_tol` in [0, 1]; `f_rtol` >= 0; `max_evals` >= 1 |
| `polish` | 0 < `step` <= 1/2; 1e-14 <= `step_tol` <= 1/2; `max_evals` >= 1 |
| `multistart` | `samples`, `max_rounds`, `max_evals` >= 1; 0 < `keep` <= 1; `sigma` > 0; `merge_tol` in [0, 1]; `skip` + min(samples max_rounds, `max_evals`) <= 2^64 - 1 |
| `certified` | `f_tol` >= 0; 0 < `x_tol` <= 1; `max_boxes` >= 1 |
| `piyavskii` | L, `tol`, `f_err` >= 0; `max_evals` >= 2, also when a = b |

- **Memory.** It grows with the evaluations or boxes made, not with the budget. Runs of `direct` with max_evals (n + 3) = 1e8, of `certified` with max_boxes (n + 4) = 7e7 and of `piyavskii` with 1e7 evaluations took between 0.6 and 1.7 GB (n = 1, 10 and 64, 64-bit machine). A long list of thrown-away boxes (`keep_discarded`) comes on top, about 130 bytes per box for n = 1. When a list that grows with the budget cannot be enlarged the answer is `OutOfMemory`; the small blocks allocated for single points and boxes are not guarded, so a process that has nothing left can still abort there.
- `cancel` is called before every evaluation in `direct`, `polish` and `piyavskii`, for every sample point and every step of a cluster in `multistart`, and for every box examined and every box taken from the queue in `certified`. `true` gives `Cancelled`. A single evaluation of f is never interrupted, nor is the work on one box in `certified`. That is short for ordinary expressions, but not for long tapes with sin or cos beyond 2^20 (section 4) and `second_order` in many variables: one box took 27 s, on a busy machine, with 1000 such sines of the sum of 64 variables.
- No function panics (running out of memory apart, see above). A panic of the caller's f passes through.

## 1. `direct`

Jones, Perttunen and Stuckman (1993), section 4; the locally biased form of Gablonsky and Kelley (2001) as Jones and Martins (2021), section 3.2, describe it.

The free variables are scaled to [0, 1]. A rectangle has sides 3^(-k_i) and centre (p_i + 1/2) 3^(-k_i) with integers k_i, p_i, so its size class is an integer and does not depend on rounding. One iteration:

1. **Selection.** Rectangle j is divided if some K > 0 has f_j - K d_j <= f_i - K d_i for all i, and f_j - K d_j <= f_min - eps |f_min| (Definition 4.1). d is the distance from the centre to a vertex (`HalfDiagonal`) or half the longest side (`LongestSide`). The set is found from the lowest value of each class by a lower convex hull; points on an edge of the hull belong to it, as the "<=" in the definition says. The comparisons of slopes are in doubles: a rectangle whose value lies on an edge up to rounding may fall to either side. Values that tie exactly in the reals need not tie in doubles, so the counts can differ from those of an exact computation; separable functions, which give many such ties, are the usual case.
2. **Ties** in one class: `All` divides every one (the definition), `First` the one sampled first.
3. **Division.** For every longest side i, f is sampled at c + delta e_i and c - delta e_i, delta a third of that side. The sides are cut in the order of min(f(c + delta e_i), f(c - delta e_i)), smallest first, equal ones by index.

The rectangles chosen in one iteration are divided in the order of size, smallest first, and in one class by the order of sampling. That order matters only for `First` and when `max_evals` ends an iteration early.

`original()` is `HalfDiagonal` with `All`; `locally_biased()` is `LongestSide` with `First`. Both have eps = 1e-4 and divide all longest sides.

- Sample points are measured from the nearer end of [l_i, u_i]. In a box symmetric to 0 they are exact mirror images, so ties caused by symmetry stay ties.
- **Failed points.** A value that is not finite marks a point where f failed. Such a rectangle competes with the value v + 1e-6 |v|, v the lowest good value among centres in the box around it with doubled sides (membership decided in integers), or with f_max + 1 if there is none (1 if no value is good yet). These values follow every new sample. The rule is Gablonsky's as Stripinis and Paulavicius (2022), section 2.3, give it, with |v| in place of v, so that the stand-in is never below v. No failed point is ever returned; if all fail the error is `NoFeasiblePoint(evaluations)`.
- **Stops:** `KnownMinimum` (f - f* <= f_rtol |f*|, or <= f_rtol if f* = 0), `Volume`, `Side`, `Iterations`: tested between iterations, as in the paper. `Evaluations`: `max_evals` is never exceeded, and an iteration may end early for it (it counts in `iterations` if it divided a rectangle). A rectangle is divided wholly or not at all, and the run ends at the first one that does not fit, so up to 2n - 1 evaluations of the budget can stay unused. `Resolution`: rectangles whose longest side is 3^(-33) (1.8e-16) are not divided, and none other is left; with a free variable no budget reaches that, so in practice it means that every variable is fixed. In many variables the default `volume_tol` = 1e-16 stops very early: for n >= 34 already when all sides of the best rectangle have been cut once. Set it to 0 there, which switches this stop off.
- **Output:** the best point and value, the rectangle around it with its volume and longest side as fractions (the volume is a double: once the cuts of the rectangle add up to about 679, possible for n >= 21, it is below the smallest double and given as 0), counts, and `coverage`: the largest half diagonal left, in scaled units. Every point of the box is within `coverage` of a sampled one (the rectangles cover the cube). Without further knowledge of f this gives no bound on the minimum.
- **Cost:** O(classes) per iteration, at most 34 n of them, and O(n + log N) per evaluation. Memory: 9 n + 24 bytes of data per evaluation, plus the spare room of growing lists. With failed points: O(N n) per failed point sampled or divided, and O(failed points) per iteration.

`direct_watched` is `direct` with a function of the caller's asked before every iteration, after the stops above: it is given the best point and value, the counts, and the volume, the longest side and half the diagonal of the best rectangle, and may end the run (`Watch`). It changes nothing else.

`potentially_optimal(points, fmin, eps)` is the selection step alone.
`direct_polished` runs `direct`, then `polish` from its best point with that rectangle's longest side as first step (at most 1/2, at least `step_tol`). If f does not repeat its values and has no finite one when `polish` asks again at that point, the second result is that point with its value from `direct`, `evals` = 1 and `converged` = false.

**Differences from SciPy's `direct`:** `max_evals` is a hard limit (SciPy's `maxfun` is approximate); `side_tol` compares the longest side itself, SciPy's `len_tol` the same in the locally biased form (its documentation says half of it) and half the diagonal in the original form; l_i = u_i is allowed; stops are tested between iterations. The evaluation counts of `original()` are those of Jones et al., which SciPy's are not (RESULTS.md).

## 2. `polish`

A descent that uses values only and stays in the box; it works in scaled units. With step h it samples x +- h e_i (cut at the bounds) and takes differences (parabola through three points, one-sided at a bound or next to a failed point). It then tries a projected quasi-Newton step: BFGS on the coordinates not held at a bound, step halved up to 11 times until f drops by 1e-4 of the predicted amount (Bertsekas 1982). The lowest point seen becomes the next x. If none is lower, h is divided by 4.

`converged` means: the last poll, at step `step` <= `step_tol`, found no lower value at the points it sampled, which are x +- step e_i in scaled units, cut at the bounds and computed in doubles. That is all it means. (If x0 has no exact image in the scaled cube, as 0.3 in the box [-1e16, 1e16], the points lie around another point near it.) The bounds themselves are reached exactly. If every variable is fixed there is nothing to poll: `converged` is true and `step` is 0. It is no proof of a local minimum: descent directions between the axes can remain at a kink. f(x) never exceeds f(x0).

## 3. `multistart`

Rinnooy Kan and Timmer (1987), part I, with single linkage (section 3.2). Round k adds N points of the Halton sequence in the bases 2, 3, 5, ... (from index `skip`). The best ceil(keep k N) points form the reduced sample. Clusters grow around the local minima known before the round that are not above the reduced sample's worst value, lowest first; then around the lowest point not yet in a cluster, from which one local search (`polish`) is made. A point joins if it is within r_k of a point of the cluster, in the unit cube:

r_k = pi^(-1/2) (Gamma(1 + n/2) sigma log(kN)/(kN))^(1/n)   (their (39), with m(S) = 1).

Two results of local searches are the same minimum if no scaled coordinate differs by more than `merge_tol`. A result is compared with the list when its search ends; if it is lower than the entry it joins, the entry moves to it, and the list is not compared again. So two entries can end closer than `merge_tol`, and w then counts one too many. This was seen with searches cut short by `max_evals` and a coarse `merge_tol` (test `minima_may_come_closer_than_merge_tol`). With w minima and t points in the reduced sample the search stops when w (t - 1)/(t - w - 2) < w + 1/2 (`expected`, their (15)); `unseen` is w (w + 1)/(t (t - 1)), their (16); both are infinite if w = 0. `searches` counts the local searches that ended in a minimum, `members` the points of the last reduced sample in its clusters.

**Budgets and the best value.** `Evaluations`: `max_evals` is never exceeded. If it ends the sampling of a round, the points of that round are not clustered, and `reduced` and `distance` are those of the round before (0 and NaN in the first round). The first entry of `minima` is always the lowest value found: if a sampled point is lower than the result of every search, or no search ended, that point is put first with `searches` = 0 and `converged` = false, and does not count in w. This happens when the budget ends before the first search, and when single linkage gives a low point to the cluster of a higher minimum. `NoFeasiblePoint` is returned only if no value at all was finite. An entry with `converged` = false is where a search ran out of evaluations, not a minimum.

`halton(i, n)` is within 2^-51 of the exact fractions for every i, and below 1. `critical_distance(n, m, sigma)` is NaN for n = 0, n >= 2^32, m = 0 and sigma < 0.

**What is not proved.** The paper's theorems are for uniform random points, sigma > 2 (or > 4), minima in the interior, and k to infinity. Here the points are not random and starts near the boundary are allowed, so neither they nor the Bayesian expectations apply strictly. The rule is a stopping heuristic. The default sigma = 1 is outside the theorems: on the nine test functions it finds more minima than sigma = 4 on seven and as many on two, always at a higher cost (RESULTS.md).

Cost: the evaluations, plus O(N k log(N k) + R^2 n) in round k for R points in the reduced sample.

## 4. `certified`

f is a `Tape` of +, -, *, /, integer powers, real powers, sqrt, exp, log, sin, cos, abs, with constants that are doubles, enclosures (`Iv::pi()`) or decimal literals (enclosed, not rounded). The domain is that of real functions: division by 0, log of x <= 0, sqrt of x < 0, x^p for x < 0 (or x = 0 and p <= 0) are undefined, and the integer power x^0 is 1 for every x (the real power with p = 0 only for x > 0). f is minimised over the points of the box where every node is defined. (`x/x` is undefined at 0.)

**Theorem.** Let D be the points of the box where f is defined. Then
(a) `lower` <= inf over D of f <= `upper`;
(b) f(`x`) <= `upper` if `x` is not empty;
(c) every global minimiser in D lies in one of `boxes`, and f >= `bound` on the points of D in that box;
(d) if D is empty the result may be `Undefined`; `Undefined` is returned only if D is empty.
For constants given as enclosures this holds for every choice of the constants in them.

*Proof.* All interval operations contain the exact range (below), so the natural extension bounds f on the defined points of a box and `enclose` reports truthfully where f is defined, locally Lipschitz (no root or real power whose argument reaches 0), or twice continuously differentiable (also no absolute value whose argument reaches 0). `upper` only takes values of the enclosure at single points where f is certainly defined: (b). A box or part of a box is dropped only for one of these reasons.
- *Undefined:* some node is undefined on the whole box.
- *Bound:* its lower bound exceeds a proved value of f, so it holds no minimiser and no value near the infimum. The bound is the natural extension or the mean value form f(c) + sum G_i (x_i - c_i). For the latter, on the segment from c to x every node is a Lipschitz function of the parameter, hence differentiable almost everywhere. There the chain rule holds with a slope in [-1, 1] for |u| where u = 0 (then u' = 0 or the set has measure 0), so the derivative lies in sum G_i (x_i - c_i), and f is the integral of it.
- *Monotone:* 0 is not in G_i on the closed box. Say G_i > 0. By the same argument f increases strictly along x_i in the box, so a minimiser in it has x_i at the lower end. If that end is not l_i, the point has neighbours outside the box; near it the slopes are arbitrarily close to G_i (each node is smooth there or its slope set already has both one-sided slopes), so f is lower just outside. That contradicts minimality. So only a face on the boundary of the search box is kept. f is continuous on the closed box, so its infimum there is attained; if it equalled the infimum over D the point would be a global minimiser and lie in what is kept.
- *Concave:* the second derivative along x_i is negative on the closed box. At a minimiser with l_i < x_i < u_i it would be >= 0. So minimisers have x_i in {l_i, u_i}, and those faces are kept.
Cutting a box keeps both closed halves, so (c) holds. For (a) and (d) let D be non-empty and take points of D whose values tend to inf f (perhaps not attained, perhaps -infinity). There are finitely many boxes at the end, kept or dropped, and they cover the search box, so one of them holds infinitely many of these points. It was not dropped as *undefined*, since it meets D, nor by its *bound*, which lies above a value of f and below the values at these points. If it was dropped as *monotone* or *concave*, f is continuous on it, so the infimum is attained there, and by (c) such a minimiser lies in a kept box. In each case some kept box has a bound <= inf f. So `lower`, the least bound of the kept boxes, satisfies (a), and there is a kept box whenever D is not empty: (d). []

Boxes are taken by lowest bound, cut in the middle along the variable with the largest width of G_i (x_i - c_i) (rule C of Ratz and Csendes 1995), or along the relatively widest side once the bound is good enough, or when the side to be cut is relatively below 1/1000 of the widest. A first `upper` comes from `direct` (locally biased) and `polish` (`step_tol` = 1e-10) on double values, each with at most half of `start_evals` (rounded up), then is proved in interval arithmetic.

`Converged`: upper - bound <= f_tol for every box kept and its sides are at most `x_tol` of the search box's (sides compared in doubles). `Resolution`: some box could not be cut further in doubles. `Budget`: `max_boxes` examined. It is never exceeded: faces and halves the budget does not reach are kept unexamined, with the bound of the box they come from. In all cases the theorem holds. `by_*` count the dropped boxes, and `discarded` lists the first `keep_discarded` of them with the reason; for `Monotone` and `Concave` the box is listed whole although faces of it may have been kept. If the list was not cut short, it and `boxes` together cover the search box, whatever ended the search: boxes still queued at the end whose bound is above the final `upper` are listed as `Bound` too.

Limits: convergence within the budget is not promised. A flat minimum (a whole curve of minimisers) needs very many boxes. `lower` = -infinity stays if the bound does, for example x log x next to 0 (0 times infinity). Isolated points where f is defined, or a minimum on the edge of the domain, may leave `upper` too high, never wrong. `second_order` is off by default because on the nine test functions the test never dropped a box and cost time.

### Interval kernels

u = 2^-53. Sums use the exact error of the sum (Knuth's TwoSum) and are widened by one double only if inexact; products, quotients and square roots are rounded to nearest and moved out by one double, which contains the exact value.
- **exp**, |x| <= 750: x = k ln 2 + r, |r| < 0.35, with ln 2 split so that k times the leading part is exact. The error of r is below 2^-60 plus its last rounding. The Taylor polynomial of degree 14 has remainder below 0.35^15/15! e^0.35 < 2^-62. The sum 1 + (r + r^2 p) has an error below 4 u. The code allows 2^-50 = 8 u.
- **log**: x = 2^k m, sqrt(1/2) <= m <= sqrt 2 up to rounding; log m = 2 atanh(s), s = (m - 1)/(m + 1), |s| < 0.1716; the series to s^23 leaves less than 2^-65 relative. m - 1 is exact, so for k = 0 the relative error is below 5 u. For k != 0 the size of the result v is at least 0.346 (reached near k = 1 or -1), k times the leading part of ln 2 is exact, and |log m| < 0.3466. So the error is below 5 u 0.3466 < 1.74 u from log m, 0.25 u from adding k times the rest of ln 2 (below 1e-9; the sum is below 1/2 in size), and u |v| from the last sum: together below 2 u + u |v|, which is below 8 u |v| as soon as |v| >= 2/7. The code allows 8 u.
- **sin, cos**, |x| <= 2^20: x = k pi/2 + r with pi/2 in three parts, the products with the first two exact (33 bits times 20), all sums with their exact errors; r is a double plus a correction, wrong by less than 2^-95. Taylor to degree 17 and 18, |r| < 0.79: remainder below 2^-62. The code allows 8 u relative plus 2^-90. For 2^20 < |x| <= 2^45 the engine's ball arithmetic is used and widened by 2^-40, which is correct but some 300 times slower (RESULTS.md); beyond that the answer is [-1, 1].
- Extremes of sin and cos inside an interval are looked for with a margin larger than the rounding of 2x/pi, so an extreme may be added but never missed.
- x^p = exp(p log x): relative width up to a few 1e-12 for results near the ends of the double range.

## 5. `piyavskii`

Piyavskii (1972) and Shubert (1972), in the form of Lera and Sergeyev (2013), (2.2) and (2.4). If |f(x) - f(y)| <= L |x - y| on [a, b] and every returned value is within `f_err` of f, then on [x1, x2] with values z1, z2: f >= (z1 + z2)/2 - L (x2 - x1)/2 - `f_err`. The interval with the least bound (the leftmost if they are equal; the two halves of a cut always tie up to rounding) is cut where the two cones meet, x = (x1 + x2)/2 + (z1 - z2)/(2L). (A rounded x costs nothing: the bound holds for any x.) All bounds are rounded outward. So `lower` <= min f <= `upper`, and `candidates`, where both cones are at or below `upper`, contain every global minimiser.

`LipschitzViolated {x1, x2}` is returned when two neighbouring samples contradict L beyond `f_err` and the rounding of the comparison: a proof that L is too small or that `f_err` is not a bound on the error of the returned values. `f_err` must cover the rounding of f itself. With the default `f_err` = 0 an L that is exactly the largest slope can be refused because of it: lower envelopes of cones with slope 2.5, computed in doubles, gave `LipschitzViolated` in 14 of 300 runs with `f_err` = 0 and in none with 1e-14. That no contradiction was found proves nothing. A value that is not finite is `NonFiniteValue(x)`. Stops: upper - lower <= tol, `max_evals`, or no double left inside the interval with the least bound. Cost O(log N) per evaluation; in the example of RESULTS.md, whose minimum is smooth, the number of evaluations grew about tenfold when tol was divided by 100.
