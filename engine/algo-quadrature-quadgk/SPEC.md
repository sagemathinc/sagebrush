# quad.quadgk: adaptive quadrature as MATLAB documents it

## The calls it serves
| MATLAB | here |
|---|---|
| `quadgk(f,a,b,...)`, `[q,errbnd] = ...` | `integral` with `Options::quadgk()` or `quadgk_single()` |
| `integral(f,a,b,...)`, also `'ArrayValued'` | `integral` with `Options::integral()`, `dim` = number of components |
| `integral2`, `Method` `auto`, `tiled`, `iterated` | `integral2` |
| `integral3`, the same methods | `integral3` |
| `quad2d(f,a,b,c,d,...)`, `[q,E] = ...` | `quad2d`; `Options2::quad2d()`; `sector` is an option of Shampine's TwoD that MATLAB doesn't document |

**Where it is called**: `engine/algos-quadrature/src/quadgk.rs` and `lib/_packs/quadrature_quadgk.py`, for MATLAB's `quad2d`, `integral2`, `integral3`, and `integral` and `quadgk` with waypoints. `lib/_matlab_funfun.py` reads the options and has the line method in Python too, for lines without waypoints and for where this code can't be loaded.

## Integral over a line: `integral(f, a, b, options, cancel)`
Approximates I = the integral of f from a to b, for `P = f64` (a, b finite or infinite) or `P = C64` (finite; along straight segments a, waypoints in the order given, b). f gets a slice of points and fills `dim` values (`f64` or `C64`) for each: `y[i * dim + c]`.

**Rule.** The Gauss-Kronrod pair (7, 15) on every subinterval: q = the Kronrod sum, e = |q - the Gauss sum|.

**Changes of variable** (Shampine 2008, sections 4.2 and 5; the last one is our choice):
| interval | x(t) |
|---|---|
| [a, b] | (b - a) t (3 - t^2)/4 + (a + b)/2, -1 < t < 1 |
| [a, inf), (-inf, b] | a + (t/(1 - t))^2, b - (t/(1 - t))^2, 0 < t < 1 |
| (-inf, inf) | t/(1 - t^2), -1 < t < 1 |

The variable is stored as a distance and x is computed from there: on a finite segment the distance of t from the nearest of its two ends and its middle t = 0, on a half line from the nearer end, on the whole line from 0 (|t| <= 0.6) or the nearer end. (A subinterval that contains a point halfway between an end and the middle is reckoned from the end.) So samples near a finite end, a waypoint, the middle of a segment, and 0 on the whole line lie where they should up to some tens of units in the last place of x: a node times half the length is added to the middle of its subinterval, which cancels some digits beside an end (43 units on [0, 1e-5] in the first step, the most in 150 points; later steps are not measured). Elsewhere x has a rounding error of about 2^-53 times the size of the segment, as in the paper's formula: a function that changes over 1e-9 of the interval at x = 0, say, needs a waypoint there if 0 is neither an end nor the middle.

**Start.** Without waypoints, 10 equal subintervals in t, and on a half line whose end w has |w| > 8 the cuts described below ([100, inf) starts with 12). With real waypoints (any order; repeated ones and those equal to a or b are dropped) or a complex path, every segment between neighbouring points has its own change of variable and n equal subintervals, n = 10/segments rounded up, then up to the next even number. On the whole line, 0 is added to the waypoints. Beside a real waypoint (on an infinite interval also beside a finite end) there are further cuts at the distances d, 8d, 64d, ..: d is the length of the segment on the other side, on infinite intervals at most 1. They go into a finite segment if it is longer than 10d, below its middle, and into a half line from w below max(1, |w|, 8 times the neighbour's length); a cut that would lie on that bound itself is not made.

**Step.** Q and E are the sums of q and e over all subintervals, tol = max(AbsTol, RelTol |Q|), for each component.
1. E <= tol in every component: `Converged`.
2. A subinterval with e <= tol * (its share of the t range) in every component is closed. The others are halved.
3. More than `max_intervals` halves: stop, `IntervalLimit { needed }`.

`rel_tol` above 0 is raised to 100 eps of the class (`single`: 2^-23; otherwise 2^-52).

**Result.** `q`; `errs` = E for each component; `err` = the largest; `status`; `intervals`, `calls`, `evals` (subintervals, calls of f, points).

| `status` | meaning |
|---|---|
| `Converged` | errs <= max(AbsTol, RelTol abs q) in every component, up to a relative 1e-10 of that bound |
| `IntervalLimit { needed }` | the next step needs `needed` subintervals |
| `Short` | the tolerance is not met, and what is left are subintervals whose ends are within 100 eps relatively; or a segment given that short has a part above the tolerance |
| `NonFinite` | a value, a value times dx/dt, or a sum was infinite or NaN after the first step; q and errs are those of the step before. For a nested integral the step is that of the outermost integral, and an inner integral that ends with the error `NonFinite` counts as such a value |
| `EvalLimit { passes }` | tiled method only: `max_evals` was reached; `passes`: E <= tol all the same |
| `Inner` | nested integrals only: the outer integral converged, but not the total with the inner errors |

**Where it differs from the paper**
- The paper stops everything at the first subinterval that is too short; here only that one is no longer halved.
- tol moves with Q, so subintervals closed early can add up to more than the last tol. The paper would accept. Here all are then opened again. *If all subintervals pass the test of step 2 with the same tol, E <= tol, since the shares add up to 1;* so this ends with `Converged` or one of the other states.
- The paper keeps one change of variable for [a, b] and only cuts at the breakpoints. With one for each segment, a waypoint may be a singular point of the kind allowed at the ends.
- The paper halves the segments until there are 10; 10 equal parts reproduce the numbers in MathWorks' documentation (RESULTS.md).

**Errors.** `Domain`: NaN limits, tolerances negative or NaN, an infinite end or waypoint of a complex path, waypoints not finite or outside [a, b]. `dim` = 0, `max_evals` = 0. `TooLarge`: more than the address space or an index holds: isize::MAX/240 components, isize::MAX/48 subintervals times `dim` at the start (2^23 and 2^25 on wasm32), 2^30 - 3 waypoints. `NonFinite { at }`: the same in the first step, and the point (for nested integrals, the first step of the outermost one, and the last two coordinates; a point nearby if a sum was too large). `Stopped`: f returned `Err(Stop)`. `Cancelled`. For real a = b, also both inf or both -inf, and for a complex path of length 0 the result is 0 and `Converged` without a call of f; a > b gives minus the integral from b to a.

**Values that leave the doubles on the way.** Sums are formed before they are scaled, so some integrals that are ordinary numbers end with the error `NonFinite`: w/x^2 on [w, inf) from about w = 1e205 on (dx/dt overflows), the constant 1e308 on [0, 1] and 5e307 on the unit square by the tiled method (the weights add up to 2 and 4), a complex segment whose length overflows. On an interval only 2 or 3 units in the last place wide, a point can fall on an end, although a double lies between them; an integrand that is infinite there then gives `NonFinite` too.

**Cost.** 15 points for each subinterval, one call of f for each step as long as the step has at most 2^18 values. There is no bound of ours on `max_intervals` or `dim` but that of the address space: the caller's memory is what a step takes, 24 bytes and 24 `dim` bytes a subinterval. Closed subintervals are kept (24 bytes each) only up to `max_intervals`: they would be opened again only if they are no more, and beyond that they are counted. Near a strong singularity with a tight tolerance the rounding noise in e is compared with a tiny share of tol and costs extra subintervals: x^(-2/3) on [0, 1] with AbsTol 1e-12 takes 2,746. `cancel` is asked before every call of f, and once for every 4096 segments while waypoints are prepared.

## Tiled method: `quad2d`, `integral2`
The integral over a <= x <= b, c(x) <= y <= d(x), after Shampine (Appl. Math. Comput. 202, 2008), sections 2 and 3.
- y = c + t (d - c). With `singular`, x and t are (1 - cos(pi s))/2.
- On every rectangle the tensor product of the pair (3, 7): Q11 of degree 11, Q5 of degree 5. One call of f has the 14 x 14 points of four rectangles; it starts with the four quarters.
- TOL = max(AbsTol, RelTol |Q|, 100 eps |Q|), eps = 2^-52. A rectangle is closed when its error is at most TOL/8 times its share of the area. For the first four, TOL is 100 eps |Q| only.
- While E > TOL/8 and a rectangle is open, the one with the largest error is cut into four. If the sum of the four new Q11 differs from the old Q11 by r times the old |Q11 - Q5|, r < 1, the errors of the four are r |Q11 - Q5|, otherwise |Q11 - Q5|.
- `Converged` means E <= TOL. If no rectangle is open and E > TOL (Q has moved), it starts again with the absolute tolerance TOL.
- x and y are reckoned from the nearest of the ends and the middle of the range. f dx/ds dy/dt (and r) is multiplied in an order in which no intermediate product overflows or underflows unless this whole product does.
- `sector`: x is the angle, y the radius, f is called with Cartesian points, and the factor r is put in.

`max_evals` counts calls of f (default 2000 for `quad2d` as documented; 10,000 for the tiled `integral2`, our choice). a, b, and all values of c and d must be finite, and so must b - a and d - c (`Domain`). `Short`: the tolerance is not met and squares of side 2^-45 were not cut further. If c or d is a function it gets 14 points in a call.

## Iterated method: `integral2`, `integral3`
The integral over x of integrals over y (over z), each by the method for a line; limits may be infinite, and functions of the outer variables. `auto` is `tiled` if all limits that are numbers are finite, otherwise `iterated`. The tiled `integral3` takes the outer integral over x as above and the inner ones by the tiled method.

**Tolerances, our own choice.** The outermost of k nested levels tests its E against 1/k of AbsTol and RelTol. The inner integral at a node t gets AbsTol' = AbsTol (k - 1)/k / (T dx/dt), T = the length of the t range (infinite if AbsTol is), and RelTol (k - 1)/k. The errors reported by the inner integrals are integrated with the same weights and added to E. Every level has at most 650 subintervals. The Kronrod weights are positive, so *if the inner errors are bounded by what the inner integrals report, the error they cause in Q is at most what is added.* `inner_failures` counts inner integrals that did not converge. If none of the outermost first step converged, and each has an error estimate above half of its value (a divergent inner integral), the error is `Hopeless`: going on would take up to 650 times as long and couldn't give a digit.

## What is proved and what is not
- Proved, apart from rounding: the two sentences in italics. Checked in 60 digits by check/nodes.py: the rules (7, 15) and (3, 7) are exact for all powers up to 22 and 11, their Gauss rules up to 13 and 5.
- All loops end: a subinterval is halved only while a double lies between its ends in t, and at most `max_intervals` are open; the tiled method makes at most `max_evals` calls.
- Not proved, and not true: that E bounds the error. `Converged` says something about the estimate E only. No method that sees f only at points can promise more. RESULTS.md has counts for each kind below.
- **A kink or a jump inside the interval, without a waypoint, is the common case of a wrong answer without a warning.** With the default tolerances about one integral in 6 of sqrt|x - p|, one in 8 of |x - p| and one in 20 of a jump at p had a true error above the tolerance, some by a factor of hundreds or thousands. If the kink lies between the last Kronrod node and the end of a subinterval, both rules see a smooth function and e is almost 0. This is the method of the paper and not rounding. Put a waypoint at every kink and jump: all of these integrals were then right to rounding. The double and triple integrals have no waypoints; cut the region there, or let the kink be a limit.
- **Smooth functions on infinite intervals can be wrong without a warning too, a plain Gaussian included.** e^(-(x/s)^2) on [0, inf) with s = 12488.517286636366 and the default tolerances gives 11103.94 instead of 11067.66, `Converged`, `err` 0.0102: 0.33%, 3,278 tolerances. On the whole line s = 12871.837017647482 gives 22853.67 instead of 22814.74, and s = 4.644651983175514 is wrong by 12 tolerances. It is the method and not rounding: the second implementation in check/check.py gives the same digits. Waypoints at the width of the function (here s, on the line -s and s) made these right to 1e-9.
- Fast oscillation and strong singularities at the ends can also give a true error above the tolerance and above `err`, more rarely.
- Functions narrow beside the interval are missed without waypoints: e^(-(x - 100)^2) on the whole line gives about 0 and `Converged`. One waypoint on the peak is not always enough, because it says nothing of the width: p/(p^2 + x^2) with p = 4.18e-12 on [-1, 1] with the waypoint 0 and tolerance 7e-5 gives 3e-5 instead of pi. Give waypoints on both sides, about the width of the peak away. A waypoint far from the peak doesn't help.
- Underflow isn't reported. The iterated methods and the line form products from the inside out: an inner integral, or a weighted value, below about 2e-308 loses digits or becomes 0, with `Converged` and an `err` of 0, also where a long outer interval would make the result an ordinary number (f = 1e-200 on [0, 1e200] x [0, 1e-200], iterated). An interval of a few subnormal doubles can give 0.
- MATLAB's own code was not looked at and MATLAB was not run. What agrees with MATLAB's documentation, digit for digit, is listed in RESULTS.md.

## Not here
Complex limits for the double and triple integrals, waypoints for them, array-valued double integrals, `FailurePlot`, class `single` arithmetic (points and values are doubles; `single` changes the tolerances only).
