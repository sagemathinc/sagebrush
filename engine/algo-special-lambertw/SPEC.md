# Lambert W, all branches, with proved error bounds

`W_k(z)`, k any `i64`: the solution w of `w e^w = z` on branch k. Balls (`CBall` of the engine: a rectangle, each side a midpoint and a radius) at 53 to 1000000 bits, the derivative, Taylor coefficients, and doubles.

## 1. Functions
- `lambertw(k, z, prec, cancel)`: a ball that contains `W_k(z')` for every z' in the ball z. For an exact z (both radii 0, midpoints of at most 1040000 bits) each radius is at most `2^-prec |W_k(z)|`. For a real value the imaginary part is an exact 0. For a z that is not exact the ball is *not* the tightest one: see section 5.
- `derivative(k, z, prec, cancel)`: the same for `W_k'(z) = W / (z (1 + W))`; `W_0'(0) = 1`. Section 6 says how wide it is for a ball.
- `taylor(k, z, n, prec, cancel)`: the coefficients c_0 .. c_(n-1) of `W_k(z + h) = sum c_j h^j`, for any n (none for n = 0); so many that they need more than the largest working precision, about 520000, are a `PrecisionLimit`. For an exact z the radii of c_j are at most `2^-prec |c_j|`. For z on a cut they belong to the function continued analytically from above.
- `lambertw_f64(k, re, im, cancel)`: the doubles nearest Re W and nearest Im W, each part by itself (ties to even, subnormal numbers included). So each part is within half a unit in its own last place, which is stronger than 1 ulp in norm. A real value has the imaginary part 0.0. A part that rounds to 0: the imaginary part has the sign of the true one; the real part is -0.0 only if the value was proved negative at the precision reached.
- `real_f64(k, x, cancel)`: the same where W is real: `W_0(x)` for x > -1/e, `W_-1(x)` for -1/e < x < 0.
- `exp_f64(re, im, prec, cancel)`: e^(re + i im) as a ball with radii of about 2^-prec e^re, by the exponential of section 4.6, for callers that need many bits and a stop (the pack `mathieu-wright`). |re| < 2^41, else `Range`.

A double stands for the exact number it is, and -0.0 for 0. So no double is -1/e, and the sign of a zero imaginary part doesn't choose a side of a cut. `W_k(x - 0i)` is `conj W_-k(x + 0i)`.

Errors: `NotFinite` (NaN, infinity, infinite radius); `Precision` (prec outside 53 ..= 1000000); `Range` (section 9); `Pole` (z = 0 exactly, k != 0); `Undetermined` (section 5, and for `taylor` also a ball too wide for its recurrence); `NotReal`; `PrecisionLimit`; `NoTrialValue` (section 8); `Cancelled`.

## 2. The branches
Corless et al., Section 4. `W_0` has the cut (-oo, -1/e); `W_1` and `W_-1` have the cuts (-oo, -1/e) and (-1/e, 0), all others (-oo, 0). The value on a cut is the limit from above, Im z -> 0+. So `W_0` is real on [-1/e, oo), `W_-1` on [-1/e, 0), and no other value is real. `W_1` seen from above and `W_-1` seen from below have no singularity at -1/e.

## 3. Coordinates
Let H be the open upper half plane and `F(w) = w + log w` with arg w in (0, pi).

**F maps H one to one onto H without the slit {x + i pi : x <= -1}.** Write w = r e^(ia), 0 < a < pi. Im F(w) = r sin a + a = theta fixes `r = (theta - a) / sin a`, which is positive only for a < theta. On this curve Re F is `(theta - a) cot a + log((theta - a) / sin a)`. Its derivative in a is not 0, since F'(w) = (1 + w)/w is not 0 in H and Im F is constant on the curve. It tends to +oo for a -> 0. For a -> min(theta, pi) it tends to -oo if theta != pi, and to -1 if theta = pi. So it falls strictly, through all reals, or for theta = pi through (-1, oo).

On the boundary, F maps the positive axis onto the reals, one to one. The two sides of the slit are the images of the negative axis with arg w = pi, where F = v + log|v| + i pi: the lower side (theta -> pi from below) of -1 < v < 0, the upper side of v < -1.

With z = |z| e^(i arg z), x = log|z| and theta = arg z + 2 pi n, `e^F(w) = w e^w`. The curves Im F = (2n+1) pi in H are Re w = -eta cot eta, eta = Im w: the curves (4.4) and (4.5) of Corless et al. that bound the ranges of the branches. Hence, for arg z in (-pi, pi] and theta > 0, **W_n(z) is the point w of H with F(w) = x + i theta**, and on the slit its boundary value from the side that belongs to the limit from above. Branches k < 0, and k = 0 with Im z < 0, are reduced to this by `W_k(z) = conj W_-k(conj z)`. For z < 0 and k < 0, conj z lies on the lower side of the cut and arg z is taken as -pi (`below` in `target.rs`). The case theta = 0 is W_0 on the positive axis. The value is real in exactly two cases: n = 0 with z > -1/e, and k = -1 with -1/e < z < 0.

A dyadic number is never -1/e, which is irrational; for z near -1/e on a branch with a branch point there, 1 + e z is computed with rising precision until its sign, and 60 bits, are certain.

## 4. The certificate (`step.rs`)
Given: the target (z, theta) and an exact trial value w from anywhere, not 0 and not -1. Everything below is computed with balls or with bounds rounded to the safe side.

**4.1 Residual.** z' = w e^w, u = z'/z - 1. The step gives up unless |u| <= 1/2. Then r = log(1 + u), principal, has |r| <= |u|/(1 - |u|) <= delta = |u| (1 + 2|u|), and |Im r| <= pi/6.

**4.2 A disc.** Let D be the disc of radius rho about w, with rho <= min(|w|, |1 + w|)/4. D contains neither 0 nor -1; let log be a continuous branch on D. On D, |v/(1 + v)| <= S = (|w| + rho)/(3/4 |1 + w|). Let q = delta S/rho, and give up unless q <= 1/2. Consider V(s) with V(0) = w and `V + log V = w + log w - s r`, that is V' = -r V/(1 + V). For complex |s| < 1/q the solution cannot leave D: along a ray its speed is at most delta S = q rho. So V is analytic there with |V - w| <= rho, and by Cauchy's estimate its Taylor coefficients at 0 are at most rho q^j. V = V(1) satisfies V e^V = z, and

    V = w - r w/(1+w) + r^2 w/(2 (1+w)^3) + R,   |R| <= rho q^3/(1 - q) <= 2 rho q^3.

This is the correction and its bound at once: the error is about the cube of the trial value's. It takes the place of the bound of |W'| on a segment from z to z' in Johansson's Algorithm 1; the path z e^(r (1 - s)) from z' to z is followed on the Riemann surface. r is replaced by u - u^2/2 with an error of at most |u|^3.

**4.3 Which logarithm.** It remains to show that V is the value asked for. `side` admits a disc in these cases:
1. D doesn't meet the real axis, or Re w > 0 and D does meet it. Then |Im w| <= rho <= |w|/4, so Re w > rho and D lies in Re v > 0. Here log is the principal one.
2. Otherwise D meets the axis and Re w <= 0; then again |Re w| > rho and D lies in Re v < 0. arg is taken in (0, 2 pi), and it is required that
   - for n >= 1: Re v < -1 on D;
   - for n = 0: |v| < 1 on D, which follows from |1 + w|^2 + 2 rho < 2 Re(1 + w), since then |w|^2 < 1 - 2 rho <= (1 - rho)^2.

If no case holds, a smaller rho is tried, up to 11 of them.

**4.4 The multiple of 2 pi.** theta - Im w - arg w equals -Im r plus a multiple of 2 pi, because e^(w + log w) = z' = z (1 + u). It is computed with arguments that are off by at most 0.0713 each (for |y| <= x, arg is taken as (pi/4) y/x; the largest difference from atan is 0.0712), so within pi/6 + 0.15 of that multiple. The test |.| < 3 therefore holds only for the multiple 0, and then `V + log V = x + i theta` with the logarithm of 4.3.

**4.5 V is W.** Write V = xi + i eta.
- Case 1. arg V has the sign of eta, so theta = eta + arg V >= 0 gives eta >= 0. If theta > 0 then V is in H and F(V) = x + i theta, so V is the value by section 3. If theta = 0 then V is real and positive.
- Case 2. Suppose eta < 0. Then arg V = pi + b, with tan b = |eta|/|xi|, 0 < b < pi/2, and theta = pi + b - |eta|. For n >= 1, |xi| > 1 gives b < |eta| and theta < pi; but theta >= pi for n >= 1. For n = 0, b >= sin b = |eta|/|V| > |eta| gives theta > pi; but theta <= pi for n = 0. So eta >= 0. If eta > 0, V is in H as before. If eta = 0 then theta = pi and V < -1 for n = 1, -1 < V < 0 for n = 0: the boundary values from the two sides of the slit, as section 3 asks.

So whatever the trial value is, a neighbouring branch cannot pass. For a real value the trial value must be real; then every quantity is real, and the result has an exact 0 as its imaginary part.

**4.6 Elementary functions** (`elem.rs`). e^x, cos x, sin x, pi and log 2 are this pack's own, because the engine's cannot be cancelled and need about 12 s for pi at 100000 bits. (`trial.rs` alone takes pi and the logarithm at 160 bits from the engine.) They are built from the engine's ball operations, so their results enclose the values; only the integer sums for pi and log 2 have an error counted by hand (stated and proved at `inverse_series`), and the remainder of the exponential series is bounded at `series`. The proofs rest on the engine's `Ball`, `CBall`, `Mag` and `BigInt`.

## 5. Balls (`ball.rs`)
The value over a ball is W at the centre, widened by a bound of the change of W_k: r times a bound of |W_k'| on the rectangle, or the bound by a root below, whichever is smaller; r is the distance of the centre from the corners. This is right where W_k is analytic on the rectangle, or on its part above the axis and continuous from above on the axis; the rectangle is convex. Otherwise the answer is `Undetermined`. With "left" and "right" of a point meant strictly, a ball that meets the real axis is accepted
- for k = 0: if it lies right of -1/e; or if no point lies below the axis and it lies left of -1/e;
- for k != 0: if it lies right of 0; or if no point lies below the axis and it lies left of 0, and for k = -1 doesn't contain -1/e.

A ball that touches the axis from below is refused at a cut, because the points on the axis belong to the other side. Splitting such a ball, or joining both sides, is left to the caller.

Bounds of |W_k'| = |W|/(|z| |1 + W|) <= (1 + 1/|1 + W|)/|z|:
- |1 + W| >= 1 if |k| >= 2, if k = 1 and Im z >= 0, or k = -1 and Im z < 0: there theta >= 2 pi, so Im W = theta - arg W > pi (for the conjugate if k < 0). Also if k = 1 and Re z > 0, for a ball across the positive axis: there theta > 3 pi/2 and Im W > pi/2.
- |1 + W| >= min(1, sqrt|1 + e z|) for every k: with d = 1 + W, 1 + e z = 1 + (d - 1) e^d = sum_(j>=2) d^j (j-1)/j!, and sum_(j>=2) (j-1)/j! = 1, so |1 + e z| <= |d|^2 when |d| <= 1. (Compare Johansson, Theorem 8.)
- k = 0: also |W'| = |e^-W|/|1 + W| <= e/|1 + W|, as Re W_0 >= -1.
- k = 0, |z| <= 1/4: |W_0(z)| <= T = -W_0(-|z|), since the coefficients (-n)^(n-1)/n! have the moduli of those of T. T/|z| grows with |z| and is 1.42961... at 1/4 (used: 369/256). |W'| <= e^T/(1 - T) <= 1/(1 - T)^2.

**|1 + e z| over a rectangle** (`branch_gap`). |1 + e z|^2 = (1 + e x)^2 + (e y)^2, and x and y range over their intervals independently. |y| is least at the bound the engine gives for the interval, which is 0 only if the interval holds 0. |1 + e x| is least at the end nearer to -1/e, or 0 if the interval holds -1/e. The ends are formed exactly, and 1 + e x at the end is computed to 60 bits like that of an exact z. So the bound is 0 only if the rectangle holds -1/e, which no accepted ball does where this bound is used (for k = 1 above the axis the first bound above is used); and the precision needed depends on how near the end is to -1/e, not on the radius.

**The change by a root** (`change_by_root`). |W_k'| can be enormous beside -1/e though W_k changes little. By the bounds above, |W_k'(z)| <= (1 + 1/|1 + W|)/|z| and 1/|1 + W| <= 1 + |1 + e z|^(-1/2). On a segment of length l <= r in the rectangle, with s0 the parameter of the foot of the perpendicular from -1/e on its line, |1 + e z(s)| >= e |s - s0|, and the integral of |s - s0|^(-1/2) over a length l is at most 2 sqrt(2 l) (s0 in the middle). Hence W_k changes by at most `(2 r + 2 sqrt(2/e) sqrt r) / min|z|`, and 2 sqrt(2/e) = 1.71552... (used: 112436/65536). For k = 0, with |W'| <= e/|1 + W|, also by at most `e (r + 2 sqrt(2/e) sqrt r)`. Both are finite for every ball accepted (the second for k = 0 where 0 is in the ball).

Then up to three times: the enclosure V just found gives |W'| <= max|V| / (min|z| min|1 + V|), and the smaller bound is used. All of this is of first order and can be far too large for a wide ball: `W_0([1 +- 0.5] + [0 +- 0.5] i)` has a radius of 1.9 where 0.24 would do. On 400 random balls of relative radius about 2^-30 the result was within 10% of |W'| times the distance (test `narrow_balls_stay_narrow`).

Real balls on which W_0 or W_-1 is real: both are monotone, so the values at the two ends bound the range. The ends are rounded outwards to 1040000 bits.

A ball with an end within about 2^-1039900 of -1/e can be refused with `PrecisionLimit`: its side of -1/e can't be decided, or the value there can't be computed, with 1040000 bits. The same holds for a centre so near -1/e if the branch has its branch point there (k = 0, k = -1 from above, k = 1 from below); the refusal takes about the time of 1 + e z at that precision. For the other branches -1/e is an ordinary point.

## 6. Derivative and Taylor coefficients
E = e^W satisfies E' = E W' and `W' (E + z + h) = 1`, with E + z = E (1 + W) at h = 0. The coefficients follow from two convolution sums per term, about n^2 complex products in all, from the ball for W. For an exact z the precision is raised until every radius is small enough: by the number of bits found lacking, or doubled if a ball holds 0 and so doesn't tell. Before it would pass the largest working precision that one is tried. The first precision already counts the bits that 1 + W loses near -1/e, about m/2 for |1 + e z| = 2^-m, so that few turns are needed (test `missing_bits_are_made_good_at_once`; times in RESULTS.md). The paper by Johansson has a method with fast series products, which this pack doesn't have.

For a ball, `taylor` runs the same recurrence on the enclosure V of W. It is `Undetermined` if the radii of V add up to more than 1, or if the ball for e^V (1 + V) holds 0; so it is for most wide balls beside -1/e. No width is promised for these balls. c_1 is the same number as W', but much looser than from `derivative`: for narrow complex balls 3 to 15 times the radius needed, 1.2e6 times at z = -2e^-2 with r = 2^-20, where the change of W' almost vanishes, and up to 130 times for r = |z|/1000 (`examples/widths_more.rs`). For W' over a ball use `derivative`.

`derivative` over a real ball where W is real uses the ends. `W'' = -W'^2 (2 + W)/(1 + W)`, so W_0' falls (W > -1), and W_-1' rises while -2 < W < -1 and falls for W < -2; its largest value, at W = -2, is -e^2, and it is added when the enclosure of W holds -2. The values at the ends are computed to more bits than the change of W' over the ball needs (below), at most the precision asked for. So the radius is close to half the exact range plus 2^-prec times the sum of |W'| at the two ends: never above 1.01 times that in the test `radii_of_derivatives_over_small_balls`, near 0 and near W = -2 too, and never above 1.002 times in `examples/widths.rs` (RESULTS.md).

Over other balls the narrowest of four enclosures is given, each valid by itself:
1. 0 +- the bound of |W'| of section 5, which is finite for every ball accepted;
2. V/(z (1 + V));
3. e^-V/(1 + V), which doesn't fail where z holds 0;
4. W' at the centre, widened by r M^2 max|2 + V|/min|1 + V|, where M is the smallest bound of |W'| from 1 to 3 (the mean value theorem with W'' above).

**Bits for the exact values.** By the fourth, W' changes by at most c M with c = r M max|2 + V|/min|1 + V|. The values at the centre or at the ends are computed to log2(1/c) + 12 bits, at least 24 and at most prec. Beside -1/e this number takes the place of prec in the limit of section 8: `PrecisionLimit` comes if it and m together exceed about 1040000, m from the distance 2^-m of the centre or the nearer end. A radius that is no smaller than that distance needs few bits, so -1/e + 2^-57000 +- 2^-57001 has a value at 57000 bits; one a little more than half the largest working precision away, with a radius near the last bit, has none. The enclosure of W is needed too, at the precision asked for: where section 8 refuses W, W' is refused as well. So -1/e + 2^-100000 +- 2^-100001 has W and W' at 13000 bits, though not at a precision that together with these 100000 exceeds the largest working one. A caller who wants a wider ball instead asks for fewer bits. This counts what |z|/r alone doesn't show: W_0' is 1 - 2z + ... near 0 and changes by about 2 r only, and near W = -2, where W'' = 0, the change is of the order r^2.

For small complex balls the fourth is right to first order. The change to second order, h |W''| + h^2 |W'''|/2 at the centre, h the half diagonal, was exceeded by at most 3% for r <= |z|/1000 in `examples/widths.rs`, which has no |z| between 0.1 and 1 but next to -1/e and -2e^-2. That is a measurement, not a bound. Beside -1/e "small" means small beside the distance d from -1/e, not beside |z|: the factor there is up to 1.01 for r <= d/1000, 1.7 for d/10 and 8.6 for d/2, and 1.16 for r = |z|/1000 around -0.36 + 0.0007i (`examples/widths_more.rs`). Near W = -2 by up to 1.7 times, because there the bound of |2 + V| over the whole ball is used. For wide complex balls all four can be far too large: up to about 21 times for r = |z|/10 and |z|/2 there, 25 times for |z| from 0.1 to 12 in `examples/widths_more.rs`, and more for other shapes and wider balls.

## 7. Doubles (`double.rs`)
W is enclosed with 60 bits, then 128, 264, 536, 1080, 2168 and 4344 bits below |W|, each time from the last result, until all numbers of the ball for each part round to one double. If 4344 bits don't suffice: `PrecisionLimit`; no such double is known. That none exists is not proved. The hardest cases found are W_0(iy) = iy + y^2 - (8/3) y^4 ... with y^2 exactly between two doubles: for y near 2^-510 (tested) what decides lies about 1530 bits below |W|. The step for 1080 bits settles these, because the small part comes out with more bits than promised. No argument tried needs a goal above 1080; the last two are a reserve.

## 8. Trial values, precision, cost
Trial values of about 40 bits come from doubles and the platform's exp, log, sin, cos (`trial.rs`): the series at -1/e (Corless et al., (4.22) to (4.24)), a fixed point form near 0, log z + 2 pi i k minus its logarithm, Newton's method. A second start is bisection in the angle a of section 3. Nothing in the proof depends on them. **The bits of a ball can therefore differ between platforms**, though each contains the value; the doubles are the same everywhere, unless an error is returned.

If no trial value leads to a proof the answer is `NoTrialValue`. That this never happens isn't proved; it isn't known to happen (RESULTS.md).

Each step triples the bits, and the working precision grows with them, so the last exponential dominates. Every loop is bounded: one call of `solve` takes at most 100 steps, the working precision is at most 1040000 bits, and where the goal is raised it rises each time until that limit gives `PrecisionLimit`. Near -1/e with |1 + e z| = 2^-m, W needs about prec + m/2 bits, and at least m; W' and the coefficients need about prec + m. Beyond 1040000 bits the answer is `PrecisionLimit`. (Measured when the largest was 112000 bits: at 100000 bits W was found up to m = 23800 and not at 24000, W' and three coefficients up to 11900 and not at 12100; at 53 bits all of them up to 111900. With 1040000 bits, at 53 bits: W refused at m = 1039990, `errors` in `tests/balls.rs`.)

`cancel` is asked before every step, for every long product in the loops of the exponential, the sine and cosine, every 64 terms of the constants, and for every product of the two sums of `taylor`; after a yes it isn't asked again and nothing computed after it is used. It isn't asked while the arguments are checked and rounded, nor inside one operation of the engine on long numbers.

Memory: numbers of at most about 1180000 bits (the ends of an input ball, formed exactly, can have 2^20 bits more than its midpoint, the engine's limit), some dozens of them for the series of an exponential, and four per Taylor coefficient. pi and log 2 are kept for each thread at the largest precision used.

## 9. Limits
- A part of z is 0, or its modulus is in [2^(-2^36 - 1), 2^(2^36)); the same holds for a radius. Else `Range`. `taylor` also answers `Range` if a coefficient exceeds the exponents of the engine (2^40).
- A midpoint of more than 1040000 bits is first rounded and becomes a ball; the bound `2^-prec` isn't promised for it.
- The largest working precision, 1040000 bits, is the engine's: it keeps a radius within 2^20 bits of its midpoint, and the elementary functions take some thousand guard bits. (It was 112000 while the engine multiplied some longer integers wrong. 1,272 products, squares and quotients of up to 3,000,000 bits natively, and 1,344 of up to 1,000,000 on wasm32, random ones and ones with long runs of equal bits, checked modulo a prime: all right.) The series for pi and log 2 take time with the square of the precision: 57 s for a first value at 450000 bits on wasm32.

## 10. Proved and measured
Proved, on condition that the engine's integers and balls are right: every ball contains what it should; the branch; both limits of radii for an exact z; correct rounding of every double returned; the end of every loop.
Only measured: that trial values always suffice, that 4344 bits do, the tightness for balls, the speed.

## 11. The check (`check/`)
Of the engine it uses only `BigInt`, on which src/ rests too: a fault in that could deceive both. An interval Newton step (existence by Brouwer's theorem, one root because the slope's box excludes 0) proves that a small box holds one root of w e^w = z. The branch is read from the box beside the curves of Corless et al., Figure 4. If the box meets such a curve, the sign of Im z decides, as Im z = e^xi (eta cos eta + xi sin eta) has the sign that tells the sides apart. Then the box must lie in the ball claimed. It answers `Undecided` rather than guess. It covers one exact z at a time: for wide balls the tests check points of the ball, not all of it.

## 12. Differences from the entry
- Section 4 above in place of Halley steps and a bound on a segment: the same exponential gives the correction and the proof.
- The doubles are correctly rounded, not only within 1 ulp.
- Also `real_f64`; the Taylor coefficients on a cut are defined.
- The entry's verification asks for the check on input balls: done at points (section 11).
