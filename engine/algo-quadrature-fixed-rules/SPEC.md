# quad.fixed-rules: fixed and composite quadrature rules

## Where it is used
`engine/algos-quadrature/src/fixed_rules.rs` has the kernels and `lib/_packs/quadrature_fixed_rules.py` what is Python's (types, broadcasting, messages) for SciPy's `cumulative_simpson`, `romb` and `newton_cotes`. SciPy's and NumPy's `trapezoid`, `cumulative_trapezoid` and `simpson` and MATLAB's `trapz` and `cumtrapz` keep their own code: this one is more exact, but slower on long lines and on samples such as the far tails of a Gauss curve.

## The calls it serves
| system | call | here |
|---|---|---|
| NumPy, SciPy | `trapezoid(y, x, dx, axis)` | `trapezoid` |
| SciPy | `cumulative_trapezoid(y, x, dx, axis, initial)` | `cumulative_trapezoid`; `zero` for `initial=0` |
| SciPy | `simpson(y, x, dx, axis)` (1.11 and later) | `simpson` |
| SciPy | `cumulative_simpson(y, x, dx, axis, initial)` | `cumulative_simpson` |
| SciPy | `romb(y, dx, axis, show)` | `romb`; `romb_table` has the table that `show` prints |
| SciPy | `newton_cotes(rn, equal)` | `newton_cotes(n)`, `newton_cotes_at(positions)`; more general: `weights_on(nodes, a, b)` |
| (none) | Clenshaw-Curtis, Fejer 1 and 2 | `clenshaw_curtis`, `fejer1`, `fejer2`, and as a `Family` in `fixed_quad` |
| MATLAB | `trapz`, `cumtrapz` | `matlab::trapz`, `matlab::cumtrapz` |

## Data
`Samples { y, shape, axis }`: a real array in C order, `axis` from -ndim to ndim - 1. A *line* is the N samples along the axis for one choice of the other indices; lines are numbered in C order of these. Results are in C order: the shape without the axis, or with the axis' new length.

`Spacing`: `Step(h)`; `Steps(h)`, one step for each line; `Points(x)`, N points for all lines; `PointsEach(x)`, an array of y's shape. Points needn't be sorted, except for `cumulative_simpson`.

Left to the caller: complex samples (the rules are linear: once for the real and once for the imaginary parts), single precision (round the result), broadcasting of other shapes, complex points.

Below h_i = x_(i+1) - x_i, exactly (not rounded, as SciPy's is).

## Definitions
**Trapezoid.** sum of h_i (y_i + y_(i+1))/2. N = 0 or 1 gives 0. The cumulative form gives the sums over the first 1, 2, .., N - 1 intervals, with a 0 before them if `zero`; N = 0 is `Empty`.

**Parabolas.** P_i is the parabola through the samples i, i+1, i+2, D_i = ((y_(i+2) - y_(i+1))/h_(i+1) - (y_(i+1) - y_i)/h_i)/(h_i + h_(i+1)) its leading coefficient. Its integrals are
- over both intervals: s (y_i + y_(i+2))/2 - s^3 D_i/6, s = h_i + h_(i+1);
- over the first: h_i (y_i + y_(i+1))/2 - h_i^3 D_i/6;
- over the second: h_(i+1) (y_(i+1) + y_(i+2))/2 - h_(i+1)^3 D_i/6.

Proof: P = L + D (x - p)(x - q), L the line through the samples at p and q, and the integral of (x - p)(x - q) from p to q is -(q - p)^3/6.

**Simpson.** N odd: the sum of the integrals of P_0, P_2, .. over both their intervals. N even, N >= 4: this for the first N - 1 samples, and the last interval by the second integral of P_(N-3) (Cartwright's correction, SciPy from 1.11 on). N = 2: trapezoid. N = 1: 0, whatever the sample and the step are. N = 0: `Empty`. For N >= 3 exact for polynomials of degree 2; for equal steps and odd N, of degree 3.

*Equal points* (`Points`, `PointsEach`, N >= 3; a step 0 isn't meant, it gives 0). If two neighbouring points of a pair are equal, or two of the last three for the correction, there is no parabola. The same infinity twice counts as equal too. `Repeated::Refuse` returns `RepeatedPoints(line)`. `Repeated::LikeScipy` gives what SciPy 1.18.1 does, where every quotient with divisor 0 is put to 0: for finite data a pair gives s (y_i + y_(i+2))/3 (0 if both steps are 0); the correction h_(N-2) y_(N-1)/3 if h_(N-3) = 0, 0 if h_(N-2) = 0, h_(N-2) y_(N-2)/3 if x_(N-3) = x_(N-1). This is not an integral of anything: y = 1, 1, 1 at 0, 0, 1 gives 2/3. (x_i = x_(i+2) in a pair with h_i not 0 is no special case: 0.)

**Cumulative Simpson.** Interval i is integrated by the first integral of P_i for even i, except the last interval of all, and else by the second integral of P_(i-1); the results are the partial sums. N < 3: trapezoid. For N >= 3 points must ascend strictly, else `NotIncreasing(line)`; a NaN isn't counted as a violation, and gives NaN. `initial` (one value, or one for each line) is put in front and added to all. The last value is `simpson`'s for odd N and for even N.

**Romberg.** N = 2^k + 1 samples, k >= 0 (`Domain` else). R(0,0) = h (N - 1)(y_0 + y_(N-1))/2, R(i,0) the trapezoid sum with every 2^(k-i)-th sample, R(i,j) = R(i,j-1) + (R(i,j-1) - R(i-1,j-1))/(4^j - 1) (DLMF 3.5.10, 3.5.11). The result is R(k,k); `romb_table` gives rows R(i,0..i).

**Interpolatory weights.** `weights_on(nodes, a, b)`: distinct finite nodes x_0 .. x_n in any order, a < b; w_i is the integral over [a, b] of the Lagrange polynomial l_i. `degree` is the largest d with: the rule is exact for all polynomials of degree d. `constant` is C = E(x^(d+1))/(d+1)!, E = integral minus rule, for the interval as given. So E(f) = C f^(d+1) for every polynomial f of degree d + 1. C is infinite, or 0, where it is beyond the doubles.
`newton_cotes(n)`, n >= 1: nodes 0, 1, .., n on [0, n]. `newton_cotes_at(p)`: positions with p_0 = 0 and p_n = n = p.len() - 1 (`Domain` else).
For equal steps E(f) = C h^(d+2) f^(d+1)(xi) for some xi in the interval and every f with a continuous derivative of that order, d = n for odd n and n + 1 for even n (Hu, "Error of closed Newton-Cotes formulas"). For other nodes this form with one xi can be false (it needs a Peano kernel of one sign), and nothing of the kind is claimed.

**Clenshaw-Curtis and Fejer rules** with m nodes on [-1, 1] (interpolatory, weight 1), nodes ascending:
| function | nodes | m |
|---|---|---|
| `clenshaw_curtis(m)` | cos(k pi/(m-1)), k = 0..m-1; for m = 1 the node 0 | 1 .. 2^32 - 1 |
| `fejer1(m)` | cos((k + 1/2) pi/m), k = 0..m-1 | 1 .. 2^32 - 1 |
| `fejer2(m)` | cos(k pi/(m+1)), k = 1..m | 1 .. 2^32 - 1 |

Exact for degree m - 1, and m for odd m (by symmetry). All weights are positive: for the Fejer rules see Waldvogel, section 2; for Clenshaw-Curtis the sum subtracted from 1 in his (2.4) is at most the sum of 2/(4j^2 - 1) for j <= p, which is 1 - 1/(2p + 1).

**fixed_quad**`(f, a, b, n, family, cancel)`: f gets all n points at once (ascending from a to b) and returns n values, or c n values for a function with c components, component after component; the results (none for c = 0) are the c sums (b - a)/2 sum w_i f(t_i). t_i is ((1 - x_i) a + (1 + x_i) b)/2, x_i the rule's nodes as doubles, with an error below 2^-100 max(|a|, |b|) before it is rounded, and never outside [a, b]. a > b changes the sign. a = b gives 0 if the values of f are finite, NaN if one is infinite or NaN (f is called all the same). For a and b that differ, however little, a value that is infinite or NaN gives what the sum of the w_i f(t_i) is in IEEE arithmetic, with the sign of b - a. Its three steps are functions too, for a caller that keeps the rule: `Family::rule(n)`, `points_on(x, a, b)` and `weighted(w, y, a, b)`.

**matlab**: arrays in column-major order with a size vector (at least 2 sizes). X is absent, one number (a spacing) or as many points as the dimension has. The default dimension is the first whose size isn't 1, or 1. `trapz` makes the size of the dimension 1, `cumtrapz` keeps the size, with 0 first. A dimension beyond the array's has size 1, so X can there only be absent or one number; the result is zeros of Y's size. All this is MathWorks' documentation of `trapz` and `cumtrapz` (R2026b). An empty array follows the same words: 0-by-0 gives 1-by-0. (That is our choice, with a test that holds it. What MATLAB itself gives for an empty array isn't documented on the two pages, and was not tested: no MATLAB here. So nothing is claimed about it.)

## Errors
`Shape` (lengths, axis, number of steps or points), `Empty`, `Domain`, `RepeatedPoints(line)`, `NotIncreasing(line)`, `NonFinite` (nodes or limits), `TooLarge`, `Overflow` (a weight beyond the doubles), `Cancelled`, `Values` (fixed_quad: f returned a wrong number of values). No partial results. No input makes the code panic by design; the closures f and `cancel` are the caller's.

Sizes: there is no limit on the work; memory ends it (`TooLarge` where it can't be had), or `cancel`. Sizes beside the axis whose product is beyond `usize` are `TooLarge` too, whatever the length of y is; if one of them is 0 there are no lines, and the others may be of any size. Weights of equal steps are beyond the doubles (`Overflow`) from about n = 1040 on.

`cancel` is asked at least once for every line and, in the sums, for every 4096 samples (for every 2^20 in the simple passes over a line that look at the size of its values, look for equal or descending points, or sum a line with infinite or NaN data), for every 64 coefficients of the exact weights, and for every 4096 butterflies or fewer of a transform. Not while f runs.

## Accuracy
u = 2^-53.

**Samples: proved.** All finite sums are done in double-word arithmetic (about 32 digits) and rounded once at the end. Let T be the sum of the absolute values of all terms that are added: for the trapezoid |h_i| |y_i + y_(i+1)|/2; for a parabola through given points these terms (with s and y_i + y_(i+2) for both intervals) and, H being the width integrated over, H^2/6 |(y_(i+2) - y_(i+1))/h_(i+1)| and H^2/6 |(y_(i+1) - y_i)/h_i| (both times H/s for one interval); with equal steps |h|/3 |y_i + y_(i+2)| and 4|h|/3 |y_(i+1)|, for one interval |h|/12 times 5|y|, 8|y| and |y|. `initial` counts as a term. For all finite data, whatever their sizes, and N <= 2^40,
  |result - exact value| <= u |exact value| + 4 (N + 40) u^2 T,
plus at most 3/4 of 2^-1074 if the result is below 2^-1022 (it is rounded twice there). The result is infinite only if a number within this bound of the exact value rounds beyond the doubles. In the cumulative forms T has only the terms up to the interval in question.
Proof: each term comes from exact sums and differences of two doubles by at most 7 operations with relative errors up to 3u^2/(1 - 4u) (sum, Joldes, Muller and Popescu, theorem 3.1), 3/2 u^2 + 4u^3 (times a double, 4.1), 7u^2 (product, 5.1), 3u^2 (by a double, 6.2), 15u^2 + 56u^3 (quotient, 7.1), together less than 60u^2; every term passes through at most N/4 + 8 additions of its lane and 2 more for the parabola's own terms, each with 3u^2/(1 - 4u): in all less than (3N/4 + 90)u^2 (1 + tiny) <= 4(N + 40) u^2. In the cumulative forms, and in the second way below, a term passes through at most N additions: 3N + 90 <= 4(N + 40). The last rounding is the high word of the double-word result, the double nearest to it.

These errors suppose that nothing overflows or underflows. A line is computed in one of two ways that see to it:
- *Plain double-words*, where all samples are below 2^800 (equal steps), or where all points are 0 or between 2^-100 and 2^100 and all samples 0 or between 2^-240 and 2^400 in absolute value. Equal steps: up to the last two operations there are only sums and products with 4 and 8, which underflow doesn't change; those two are done as below if the sum is below 2^-800 or the step not between 2^-100 and 2^100 (for points, the last division too). Points: see after this list.
- *Double-words with an exponent of their own* (`Wide`), for all other finite lines: the high word is kept between 1 and 2. When a number is added to a much larger one, bits below 2^-1000 of the larger are dropped, also far below the bound. Only the last rounding can overflow.

Plain double-words with points. Differences of points are multiples of 2^-152 and at most 2^101 in absolute value, sums and differences of samples multiples of 2^-292 and at most 2^401. So a slope that isn't 0 is at least 2^-393, and nothing underflows but, perhaps, the two products with the bend (the difference of the slopes): H^2 times the bend, and for one interval this times H/s. Each loses less than 2^-1060 by underflow. That is far below the bound, because T isn't small either:
- Over both intervals T is at least s^2/6 times a slope, above 2^-700, unless both slopes are 0, and then the bend is 0 too.
- Over one interval of length H, let y, y' be the samples at its ends, y'' the third one, h'' the other interval. If y + y' isn't 0, T >= |H (y + y')|/2 >= 2^-445. If y' = -y isn't 0, the interval's own slope gives T >= H^2 |y|/(3|s|) >= 2^-647. If y = y' = 0, T = |H^3 y''/(6 s h'')|, which is 0 or at least 2^(-456 - 240 - 202 - 3) = 2^-901.
- The first product's loss is multiplied by H/s afterwards, but so are the terms H^2/6 times a slope, which are above 2^-700 before that.

So all that underflow takes is below 2^-150 T, and u^2 T = 2^-106 T. (Samples down to 2^-400 would be too small for the third case: T could be 2^-1061 there, and results of about 2^-1021 were outside the bound.) Nothing overflows: no slope is above 2^553, so where |H/s| <= 2 a slope's term H^2 (H/s) slope is at most 2^756. Where |H/s| > 2, |h''| is above |H|/2, both slopes are at most 2^402/|H|, and the term is at most 2^402 H^2/|s| <= 2^756 again. 2^40 terms and their partial sums stay below 2^800.

**The last digit.** If |exact value| >= (N + 40)/2^50 T, the result is the exact value rounded, or the double next to it: the bound's second part, 4(N + 40)u^2 T, is then at most u/2 |exact value|, and so at most half a unit in the last place. Where the terms cancel more than that, only the bound holds, and several last digits can be wrong. NumPy's and SciPy's plain sums have errors that are a multiple of u T.
No bound is claimed for Romberg's table and for lines with equal points under `LikeScipy`, which are computed in the same two ways (compared with exact fractions), nor for `fixed_quad`. Its sum is also done in double-words. Where huge terms cancel, a rest of about u^2 times their size stays, and times a huge interval it can even be infinite: f(t) = t/2 from -MAX to MAX, MAX the largest double, with 21 nodes of Gauss's rule gives an infinity, not 0.

**Infinite or NaN data.** A line with such samples, points or step is computed in plain double arithmetic by the same weights as SciPy, so infinities and NaN come out as IEEE arithmetic makes them (one sample: 0, see above). Finite entries of such a line (cumulative forms) then have only a plain sum's accuracy, and may overflow on the way. An `initial` that is infinite or NaN, in a line that is finite otherwise, is the value of every entry.

**Newton-Cotes: proved.** Weights and constant are computed as exact fractions, and rounded once, to nearest, ties to even: every one is the double nearest to the exact value of the rule for the doubles given (also below 2^-1022). `degree` is exact.

**Clenshaw-Curtis and Fejer: measured, not proved.** The transform is done in double-word arithmetic. In every rule compared, nodes and weights were within 0.501 units in the last place (up to 2^20 nodes, 60 rules of each kind). That includes the small weights at the ends, of size 1/m^2, where a transform in doubles loses digits.

## Method and cost
- Samples: O(N) for each line, in one pass, memory O(N) for a line. Romberg: O(N).
- Exact weights: with w(t) = product (t - t_i) in integers, each w/(t - t_i) by synthetic division, integrated by Horner's rule with the common denominator lcm(1..n+1), divided by w'(t_i). O(n^2) operations with integers of about n B bits. n = 1000 takes seconds; `cancel` works throughout. The weights are found from the middle outwards, so that one beyond the doubles ends the call early. The degree and constant: the smallest q with J = integral of w t^q not 0; then d = n + q and C = J/(n + 1 + q)!, since t^(n+1+q) minus its interpolant is w times a monic polynomial of degree q, and w is orthogonal to lower ones.
- Clenshaw-Curtis and Fejer: with M = m - 1, m, m + 1 for the three rules, theta = pi k/M (Fejer 1: pi (k + 1/2)/M), Waldvogel's (2.3), (2.4) are discrete Fourier transforms of length M of a real even (Fejer 1: Hermitian) sequence:
  - Clenshaw-Curtis: w_k = (c_k/M) sum_j v_j e^(2 pi i j k/M), v_0 = 1, v_j = v_(M-j) = -1/(4j^2 - 1) for j < M/2, v_(M/2) = -1/(M^2 - 1) for even M; c_k = 1 at the ends, else 2.
  - Fejer 1 (half his (4.4)): w_k = (2/M) sum_j v_j e^(2 pi i j k/M), v_0 = 1, v_j = -e^(i pi j/M)/(4j^2 - 1), v_(M-j) its conjugate, v_(M/2) = 0.
  - Fejer 2 (half his (3.10)): from sin(t) sin((2j - 1)t) = (cos((2j - 2)t) - cos(2jt))/2, w_k = (2/M) sum_j v_j e^(2 pi i j k/M), v_0 = 1, v_j = v_(M-j) = -1/(4j^2 - 1) for j < p = floor(M/2), and at j = p: -1/(M - 1) once for even M, -1/(2(M - 2)) at p and M - p for odd M (M > 1, p >= 1).
  The transform is radix 2 for M a power of 2, else Bluestein's with a power of 2 above 2M - 2. O(M log M).

## Differences from SciPy 1.18.1 (asked as a black box, its Python file was also read)
| call | SciPy | here | why |
|---|---|---|---|
| `newton_cotes(n)`, n >= 15 | inverts a matrix in doubles; at n = 40 some weights have no right digit | exact, rounded | |
| `newton_cotes` with unequal positions | the constant always for degree n + 1, so 0 up to rounding if the rule is exact there | `degree` says for which derivative the constant is | a symmetric rule with odd n + 1 is exact for degree n + 1 |
| `newton_cotes(rn, equal=1)` | ignores the positions | call `newton_cotes(n)` | |
| `simpson` with equal points | a number without meaning | the caller chooses: this number or `RepeatedPoints` | |
| `trapezoid` with 2 points x and another number of samples | broadcasts the one step | `Shape` | `Step` says it |
| all sums | plain or pairwise in doubles | double-word | the bound above |
| overflow inside | inf or NaN | the value | the bound above |
| `simpson` of one sample with an infinite or NaN step | NaN | 0 | there is no interval |
| `simpson` of an array of shape (1, 1) or (1, 1, 1) along the last axis, with x given | an empty array, of shape (0,) or (0, 1) | 0 for each line, as for every other shape with one sample | SciPy itself gives zeros with `dx`, and with x for the shapes (1,) and (2, 1) |
