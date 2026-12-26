# itp.piecewise-cubic: PCHIP, Akima, makima, and MATLAB interp1's methods

A Rust crate, `src/`, std only, no `unsafe`. Input and output are IEEE doubles.

**Serves:** MATLAB `interp1`, `pchip`, `makima`, `spline` (values and pp-form), 1-D `griddedInterpolant`; SciPy `PchipInterpolator`,
`pchip_interpolate`, `Akima1DInterpolator`, `CubicHermiteSpline`, `CubicSpline` (not-a-knot), `interp1d` (linear, nearest, nearest-up, next, previous, cubic);
`numpy.interp` (`Outside::Clamp`). R's `approx` and `splinefun` (ties averaged, Fritsch-Carlson's 1980 slope limiter) are `smooth.r-interp`'s.

**Not served:** splines with other end conditions (periodic, clamped, natural). "Periodic" here is only a way to treat queries and integration limits outside the knots (`Outside::Periodic`); it doesn't make the curve smooth across the seam.

**Dependency not used:** `sp.bspline` wasn't ready when this was written, and has bases and band solvers but no piecewise polynomials. So the not-a-knot cubic is a small tridiagonal solve in this pack (`slopes.rs`: `spline`, and `cubic` for 4 points).

## Definitions
Knots x_0 < ... < x_{n-1}, values y_i, h_i = x_{i+1}-x_i, m_i = (y_{i+1}-y_i)/h_i. On [x_i, x_{i+1}] the interpolant p is the cubic with values y_i, y_{i+1}
and slopes d_i, d_{i+1}. It is C1. With t = (x-x_i)/h_i, a = d_i-m_i, b = d_{i+1}-m_i:

    p = y_i + h_i ( d_i t - (2a+b) t^2 + (a+b) t^3 )                                                             (H)

A knot belongs to the piece on its right; the last knot to the last piece. With n = 2 every method is the straight line.

**Pchip.** Interior (Fritsch-Butland, Brodlie's weights): d_i = 0 if m_{i-1} m_i <= 0, else, with H = h_{i-1}+h_i,
3/d_i = (1+h_i/H)/m_{i-1} + (1+h_{i-1}/H)/m_i. End: d = m_0 + h_0/(h_0+h_1) (m_0-m_1), the three-point formula; then 0 if d m_0 <= 0; else 3 m_0 if m_0 m_1 < 0
and |d| > 3|m_0|. The other end is the mirror image.

**Akima, makima.** Two slopes are added at each end, each continuing the arithmetic progression (m_{-1} = 2m_0-m_1, m_{-2} = 2m_{-1}-m_0). With m1..m4 the slopes
m_{i-2}..m_{i+1}: d_i = (w1 m2 + w2 m3)/(w1+w2).
- Akima: w1 = |m4-m3|, w2 = |m2-m1|. If w1+w2 <= tie * max|m1..m4|: d_i = (m2+m3)/2. `tie` is an argument. 0 is Akima's published rule, taken literally
  on computed slopes. `AKIMA_TIE` = 1e-9 is what `Method::Akima` uses (reason below).
- Makima: w1 = |m4-m3| + |m4+m3|/2, w2 = |m2-m1| + |m2+m1|/2. d_i = 0 if w1+w2 = 0, that is, when all four slopes are 0.

**Spline.** C2 cubic, not-a-knot; n = 3 the parabola.
**Convolution** (MATLAB 'cubic' since R2020b): Keys' cubic convolution, kernel parameter -1/2: d_i = (m_{i-1}+m_i)/2, ends (3m_0-m_1)/2. If the knots are equally spaced (rule under Interface), these secants are over the mean step H = (x_{n-1}-x_0)/(n-1): d_i = (y_{i+1}-y_{i-1})/(2H). The place in a piece is still taken between its own two knots, t = (x-x_i)/(x_{i+1}-x_i), and (H) has its own h_i, so the curve meets the data and is C1.
**Hermite.** d given by the caller.
**Linear, Nearest, NearestDown, Next, Previous.** At a knot all return that knot's value, also when a neighbour is NaN. A query exactly half way goes up for
Nearest (MATLAB, SciPy 'nearest-up') and down for NearestDown (SciPy 'nearest'). Next: smallest x_i >= q. Previous: largest x_i <= q.

## Interface
- `Samples::new(x, y, k, XOrder, cancel)`: k columns of n values, `y` column after column. `Strict` wants increasing x; `Sort` sorts (MATLAB, interp1d).
- `slopes(&Samples, &Slopes, cancel)`; `Pp::hermite(&Samples, &d, cancel)`; `Pp::interpolate(&Samples, &Slopes, NanY, cancel)`; `Pp::from_coefs` (ppval).
- `Pp`: `eval(xq, nu, Outside, cancel)` (column after column), `derivative(nu)`, `antiderivative`, `integrate(a, b, Outside, cancel)`, `roots(col, v, extrapolate, jumps, cancel)`,
  `breaks`, `coefs` (MATLAB order: highest power first, in x-x_i).
- `interp1(x, y, k, xq, Method, Option<Outside>, NanY, cancel)`: sorts x. `None` is MATLAB's default: extrapolate for pchip, makima, akima, spline, else NaN.
  `Method::Cubic` is Convolution if the knots are equally spaced, |h_i - h_0| <= max(4 ulp(max |x_i|), 2^-30 h_0) for every step, the h_i computed in doubles and ulp(v) the distance from |v| to the next larger double (`equally_spaced`), and Spline if not.
  The first term is what rounding the coordinates can explain, the second lets coordinates through that were read back from text. 1e15 + (0,1,2,4) isn't equally spaced. **The first term is generous for very large x**: for times in nanoseconds since 1970 (1.7664e18) it is 1024 ns, so steps of 256 and 512 ns, exact in doubles, count as equal, and Cubic is the convolution, not the spline. Subtract the first time, as integers, before converting to doubles. The same rule as in `itp.gridded-nd`.
- `step_index(x, xq, Step, Outside, cancel)`: for each query the index into the caller's x, or `None`. **Integer data** (and any other type) go through this and
  never through a double, so 64-bit integers stay exact. The caller chooses what `None` becomes: an integer type has no NaN.
- **Single precision:** convert to double (exact), call, round the result. Complex values: two columns.
- `cancel: &dyn Fn() -> bool` is asked at entry, then about every 2^16 units of work; true gives `Cancelled`. The sort of x and single passes that validate or copy the input run without asking. `coefs`, `equally_spaced` and the small access functions take no `cancel`; `coefs` is one pass over the coefficients.
- `roots` gives points, touches, jumps and intervals. With `extrapolate` an end piece that is the level throughout is an interval with an infinite end: Interval(-inf, a), Interval(b, inf).
- `slopes` and `Pp::hermite` speak of plain slopes, which must be doubles. `Pp::interpolate` and `interp1` keep them with a separate exponent and have no such limit.

## Outside [x_0, x_{n-1}]
| mode | meaning |
|---|---|
| Extrapolate | the end piece's polynomial, computed for this purpose (below). Next: left y_0, right NaN. Previous: left NaN, right y_{n-1}. Nearest: the end value |
| Nan | NaN |
| Constant(v) | v (for every derivative order too) |
| Clamp | the end value (derivatives 0) |
| Periodic | q is replaced by x_0 + (q-x_0) mod T if it is outside or is x_{n-1}. T is x_{n-1}-x_0, rounded; the remainder is exact and the place is rounded once, however far q is. A place within rounding of x_{n-1} is x_0 (the seam), so a query just before the seam can get y_0, a jump if y_{n-1} differs. The data need not match at the ends |

q = NaN gives NaN in every mode. q = +-inf: Extrapolate gives the limit of the end polynomial (+-inf, or its value if constant), Periodic gives NaN.

**Beyond the ends.** An end piece's own coefficients are sums of slopes and secants that cancel, divided by h^2 and h^3. Inside the piece that is harmless; k steps outside, errors of 2^-53 |d| h k^3 are not, and beside a short end step they can be all there is. So each end has
a second polynomial, in powers of the distance from the end knot (`slopes.rs`, `tail`), and values, derivatives, integrals and roots outside, on both sides, all come from it:
- its coefficients are computed from the data in double-double arithmetic, about the end knot, and rounded once each. So large data at the far end of a long piece don't drown the digits near the end: x = (-1, 0, 1e9, 1e9+1), y = (x-1e9)^3 rounded, at 1e9+3 gives 138.838350090824, as exact arithmetic does
  (a plain-double extension of the longer piece gives 138.838352203);
- **Spline: from the longer one of the two end pieces**, which are one cubic by the not-a-knot condition. With 3 or 4 points from all of them (proof 8). With 5 or more, the elimination of the outermost 58 points is repeated in pairs; the solution there depends on the slope at the 57th by a factor below 2^-54, since every step halves it at least;
- Convolution: the parabola through the end knot with its slope and the next knot (the end piece itself, up to the difference between its step and the mean one);
- the other rules: from the end piece itself, with the first two slopes by the rule in pairs (if rounding made the rule decide differently, as it can for Akima with `tie` 0, the slopes of the curve); `hermite`: from the given slopes, exact;
- **the end knots belong to it**: the derivatives at x_0 and x_{n-1} come from these polynomials, for every order (at x_0 the first one is the end piece's slope, the same number up to its rounding), and so does a derivative that is constant on an end piece (the third of a cubic). The value there is the stored y. So a parabola through 3 points has the third derivative 0
  at every knot and between them. Elsewhere inside a short end piece the second derivative comes from the piece's own coefficients, right to a few 2^-53 of *its* terms over h^2, which with a short h can be much more than the derivative itself;
- a coefficient whose terms cancel to less than 2^-96 of their size is 0. (Counting operations, the rounding of c_2 and c_3 of one piece from the slopes of a local rule, or of three or four points, is below 200 x 2^-106 of their terms, a fifth of that. An estimate, not a proof; it leaves out nearly undefined Akima slopes, and the spline with 5 or more points, below.) So pchip, akima, makima, the convolution, and the spline with up to 4 points continue exact lines as lines however far out; the spline with 3 or 4 points parabolas, too.
  **The spline with 5 or more points does so only up to its conditioning.** Close *inner* knots magnify the 2^-104 of the arithmetic, and c_3 (or c_2) comes out small instead of 0. The error of a value at the distance s from the end was at most 8 x 2^-53 sum |c_j s^j| + 2^-94 R M |s| max(1, (s/h)^2) in every case measured (`check/`, `straight`),
  R the largest step over the smallest, M the largest slope or secant, h the longer end step at that end: the longer one of the two outermost steps on the side where the query is.
  y = x at 0, 1, 1.000001, 1.000002, 2 gives -200000000.09693512 at -2e8, and infinities at +-1e200. (The weights there are so large that one ulp in one of the inner y changes the result far more.)

**Accuracy outside.** With c_j the coefficients of the *exact* end polynomial about the end knot and s = q - (end knot), the error of a value measured at most 8.0 x 2^-53 x sum |c_j s^j|, for every rule, with inner steps of similar size and one to three end steps down to 1e-12 of the others, from 1e-14 to 1e6 times the data's length outside; the same with
derivatives and integrals (`check/`, `short_ends`, refuses more than 16; the unit contains nothing the program computed). For the spline on grids of any shape, steps from 1e-9 to 1e9 and data from 1e-20 to 1e20 mixed, measured in 2^-53 sum |w_i y_i| with the exact weights w_i of the data: about 5 (5.0 in RESULTS.md's six runs, 5.7 the largest seen, by a review; a measurement, not a bound)
(`end_shapes`; same limit). To this comes about 2^-94 of the terms that form the coefficients, where those cancel to 28 digits: x = 1000 + 0.1 i, y = -8, -1, 0, 1, pchip, has beyond its right end the third derivative -3.2311742678e-21, and ours is -3.2311742924e-21, from terms near 1e4 (for the spline times h_long/h_short if the end step is the long one; with close inner knots the figure above, with R, instead).
That is accuracy for the data *as doubles*. Continued over a distance L, a curve multiplies a change of y by up to about (L/h)^3 if the end step h is short: pchip, akima, makima and the convolution always; the spline only if the three outermost steps are short, and by about L/h if just the end step is. With such data the extrapolation is right, and worthless.
  A line rounded to doubles is such data for pchip, akima and makima: x = (0, 1, 2.238e11), y = (-1, 1.5, 559499999999), y = 2.5 x - 1, gives -6.5e14 at -2.6e14 with makima; with the next double in place of the last y the exact answer is -6.2947e14. Here the 2^-96 rule takes c_3, -1.2e-31, for rounding noise too, and the result is -6.3156e14: off by 3.3e-3, far more than the 8 x 2^-53 above, and still ten times less than what that one ulp does
  (a review of `itp.gridded-nd`: 4.5e-4). Not a fault that more digits in the answer could repair: which of the two curves was meant isn't in the data.
  **Such a value can have the wrong sign and size.** x = (0, 1.56e-12, 2.88e-12, 1.83e-9, 1.87), y = sin 3x rounded, makima at -9.45e5: exact for these doubles 8.29e10, ours -2.59e8, since c_3 counts as noise; one ulp in one y moves the exact value to anything from 4.3e9 to 4.3e11.
For a curve from `from_coefs` the given coefficients of the end piece are used, exactly (see `Overflow` below). `coefs` returns the pieces, and extrapolating them by hand (MATLAB's `ppval`) has the errors described at the start.

## Bad data
- x: NaN or infinite `NotFiniteX(i)`; repeated `DuplicateX(i)` (also -0 and 0); decreasing under Strict `Unsorted(i)`. i is the caller's index, of the later one of a repeated pair.
  n < 2 `TooFew`. Lengths that disagree `Length`.
- y NaN, smooth methods: `NanY::Error` (SciPy); `Omit` drops the point (MATLAB; in `interp1` each column drops only its own points, in `Pp::interpolate`, which has one list of
  breaks, a point is dropped if any column is NaN there); `Propagate`: d_i is NaN if its formula uses the NaN, and a piece is NaN if its data are, so for the
  local methods only a few pieces are lost. Linear and the steps always propagate.
- y infinite: `BadY(column, index)` for smooth methods. Linear: y_0(1-t)+y_1 t with IEEE rules, inside and extrapolated, but two equal values, infinite ones too, give that value. `interp1` gives the caller's column and index; `Pp::interpolate`, `slopes` and `hermite` the index in the sorted samples.
- `Overflow(column, index)`, the index among the sorted points in use: x_{n-1}-x_0 (smooth methods, Periodic) or y_{i+1}-y_i not finite; a coefficient of a piece, in the scaled variable below, not finite; an integral that is itself out of range (not a piece or partial sum of it: those are summed again with a separate exponent).
  `slopes`: also a slope that is no double, or so small (subnormal) that its rounding would move the curve by more than 2^-53 of y_{i+1}-y_i and more than a subnormal unit.
  `antiderivative`: also a coefficient, c_j w/(j+1) in the scaled variable (w = 2^e_i), that is below 2^-1022 and lost digits, if no higher power of the same polynomial has a coefficient above 2^-1022. So x^3 on [0, 1e-100] is refused: its x^4/4 is 1e-400 there, and would be missing at x = 1. Beside a normal coefficient of a higher
  power what is lost is less than 2^-53 of that term from |s| = h on, and less than a subnormal unit nearer the knot. The same holds where step times data is so tiny (below about 1e-275) that a coefficient which should be 0 is lost rounding noise: refused, since the two can't be told apart. `integrate` keeps a separate exponent and has none of these limits.
  `derivative`: also a piece with a coefficient out of range, or whose coefficients are all below 2^-1022 and lost digits there; for the two polynomials that continue the curve outside, the rule of `antiderivative`. Inside, a coefficient that is lost beside a normal one changes no value by more than about 2^-52 of the piece's largest term, but `coefs` then gives it rounded, or 0.
  That needs subnormal coefficients or an interpolated curve on steps above 1; a curve from `from_coefs` with normal coefficients loses none.
  `Pp::hermite`: also a given slope whose product with w is below 2^-1022 and lost digits, if (y_{i+1}-y_i)/g and both slopes times w are all below 2^-1022 (slope 1e-20 on a step of 1e-310 between equal values). Otherwise what is lost is below the rounding of the piece's terms.
  `eval` with nu > 0 has no such limits: it returns what is right for each query, +-inf if the derivative itself is out of range. Its absolute error from subnormal numbers is a few units of 2^-1074 times
  max(1, 1/h^nu), times (|s|/h)^(3-nu) if q is |s| > h outside: that is the rounding of the curve's own coefficients when the data are that small.
  Likewise a derivative that is exactly 0 comes out as rounding noise, about 2^-53 max|y|/h^nu, and that can be +-inf for tiny h: the convolution at 0, 1.1e-300, 2.2e-300, 3.3e-300, y = 0,1,4,9, third derivative in the middle piece (in the end pieces it is 0).
  One bad column makes the call fail, and is named; a good column can't be made to fail by another's size. `eval` far outside the breaks gives +-inf when the value overflows, not when only (q-x_i)/h does. A non-finite `Constant` that is reached decides an integral, unless a piece is NaN. Close to the top of the range a curve can be refused although its values are doubles: pchip, x = 0..3, y = 0,1.6e308,1.6e308,0. **A subnormal step lowers that limit**, since 2^-e_i stops at 2^1023: from y of about 1e307 to about 1e265 at a step of 8e-323.
  Curves by a rule (`interpolate`) aren't refused for small data: a coefficient below 2^-1022 is rounded to a unit of 2^-1074, which |s|/h > 1 outside multiplies by up to (|s|/h)^3, in values too.
  `from_coefs`: a coefficient c_j whose product with 2^(j e_i), the size of h^j, is too large, or below 2^-1022 with digits lost. So the given coefficients are kept bit for bit or refused: x^3 on [0, 1e-108] is refused.
- An argument or result of more doubles than an address reaches (`MAX_LEN`, isize::MAX / 8), 4 for each piece of the smooth methods counted: `TooLarge`, before any work. There is no other limit of size. Spline with 5 or more points whose first or last step is more than 2^40 times its neighbour: `Spacing` (never with fewer points). `tie` outside [0,1), `integrate` with an infinite limit: `Param`. Degree above 16, or roots above degree 3: `Degree`.

## Method
- Each piece is stored in the variable s = (x-x_i) 2^-e_i, 2^e_i <= h_i < 2^(e_i+1) (|e_i| <= 1023), so its coefficients have the size of the data whatever the size of h. `coefs` returns the plain ones, which can under- or overflow; then `from_coefs` of them is another curve, or an error.
- **Range.** The slope rules are written once, over a number type. If all steps and differences of y are 0 or between 2^-200 and 2^200 the type is a double (or a pair, below). Otherwise it is the same with a separate 32-bit exponent, so no secant, weight or product
  leaves the range, and the slopes reach the pieces with their exponents. Each operation rounds as in the middle of the range. So x times 2^a and y times 2^b give the same curve times 2^b, bit for bit, as long as the data stay exact and the results are not subnormal (tested for a, b
  from -960 to 1000).
- Values at knots are the stored y, at both ends too. Pchip values inside are clamped to [min(y_i,y_{i+1}), max(y_i,y_{i+1})]; this changes only rounding errors, by proof 1.
- Integrals: whole pieces plus parts, each part expanded about one of its ends so that nothing cancels when it is short; compensated sum. O(pieces) per call. If that isn't finite, it is done again in pairs with a separate exponent.
- **Periodic.** q-x_0 is a sum of two doubles (TwoSum); each is reduced by an exact remainder, and so is their sum. An integral from a to b is the mean value times the length of the whole periods, plus the rest between the two reduced ends (over the seam in two parts). Its error is a few 2^-53 (b-a) max|terms|
  for all lengths up to the range of a double; so -1e16 to 0.5 can't show the 0.5.
- Roots of p = v: in each piece the critical points split it into monotone parts; a sign change is bisected down to neighbouring doubles. Signs at knots come from y_i and v
  themselves. Outside, the ray is searched in windows of 300 binary places, each in its own variable, so that no root is lost when (x-x_i)/h overflows. A critical value below its rounding error bound counts as 0. If the curve has the same sign before and after such places, they are reported once, as one `Touch` (a double root, or two or no roots closer than rounding can tell); if the signs differ there is a crossing, and it is bisected and reported as a `Point`,
  the only one, though three roots may lie there. A triple root is found only to about the cube root of the rounding error, 3e-6 of the step was seen: inherent.
  **A root at a knot is given once.** If the stored value at a knot is v, the pieces on both sides have a root there. The coefficients of a curve by a rule or by `hermite` are rounded sums of slopes, and beside a slope of 0 that rounding makes a second root next to the knot (pchip, x = 20, 23, 33, y = -5, 1, 0, v = 1: the exact piece is 1 - t^3). So another root of such a piece is left out if, all the way from the knot to it,
  p - v is below what rounding does to the coefficients: 2^-48 sum_k (|s|/h)^k over the powers with a coefficient other than 0, times the sum of the sizes of the piece's terms. The distance alone never decides. Roots beside a knot whose value isn't v are never merged with anything, and nothing is for curves from `from_coefs`, whose coefficients are exact.
  A true second root can be lost only where the exact curve itself stays within that rounding of v between it and the knot: `hermite`, x = (0, 1), y = (0, 1), slopes (-1e-14, 0), v = 0 has the roots 0 and 3.3e-15, and only 0 is given; with the slope -1e-13 both are (tested).
  A piece equal to v is an `Interval`. `Jump`: a sign change across a discontinuity (of a derivative).
- **Where the bounds of the pairs hold.** They need results from about 2^-969 to 2^1021. With the separate exponent all numbers are near 1, and the condition always holds. Without it, steps and differences are 0 or in [2^-200, 2^200]. The terms of the end polynomials are then 0 or in [2^-815, 2^800], since they are differences divided by at most three steps or sums of two or three steps;
  what is left of them after cancelling down to 2^-106 is still above 2^-969, and 2^96 times them is below 2^900. (A product c_3 h_0 below 2^-969 is less than 2^-360 of the terms that it is added to.) In the spline's elimination slopes can be as small as one likes, since a value's influence falls by a factor of at least 2 with each step. There an operation loses a few units of 2^-1074 absolutely, in numbers h d as large as the values: the error that values near the subnormal range have anyway.
- **Spline in pairs of doubles.** The end rows hold h_0/h_1 and h_{n-2}/h_{n-3}. When such a ratio rho is large (a long first step, then two close points), an elimination amplifies rounding errors, although the curve itself is well determined. So when rho > 4 the steps, secants
  and the elimination are carried unrounded or in double-double arithmetic (`dd.rs`), and only the slopes are rounded. One sum there is right to 3 x 2^-106 of itself (and a term below 2^-155), one product to 5 x 2^-106, one quotient to 9.8 x 2^-106, by the theorems that `dd.rs` names. The secants, and the quotients of proof 8, are nearer than that wherever they are close to a double (PROVENANCE.md, "Secants"): with 4 points and steps of very different size a slope can depend on m_2 - m_1 where the two agree beyond 2^-106, as in data near a line of a round slope. For n >= 5 the last pivot is not small (r_{n-3} >= 1/2, proof 6), and the two end rows are used in forms whose terms don't cancel; about 2^-104 rho <= 2^-64
  relative is left at the limit rho = 2^40. For n = 4 r is 1/(1+rho) and elimination would lose a factor rho^2, so the slopes are written with divided differences instead (proof 8), at any ratio.
  **Measured** against exact arithmetic, ratios up to 2^40 (4 points: 2^300), end values up to rho^3 among them: the largest error of a value was 10.1 x 2^-53 max(|y_i|, |y_{i+1}|, h_i |m_i|, h_i |d_i|, h_i |d_{i+1}|), the terms of its own piece, in 9,000 splines (4 points: 5.7), without growth with the ratio (`check/`, `long_ends`, refuses more than 16; RESULTS.md). That largest error came out the same with exact slopes, correctly rounded: it is the evaluation of the cubic in doubles, not the solve. It is not a bound relative to the value, and none is claimed for the slopes: x = 0, 1, 2, 3, 3.001, 4, 5, 6 with y = 0..7 gives a slope at 4 (-284.39, between secants near 1) that is off by 638 x 2^-53 of those secants, 2.2 x 2^-53 of itself. Near a zero of the curve inside a long piece the
  terms are much larger than the value. That holds for every method here and for any use of these coefficients.
- Cost: O(n) for slopes (the pair solve takes 5 to 7 times as long as the plain one). Values (`eval` with nu = 0): O(log n) per query, O(1) when queries are sorted and dense.
  **Derivatives: `eval` with nu > 0 builds the derivative of the whole curve at every call**, O(n) time and memory for each column, however few the queries: 27 to 39 ms for one query at n = 1e6 here, 40 to 74 ms measured by a review, where a value takes less than a microsecond. For more than a few calls build it once: `let d = p.derivative(nu, cancel)?`, then `d.eval(xq, 0, ..)`,
  which gives the same numbers at the cost of values (for `Constant` and `Clamp` pass the constant or 0). `derivative` can refuse data near the edge of the range (`Overflow`, above) that `eval` answers.

## What is proved (exact arithmetic unless said)
1. *Pchip is monotone where the data are, and never leaves [y_i, y_{i+1}].* Let alpha = d_i/m_i, beta = d_{i+1}/m_i (m_i != 0). Then
   p'/m_i = alpha (1-t)(1-3t) + beta t(3t-2) + 6t(1-t), linear in alpha and in beta, so on the square [0,3]^2 its minimum is at a corner. The corners give 6t(1-t),
   3(1-t)^2, 3t^2, 3(1-2t)^2, all >= 0. And alpha, beta are in [0,3]: interior, 3/d >= 1/m for each of the two slopes m (the coefficients are >= 1 and both terms have one sign), so d/m <= 3;
   end, if m_1 has m_0's sign, d/m_0 < 1 + h_0/(h_0+h_1) < 2, else the rule limits it to 3. If m_i = 0 both slopes are 0 and p is constant. (This is the sufficient square of Fritsch-Carlson, section 4, with a direct proof.)
   In floating point the clamp makes the range statement exact; between two queries closer than rounding, monotonicity holds only to the rounding error.
2. *Pchip's slope is continuous in the data*, end rule included: each limit is reached continuously (at d = 0; and at m_1 = 0, |d| < 2|m_0|, so the factor-3 limit is not active).
   So no rounding of the data can move it by more than a comparable amount.
3. *Akima's slope is not continuous* at m1 = m2 != m3 = m4 (he says so, section 2.1): every value between m2 and m3 is a limit. On a decimal grid that case arrives with rounding errors in
   the m's, and the literal rule then returns an arbitrary value between m2 and m3. Hence `AKIMA_TIE`. **It covers coordinates up to about 1e6 steps from 0, not more**: the steps have a relative error of about 2^-53 |x|/h, and beyond 1e-9 the case isn't recognized. Times in Unix seconds with steps of 0.1 (1.7664e9 + 0.1 i, error 1e-6) are such data. Take y = 0, 1, 2, 5, 8, secants 1, 1, 3, 3 per step, on five such times. In the middle of the step before the corner the value should be 1.375. It is 1.4375 if the times start at i = 0, 1.25 from i = 2 (at 1766400000.35), 1.5 from i = 4 (tested); `tie` 1e-5 gives 1.375 to 2e-6.
   Subtract the first time and round to the grid again, or use the number of the step as x; or choose `Slopes::Akima { tie }` above that error. The test uses only the four slopes, so the result stays local, and is unchanged when x or y is
   scaled by powers of 2.
4. *Makima needs no tolerance.* |a-b|+|a+b|/2 = max(|a|,|b|) + |a-b|/2 >= max(|a|,|b|). So w1+w2 >= max|m1..m4|: the denominator is as large as the slopes, and vanishes only if all are 0.
   If two neighbouring slopes on one side are 0, that side's weight is 0 and d_i = 0: flat data stay flat. If they are equal and not 0, the weight is not 0: collinear points are in general *not* joined by a line.
   **MathWorks' makima page says otherwise** ("three or more" collinear points are connected by a straight line). With the weights printed on the same page that is true only of flat stretches: x = 0..5, y = 0,5,6,7,8,20 gives the slopes 4/3, 1, 1, 1.373 at the four collinear points. We follow the weights.
5. *Reproduction.* Straight lines: all methods. Parabolas: Spline (n >= 3) always; Convolution if the steps are exactly equal, and otherwise, on knots that count as equally spaced, up to that tolerance (relative to the size of h d); Akima on equal spacing (the m's are an arithmetic progression, so w1 = w2 and
   d_i = (m2+m3)/2 = p'(x_i), also at the ends), not on unequal spacing; makima and Pchip not even on equal spacing. Counterexample y = x^2 at 0,1,2,3,4: at x = 1, m = -1,1,3,5: w1 = 6, w2 = 2, d = 3/2, and
   p' = 2. The entry's phrase "reproduction of quadratics (makima)" is therefore false for makima. Cubics: Spline with n >= 4.
6. *Spline's elimination has no zero pivot and no cancellation* (n >= 4). Row i, 1 <= i <= n-2: h_i d_{i-1} + 2(h_{i-1}+h_i) d_i + h_{i-1} d_{i+1}; first row h_1 d_0 + (h_0+h_1) d_1, last row
   (h_{n-2}+h_{n-3}) d_{n-2} + h_{n-3} d_{n-1}. Write r_i = 1 - superdiagonal/pivot. Row 1 minus the first row has pivot h_0+h_1, superdiagonal h_0 and right-hand side h_1 b m_0 + h_0 (2+b) m_1, b = h_1/(h_0+h_1): r_1 = b. Then
   P_i = 2h_{i-1} + h_i(1+r_{i-1}) and r_i = (h_{i-1}+h_i(1+r_{i-1}))/P_i; the other end's row is reduced in the same way, to h_{n-2} d_{n-3} + (h_{n-3}+h_{n-2}) d_{n-2}, and gives the last pivot h_{n-3} + h_{n-2} r_{n-3}; d_0 and d_{n-1} then follow from the first and last rows (n >= 5). The code computes these forms: all
   terms are positive, so every pivot has a small relative error (products do not underflow: see Range). For i >= 2, r_i = (h_{i-1}+E)/(2h_{i-1}+E) >= 1/2. Right-hand sides can cancel; no bound relative to d is claimed.
7. *Half-way test of Nearest is exact.* Let S+e = x_i+x_{i+1} exactly (TwoSum, S rounded). 2q is a double. If 2q < S then 2q < S+e, because 2q >= S+e would round to 2q >= S; the same for >. If 2q = S the sign of e decides.
8. *Four points.* The not-a-knot spline is one cubic. With a = (m_1-m_0)/(h_0+h_1), b = (m_2-m_1)/(h_1+h_2), c = (b-a)/(h_0+h_1+h_2), Newton's form on x_1, x_2, x_0, x_3 is y_1 + m_1(x-x_1) + a(x-x_1)(x-x_2) + c(x-x_1)(x-x_2)(x-x_0);
   and so p'(x_1) = m_1 - h_1 (a (h_1+h_2) + b h_0)/S with S = h_0+h_1+h_2. In terms of the differences y_{i+1}-y_i, whose influences on the slope are fixed numbers, a form is good if no influence is a difference of much larger ones. Here that of y_2-y_1
   is 1/h_1 - (h_1+h_2)/((h_0+h_1) S) + h_0/((h_1+h_2) S); the last term is positive, the first two are together at least 1/(2h_1) if h_0 >= h_1, but cancelling if h_0 is short; then p'(x_1) = m_0 + h_0 (a (S+h_1) - b h_1)/S is used, where y_1-y_0 has the influence h_1(h_1+h_2)/(h_0 (h_0+h_1) S), at least 1/4 of 1/h_0. The same mirrored for p'(x_2).
   At the ends p'(x_0) = m_0 - h_0 (a - (b-a)(h_0+h_1)/S), p'(x_3) = m_2 + h_2 (b + (b-a)(h_1+h_2)/S): all influences add up. So the errors are a few 2^-104 of each influence, at any ratio. That is less than what was measured ("Spline in pairs of doubles") needs, if influences cancel: then it matters that a secant close to a double is known better, down to exact if it is one.

Measured, not proved: rounding errors of slopes, values, derivatives, integrals and roots, against exact rational arithmetic (`check/`, RESULTS.md). Akima slopes with w1+w2 small beside the slopes but above the
tolerance are ill-conditioned: a relative error up to about 2^-52 max|m|/(w1+w2) times |m3-m2| is inherent, and the check leaves those below 1/100 out.

## Differences from SciPy 1.18.1 (shown by `tools/compare_scipy.py DRIVER facts`)
1. Akima1DInterpolator replaces the weighted slope by a fill value when w1+w2 <= 1e-9 * (largest w1+w2 *of all points and all columns*). So a steep piece far away, or another column, changes the curve here. For makima that
   contradicts the definition: x = 0..9, y = 0,1,3,6,10,10,10,10,1e12,0 gives 0.375 at x = 1/2 instead of 0.384375. Ours is local.
2. The fill value is (m1+m4)/2, not Akima's (m2+m3)/2; they differ when the cutoff fires with m1 != m2 (same data, x = 3: slope 1, the definition gives 3.368...).
3. PchipInterpolator divides weights by slopes; with |m| below about 1e-308 the quotient overflows and the slope becomes 0 (x = 0..3, y = 1e-309 x: slopes 0 inside). Ours divides slopes by slopes.
4. The last knot: SciPy evaluates the last cubic there and can miss y_{n-1} by rounding. Ours is exact, and pchip never leaves the data's range.
5. Very large h: h = 1e200 gives NaN in SciPy. Ours scales. (See Method.)
6. Infinite queries give limits, not NaN.
7. CubicSpline loses digits when an end step is long beside its neighbour (RESULTS.md: up to 12 of the 16 on random data; none left from a ratio of about 1e8 with 4 points). Ours keeps the bound under "Spline in pairs of doubles". Beyond a short end step CubicSpline extends that short piece: y = .3,-1.2,.8,.1,1.4,-.6,.5,.9 at x = 0..6, 6+1e-8 gives 3.5e10 at 12 for 9059004691.5; ours gives the latter.
8. interp1d's 'nearest' and 'nearest-up' compare with a rounded midpoint, so a query beside it, or on it when it isn't a double, can go the wrong way. Ours is exact (proof 7).

## MATLAB: documented, and assumed
Documented and followed: methods, ties of 'nearest', defaults outside, distinct x, integer data only for the step methods, 'cubic' falling back to 'spline', numeric examples (tests).
**Assumed, there is no MATLAB here to ask:** which points 'pchip'/'spline'/'makima' drop for NaN in y (the pages say only that generated code does *not* remove them);
interp1's documented minimum of 4 points for 'pchip' and 3 for 'cubic' is not enforced (we return the 2- and 3-point curve; the same table also says 4 for 'spline', and then describes 2 and 3);
'next'/'previous' with 'extrap'; the tolerance of the equal-spacing test (ours is a choice, the same in this pack and `itp.gridded-nd`); linear at a knot next to a NaN.
