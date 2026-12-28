# itp.gridded-nd: interpolation on rectilinear grids in N dimensions

A Rust crate, `src/`, no `unsafe`. Input and output are IEEE doubles.

**Serves:** MATLAB `interp2`, `interp3`, `interpn`, `griddedInterpolant` (`matlab`); SciPy `RegularGridInterpolator`, `interpn`, with 'splinef2d' (`scipy`);
R's `fields::interp.surface` (bilinear: Linear). R's `akima::bicubic` is Akima's bivariate method of 1974, not a tensor product of 1-D rules: not here.

**Dependencies, by path.** Only what their SPEC.md promises is used.
- `itp.piecewise-cubic`, round 6, **tested against d34cac55b7136686**: `Samples`, `slopes`, `Pp`, `step_index`, `equally_spaced`. The slope rules for pchip, makima, the not-a-knot cubic and convolution, the step methods, and the rule for what lies beyond the ends come from there.
- `sp.bspline`, round 5, **tested against 5f6379e0895646ea**: `Knots`, `design`, `basis`, `collocation`, `factor`, `solve`, for Quintic only.

## Definitions
Axis a = 0..d-1 has n_a points, strictly increasing or strictly decreasing. A decreasing axis is reversed together with the data, so every rule below is about increasing coordinates.
A 1-D method M maps (x, y, q) to a number M(x, y; q). The N-D value is M applied along the **last axis first**, then along the one before it, and so on (SciPy's order for pchip):

    f(q_0,...,q_{d-1}) = M(x_0, [ M(x_1, [ ... M(x_{d-1}, V[i_0,...,i_{d-2},:]; q_{d-1}) ... ]_{i_1}; q_1) ]_{i_0}; q_0)

| Method | 1-D rule | order of axes matters |
|---|---|---|
| Linear | straight line on each piece | no |
| Step(Nearest, NearestDown, Next, Previous) | a data value; half way goes up for Nearest, down for NearestDown (decided exactly) | no |
| Convolution | Keys, parameter -1/2; the axis must be equally spaced: see "Equal steps" below | no |
| Spline | C2 cubic, not-a-knot; 3 points: parabola; 2: line | no |
| Quintic | C4, degree 5, knots at x_3..x_{n-4} ("not-a-knot"), at least 6 points; solved for, so f(x_i) = V_i only as far as "Quintic" below says | no |
| Pchip, Makima | the 1-D rules of `itp.piecewise-cubic` | **yes** |

With 2 points Linear, Convolution, Spline, Pchip and Makima are all the line. An axis with **one** point: the function doesn't depend on that coordinate (but Next beyond it and Previous before it give NaN); inside means equal to the point.
**Equal steps:** |h_i - h_0| <= max(4 ulp(max |x_i|), 2^-30 |h_0|) for all i. The h_i are taken in increasing order, also for a decreasing axis, and computed in doubles; ulp(v) is the distance from |v| to the next larger double. It is `equally_spaced` of `itp.piecewise-cubic`, the same rule in both packs. As h_0 is the step at the low end, an axis and its mirror image can be judged differently exactly at the tolerance.
The step used is then H = (x_{n-1} - x_0)/(n-1), for slopes and derivatives: slope d_i = (y_{i+1} - y_{i-1})/(2H). The place in a piece is t = (q - x_i)/(x_{i+1} - x_i), and the cubic has the piece's own length, so the data are met exactly at the given x_i, and value and slope don't jump. Beyond an end the curve goes on as the parabola through the end's value and slope and the next value.
How many of 5000 equally spaced axes (5, 20 or 200 points, steps 10^-3 to 10^3) are refused, by this rule, by its first term alone, and by the rule of the first version (|x_i - x_0 - iH| <= 8 eps max|x|):

| axis | \|x\|/h up to 1200: this rule | first term | first version | \|x\|/h 10^3 to 10^7: this rule | first term | first version |
|---|---|---|---|---|---|---|
| a + ih | 0 | 0 | 0 | 0 | 0 | 0 |
| a + (b-a)i/(n-1) | 0 | 0 | 0 | 0 | 0 | 0 |
| (a(n-1-i) + bi)/(n-1) | 0 | 1 | 0 | 0 | 1 | 0 |
| h added again and again | 0 | 0 | 429 | 0 | 0 | 19 |
| text with 15 digits | 0 | 4580 | 2517 | 1737 | 4512 | 2619 |
| text with 16 digits | 0 | 645 | 0 | 207 | 938 | 0 |

The refused texts begin at |x|/h = 1 10^5 (15 digits) and 7 10^5 (16 digits). 10^15 + (0, 1, 2, 4) is not equally spaced (ulp 1/8). When a step is only a few ulp of the coordinates, unequal steps can pass, as 1.7 10^15 + (0, 1, 2, 3, 5) (ulp 1/4, so differences up to 1).

## Interface
- `Grid::new(axes, values, trailing, Order, cancel)`: copies and checks. `Order::C`: row-major, the `trailing` values of one grid point are consecutive (SciPy). `Order::F`: column-major, axis 0 fastest,
  the `trailing` data sets one after the other (MATLAB). Results have the same convention: C gives [query][trailing], F gives [trailing][query] (query fastest); for a grid of queries C is row-major, F column-major.
- `Interpolant::new(Grid, Method, NanV, cancel)`, `eval(Points, nu, outside, cancel)`, `eval_grid(axes, nu, outside, cancel)`. `Points::Rows`: d coordinates per query (SciPy's xi). `Points::Columns`: one slice per axis (MATLAB's Xq1, ...).
  `eval_grid` gives **the same bits** as `eval` on the same points (proof 7).
- `nu`: order of the derivative for each axis, for Linear, Convolution, Spline, Quintic; `[]` for none. At a grid coordinate the piece on the right counts (at the last point, the one on the left).
- `is_outside(Points)`: which queries are outside (for a complex fill value and the like); false for a NaN coordinate. `step_indices(axes, Points, Step, outside, Order, cancel)`: the flat index of the data value each query takes, or None. **Integer data** go through this
  and never through a double. **Single precision:** convert, call, round. **Complex:** real and imaginary part as trailing values.
- `matlab::{interp2, interp3, interpn, GriddedInterpolant, refine}`, `scipy::RegularGrid`: the conventions of each caller, below.
- `Interpolant::into_coefficients()` and `Interpolant::resume(axes, trailing, method, coefficients, held, cancel)`, for Spline and Quintic: what `new` computed from the data can be kept outside and an interpolant made from it again, without solving. `held` says for each axis which entries are given, from and up to but without:
  a caller with few queries on a large grid passes only what they read. `entries(method, n)` is the number of entries of an axis; `reads(method, n, lo, hi)` those that the pieces lo to hi read. `eval` gives the same bits as before; a query that reads an entry not held gives `Length`, never a number. The axes must be increasing and the same as for `new` (not checked: the coefficients don't know their axes). Test `resumed_from_a_part`.
- `cancel: &dyn Fn() -> bool` is asked at entry, between the checks of the axes and between blocks of about 2^16 numbers read or written; true gives `Cancelled`. Single passes that check or copy the input, and the factorization of one axis inside `sp.bspline` between its own questions, run without asking: below 0.4 s up to 10^7 points; the longest seen are 2.8 s (Convolution, 46 million points) and 3.6 s (Spline, 134 million numbers).

## Outside the grid
One mode for all axes, or one for each. A query is outside if any coordinate is.
| mode | meaning |
|---|---|
| Error | `Outside(query, axis)`: the first axis that has an outside query, and its first one. NaN counts as outside, as in SciPy with bounds_error |
| Nan, Constant(v) | that value. If several axes object, the first one decides |
| Clamp | the coordinate is moved to the nearest end; a derivative in that direction is 0, whatever the data (NaN included) |
| Extrapolate | the end piece's polynomial in that coordinate. Next has no value on the right, Previous none on the left: NaN |

A NaN coordinate gives NaN in every mode but Error, whatever the other coordinates are. An infinite coordinate under Extrapolate gives NaN (in N dimensions the limit depends on the path), except for the step methods and one-point axes.

## Bad data
- Axis: `TooFew(a)` (0 points; under 6 for Quintic), `NotFinite(a, i)`, `Unsorted(a, i)` (neither strictly increasing nor decreasing: the first i where it fails), `Span(a)`: x_last - x_first overflows. Spline, Convolution, Quintic also
  `Span(a)` when a step is below 2^-900 times the span or the span is subnormal, and `Spacing(a)` from the not-a-knot cubic (5 or more points, an end step over 2^40 times its neighbour) and from Quintic (see there). `Unequal(a)`: Convolution on unequal steps.
- `Length`: sizes that don't agree, no axes, `trailing` = 0.
- `TooLarge`, tested before the array in question is allocated (`Grid::new` has copied the data by the time a method refuses them). There is no limit of choice on data, points or results, only those of the arithmetic:

  | what | limit |
  |---|---|
  | any array (data, queries, a result, an intermediate one) | `MAX_LEN` = `isize::MAX`/8 doubles, the most that an allocation can hold |
  | Spline | the same for its coefficients: 2n+6 on an axis of n >= 3 points, 2 for 2 points, 1 for 1 |
  | axes | `MAX_AXES` = 2^16 |

  The packs beneath have limits of their own, passed on as `TooLarge`: `itp.piecewise-cubic` takes 2^27 numbers in one call (Spline: points on an axis; Convolution: 3 numbers a point, so 44,739,242 points on an axis), `sp.bspline` 2^26 matrix entries, 16 a point (Quintic: 2^22 points on an axis). An array that `isize` can count but the memory can't hold ends as any failed allocation of Rust does: a caller that must not end asks for the memory first.
- **NaN data.** `NanV::Error` gives `BadValue(i)`; `NanV::Propagate`: for Linear, Step, Convolution, Spline, Pchip and Makima a NaN spoils exactly the queries whose rule reads it (proof 5). Quintic: a data set (one of the `trailing`) with a NaN is NaN everywhere, the other sets don't notice.
- Infinite data: Linear and Step take them, IEEE rules (inside, a neighbour with weight 0 isn't read; the value is that infinity, or NaN if both signs or a NaN are read; a weight that underflows counts as 2^-1074, not as 0). `BadValue(i)` for the others.
- **Overflow.** Building: `Overflow`. In a query: the value is infinite or NaN, never a wrong finite number: no operation after an overflow divides by it. Linear outside the grid forms y_1 - y_0, so with data near 1.8e308 it can be infinite where the true value is just finite. Its derivatives, inside too, are formed as (y_1 - y_0) times 1/(step of the axis scaled to a span in [1, 2)): infinite, or NaN after more axes, where |y_1 - y_0| is over about 1.8e308 step/span, though the derivative itself is a double: x = (0, 1, 1e12), y = (0, 1e300, 0) gives inf at 0.5 for 1e300 (test `numbers_out_of_range_on_the_way`). For Pchip and Makima a query is NaN if a slope of its window isn't a double, in the unit of x or in that of its own step; each data set by itself.

## Conventions of the callers
**MATLAB.** `interp2(X,Y,V)`: X belongs to the columns and Y to the rows: V is length(Y) by length(X), so the grid is (Y, X). `interp3`: V is length(Y) by length(X) by length(Z): (Y, X, Z). `interpn`, `griddedInterpolant`: ndgrid order.
All column-major. Mixed-orientation query vectors mean a grid: `Queries::Grid`. Full-grid matrices are for the caller to reduce to vectors.
- Outside, no extrapval: NaN for linear, nearest, cubic, pchip; extrapolation for spline and makima. An extrapval goes to every outside query.
- 'cubic' is Convolution if every axis is equally spaced; if one isn't, the whole call is 'spline', and `switched` is true, for the warning (which outside rule applies is still that of 'cubic': NaN).
- 'pchip', 'next', 'previous': 1-D only, `Method` otherwise. Minimum numbers of points as documented: 3 for cubic, 4 for pchip, else 2. (Spline takes 2 and 3 points: the table says 4 and then describes those.)
- `griddedInterpolant`'s extrapolation method: a query outside is answered by the interpolant of *that* method, extended; 'none' gives NaN; default: the method itself. So 'nearest' gives the value of the nearest grid point, also in the coordinates that are inside.
- `refine(n, k)`: 1 + j/2^k, j = 0..2^k(n-1), the axis of `interpn(V,k)`.

**SciPy.** ndgrid order, row-major, trailing dimensions last. 'linear' Linear, 'nearest' NearestDown, 'slinear' Linear with derivatives, 'cubic' Spline, 'quintic' Quintic, 'pchip' Pchip; 'splinef2d' is Spline too (same function). bounds_error True: `Error`; else
fill_value v: `Constant(v)`, or None: `Extrapolate`. Minimum points degree+1 (2, 4, 6; pchip 4), 1 for linear and nearest. Bad values: an error for all but linear and nearest. `nu` for 'slinear', 'cubic', 'quintic' only.

## Method
- Linear, Convolution, Spline, Quintic: on each axis a query gives a start index and at most 2, 4, 5, 6 weights; the value is the contraction, last axis innermost. For Linear and Convolution, and for Spline but in the case of the next item but one, a 1-D step is written y_b + sum_j w_j (y_j - y_b), with b the point of largest weight, which uses
  sum w = 1. Both t and 1-t are formed as differences, so neither end of a piece loses digits. So constants come out exactly, and a coordinate equal to a grid point reads that point only. Neither holds for Quintic.
- Convolution's weights: `slopes` on the points 0, 1, ..., n-1 and 3 columns (derivatives are divided by the scaled H at the end), column c being 1 at the points i = c mod 3. Each slope reads at most 3 consecutive points, so the 3 columns show all its coefficients (proof 4).
- Spline: `slopes` along one axis after the other; the array holds (value, slope) pairs on each axis, and for each end of the axis the coefficients of the polynomial beyond it (next item).
- **Spline beyond the grid** follows `itp.piecewise-cubic`, "Beyond the ends". By not-a-knot the two end pieces are one cubic (all of them with 3 or 4 points), so there is no choice of *which* polynomial extends the spline, only of how to compute it: written on a short end piece of length h, rounding errors in
  the slope grow like (distance/h)^3. So each end has a second form, in powers of the distance s from the outermost point: y_e + c1 s + c2 s^2 + c3 s^3, with c1, c2, c3 computed in pairs of doubles from the longer of the two end pieces, from all points if there are 3 or 4, and rounded once each. A coefficient whose terms cancel to below 2^-96 of
  their size is 0, so with 3 or 4 points a line stays a line, and with 5 or more too unless inner points are very close together (SPEC.md there, same place). Where s^3 leaves the range of a double, the longest step being 1 (some 10^102 of them), the answer is NaN or infinite, on a line too.
  Here (`beyond.rs`) c1, c2, c3 are applied as *weights of the data*, which are found once for each axis in pairs (3 or 4 points: Lagrange's polynomials, whose coefficients have terms of one sign; else the elimination of proof 6 there, on at most 58 points, or as many as it takes until the slope at the last one counts less than 2^-54), and then summed for each line of data
  in pairs. That is the same rule and, to a few units ("To know"), the same numbers (test `beyond_the_ends_as_in_one_dimension`), with less work than building the 1-D curve for each line (a 100^3 grid: 0.3 s for 5 s). Where a number leaves 2^-200..2^200 (steps) or 2^900 the 1-D pack itself is asked.
  *The arithmetic* is `dd.rs`: relative errors at most 3u^2 (sum), 1.5u^2 (pair times double), 5u^2 (product), 9.8u^2 (quotient), u = 2^-53, by the theorems named there, as long as nothing overflows and products and quotients stay above about 2^-969. What that gives here:
  - 3 or 4 points: steps are exact pairs, all sums are of terms of one sign, and counting the operations each weight is right to 70u^2 < 2^-99 of itself (to first order in u^2). Products of steps are at least 2^-600.
  - 5 or more: no cancellation in the pivots, but the right-hand sides and the back substitution subtract, so there is no such bound for a weight. The error of the result is measured ("To know").
  - The sum over the data (Ogita, Rump, Oishi, Algorithm 5.3) is off by at most u |result| + (nu/(1-nu))^2 sum |w y| for n terms (their Proposition 5.5), n <= 58, besides what the low parts of the weights add, rounded in doubles: a few n u^2 sum |w y|. Products of a weight and a value below 2^-969 aren't exact, and the bound doesn't hold there: near the bottom of the range the whole value can be lost. x = (0, 2.4e-181, 4.9e-91, 1), y = (0, 0, -3.4e-191, -1.3e155) gives 0 at -4.2e-192 for 6.42e-308, though nothing cancels (same test).
  - Weights outside 2^-900..2^900, other than 0, are not used: the 1-D pack is asked. So are steps outside 2^-200..2^200, the longest that decides the end being 1. The powers s^2 and s^3 are formed in pairs for 2^-300 < |s| < 2^300, so above 2^-900, else in doubles.
  - The quotients are the plain ones of `dd.rs`. `itp.piecewise-cubic` adds a step that makes a secant exact if it is a double; no secants of the data are formed here, and with that step added 3,773 splines with steps of very different size (lines, data near lines, noise) had the same largest error in units and as many digits lost (test `secants_of_nice_data` has that pack's hard cases, along each of two axes).
  A derivative inside an end piece also uses this form if another piece of the same cubic is longer. Everything else uses the piece's own Hermite form.
- Quintic: tensor B-spline coefficients, axis by axis (de Boor 1979, the Lemma), from an LU factorization for each axis, in plain doubles.
- **Quintic: how good it is, and when it is refused.** B-spline coefficients can be larger than the data by the factor N_a = norm of the inverse collocation matrix (row sums), and a solution in doubles has errors of that order. The natural unit for the error at q is u =
  2^-53 max|V| prod_a N_a S_a, S_a = sum of |B-splines| at q_a (1 inside, for values). No bound in u is claimed (theory allows another factor N_a), and on uneven steps errors are many u. A reviewer's samples, steps 10^U(0,k), that is over k decades, on one axis; N for 12 steps, 5000 axes for each k; errors for 8 points, normal data, values inside, only axes that were accepted:

  | k | N: 99% of the axes below | largest N | values | largest error | over 350 u |
  |---|---|---|---|---|---|
  | 1 | 8.5e2 | 1.9e3 | 450 | 15 u | 0 |
  | 2 | 2.4e5 | 3.5e6 | 450 | 306 u | 0 |
  | 3 | 8.9e7 | 1.3e10 (refused) | 450 | 5.6e3 u | 2.0% |
  | 4 | 9.3e10 | 4.1e14 (refused) | 438 | 3.4e4 u | 11.6% |
  | 6 | | | 351 | 3.5e7 u | 29% |

  For 12 equal steps N = 21. On such axes the curve itself is huge between the points, up to 10^5 times the data and more: **the error there can exceed the data** (it reached 21 max|V|), and the test at the grid points, below, can't see it. Relative to the value it stayed below 3.3e-8 in that sample. SciPy's direct solver is as bad (up to 3.1e7 u). Example: test `quintic_on_uneven_steps`.
  For milder axes (`check/`: up to 9 points, steps within a factor of 80) the largest was 120 u.
  A grid point is missed by, largest of 40 grids with 10 points an axis:

  | steps | equal | 10^(-3+i/3) | sorted uniform(0,1) | 10^U(-1,1) | 10^U(-2,1) | 10^U(-2,2) |
  |---|---|---|---|---|---|---|
  | 1-D | 2e-15 | 6e-12 | 1e-12 | 6e-13 | 2e-12 | 3e-10 |
  | 2-D | 1e-14 | 1e-8 | 4e-10 | 3e-11 | 9e-8 | 3e-6 (2 of 40 refused) |

  SciPy with a direct solver misses by about as much. `Spacing(a)`, a the axis with the largest N_a, if N_a > 2^33 for some a, or if the values computed back at the grid points, once, inside `new`, miss the data by more than 1e-6 max|V| in some data set. `eval` can miss by a few times more (up to 4.5e-6 seen).
  N_a is read off one solution: the matrix is totally positive (a theorem of Karlin's, quoted, not proved here), so its inverse has signs (-1)^(i+j) and N_a = max |c| for the data +1, -1, +1, ... Without the theorem it would still be a lower bound.
  Iterative refinement was tried and doesn't reduce the miss at the grid points: the coefficients, even when right to the last bit, are too large to give the data back. Between the points exact coefficients would be better, on that one axis some 500 times; that needs the matrix itself, not only the residual, in pairs. Not done.
- Pchip, Makima: slopes depend on the data, so nothing is precomputed. A query gathers its window (4 or 6 points an axis) and works along each axis, in blocks of columns: inside the grid with the cubic from `slopes`, outside with `Pp`, which continues the curve as described in its SPEC.md. If something in a window overflows, `Pp` is asked for all of it (its slopes have a separate exponent), and then only the slopes and the piece the query needs are used.
- **Scale.** For all methods but Linear and Step, axes are multiplied by the power of two that brings the span into [1, 2), and the data by one that brings the largest into 2^+-400 (left alone if a bit would be lost). The powers of two owed, for derivatives too, are added up as an integer and applied once, to the result. So slopes, derivatives and their
  products neither underflow nor overflow because of units, and the 1-D packs only see numbers of moderate size. Pchip and Makima use an axis as it is if it can't be scaled exactly.
- `eval_grid`: one pass for each axis, last first, with the same arithmetic. If an intermediate array would be over `MAX_LEN` or much larger than data and result, the points are done one by one.

## What is proved (exact arithmetic unless said)
1. *Order of axes.* For the linear rules each 1-D step is a matrix B_a acting on index a, and matrices acting on different indices commute (de Boor 1979, Corollary). For Pchip and Makima it matters; the test `order_of_axes` has a 3 by 3 example, in fractions.
2. *Reproduction.* If the 1-D rule reproduces p_0, p_1, ... it reproduces their tensor products (each step gives a factor), and by linearity sums: Linear: multilinear functions. Convolution with >= 3 points an axis, steps exactly equal: degree 2 in each variable (else up to the tolerance for equal steps); Spline with n >= 4: degree 3; Quintic: degree 5.
   Pchip, Makima: functions of degree 1 in each variable (each inner step gives data linear in the next variable). In doubles the inner results are rounded, and far outside that shows: "To know", below.
3. *Range.* Inside the grid Linear and Pchip stay in [min, max] of the values read, in floating point too: each 1-D step is clamped to the two values around it, and induction over the axes. Constants are reproduced exactly inside. (Pchip along lines keeps monotone data monotone in 1-D only: nothing is claimed for N-D.)
4. *Stencils.* Slope i of Convolution reads i-1, i, i+1; at the ends 3 points; so distinct points read have distinct residues mod 3. Pchip's piece i reads i-1..i+2, Makima's i-2..i+3, cut off at the ends of the axis: the end rules read only the end's 3 (Pchip) or 2 secants, which the cut window still holds.
   So the window gives the piece that the whole line gives, from the same operations: the same bits, whenever both can be built. Slopes at the cut ends are other numbers than the line's and could overflow where the line's don't; then `piece` takes over, which uses only the query's own piece.
5. *NaN.* A query reads: Linear 2 points an axis, Convolution, Pchip the piece's 4, Makima 6 (fewer at the ends), Spline the whole axis, Quintic all of the data set, but for a value (order 0 on that axis), where the coordinate is a grid point, only that point. A derivative reads all these points also at a grid point, and also those whose weight is exactly 0 (Linear's second derivative reads 2 points). It is NaN if and only if one of the prod(read) values is NaN. ("Only if": the others are not touched. "If": NaN is
   absorbing in +, -, *, and the clamps are comparisons that keep it; `itp.piecewise-cubic` promises it for slopes.) Exceptions: overflow (above), and derivatives that are 0 and read nothing: Clamp's, and those along an axis with one point. Test `nan_read_with_weight_zero`.
6. *Work and memory of one query.* The stencil on axis a is never wider than the coefficient array on that axis (2 <= n, 5 <= 2n+6, min(4, n), 6 <= n). So a query costs at most a constant times that array's length, whatever d is; and with n_a >= 2 on all but the one-point axes (which cost nothing), d <= 59. The window of Pchip and Makima is a part of the data, so never larger than they are (it has 2^d numbers if every axis has 2 points).
7. *Same bits for `eval` and `eval_grid`.* For the linear rules both apply the same function to the same numbers in the same order of axes; the only difference is which results are shared. For Pchip and Makima `eval_grid` goes axis by axis only if units are moderate: axes scaled, steps at least 2^-500 of a span below 2,
   data at most 2^400, intermediate values at most 2^450; and if a slope or coefficient overflows all the same, it starts again point by point. By proof 4 the bits agree. In all other cases it calls the function that `eval` calls, point by point.
8. *Scale.* (A fraction (q-x)/h can still underflow, for an error below 2^-1070 max|V|.) Multiplying by a power of two is exact unless a result is subnormal or infinite. That is tested for axes and data. A query that underflows is moved one number away from 0; it stays strictly between the same scaled points, which are at least 2^-900 apart, so it reads the same points. (For Pchip and Makima on an axis
   that can't be scaled exactly this isn't claimed: there a query within underflow of a grid point can count as that point.)
   Why it is still needed, although `itp.piecewise-cubic` now minds its own range: `slopes` hands over plain doubles, and Spline takes slopes of slopes. `slopes` refuses a subnormal slope if its rounding, at most 2^-1075 times the step h, moves the curve by more than
   2^-1074. Scaled steps are below 2, so that never happens here, however small some of the data are (test `tails_of_subnormal_numbers`).

9. *The end cubic.* Not-a-knot says that the third derivative doesn't jump at x_1. The spline is C2 there, so the cubics of pieces 0 and 1 agree in value, first, second and third derivative at x_1: they are the same polynomial. The same at x_{n-2}. With 4 points both conditions make all three pieces one cubic; with 3 points
   the definition is one parabola (c3 = 0). So taking the longer piece changes rounding only. The proofs of the equations and of the size of what is left out after 58 points are in `itp.piecewise-cubic`, SPEC.md, proofs 6 and 8.
   Stopping earlier: a change of the slope at point i+1 reaches the slope at point 1 multiplied by prod (1 - r_j), j = 1..i, in absolute value (back substitution: d_j = (rhs - upper d_{j+1})/pivot, upper/pivot = 1 - r_j). The code stops when that product is below 2^-56.
   Why pairs: in x = (-1, 0, 10^9, 10^9+1), y = (x - 10^9)^3 rounded, at 10^9 + 3 the right value is 138.838350091, and the longer piece in doubles gives 138.838352203.

Measured, not proved: rounding errors, against exact rational arithmetic (`check/`, RESULTS.md). To know:
- The spline beyond the ends: up to 7.3 units of 2^-53 sum |w_i y_i|, w the exact weights of the data (the largest of a reviewer's 23,690 values; 4.5 in 113,601 of another's, 3.8 in ours), on splines with ends of any shape, steps from 1e-9 to 1e9, data from 1e-20 to 1e20. `itp.piecewise-cubic` reports about 5, once 5.7, for its own.
  That unit can be large beside the value: with very uneven inner steps the weights are huge and cancel. On the line y = 3x - 2 at 30 points with steps from 2^-19 to 2^20 a reviewer got -1.955e7 for 1.8888085e7 (sum |w y| = 4.9e35). **The 1-D pack, which works from secants, is much better there** (1.88880852e7); SciPy's `CubicSpline` gave 1.2e11.
- A derivative can be near a point where all its weights cancel, or not depend at all on a value that is huge beside the others; then its error is of the size of what moving q by its last bit does, not of its own. Spline on 0, 0.1, ..., 1, y = i^2 but 1e18 in the middle: the second derivative at 0.1, 200, comes out as -2296; moving q by 2^-56 changes it by 2575, and with other small data the error was 2796. Values don't have this at a grid point, and between them the huge value counts. In a piece much shorter than its neighbours, inside, derivatives are rough: the error is 2^-53 of the terms of that piece, slope/h^(nu-1), which can be much larger than the derivative (the short middle piece of 4 points too). In a long piece beside a very short one they lose about (ratio of the steps) 2^-53: x = (-0.001, 0, 686218), first derivative at 343109, relative error 1.3e-8.
- **Far outside the grid digits are lost**, by every method but Linear. In one dimension Convolution and Quintic lose them as (distance/span)^2 and ^5, also on a line, as their weights of the data are rounded; Pchip and Makima keep a line there, and Spline as said under "Method".
  In more dimensions no cubic method keeps a function of degree 1 in each variable: the last axis gives rounded numbers, so the next one sees a line with rounding errors, and continues those as a parabola or cubic (SciPy's pchip too: 5.8e-10 in the fifth column). On such functions the relative error grows with s, the distance in steps, and for Spline, which loses most, with s^2. Relative errors at (q, 0.3), test `far_outside_in_two_dimensions`:

  | | V = i + j, 9 x 9: q = 1e4 | 1e6 | 1+2x+3y+xy, x and y = 0..4: q = 4+1e3 | 4+1e6 | 4+1e8 |
  |---|---|---|---|---|---|
  | Linear | 8.4e-16 | 9.8e-16 | 4.3e-16 | 3.6e-16 | 5.4e-16 |
  | Pchip | 4.4e-12 | 4.4e-10 | 3.9e-13 | 3.9e-10 | 3.9e-8 |
  | Makima | 4.4e-12 | 4.4e-10 | 3.9e-13 | 3.9e-10 | 3.9e-8 |
  | Convolution | 4.5e-12 | 4.3e-10 | 8.1e-14 | 2.1e-11 | 1.0e-8 |
  | Spline | 7e-17 | 5e-17 | 2.3e-11 | 2.3e-5 | **0.23** |

- Pchip and Makima on 3 or 4 axes with very uneven steps lose digits: slopes of slopes, and a slope's formula can amplify an error of its data. A reviewer's program, steps over up to 9 decades, finds up to 7e3 (Pchip) and 7e8 (Makima) units of 2^-53 max|V| times the sums of |weights|.
- Quintic: see "Method".

## Differences from SciPy 1.18.1 (shown by `tools/compare_scipy.py DRIVER facts`)
1. **'cubic' and 'quintic' don't interpolate in SciPy** with the default solver. It solves for the coefficients by an iteration that stops at an *absolute* residual of 1e-6 (or its relative default), so f(x_i) = V_i, which defines the function, fails: by up to 2.2e-4 on random data of size 1, and
   for data of size 1e-8 the answer is unrelated to the data (missed by 3.9 times their size). Ours: exact at grid points for cubic, and for quintic 1e-13 on equal steps, more on uneven ones (table in "Method"). With `solver=scipy.sparse.linalg.spsolve` SciPy solves the same equations directly; the answers agree with ours for cubic to rounding error, for quintic to the error of either.
2. *A NaN with weight 0.* 'linear' at a grid point next to a NaN gives NaN in SciPy, as 0*NaN = NaN. The function there is the data value: the limit along every path that doesn't read the NaN. Ours gives it. The same for infinite data.
3. *Constants.* 'linear' on data all equal to 0.1 gives other numbers for 15% of queries in SciPy; ours never (proof 3).
4. *NaN data* in 'pchip', 'slinear', 'cubic', 'quintic': an error in ours (`scipy::RegularGrid`) and in SciPy with its default solver (with `spsolve` it gives no error, and NaN); `NanV::Propagate` is there for those who want the local answer.

5. *A NaN or infinite query* in the last axis with 'pchip' and bounds_error=False: SciPy raises ValueError for the whole call, also with a fill value. Ours gives NaN for that query, or the fill value if it is infinite.
6. *Badly uneven steps* with 'quintic': ours refuses (`Spacing`) where SciPy answers.

The order of axes for pchip, ties of 'nearest', one-point axes, NaN queries otherwise, fill values, derivatives and extrapolation agree.

## MATLAB: documented, and assumed
Documented and followed: orders of dimensions, minimum numbers of points, sorted and unique grid vectors (decreasing ones are taken as sorted), defaults outside, extrapval, equal steps for 'cubic', refinement and sizes. The switch from 'cubic' to 'spline' is not in the reference pages: it is the text of MATLAB's own warning, as users quote it on MATLAB
Answers. The page for generated code makes it an error.
**Assumed, there is no MATLAB here to ask:** the tolerance of the equal-spacing test (users report that old versions were stricter); the order of axes for 'makima' in 2 and more dimensions (last first here; the other order gives other numbers); ties of 'nearest' go up (documented for `interp1` only), also on decreasing axes;
what NaN in V does (proof 5 here; MATLAB may refuse or spoil more, for 'spline' above all); `griddedInterpolant`'s extrapolation by another method in 2 and more dimensions; that all axes switch when one isn't equally spaced. One tutorial page asks for 4 points for 'cubic', the reference pages for 3: 3 here.
