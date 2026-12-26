# quad.tanhsinh: integrals by double-exponential quadrature, and sums of series

**What can't be detected, and what to do about it.** Everything here rests on values of f at finitely many points. `Converged` says that two looks at those values agree; it is no proof, and `error` is an estimate, no bound. A result can be wrong with `Converged`, without any other sign, if

* **f has something narrow between the points.** An integral over a finite piece leaves gaps up to 1.5 % of its length (in the middle, at the default `min_level` 5; 6 % at 3, 0.4 % at 7), and on infinite pieces the gaps grow with \|x\|. 1 + e^(-((x-0.3)/10^-4)^2) on [0, 1] gives 1. A long series sees its rest only at points 0.8 % of their distance from the start apart: 1/k^2 plus a peak of width 100 at k = 10^7 gives pi^2/6.
* **f oscillates fast and the tolerance is loose.** (1 + cos(q/x))/x^2 on [1/m, 1], 1 < q < 50, 2 < m < 30, at rtol 10^-3: 1 of 40,000 was 1.7 % off (a reviewer's count).
* **f changes its nature beyond the points**, or knows the points. An infinite series, with or without signs, is looked at as far as term 2^32 N, N the number of terms added (256 to 2^20 by default), and no further (not at all once it has ended, see "Terms that aren't finite"); only the limit of an alternating f is asked for at three points beyond.
* **f does, between a + k step and the f64 next to it, what its values from term to term don't show:** f is called at the f64 (see "Rounded x_k").

*What the caller can do:* put every place where something narrow, a kink, a jump or a singularity may be into `Options::split` (0 is there in the default; a list of your own replaces it and has to name 0 again); raise `min_level`; for a series, raise `max_terms` or, better, cut the sum: a finite sum of at most `max_terms` terms is added up term by term and has only the last of these faults. Values of f that carry errors of their own (e.g. by cancellation, or because an argument inside f is rounded) give a result with such errors, and the estimate knows nothing of them beyond one unit in the last place of each value: e^(-(x - a)/26.24) cos(3.28 x), 150 terms from a on with step 1, has the rounding of 3.28 x in it and is 85 estimates off for a = 1000 (a third of the tolerance), and 1900 for a = 10^4 (62 tolerances), both `Converged`. For logarithms that matters soon: ln_abs of size 1000 is rounded by 10^-13, which is as much relative error of f.

## The calls
| SciPy 1.18 | here |
|---|---|
| `tanhsinh(f, a, b, atol, rtol, minlevel, maxlevel)` | `tanhsinh`, `tanhsinh_blocks` (many x in one call), `tanhsinh_complex` |
| the same with `log=True` | `tanhsinh_log` |
| the same with arrays for a, b, args | `tanhsinh_many` |
| - | `tanhsinh_ends`: f also gets the distance to the nearer limit, without cancellation |
| `nsum(f, a, b, step, maxterms, tolerances)` | `nsum`, `nsum_blocks`, `nsum_many`; with `log=True` `nsum_log` |
| series with alternating signs: rewrite by hand as differences | `Signs::Alternating` |

MATLAB's `integral(..., 'Waypoints', w)`: `split`. Broadcasting, `preserve_shape` and `callback` (other than the cancel check) are the front end's. Complex series: two real ones.

Every call returns `Outcome { value, error, status, evaluations, level }` (level: the finest one that an integral needed, 0 for a series), or an `Error`: an option out of range, arrays of different lengths, `Stopped` (f returned `Stop`), `Cancelled`, `Memory`. What is wrong with one integral or series is a status, never an `Error`, so one bad element doesn't lose an array.

| `Status` | value | SciPy's number |
|---|---|---|
| `Converged`: error <= max(atol, rtol \|value\|), for the error and the value that are returned. (An estimate below the least f64 is returned as 5e-324; where that is above the tolerance the status is `Roundoff`: 5e-324 on [0, 57] at rtol 10^-3 and `atol` 0) | the result | 0 |
| `AllZero`: every value seen was 0 (not for sums added term by term, where that is proof enough) | 0 | -2 |
| `Limit`: the finest level or `max_terms` reached, while it still improved | the best | -2 |
| `Slow`: the finest level reached, with slow improvement: a kink, a jump, a singularity inside, oscillation | the best | -2 |
| `Roundoff`: rounding alone is estimated above the tolerance; for a series also what the rounding of the x_k does. Also for an integral that is 0 by cancellation: that needs `atol` | the best | -2 |
| `Ends`: what lies beyond the outermost points is estimated above the tolerance. Divergent, or too slow, or a singularity at a limit that needs `tanhsinh_ends` | the best, for a divergent one meaningless | -2 |
| `Mismatch` (series): the second look found something that the result does not have | the best | -2 |
| `Overflow`: beyond the largest f64 (not for logarithms) | +-inf | -3 |
| `NotFinite(x)`: f is NaN or infinite at x, or a partial sum, or, in the second look at a series, k f(k) (for a sum near the largest f64 that can happen though f is finite at x) | NaN | -3 |
| `Invalid`: a NaN limit; for series also a step that is not positive and finite, or a = +inf, or b = -inf | NaN | -1 |
| `Spacing`: no f64 lies between the limits; for series, neighbouring f64 at the limits are further apart than the step, or 2^53 steps or more lie between finite limits, or among the first `max_terms` terms of an infinite series some leave the range of f64 or lie where its numbers are further apart than the step | NaN | -1 |

`status.success()` is true for `Converged` only. Only the first status that applies is told; among the reasons for an estimate above the tolerance the order is a choice, not a diagnosis.

## Integrals
**Definition.** The integral of f from a to b; minus the one from b to a if a > b; 0 without a call if a = b, infinite limits included. With x alone f is never called at a limit or at a split point that was used (one left out as too near to another, see below, is an ordinary point). **With `tanhsinh_ends` `At::x` may be equal to either** (it is end + offset, rounded); the offset is not 0 there, and f has to use it. No x is infinite.

**Method.** The interval is cut at the points of `split` that lie inside it (those nearer to their neighbour or to a limit than 2^-40 of the larger of the two numbers, or than 2^-900, are left out). Each piece goes to the module `src/dequad`, the pack nu.quad-tanh-sinh (PROVENANCE.md): substitution x = tanh((pi/2) sinh t) and so on, trapezoidal sums with halved steps, points reused, a second opinion from points off the grid before any result. Its SPEC.md has the formulas, the estimate, and counts of what it misses. This pack adds:

1. *0 is a split point by default.* Much of what is integrated over long intervals lives next to 0, and the points of the substitution crowd at the ends of a piece. So e^(-x^2) over (-inf, 1000], [-1000, 700] or [-10^6, 10^8] is right to the last digits. It also puts \|x\|^-1/2 at an end, and it keeps the two halves of 1/x on [-1, 1] from cancelling: that integral is `Ends`. Price: twice the evaluations or less, when 0 is inside.
2. *Adding the pieces.* The estimates are added. `Converged` needs the total to meet the tolerance. If the pieces cancel, those that had converged only for their own size are done once more for the tolerance of the total: with the relative tolerance g/(\|I\| + e), g the share of the piece in what is allowed for the total, I and e its old result and estimate. This is below 1, also for I = 0, asks for g or less as long as the new result is not above \|I\| + e, and doesn't depend on the scale of f. A small piece may stay rough if the total allows it.
3. *Far out.* If f(x) != 0 at some \|x\| > 2^100 and f is 0 at all points further out, then f broke off: no function that falls like an exponential is still above 0 there, but x/(1 + x^2) turns to 0 when x^2 overflows. What is missing is estimated as \|x f(x)\| ln\|x\| at the last such point (each side for itself) and added: for a power x^-p the missing part is x f(x)/(p - 1), less than this as soon as (p-1) ln x > 1; and otherwise x f(x) is more than 1/e of its size at 1, and the estimate is large anyway. This makes x^p/(1 + x^q), q - 1 <= p < q, fail at every tolerance tried. 2^100 is a choice: below it, a function with a sharp end is ordinary.

**Options.** `atol` 0, `rtol` 2^-39 = 1.8e-12 (SciPy's default); `min_level` 5, `max_level` 10 (3 to 24; each level takes twice the memory, for level 24 `room` is 103 GB, so memory ends it before): the step in t is 2^-level. SciPy's levels count differently. `min_level` 3 needs a quarter of the evaluations; the default is 5 because of what 3 misses (RESULTS.md: 1 + a Gauss peak 0.003 to 0.03 wide on [0, 1]: 4 to 12 % of 1000 silently wrong at 3, none of 2000 at 5).

**With x alone** (all calls but `tanhsinh_ends`) f sees nothing nearer to a limit c != 0 than the next f64. For 1/sqrt(1 - x^2) on [-1, 1] that costs half of the digits (status `Ends`; the error is 5e-9 of the value and the estimate 1.9e-8 of it, so `error` is 5.9e-8). `tanhsinh_ends` gives f a point `At { x, end, offset }` with x = end + offset and offsets down to 2^-1022 (for pieces shorter than 2^-900: the f64 between the limits), and the same integral is right to the last digit. At c = 0 there is no difference. Neither can do x^-0.99 on [0, 1]: 8e-4 of it lies below 2^-1022 (`Ends`). Where f itself overflows (x^-1.5 next to 0), the status is `NotFinite`.

**NaN and infinity.** A value that isn't finite ends the integral with `NotFinite(x)`, except behind at least three points of the coarsest grid with negligible terms (dequad's rule; x^2 e^-x is inf * 0 at 10^200).

**Logarithms.** `tanhsinh_log`: f = sign * exp(ln_abs); atol, rtol, value and error are logarithms too (-inf for 0). atol from -10^9 to 10^9, less counts as 0. ln_abs less atol may be up to 2^40, more is `NotFinite`; below -2^40 it is 0. A result beyond the range of f64 is an ordinary one here. The estimate takes f to be right to a unit in the last place, but a ln_abs of size L, or ln_abs less an atol of size L, is rounded by about 2^-53 L, and f changes by that factor: for e^1000 (x + 10^-3) e^(-x^2) on the line, where the halves are 560 times the total, the result is 1.1*10^-11 off with the estimate 1.5*10^-12.

## Series
**Definition.** x_k = a + k step, k = 0, 1, ..., n - 1, n = floor((b - a)/step) + 1 with the quotient in f64, as SciPy's documentation has it (where that quotient is rounded up to a whole number, the last x lies behind b, and f is asked there: a = -2^52, step 2^52 + 1, b = 0.92 has two terms, the second at x = 1); the sum of f(x_k), or of (-1)^k f(x_k) with `Alternating`. a > b: 0, no terms. b = inf: all k >= 0. a = -inf: x_k = b - k step. Both infinite: 0, +-step, +-2 step, ... (`Alternating`: + at 0). **The sum is over the exact points a + k step, for the f64 a (or b) and step given.** f takes an f64, so it is called at a + (k step) in f64, two roundings (by halves where k step is beyond the largest f64), and `error` has an estimate of what that changes in the terms added: "Rounded x_k", which also says what is not covered. Near 2^52 steps from 0 that can be the whole sum: e^(-(x - a)/30), a = 2^52 - 1/2, step 1, `Alternating`, is 0.5083, and the f64 give 0.0165; the estimate is 0.794 and the status `Roundoff`. From (b - a)/step >= 2^53 on, n can't be counted in f64: `Spacing`.

**Up to `max_terms` + 64 terms** (default 2^20): added one by one with compensation (Ogita, Rump, Oishi). f may be anything. error = 2^-52 times the sum of the sizes: it takes each value of f to be right to a unit in its last place, and the rounding of the sum itself is far below that. Where x_k are rounded, what that does is added ("Rounded x_k"). The other statuses are `Roundoff` and `NotFinite`.

**Longer and infinite sums.** f must be defined for all real x between the terms (`Alternating`: at the terms only) and vary smoothly between and beyond them. N terms are added from each finite end (from 0 to both sides if both limits are infinite), N = 256, 1024, 4096, ... up to `max_terms`, all sides together. The rest is

$$\sum_{k\ge N} f_k = \int_N^\infty f\,dk + \frac{f_N}2 - \sum_{j=0}^{3} c_j\,\mu\delta^{2j+1}f_N,\qquad c = \tfrac1{12},\,-\tfrac{11}{720},\,\tfrac{191}{60480},\,-\tfrac{2497}{3628800}$$
$$\sum_{k\ge N} (-1)^{k-N} f_k = \frac{f_N}2 - \sum_{j=0}^{3} c_j\,\mu\delta^{2j+1}f_N,\qquad c = \tfrac14,\,-\tfrac1{16},\,\tfrac1{64},\,-\tfrac1{256}$$

with central differences of the terms N - 4, ..., N + 4; for a finite sum, the same from both ends, with the integral between.

*Derivation.* With E = e^D the shift by one term, the left sides are 1/(1 - E) and 1/(1 + E) applied to f. 1/(1 - e^D) = -1/D + 1/2 - (coth(D/2)/2 - 1/D): the integral, half of the first term, and Euler and Maclaurin's corrections (DLMF 2.10.1). 1/(1 + e^D) = 1/2 - tanh(D/2)/2 (Boole's formula, DLMF 24.17.1, at h = 0). Now mu delta = sinh D and delta^2 = 4 sinh^2(D/2); both corrections are odd in D, so each is sinh D times a power series in delta^2. For the second, tanh(D/2) = sinh D/(1 + cosh D) = sinh D/(2 + delta^2/2), which gives (1/4)(-1/4)^j. The first four are exact fractions by `tools/coefficients.py`. This is an asymptotic formula: no bound of what is left out is claimed.

*The integral* is dequad's, over y > 0 with k = N(1 + y) (or over the finite rest), with the rule "Far out" above, also where x leaves the range of f64: f isn't asked at infinity, in no part of this, and \|x f(x)\| ln\|x\| at the last point is added to the estimate. (With steps from about 10^296 on that makes series that fall like a power of k `Ends`.)

*The estimate* is the sum of
1. the distance to the result with N/4 terms, which uses other terms and another integral. This is what notices an f whose integral doesn't go with its terms, such as cos(2 pi k)/k^2; and it is all that notices, for `Plain`, that the x between the terms are no f64 (near 2^52), which it does not always do. Nor does it always notice a peak, step or bend less than about 10 terms wide behind the terms added, for which the integral is not the sum. A small `max_terms` brings that out, as few terms are added then: with 128, e^(-((k - 2902.6)/0.65)^2), k = 0 to 2999, gives 1.1521 for 1.1233, and 1/(1 + ((k - 207.93)/3.93)^2), k from 0 on, is 4.2*10^-10 off (19 tolerances); with 200, arctan(3.06 (x - 785568.37)), 316 terms from 785535 on with step 0.2, is 2.6*10^-5 off; all three `Converged`. With the default `max_terms` all three are right;
2. the last correction taken, for each side;
3. the integral's estimate;
4. 2^-52 times the sum of all sizes;
5. (`Alternating`, infinite) the limit of f, which must be 0 (next paragraph);
6. the second look, asked for before any result is returned;
7. what the rounding of the x_k does to the terms added, and a like term for the rest, computed with the second look (both below).

*The limit of f.* An alternating series diverges if f does not go to 0, though the formula has a value for it (1/2 for f = 1). The limit is estimated from f at 2^100, 2^316 and 2^1000 steps (2^30, 2^95 and 2^300 if f isn't finite there; nearer if x would leave the range of f64): the smaller of \|f\| at the last, and of the c for which y(e) = c + d/(e + g), e the exponent of 2, passes through all three, so that 1/ln(k + 2) passes for what it is. (With r_ij = (e_i - e_j)/(y_i - y_j) = -(e_i + g)(e_j + g)/d one finds r_12 - r_23 = (e_2 + g)(e_3 - e_1)/d, so c = y_2 - d/(e_2 + g) = y_2 + (e_1 - e_3)/(r_12 - r_23).) If this is above 2^-39 of f_N at N = 256, the status is `Ends` at every tolerance. A smaller limit than that is not noticed, and some f that do go to 0 are refused because they go too slowly: (ln k)^(-1/2).

*The second look.* For `Plain`: the integral again, by Simpson's rule in ln k with 128 or more points to a factor e, up to 2^32 N, beyond that as for a power of k; for a finite rest from both ends to the middle. If it is further from dequad's than a quarter of its distance to Simpson's rule with half of the points, plus a quarter of the part beyond, plus dequad's estimate, the distance is added. (For a smooth f the true error of the finer rule is 1/15 of that distance.) For `Alternating`: at terms whose numbers grow by 1/128, or by 1 where that is more, up to 2^32 N or to the middle of a finite rest, the largest distance of f from the polynomial in ln k through three such terms on either side. Both this and the limit of f are asked for also where the terms added have become negligible. A jump of f by J shows as about J/2, which is what it can do to the sum; a smooth f shows about 10^-14 of its sixth derivative in ln k, or 0.05/N^6 of it for N < 128 (`max_terms` below 512). If the estimate is then above the tolerance, N grows, and what the second look found is often among the terms added next: (1/k^2 + a peak of width 10 at 1000) is right to the last digits after 4096 terms.

*Rounded x_k.* Let x_k be the f64 and x_k + e_k the exact a + k step. The sum wanted is that of f(x_k + e_k); the terms added are f(x_k). The difference is

$$\sum_{k<N}\pm\big(f(x_k+e_k)-f(x_k)\big)\approx\sum_{k<N}\pm e_k\,f'(x_k)+\sum_{k<N}\pm\tfrac12e_k^2f''(x_k).$$

If the e_k are as good as random this is small. But they can go with the signs: from a = 2^52 - 1000.5 with step 101 all a + k step above 2^52 lie half way between two f64, ties go to the even one, and x_k is moved down and up in turn, by u/2 where u is the distance of the f64. Then all adds up, to about u/(2 step) of the terms' fall, which is 0.5 % of f_0 there, and f_0/2, the whole sum, for step = u. For `Plain` it is the same with a step of an even number of u: then all x_k are moved the same way.

*In the terms added,* of a sum of any length, f' and f'' are taken from the parabola through each term and the two beside it (at an end of the sum: the next two), at the f64 where f was asked. Added to the estimate is

|sum of ±e_k f'(x_k)| + (sum of (e_k g_k)^2)^(1/2) + sum of e_k^2 |f''(x_k)|/2,

g_k the largest in size of f'(x_k) and the slopes of the three lines through these three terms; for a formula with a rest also over the terms next to N, in the first sum with the weights that the formula gives them. The root is there because the first sum can be small by chance, above all in a sum of few terms, while the f' of the parabola are off by some percent. For n terms of like size it is their sum divided by n^(1/2). It is a choice, no bound.

*Two terms* (or two different f64 among the terms) show no slope at a place: if f has a maximum half way, they are the same number. There g is the larger of the slope of the line and (|f_0| + |f_1|)/step: f is taken to change by no more than its size over a step. So 1 + 1 at x = 10^6 and 10^6 + 0.1 is `Roundoff` at the default tolerance.

Where a term and one beside it are the same f64, f'' is taken as if the terms were a step apart, which gives too much: 1.5 times the difference in the cases of tests/series.rs. Nothing is added if a and the step are multiples of the last place of the largest x (then no x_k is rounded), or if the result is below item 4. For a sum with signs all of this may be far more than what the rounding did, if that has averaged out: the estimate can't tell.

**Not covered:** an f that differs between x_k and x_k + e_k by more than its terms show (a jump there; an oscillation with about two terms or fewer to a period: cos^2 x with steps of 1.5 to 1.6 or 2.6 to 3, RESULTS.md, "The fifth round"; a peak narrower than a step or two; a rise or fall by many powers of e in a step, where the parabola shows too small a slope: e^(100 (x - 10004.5)), five terms from 10^4 on with step 1.1, is 3.6*10^-11 of itself off, 20 tolerances, and `Converged`); the derivatives beyond the second. And the points between the terms, for the integral and the second look, are f64 too: a smooth f is asked beside the place meant, and only items 1 and 6 can notice what that does.

*In the rest,* the formula has the exact points already, and needs no such term: a pattern of the e_k beyond the terms added changes nothing in the result. The estimate has one all the same, for the terms from N on as if they were added at the x_k. It is larger than needed, so some series with signs end as `Roundoff` though the value is right.

The e_k are known without a call of f: the error of the sum a + (k step) from TwoSum, that of the product from a fused multiply-add. For the rest, the sum of ±e_k f'(x_k) is estimated so: the places of the second look are put into groups over which k grows by 1024 or by a factor 1.0625, whichever is more. For a group with the slope g = the largest \|difference of f / difference of k\| in it and M terms, let E be the sum of its ±e_k/step, and P the largest partial sum in size. By Abel's summation the group gives no more than about g P, if the slope is monotone there, and never more than (variation of f in the group) times (largest \|e_k\|)/step. For M > 1024 the first 1024 terms are taken, and E and P scaled by M/1024. To the estimate is added

|sum over the groups of ±g E| + the largest g P of one group,

the sign being that of the change of f over the group; each term is at most the bound by the variation. The simple worst case, u/(2 step) times the whole variation of f, was not taken: it would refuse ordinary series with signs from a = 10^6 on at the default tolerance.

Here too nothing is added if no x_k is rounded or if the result is below item 4. It is computed only as far as \|x - x_0\| <= \|x_0\|; that is a choice, and as the rest needs no such term nothing is lost by it. If the two terms for rounded x_k together are more than half of an estimate that is above the tolerance, the status is `Roundoff`. More `max_terms` don't always help then: more terms at rounded x_k are added. Moving f, so that a is small, does.

The points of the integral, and of the second look, lie at x_N + (e_N + distance): with x_N + distance all points of one side would be moved by the same e_N.

*Consequences.* Oscillating f are hard: sum of cos(q k)/k^2 reaches about 10^-6 with 2^20 terms, and says so. Damped ones work. With `Alternating`, an f that itself oscillates converges only once it is small.

**Terms that aren't finite** are `NotFinite`, with one exception: in an infinite sum, behind 16 terms each below 2^-60 of the sum of sizes so far (and that not 0), f counts as 0 where it isn't finite. If that is at a term which is to be added, the series ends there and nothing behind it is looked at. 2^k/k! in f64 is inf/inf from k = 1024 on.

**`max_terms`** from 128 to 2^51 (up to there every term added has an x of its own). A divergent series needs all of them before it is given up: a few hundredths of a second with a cheap f. `rtol` is 2^-39 by default; SciPy's `nsum` has 1.5e-8.

**Logarithms.** `nsum_log` divides by the largest term of the first call of f that has one, and starts again when a term is e^600 times larger (e^600 times 2^40 terms is still below the largest f64); after 100 starts it gives up with NaN and `Ends`. An atol more than e^709 above that unit counts as the largest f64. As with `nsum`, an atol far above all terms makes a divergent series `Converged`: 1/k with atol 10^6 is.

## Many at once
`tanhsinh_many`, `nsum_many`, and the same for complex values (`tanhsinh_many_complex`) and logarithms (`tanhsinh_many_log`, whose values may have any phase, and `nsum_many_log`): f gets the points of up to 256 computations in one call, each with the number of its integral or series; those that are done are not asked for again. Each computation is a function of the values of f alone; it starts from the beginning whenever new values are there and takes the old ones from a list. So every element has the same bits as computed alone, and f is evaluated once for each point counted in `evaluations`.

A computation goes on alone, with calls of its own, if it is the only one, once it has more than 2^15 values, or after 64 shared calls, or if its points don't fit into `max_bytes` beside those of the others. (Both numbers are choices: its blocks are long by then.) So long sums and a small `max_bytes` cost more calls and no evaluations, and `Memory` comes only if an integral or series doesn't fit alone; then it ends the whole call, as do `Stop` and cancel.

Price: the arithmetic beside f is done again with every new list, 1.4 to 9 times in all in the cases counted (RESULTS.md).

## Cost and limits
About 400 evaluations for a smooth f on one piece, 14,000 for one that never converges; 3000 to 6000 for a smooth infinite series, also if its terms die away soon, `max_terms` and 170,000 for one that never converges. Where x_k are rounded, item 7 of the estimate adds arithmetic, no calls: for the rest 0.1 to 1 ms a series in the cases timed, up to 2 with a near 10^9; for the terms added about 50 ns each (10^6 terms with step 0.1 took 59 ms, with step 1 8.4). Cancel is asked before every call of f, that is before every point where f is asked one by one, and before every block (at most 2^16 points in a sum) where it is not; inside dequad also every 1024 points. Any number of split points; NaN is refused. Tables of nodes (about 5 MB at level 10) are kept for each thread and change the time only; an integral inside another makes its own. `max_bytes` covers dequad's tables, points and values, and for many at once, a second time, the lists kept for them, asked before anything is stored. Beside it are the blocks of a sum (at most 2^16 points; x, f(x) and, for logarithms, the logarithms: up to 48 bytes a point while a list grows, about 3 MB), copies of dequad's points (at most 64 bytes each), and the results. `evaluations` has 64 bits on every machine.

`room(level)` says how many bytes of `max_bytes` are enough for any integral up to a level.

No panic is known. The index that overflowed where usize has 32 bits, beyond 2^32 terms at rounded x_k, was run there after its repair (RESULTS.md, "Before the merge"); a whole sum of that length was not. tests/edges.rs has 4000 rounds of functions returning junk, at junk limits. If f panics or never returns, that is its own affair.

## Proved, argued, measured
**Proved:** the coefficients (exact arithmetic); (1/4)(-1/4)^j; that a sum of at most `max_terms` + 64 terms is that of the values f returned to within 2^-53 of itself plus (n 2^-53)^2 of the sum of the sizes, about (Ogita, Rump and Oishi, Section 4); the enclosures of `check/`.
**Heuristic:** every estimate and status otherwise. RESULTS.md has the counts of silent errors on random families, with SciPy's.

## The check
`check/` shares nothing with `src/`. `against(claim, truth, slack, wide)`: truth is a ball of the engine's `ball` crate, 200 bits; the value must be finite and within slack * error + one unit in the last place of it, `Converged` must go with a tolerance that is one, and the ball must not be wider than the caller says (10^-50 for closed forms, 10^-9 to 10^-5 for the enclosures): a wide one could not tell. The truth is a closed form, or an enclosure made there for positive, falling, convex f:

* *Sum.* For convex f, f(k) <= the integral over [k - 1/2, k + 1/2], as the tangent at k lies below f; and the integral over [k, k+1] is <= (f(k) + f(k+1))/2, as the chord lies above. Summed over k >= n: the integral from n on + f(n)/2 <= f(n) + f(n+1) + ... <= the integral from n - 1/2 on.
* *Alternating.* Let d_k = f(k) - f(k+1), which falls to 0. Twice the rest f(n) - f(n+1) + ... is f(n) + (d_n - d_(n+1) + ...), and the bracket lies between 0 and d_n.
* *Integral.* Midpoint rule <= integral <= trapezoidal rule, by the same two facts.

Three terms or more are needed. Monotony and convexity are checked on the terms given, not beyond them, and that the limit is 0 is not checked at all: it is for the caller to know. So is the integral that `sum` is given: it is refused only if the lower bound comes out above the upper one, and with an integral twice too large for 1/k^2 a ball comes back that does not hold the sum. `check/tests/refuses.rs` has the claims and hypotheses that must be refused, among them wrong results of earlier versions of `src/`.

## Differences from SciPy
Asked of SciPy 1.18.1 as a black box (`tools/probe_scipy.py`).

| | SciPy | here |
|---|---|---|
| e^(-x^2) over (-inf, 1000] | 4.50, status -2 | right |
| 1/sqrt\|x\| on [-1, 1] | 3.901, -2 | 4 |
| x/(1+x^2) on [0, inf), rtol 10^-3 | 355.3, success | `Ends` |
| `nsum`, NaN among the terms | NaN, status 0 | `NotFinite` |
| `nsum`, 0 for all terms, infinite | 0, status -2 | `AllZero`, the same number |
| `nsum`, a = 10^17, step 1 | 1e-17, success | `Spacing`: a + 1 = a in f64 |
| `nsum`, a = b = inf | status -3 | `Invalid`, -1 |
| f decreasing, one maximum | asked for by the documentation | not needed, if the features are wide enough to be seen |
| `maxlevel` below 3, `maxterms` below 128 | possible | refused (lib/_packs/quadrature_tanhsinh.py takes 3 and 128 then) |
| comparison with the tolerance | < | <= |
