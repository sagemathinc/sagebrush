# apx.taylor-diff: numerical differentiation and difference weights

Crate `taylor_diff`, std only. u = 2^-53. Serves `scipy.differentiate` (derivative, jacobian, hessian)
and code written for MATLAB/numdifftools-style derivatives with error estimates. MATLAB's `gradient`/`diff` on tabulated data are not reimplemented: use the weights.

## What is proved, and what is only estimated
| result | the error figure is |
|---|---|
| `fd_weights`, `hermite_weights` | a **bound**: every weight carries \|computed - exact\| <= bound, exact meaning the weight for the doubles given (proof below) |
| `derivative`, `jacobian`, `hessian`, `complex_step`, `scipy_derivative` | an **estimate**. No method that sees finitely many values can bound the error for every f. RESULTS.md, sections 2 and 3, says how often each of these was too small on which family of functions, and by how much; nothing is promised beyond those counts |

## Callbacks, errors, limits
Functions come as `&mut dyn FnMut(..) -> Result<_, E>`. `Err(e)` stops the computation at once and is returned as `Error::Callback(e)`. NaN and infinite values are data, not errors (rules below).
Every routine takes `cancel: &dyn Fn() -> bool`, asked before each evaluation and in every long inner loop; true gives `Error::Cancelled`. (Off the diagonal of a Hessian: before each group of 2 or 3 evaluations that belong to one step.)
A callback is never called at a non-finite argument, nor outside the bounds given.
Errors (values, never panics): `Empty`, `NotFinite` (argument), `Duplicate(i, j)`, `TooFewPoints`, `Order`, `Size`, `Range`, `Precision` (repeated nodes: no digit left), `Bounds`, `Option(name)`, `Callback`, `Cancelled`.
Evaluations, one derivative: about 30 for a smooth f, some 60 to 70 with a bound near x (up to 145 seen), about 35 with a `direction`, 50 to 90 with a fine part, 100 to 400 for a coarse or jumping f; never above 1200 + 46 max_levels in 300000 made-up functions (not derived; a Jacobian column needs up to
100 more per output that is coarse).
Defaults. `Options`: scale None, no bounds, direction Auto, rtol 1.4901161193847656e-8 (2^-26), atol 0, noise 0, max_levels 64.
Limits: those of the arithmetic only. `derivative` takes orders 1..=8, for which the factors of its error estimate were found. Weights beyond the range of doubles are `Range`: from some 500 repeats of a node on, whose powers (up to 4^repeats) are formed, and where k! or the
spacing asks for it. `scipy_derivative`: an order below 2^31. `Size` is what no address space holds. Memory, in bytes: weights 64 N (m + 1) + 160 N + 180 (m + 1); a search with n outputs and L levels about n (312 L + 24000) for n > 8 (`engine/algos-approx/src/taylor_diff.rs` derives it), a matrix 18 an entry.
A function of many outputs has at most max(256, 2048/n) of the values further out kept (`KEPT`); others are asked for again, so for such an f `nfev` may be larger; the results are the same.

## 1. Weights
`fd_weights(z, x, m)`: for k = 0..m the w_kj with sum_j w_kj p(x_j) = p^(k)(z) for every polynomial p of degree < N. The nodes are distinct, in any order. m >= N is `TooFewPoints`
(Fornberg's routine returns zeros there, which looks like an answer). A repeated node is `Duplicate`.
`hermite_weights(z, x, m)`: repeated nodes allowed, anywhere in the list; the l-th further occurrence of a value stands for the datum f^(l) there. -0 equals 0.
`amplification(k)` = sum_j |w_kj|: data with absolute errors <= e give a k-th derivative with error <= amplification(k) e + sum_j bound_kj |f_j| from the data.

Method. d_i = z - x_i and x_j - x_i are exact as double-doubles, scaled by a power of 2 so that the hull of x and z has width in [2, 4). For the group (x_j, multiplicity s_j)
p_j(z+y) = prod_{i != j} (d_i + y)^{s_i} is a prefix product times a suffix product, truncated after y^m, and
H_jl(x) = p_j(x) (x-x_j)^l / l! sum_{i < s_j - l} q_i (x-x_j)^i, q = Taylor coefficients of 1/p_j at x_j. The weight is k! [y^k] H_jl(z+y).
(H_jl has the right degree; at x_j its derivatives 0..s_j-1 are those of (x-x_j)^l/l!; at the others it has a zero of order s_i. So it is the Hermite basis function.)
q is found by dividing 1 by the factors (r_i + y), r_i = x_j - x_i, one at a time: c = a/(r + y) has c_k = (a_k - c_(k-1))/r. (Round 1 took the reciprocal of the whole product, which lost every digit for some 60 repeats.)
With this, 256 zeros and 256 ones as nodes are no trouble; if the bound can't be kept finite although the weight is, the answer is `Precision`.
For simple nodes this is Fornberg's (3.2)-(3.5), organised as products instead of his recursion on N. Cost O(N^2 + N m^2) for simple nodes; Fornberg's is O(N^2 m).

Proof of the bound. Each number is a double-word number v = hi + lo, hi = RN(v), with a double `err` >= |v - exact| (`src/bounded.rs`). The operations are those of `src/shared/dd.rs`; the names are the algorithms' in
Joldes, Muller, Popescu (J).
*Sum* (J Alg. 6, AccurateDWPlusDW): relative error <= 3u^2/(1 - 4u) (J Theorem 3.1), below the 2^-104 = 4u^2 used. Sums of doubles are exact where they are subnormal, so there is no absolute part.
*Product* (J Alg. 10, DWTimesDW1), derived here so that underflow can be included: let the leading parts be a, b in [1, 2) and the low ones |a'|, |b'| <= u. ab is exact as a pair (c, c'). Dropped: |a'b'| <= u^2. a b' and a' b are below 2u and rounded by <= u^2 each;
their sum by <= 2u^2. If ab < 2, then |c'| <= u and a + b < 3, so the last sum is below 4u and is rounded by <= 2u^2: 7u^2 in all, relative to ab >= 1. If ab >= 2, the last sum is below 6u and rounded by <= 4u^2: 9u^2 in all, relative to ab >= 2. So <= 7u^2 (1 + O(u)); used is 2^-102 = 16u^2.
(J Theorem 5.1 has 7u^2 too, Muller and Rideau 5u^2.) Below the normal numbers each of the at most 20 roundings loses 2^-1074 or less, so where |hi| < 2^-900, 2^-1060 is added; above that the loss is under 2^-160 of the result, for which 16u^2 has room. A factor that is exactly 0 gives exactly 0.
*Quotient* (J Alg. 18): its proved error isn't used. Whatever q is, |q - x/y| = |q y - x| / |y|, and q y - x is computed with the product and the sum above and their bounds; |y| >= |hi| (1 - 2u) - err. If that isn't positive, the bound is infinite. (So nothing rests on exact quotients: 1/1, or 6/3, has a bound of the size of u^2 too.)
*Scaling* by 2^e multiplies both parts and renormalises: exact, or 2^-1060 is added for e < 0.
`err` is propagated by e_a + e_b, or |a|e_b + |b|e_a + e_a e_b, and every update is multiplied by 1 + 2^-48, more than its own rounding. An overflow anywhere makes `err` NaN and
the call returns `Range`. All this is checked against exact arithmetic on 60000 random and nearly cancelling pairs with errors of their own (`bounds_hold`). On rounding to double the low part joins the bound. A weight whose enclosure contains 0 is returned as 0 and its bound grows by its size, which keeps the statement true
(so a centred first derivative has weight exactly 0 at the centre).
`apply` adds the products by Algorithm 5.3 (Dot2) of Ogita, Rump, Oishi: by their Proposition 5.5 off by at most u |sum| + g^2 sum |w_j f_j|, g = Nu/(1 - Nu), without overflow and underflow (products below about 2^-968 lose their errors).

## 2. `derivative`, `jacobian`, `hessian`
**`reliable()` and `error` are estimates from samples of f, not bounds: a part of f too small or too fast to show in the samples can make them wrong, by any factor, mostly for k >= 4; give `scale`, the length over which that part changes.**
**Plain smooth functions too, rarely**: 1 reliable result in 4000 to 10000 is off by more than its estimate, where two estimates from long steps agree by chance: by up to 196 times in random runs, 7700 in a search. For k = 1 none was seen. With central differences the relative error of such a result stayed at 2e-6 or less for k = 2 to 5 and nearly always below 1e-3 for k = 6 and 7 (5e-3 was seen), but for k = 8 it reached 15%: ln(2 + sin(6.5115340662x)) at 0.06977457948102714 gives 3401500 +- 58, right is 2948990. A milder case: ln(2 + sin 2x) at 2.9, k = 8, gives -25954 +- 8 as `NoiseLimit`, right is -25805, 0.6% and 18 times the estimate. With `Forward` or `Backward` the relative errors are larger: exp(sin 2.92x) at -3.3221516971544585, k = 5, forward, gives 1264.67 +- 1.07, right is 1266.87 (1.7e-3); 29% was seen for k = 7. `scale` = 0.5 cured the points that were found, but **doesn't prevent such misses**: with it they happen at other points, about as often or a third as often, by at most 7 times the estimate in the runs made, some off by more than 1e-3 (RESULTS.md, section 4).
For instance f = sin x + 4.19e-12 sin(248.4 x) at x = 18195, k = 7, gives -0.5166 +- 8.2e-4, `NoiseLimit`, the derivative of sin x alone; right is -244480. With `scale` = 1/248.4 it is -2.7e9 +- 1.1e15: honest, but no use either. The rates are in the tables below.

With f(x+-h): O(h) = (f(x+h)-f(x-h))/2, E(h) = (f(x+h)+f(x-h))/2 - f(x). O/h and E/h^2 are power series in t = h^2, whose coefficient p = floor((k-1)/2) is f^(k)(x)/k!.
It is estimated from q geometric steps by the weights of section 1 on t = 1, 4, 16, ... (p = 0: Richardson extrapolation, i.e. Romberg/Ridders). One-sided: weights on h = 0, 1, 2, 4, ...

**Steps**: h = C 2^e, C = 6918863926548139/2^53 = 0.768148..., e falling by 1, then rounded to a multiple of the ulp of |x| + h, so that x+-h are what they should be; the quotient is then scaled to the nominal
step, and what that leaves counts as noise. The smallest step is about 2^10 ulp(x). The first one is the largest <= max(|x|, 1), or <= `scale`.
*Whole periods.* If all steps are multiples of a period P of a part of f, that part is invisible. Claim, for m = 1..400 and 1461 (four years in days): (a) P = m, every step C 2^e >= P/2 with e < 50: C 2^e/P is at least 7.39e-4 from the nearest integer;
(b) P = 1/m, every step C 2^e >= P/2, e negative too, with e + v < 50 where 2^v is the power of 2 in m (m = 1: e < 53): at least 5.789e-4, the least at P = 1/125, e = -5. (Without that limit it is false: C 2^49 is a multiple of 1/16, for C has 53 bits.) Proof: a finite count in integers by the
test `steps_and_periods`; `tools/step_constant.py` searched for C, with e >= 0 only. For P = 2^i m or 2^-i/m it follows, with e shifted. This is all that is claimed: **P = C 2^i is a period of every longer step, and any other choice of steps has such periods too**. (Round 1 took C = 757/1024 "because 757 is prime"; but 757 2^(e-10) is an integer from e = 10 on,
which is |x| >= 1024: all steps at whole periods of sin(2 pi x).) What catches the periods that aren't on the list, and those on it whose phase of 6e-4 is little, is the check that follows.
*First guess.* |x| says how fine the doubles are near x, not how fast f changes: for x^2 + sin(2 pi x) at 1e6 the first step is a million periods. What others do, by their documentation: numdifftools takes max(log(e + |x|), 1), SciPy 1/2 whatever x is, statsmodels
eps^(1/s) max(|x|, 0.1), Math.NET 1 + |x|, FiniteDiff.jl relative for large and absolute for small x. The first two are right for periodic parts at large x, and lose digits or everything for ln x or x^3 at 1e10, where 1/2 is a few ulp. Here the long
steps are tried first, since they are the most accurate **if** f is smooth over them, and the check decides whether it is. A wrong first guess costs about 2 evaluations per halving. The unit of f, if known, belongs in `scale`.

Noise of f. 7 values at x + j d, d about 2^-40 |x| (2^-44 from |x| = 2^20, 2^-33 for x = 0; 2^10 and 2^20 times that if all 7 are equal), give the noise level by differences (More-Wild, section 3,
ECnoise). Each value is taken to be wrong by the largest of 2u(|f(y)| + |f(x)|), 4 times that level, `noise` |f(y)|, and 2^-1073, two units of the subnormal numbers: a value below 2^-1022, or one that came out as 0, is off by half a unit or so however small it is, and
halving it costs as much. This goes through the weights like the rest, and a quotient or a result that is itself below 2^-1022 carries 2^-1074 more. So no error estimate is 0, and f = 0 everywhere ends as a constant does. (Round 3 had no such part: for exp at -730 it returned 0 +- 0, `Converged`.) Values of only a few units say little:
see RESULTS.md, 2f. The first time the check below fails, the level is measured again at 14, 24, 44, 97 and 11000 times d (sin(6.283 x) at 3000 rounds its
argument, which shows at some distances and not at others; x^3 - 1 near 1 shows its rounding errors only far out); if it is over twice as large, the search is repeated with it. The same values give the slope very close to x, with an error of its own. An argument
off by a rounding (sin(3x) at 1e9) is allowed for by 2u |x f^(k+1)|, from the same table.

**Noise of the argument.** The values of f are off by more than their own rounding where f cancels: x*x is rounded to a multiple of 2^-53 near 1, so 1 - x*x, which is subtracted without any error, is off by up to u, however small it is, and between two jumps the computed function is a straight line of slope -2.
Derivation. Let f be computed backward stably: the result is f(y (1 + d)) (1 + e) with |d|, |e| <= c u, c a small number. To first order that is f(y) + y d f'(y) + e f(y). The last part is the noise of the value, above. The new one is at most c u |y| |f'(y)|, and in (f(x+h) - f(x-h))/(2h) it is at most c u (|x| + h) |f'| / h,
which for |x f'| >> |f| (1 - x^2: 2x^2 against 1 - x^2) is what matters. c = 2, as for the values. Row by row: 2u (|x| + h) s goes with each value of f through the weights into the error, twice that into f(x+h) + f(x-h) - 2 f(x).
s is the largest slope |f(x+-h) - f(x)|/h of all rows used and of the values very close to x. For the Hessian the slope of psi (below) is that of f along the two directions, not of the difference.
A backward stable f stays within this; one that isn't (x - sin x near 0, off by u |x|, not u |x f'|) is covered by what follows on staircases, and not perfectly (RESULTS.md, 2g).
This noise is an upper limit, which most functions don't reach (x^2 has none, nor have sin and exp of a library that rounds well). **So it is only added to the error that is returned, and decides nothing**: which steps are used, whether a misfit is noise, whether a result is refused, all that is as if the term
weren't there. An earlier version let it excuse a misfit; for a steep f that limit is huge (sin at 1e6: 2e6 roundings of f), and small fast parts beside it were called noise: sin x + 1e-12 sin(100 x) at 1e4, k = 4, gave the derivative of sin x alone, 40 times the estimate off (test `a_ripple_on_a_steep_function`).
**The price: error estimates far wider than need be for a steep f that is better than backward stable**, all the more as the steps are chosen as if there were no such noise. Medians of the relative error estimate, with the term and without it (200 points each; the true errors are much smaller, none was missed):

| f | k = 1 | k = 2 | k = 4 | k = 6 | k = 8 |
|---|---|---|---|---|---|
| exp, x in 1..100 | 1e-12, 5e-14 | 1e-10, 1e-12 | 9e-7, 3e-9 | 1e-3, 3e-6 | 0.8, 1e-3 |
| exp, 300..700 | 1e-11, 2e-13 | 1e-9, 1e-12 | 2e-5, 3e-9 | 0.02, 3e-6 | 6, 1e-3 |
| sin, 1..100 | 1e-13, 3e-14 | 9e-12, 1e-12 | 3e-8, 3e-9 | 3e-5, 3e-6 | 0.02, 1e-3 |
| sin, 1e4..1e6 | 4e-9, 1e-11 | 5e-8, 2e-11 | 8e-5, 5e-9 | 0.01, 6e-6 | 1, 1e-3 |
| sin(x - 1e6), 1e6 + 0.1..3 | 2e-7, 2e-10 | 5e-7, 2e-10 | 6e-5, 2e-8 | 0.02, 7e-6 | 1, 1e-3 |
| ln, 1..1e6 | no difference | | | | |

So from k = 6 on, `reliable()` for exp or sin may come with an error as large as the derivative, though the value has 4 digits or more. An error beyond the range is infinite, and the result isn't reliable then (e^(50 x) at 13.5, k = 8).

**Staircases.** Rounding makes a computed f a staircase near a cancellation: 1 - cos x near 0 is a multiple of 2^-53, x - sin x one of ulp(x), a value rounded to two decimals one of 0.01. Three things then go wrong without a sign in the differences, and each only adds to the error, k!/h^k-fold like the noise:
- *The steps lie the same way on both sides of x*, and the differences cancel: 1 - cos x at 2.08e-8, k = 2, `scale` = x, has f(x+h) + f(x-h) - 2 f(x) = 0 at every step used. The height of a step is taken from the values that the result rests on and the six values of the check (item 3): it is the last bit that is set in any of them, or the smallest difference
  from f(x) if all others are multiples of it (to 1/16). At the six points the arguments have all their digits, so for a smooth f the last bit is that of its rounding, and the smallest difference (at 0.0081 h) isn't a divisor of the others. The height counts as an error of every value, where it exceeds the noise of the value that is known.
- *f is constant on all steps used*: 1 - cos x is 0 for |x| < 1e-8, and with a small `scale` everything is 0 +- 0. The first change of f further out is looked for by bisection, up to the first step that no `scale` would give, or closer where f isn't finite (for each output by itself), and its size is an error of every value, at least 4u times the change at that step.
- *All steps lie between two jumps*: (1 - cos x)/x^2 near 2e-8 is c/x^2, c a multiple of 2^-53, with a slope of -4e7. With `scale` given, two longer steps are looked at (up to 12, but none above |x|, if f hardly changes over `scale`: |value| h^k/k! < |f(x)|/4) for a jump as in item 4, and its size is an error of every value.
- *The same with the steps cut short on one side*, by a bound or by `direction`: (1 - cos x)/x^2 at 1.4e-8 with `lower` = 0 has no central step beyond x, and forward ones may stop before the next jump (the version of round 7 gave -8.2e7 +- 2e-5, `Converged`, for -1.2e-9). So each side is looked at by itself, on steps that no difference uses:
  as far as the first step that no `scale` would give (with `scale`, 3 steps further than it, or 2 to 4 |x| if f hardly changes over it), and at the bound itself if that is nearer; with a `direction` of `Forward`, `Backward` or `Central` the side asked for (`Central`: both). A jump is what is left, and no longer shrinks, when the interval over which
  the misfit to the polynomial through up to six shorter steps (or, far out, f itself) changes most is halved until it is far shorter than the steps of the result; a pole grows there, a corner shrinks, and neither counts. A Hessian does this off the diagonal with the four corners of a square on each side. The search only adds to the error; value, scheme and steps stay as they are, but for a repeated search as above.
With `scale` between x/100 and x and x in 1e-9..1e-4 the three functions named here had 0 misses in 812684 reliable results (RESULTS.md, 2h); 64% were missed before any of this, 12% with the noise of the argument alone. What it can't see: an f that is constant wherever it is finite or allowed (1 - cos x with bounds +-1e-8 gives 0 +- 5e-315, as a constant would), and jumps further out than those steps.
Next to bounds and one-sided, 21 functions near a cancellation at 1e-10..1e-4 and 8 rounded ones, k = 0..8 and mixed derivatives: 136 of 135596 reliable results missed, where round 7 missed 11576 (RESULTS.md, 2h). **88 of the 136 are wrong by more than 10 times, without limit**, and are of two kinds: sqrt(1 - cos(x)^2) = |sin x| within 1e-7 of its corner at 0,
where the slope of the other branch comes out (-0.999998 +- 8e-6 for 1), as for all corners close to x; and (1 - cos x) ln x near 1e-8 for k >= 5, and off the diagonal of a Hessian without bounds, where f is NaN for x < 0 and 0 up to 1.05e-8 (0 +- 7e-306 for -9e-8). **There, below x = 1.05e-8, every reliable mixed derivative was wrong** (in two independent runs: 89 of 89, 123 of 123), and so it is for any f whose computed value is constant from a NaN edge to past x ((x - sin x) ln x, (1 - cos x) sqrt x): give a lower bound. With 0, or even -1, the answers tried were honest, though not always of use (-2.2e-8 +- 2.4e-5).
With default options no such step is left out, but the jumps may be of many sizes: sqrt(1 - cos(x)^2) at 1e-8..1e-7 is missed in 85 of 388 results, by up to 5.8 times, x - sin x, x in 1e-8..1e-4, k = 1, 2, in 528 of 20708, by up to 9.1 times. (1 - cos x)/x^2 gives `Unresolved` there, or an honest error.

Error estimate of the entry with q nodes ending at step i: c max(|A_iq - A_i,q-1|, |A_iq - A_i-1,q-1|, |A_iq - A_i-1,q|) + sum |weights| noise, c = 1; 4 for k = 5, 6 and 8 for k = 7, 8; one-sided 1.5, 4, 8, 16, 32, 64, 128, 512 for k = 1..8, for their truncation error falls slowly (all these factors are experimental); 4 or 16 where the differences fall
slowly from row to row (x^(3/2) at 0). The smallest is kept. What must also hold:
1. Fit. The misfit of a row is the larger of that difference and of how far the other half of the series misses f(x), in units of f. A result is sound if its misfit is at the noise (8 times), or fell 256-fold in
   two rows, or fell 8 rows running; and the next, smaller step mustn't break it. This keeps x^2 + sin x at 1e4 from "converging" to 2x with steps of 1e3, where the sine is as good as random.
2. Slope. If the first derivative on the same nodes contradicts the slope very close to x, the entry is dropped, unless it was solid (1e-6 of f's movement) twice: then there are two answers, and the status says so.
3. **The check**, for every result that would be called reliable. f is evaluated at six more points, at -0.57, -0.146, -0.0081, 0.034, 0.318, 0.755 times the smallest step used (irrational fractions; one-sided: the absolute values), and compared with the
   polynomial through the values that gave the result. A deviation beyond the noise and four times the difference of the two best degrees refutes it, and the search goes on below that step. If the two degrees themselves differ by more than 8 times the noise, up to four more
   steps are asked for. A part of f faster than the steps is seen here unless it is at most a few times the noise, or fits at 6 more points by chance.
4. **Coarse functions.** If f is constant close to x and moves by jumps further out (single precision, rounded to some decimals), whether the search ended with a reliable result or `Unresolved`, or if longer steps were refuted because of a jump next to the shorter ones ((1 - cos x)/x^2 near 0 is m 2^-53/x^2 with integers m), a bisection of at most 40
   evaluations finds the size of the jump, and the search is repeated with that as the noise.
   A **small coarse part** beside a smooth one, sin x + f32(x)/1000 or exp x + a term rounded to 7 decimals, is smooth between its jumps, with a slope that lacks the coarse part. So whenever the result rests on steps more than 8 halvings beyond what its table needs, or longer steps were refuted, the longer steps are compared
   with the polynomial through the next 1 to 3 shorter ones, and where they miss it by over 8 times the noise a bisection (up to 8 of them) tells a jump, which is there at once, from a smooth misfit, which grows from nothing. Twice the jump is then the noise. **This is a search, not a proof**: in RESULTS.md, section 2d, the slope of
   such a part was lost, or the error estimate too small, in a few of 1000 reliable results, mostly by less than 3 times. Not found by it are jumps below about 8 times the noise of f, jumps further out than the steps looked at, and **jumps between the steps**: those of sqrt(1 - x*x) near 1 are neither small nor far out, and it doesn't find them. (An earlier version of this text said that only the first two kinds are missed.) They are covered by the noise of the argument above, as long as f is backward stable, or by what is said on staircases. A true step function gets the same treatment. Where the coarseness is known, giving it as `noise` is cheaper and surer.
**Large x.** h^k, or f/h^k, may leave the range though the derivative doesn't: if k times the exponent of max(|x|, scale) is above 400 the variable is divided by a power of 2, and an f(x) above 2^960 is multiplied by 2^-128; the result is scaled back. A value that then is subnormal or 0 carries 2^-1074
   more in its error; one beyond the range is infinite and `Unresolved`. (Round 2 returned 0 +- 0 for one-sided second derivatives beyond |x| = 1.3e154.)
5. Corners. If the 7 values are two straight pieces meeting at x, or the slopes there grow like a cusp, or f jumps, the result isn't reliable for any k (`NotSmooth`, `Inconsistent`, `Unresolved`).
Stop, always after one more step: tolerance met; or the noise term alone exceeds the best estimate; or no gain in 6 steps and the error is noise; or `max_levels` steps, or the smallest step.

Status:
| | |
|---|---|
| `Converged` | error <= atol + rtol abs(value) |
| `NoiseLimit` | the error estimate stands, but it is above the tolerance and smaller steps are worse. A reliable 0, the derivative of a constant for one, always ends here and never as `Converged` if atol = 0, for its error is at least 2^-1074 |
| `MaxLevels` | the best so far |
| `Inconsistent` | no sound result, or a contradiction with the slope very close to x that neither the check nor a larger noise could settle. The value is the one with long steps; for k = 1 `error` covers both where there are two answers, otherwise and for k > 1 it is infinite |
| `NotSmooth` | the one-sided slopes differ, as for abs(x) at 0; k = 1: `error` >= half the difference; k > 1: infinite |
| `Unresolved` | neighbouring doubles give unrelated values (sin at 1e20), or the slope is beyond the range; error infinite |
| `NonFinite` | f(x) isn't finite, or no step tried gave finite values and enough of them for order k (next to a pole or the end of the range); value NaN. **Misleading for a tiny `scale`**: if it is below the smallest step, about 2^10 ulp(x), or h^k underflows, no step is tried or none is of use, and a finite f gets this status too: sin at 1/2, k = 2, `scale` 1e-15 or 1e-200. (For k = 1 the slope from the values very close to x is returned there, `MaxLevels`.) |

`reliable()` is `Converged` or `NoiseLimit`, with a finite `error`. **What it is worth** (measured, RESULTS.md, section 2; "missed" = called reliable with an error above the estimate). For a part of f that changes much faster than x itself, by its amplitude in
roundings 2^-53 |f(x)|, default options, x in 1e3..1e7, k = 1..8:

| amplitude in roundings | 1 to 10 | 10 to 100 | 100 to 1000 | over 1000 | any, with `scale` = 1/w |
|---|---|---|---|---|---|
| missed, slow part x, x^2, x^3 | 84 to 99% | 1 to 25% | 0; k = 2 up to 0.2%, k = 3 0.6%, k = 5 0.2%, k = 7 1.8% | 0 in 80000 runs | 0 in 140000 runs |

**The table holds for slow parts with |x f'| about as large as |f|. It is not true for others**, where roundings of the argument count too, and k is high. sin x + A sin(w x), x in 1e3..1e7, and e^x (1 + A sin(w x)), x in 100..700, w = 1..1000, k = 1..8, by A in roundings of f(x) (40000 runs, RESULTS.md, 2h):

| missed of the reliable ones | 10 to 100 | 100 to 1000 | 1e3 to 1e4 | 1e4 to 1e5 | 1e5 to 1e6 | 1e6 to 1e7 |
|---|---|---|---|---|---|---|
| sin x + A sin(w x) | 12% | 7.6% | 3.9% | 0.6% | 1.6% | 0.5% |
| e^x (1 + A sin(w x)) | 2.1% | 0.3% | 0.2% | 0.4% | 1.9% | 1.2% |

Above 1000 roundings nearly all of them have k >= 4 (k <= 3: 2 of 9559), and some are wrong altogether (worst: 7e9 times the estimate). 1 - x^2 + A sin(w x) next to x = 1 is missed in 99 of 275 where A is below 10 roundings of x f'(x) (however many of f(x) that is), and in 0 of 318 above. So for a steep f count A in roundings of |x f'(x)| if that is the larger one, and give `scale`.

The first table is for w = 1 to 100 at large x. With w |x| from 30 to 1e5 at any x (120000 further runs, k = 1..4, counting errors over 10 times the estimate) it was 6 of 13265 at 100 to 1000 roundings, 10 of 40041 at 1e3 to 1e6, nearly all for k = 4, and none above. Another exception above 100 roundings: when neighbouring doubles near x are more than about 1/1000 of a radian of the fast part apart (w ulp(x) > 2^-10; x + sin(200 x)/1024 beyond 1.5e10, seen at 285 and 479 roundings), the part looks like noise at every
distance and is missed. With `scale` = 1/w the answer at such points is honest but nearly useless: `MaxLevels` with a large error, or `NonFinite`, for no step is left between ulp(x) and 1/w. Parts below 10 roundings are lost in the noise for steps of the size of |x|; with steps of their own size their derivative can still be seen, as the last column shows. If a periodic part, or a peak, changes over a length L far below |x|, say so in `scale`: L, or 1/w for sin(w x). `scale` is where the steps begin, the largest one that a result can rest on (a few longer ones are only looked at for jumps, inside the bounds), and nothing else: it makes no result more accurate for a smooth f. Too small, it leaves only steps in which the roundings count more:
with `scale` = 1 - x for sqrt(1 - x^2), 1 - x in 1e-7..1e-4, the errors are up to 7e-5 (relative) instead of 2e-5, median 1e-6 instead of 2e-10, within the estimate, and one result in 9 is refused. Don't give it because "f changes over that distance" near an end of its domain; steps that leave the domain are cut down anyway.
**One-sided derivatives of an f that falls faster than exp have no limit of the error where f(x) is a few units of 2^-1074 or 0**: exp(-x^4) at 5.226, forward, k = 4, gives 0 +- 8.7e-320, `NoiseLimit`, and right is 1.22e-313, 1.4e6 times that. All values in the direction of the steps are 0 there (RESULTS.md, 2f).
One-sided differences (by request or at a bound) are missed in 0 to 0.3% of the runs for these families for k = 1..8, and in up to 1% for sqrt(x^2 + a^2), a far below x, k >= 6, then by up to 100 times. **More often, and with no limit of the size, on curves that have levelled off**, where f' h is a few roundings of f: `Forward` missed a logistic curve and a decay in 24 and 14 of 1500 runs for k = 1, by up to 63 and 5.4e4 times, and in 60 and 61 of 1500 for k = 8, by up to 1.4e36 times; close to where the curve becomes flat (30 to 36 of its time constants out) in 684 and 391 of 1500.
NOT detected: a corner of f itself next to x: max(x - p, 0), k = 1, |x - p| from 1e-9 to 1, is missed in 11% of the runs, by up to 5.9 times; a corner in f' or a higher derivative (x|x| at 0, k = 2, and |x|^3, k = 3, give 0, their symmetric derivative, as `NoiseLimit`), nor one close to x: sin x + max(x - p, 0)^2, forward, k = 2, x 1.4e-8 to the left of p gives 1.0404 +- 1.5e-9, `Converged`, and right is -0.9596, for the corner's effect on the values nearest to x is below a rounding of f
(central differences there: too small in 11 of 150 runs, by up to 16 times; exp x + 1e-6 |x - p|, p 1e-8 away: 5 of 148, up to 3.5 times); an event in f outside all points looked at (a peak away from x by many of its widths: its derivatives at x are then below the rounding of
f, though they needn't be small against the rest of a high derivative).
Non-finite f(x+-h): the step is cut down (bisection on the exponent to the largest usable step). If one side stays non-finite down to the smallest step, the other side is used and `scheme` says so.

Bounds: f is never called outside [lower, upper]. At a bound: one-sided, inward. Closer to one than the first step: both the shortened central and the inward one-sided differences are done, the smaller error wins.
`direction` forces a side.

`jacobian(f, x, n)`: f(x, out) fills out[0..n]. Result n x m, row-major, entry (i, j) = df_i/dx_j, with errors and statuses per entry. All outputs share the evaluations. n = 0 or m = 0 give empty matrices.
`hessian(f, x)`: m x m, exactly symmetric (each pair is computed once). Off the diagonal: psi(t) = f(x+t(a+b)) - f(x+t(a-b)), psi''(0) = 4 a'Hb, a = s_i e_i, b = s_j e_j, s = power of 2 near max(|x_i|, 1);
near a bound psi(t) = f(x+ta+tb) - f(x+ta) - f(x+tb) + f(x), psi''(0) = 2 a'Hb, one-sided. The noise of the values of f, not of psi, is used.
A Jacobian's column moves one variable only. Roundings that f makes with the others are the same at all points and can't be seen: d/dx1 of cos(x0 - 2.7 x1) x1 at x0 = 1e5 inherits the rounding of the argument, about ulp(x0), as an error that is not in the estimate (2 of 1539 entries of this function, 1.3 times; one of 1572 in another test, 18 times the estimate. **An ordinary case where it is the rule**: a sin(2 pi t) + ... at a calendar year t, a sin(2 pi t/86400) + ... at a Unix time t: the entry d/da was missed in 371 and 397 of 400 points, by up to 949 and 1530 times (d/dt in none). The absolute error is about one ulp of the sine's argument, up to 2 ulp where t/86400 is rounded too: against the exact 2 pi up to 1.7e-12 and 3.0e-11 there, up to 2.0e-6 for sin(2 pi t) at a Unix time in seconds (RESULTS.md, section 4). Elsewhere, **where that noise is large, without limit**: with 1/(1 - x0^2) as a factor, x0 up to 1 - 1e-8, the derivative by x1 was missed in 72 of 199 entries of the Jacobian and 61 of 400 of the Hessian (at other points: 85 of 200 and 74 of 398), by up to 4e5 times (1.8e5), and a function with an offset of 1e8 roundings in 89 of 400 (at other points: 77), by up to 4e6 times). SciPy nests two Jacobians: its result isn't symmetric and ignores the
inner error.

## 3. `complex_step`
Im f(x+ih)/h for f real on the real axis and analytic (Squire-Trapp, after Lyness-Moler), h about 2^-70 |x| (x = 0: 2^-200). If Im f comes out below 2^-960, h = 2^-40 |x| is used instead, so that it doesn't underflow; the truncation (h/x)^2 is still nothing.
Error estimate, ten evaluations: E1 = 4 max |d_i - d| + 8u |d| + 8 2^-1074/h from d at x and three others at x + ulp, x - 2 ulp, x + 3 ulp with steps 4h/3, 5h/4, 3h/2, which contains the change of f' between these neighbours, i.e. what a rounding of x does; and
E2 = 8 times the roughness of d at 7 points about 2^-28 min(|x|, 1) apart (at least some ulp), at unequal distances, for at equal ones the rounding of an inner value may drift like a slope: their divided differences of order 5 and 6, over what these are for random errors of size 1. They are nothing for a smooth function. The larger of E1, E2 counts.

**Where this is not enough: digits lost by cancellation inside f.** In (e^z - 1)/z near 0, e^z rounds to the same double at all neighbours of x, so all values share one error and look consistent. Of this kind are 1/(e^z - 1), (e^z - 1)/z, z^3/(e^z - 1), (e^z - 1 - z)/z^2, (1 - cos z)/z^2, sqrt(z^2 + 1) - z,
and also **sin(z)/z near 0**, where nothing cancels in real arithmetic but the complex division computes x cos x - sin x. Without `check`, for x in 1e-6..1, the estimate was too small in 1 to 7 of 1000 calls each for five of them, by 1.2 to 5 times (in other runs once 6e7 times, for sin(z)/z), but **in 311 of 1000 for (1 - cos z)/z^2**, by up to 2e10 times: below x = 1e-4 or so, cos z is the same double over all distances looked at. (tan z - z)/z^3 and log(z + 1) - log z (for large z) are of this kind too. There is more of this kind, 300 points each: (sqrt(1+z) - 1)/z, too small in 123, by up to 1e11 times; (cosh z - 1)/z^2, in 94, up to 3e10; (z - sin z)/z^3, in 7 and 14, up to 2.8e10. Below that range sin(z)/z
is no better: at 1.03e-8 it gives 0 +- 5.8e-303 for -3.4e-9. Before E2, in round 2, it was nearly every call for the first two. **So without `check` the error covers roundings, not cancellation, and `suspect` is false
because nobody looked.** Use `check` unless f is known to be harmless.

With `check` (65 evaluations in all, the median of 4500 calls; at most 358 there): the roughness also at 2^-32, 2^-20 and 2^-14 |x|, and `derivative` of the real values f(x) (once more with scale |f/f'| if x is the wrong scale). `suspect` is set if
1. the derivative from real values isn't reliable, or its error is above max(error, 2^-16 |d| + 2^-40 |f/x|): then real values can't tell; or
2. it differs from d by more than both errors: then `error` is at least the difference; or
3. d changes at x (E1 > 2^-10 of the real slope) where the real slope doesn't: a program that is analytic on one side only; or f isn't real on the axis (|Im| > 64 eps |Re|).
Otherwise `error` is max(E1, min(E2, 4 (gap + error of the real derivative))). `suspect` means **not confirmed**, not wrong: for the functions above, at x in 1e-6..1, it is set in 0 to 34% of the calls, for sqrt(z^2 + 1) - z at 1..1e6 in 38%, most often where most digits are lost, and the value is usually right to within `error` there too. Rates in RESULTS.md, section 3: with `check` and without `suspect`, no estimate was
too small in 10538 results of the twelve functions of that section, nor in some 13000 of further runs. It is no proof: a rounding error common to the complex and to the real values at all distances looked at stays unseen.

## 4. Not in this pack: Taylor coefficients
Rounds 1 to 9 had `taylor` (coefficients from values on circles), `taylor_from_real` and `cauchy_alias_bound`. They were taken out: `taylor` returned wrong coefficients with status `Ok` where f is the sum of a fast-growing part and one with a singularity near z0
(exp(18 z) + 1/(1 - 3z) at 0, default options: a_2 = 162 +- 4, right is 171). This pack makes no statement about Taylor coefficients.

## 5. `scipy_derivative`
`scipy.differentiate.derivative`'s rule for a caller that needs its numbers: the same nodes, order, step rule, stopping tests, `status`, `nit`, `nfev`; vector outputs, each with its own status.
SciPy's `jacobian` is this per column. Differences from SciPy 1.18.1:
1. A step lost to rounding (some node with |(y - x) - h| > 2^-20 h) gives status `StepLost`, value NaN. At x = 1e20, x + 1/2 = x: SciPy's
   result for f(x) = x is -2.9e7 (the rounding error of its weights times 1e20), with status -2. With order 3 and factor 3, sqrt at 1e20 gives derivative 0, error 0 and
   success (true value 5e-11). Proof that no digit is meant: all values of f are equal.
2. The weights are the correctly solved ones, not those of a linear solve with a Vandermonde matrix: values differ in the last digits.
Kept, though weak: the error is |last change|, so two equal wrong values "converge". For x^2 + sin(2 pi x), x in 1e3..1e6, k = 1, more than 170 of 1000 results with success are off by more than their error (RESULTS.md, section 3), and at x = 552397.8975000001 with order 8, factor 3, step 1, forward, the answer here is 1104800.765625 with error 0 and
status `Converged`; the true value is 1104800.820. (Within 5e-4 of that x, 4161 of 10001 such runs end with error 0 and status 0.) Use `derivative` for an error that means something. (An earlier version said that SciPy reports success for sin(32 pi x) at 0. It doesn't: `derivative(lambda x: np.sin(32*np.pi*x), 0.0)` gives 92.47, status -1, success False, and so does
`scipy_derivative`.)
