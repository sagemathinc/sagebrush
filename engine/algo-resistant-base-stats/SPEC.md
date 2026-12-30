# mk.stats-small: outliers, moving deviations, weighted least squares and trends

Rust kernels (`f64`, real data) for MATLAB's `isoutlier`, `rmoutliers` and `filloutliers`, `movmad`, `lscov` and `detrend`, as the
Python side (lib/_packs/resistant_base_stats.py) calls them.  The crate knows nothing of MATLAB values: it takes slices and
column-major matrices and gives plain structures.

## General

- Data is `f64`. A function takes one vector, or one matrix in column-major order.
- Errors are values of `Error`: `Shape`, `Argument`, `NotFinite`, `TooLarge`, `NotSemidefinite`, `Inconsistent`,
  `Cancelled`. No function panics on any input tried (tests/hostile.rs), and there is no `unsafe`.
- Memory alone limits the sizes. Where a function needs much more than its input (the tree of moments, the matrices of `lscov` and
  `detrend`, the arrays of `fill_outliers`) `TooLarge` says that there is none; elsewhere the process ends, as any Rust program does. The kernels ask for the room first.
- Functions that sort, or whose work can grow faster than their input, take a `Cancel`: it is asked every 1024 elements or steps, after
  at most about a million operations, one column or one right-hand side in `lscov` and `detrend`, and between runs of a sort. Single passes over the data don't ask.
- NaN: `NanFlag::Include` makes the result NaN, `Omit` leaves the element out.
- Numbers near the ends of the range are scaled by powers of 2, so that squares and products don't overflow. A term loses digits to
  underflow only beside one of the same sum that is very much larger: in `lscov` where weights are more than about 1e610 apart. Results that
  are themselves below about 1e-292 can only be as precise as subnormal numbers are; quotients of such numbers (the statistics of Grubbs' and
  the GESD test) keep their digits. Results that
  don't depend on a huge value (another window, another piece of `detrend`, the values left after Grubbs or GESD) aren't touched by it;
  in `detrend` and the curves of `fill_outliers` this holds while the values are less than about 1e450 apart. The curves don't depend on the
  unit of the sample points either (tried for distances from 1e-300 to 1e307). All weights times one factor give the same result up
  to rounding, unless the product overflows or underflows.
- Below, n is the number of elements that take part and u = 2^-53.

## Definitions

**Mean and standard deviation.** Sums are kept in doubled precision: Sum2 of Ogita, Rump and Oishi, whose Proposition 4.5 bounds the
error of a sum by u|s| + g^2 sum|x|, g = (n-1)u/(1-(n-1)u). The mean is between the smallest and the largest value. The variance is over
n - 1, by the corrected two-pass formula of Chan, Golub and LeVeque on data over a power of 2.

**Median, mad and quantiles.** The median of an even number of values is the midpoint of the middle two; `mad` is the median of |x - median|,
and `MAD_SCALE` = -1/(sqrt(2) erfcinv(3/2)). Quantile p of n sorted values is linear between them, the k-th standing for (k - 1/2)/n, and
the first or the last one beyond.

**Windows.** Without sample points `Length(k)`, k odd, is (k-1)/2 elements on each side; k even: k/2 before and k/2-1
after. `Around(b, f)`: b before, f after. These lengths must be whole numbers, at most 2^53 elements on each side (else `Argument`). With sample points t: `Length(k)` is [t_i-k/2, t_i+k/2) and `Around` the closed
[t_i-b, t_i+f], as MATLAB's documentation of `rmoutliers` states. Each distance t_i - t_j is rounded to `f64` before it is compared, so an element that lies outside by
less than that rounding is taken in, and one that lies inside an open end by less is left out. Ends: the window is cut, or gives no output, or NaN or a value stands beyond the ends as if it were
data (so with `Omit` such a NaN is left out, and the window is in effect cut). `movmean_std` normalizes by n-1.
Medians and MADs are exact up to the rounding of one subtraction and one midpoint. Windows up to 128 elements use a sorted
array, longer ones a Fenwick tree over ranks: O(log n) for a step's median and O(log^2 n) for its MAD, whatever the window.
Means use a queue of two stacks with merged moments, and never subtract an element that leaves. The means of the parts have
two words each, so data far from 0 keeps the digits of its standard deviation.

**`is_outlier`** gives flags, thresholds and center. An element is an outlier when it is strictly outside the thresholds
returned. These are rounded, so an element whose exact place is on a threshold may be flagged. A threshold beyond the largest number is
returned as infinite; an infinite element outside it is still flagged. NaN never is.

| method | center | thresholds |
|---|---|---|
| `Median` | median | center ± 3 MAD_SCALE mad |
| `Mean` | mean | center ± 3 std |
| `Quartiles` | none | q1 - 1.5 iqr, q3 + 1.5 iqr |
| `Percentiles(p, q)` | none | the midpoint percentiles p and q, in percent (0 to 100) |
| `MovMedian`, `MovMean` | as above for each window, NaN left out | the same |

`factor` takes the place of 3 or 1.5; with 0 the thresholds are the center or the quartiles themselves, however large the spread. For the two tests it is the level alpha (0.05). `Grubbs`: G = max|x-mean|/std is
compared with (n-1)/sqrt(n) sqrt(t^2/(n-2+t^2)), t the upper alpha/(2n) point of Student's t with n-2 degrees of freedom;
the farthest element goes while G is above it. `Gesd(r)`: r such steps whatever their outcome; the outliers are those
of all steps up to the last significant one. r is (N+5)/10 rounded down by default, N the length with NaN counted. On a
tie the upper element goes first; of equal values (0 and -0 are equal) the last one at the upper end, the first one at the lower end. Which end is farther, and
whether there is a tie, is decided exactly: high - mean >= mean - low is the same as n (high + low) >= 2 sum, and the sum of the values that are left is kept
as a whole number of 2^-1074. At
level 0 nothing is an outlier. With an infinite value there is no standard deviation: these two tests then find nothing,
and the thresholds are NaN. Fewer than three values, or only equal ones, end the steps. The flags are the elements
taken out; thresholds and center are those of the elements that stay, with their own critical value (MATLAB's documentation
doesn't say how it forms them). `gesd_table` gives each step. The most extreme element is always at an end of the sorted
data, so the remaining sample is a run of it, whose moments a segment tree gives: O(n log n + r log n). Only values of the run
enter them, so its digits don't suffer from outliers of any size already taken out.

**t distribution** (`t_two_sided`, `t_upper_quantile`): the incomplete beta function by its continued fraction, DLMF
8.17.22, evaluated by Steed's algorithm as DLMF 3.10.16 and 3.10.17 give it; for large x its even part, in y = 1-x.
`t_upper_quantile(q, nu)` takes tail probabilities q from 0 (infinity) to 1/2 (0) only, else `Argument`. Any finite nu >= 1; above 1e100 it is taken as 1e100, as both differ from the normal law by about t^4/(4 nu) of the tail. The
quantile is found by Newton's method in ln t, so its relative error grows with |ln t| (6e-14 seen for t near 1e300).

**`fill_outliers`**: a value; the center (an error without one); clipped to the thresholds; previous, next or nearest
element that is neither marked nor NaN (next on a tie, which is decided without rounding, as p + q <= 2 t for the points p < t < q); linear, not-a-knot spline, pchip and makima through these
elements, the end pieces continued. NaN where nothing is known on the side asked for, or fewer than two points for a
curve. Only marked elements change: a NaN stays unless it is marked. **The spline loses digits, without a warning, when the distances of the
known sample points are far apart.** With q the largest distance over the smallest, the largest errors seen in random cases with 4 to 11 known points
(relative to the larger of the known values and the result) grew about like 3e-16 q^2: 3e-8 for q up to 1e4, 3e-4 for 1e6,
2e-2 for 1e7; from about 1e8 on all digits can be lost, the sign too. Most cases are far better, but nothing tells which. SciPy's
`CubicSpline` loses them likewise. `Pchip` lost none (errors of about 1e-15 at most, q up to 1e16) between known points; `Makima` about 1e-16 q: 1e-10 for q up to 1e6, 1e-6 for 1e10, and near 1e16 all.
These figures are for marked elements between known ones. **Before the first and after the last known point every curve is a continued cubic, which can lose digits far away**, `Pchip` too: 7e-13 seen for
known points on [0, 7] continued to 90, and all digits, the sign too, for points on [0, 3] continued to 1000 where the exact value is small beside the terms of the cubic (SciPy's `PchipInterpolator` gives the same wrong number).

**`lscov`** minimizes r'r, r'diag(w)r or r'C^-1 r, r = b - A x. Householder QR with column pivoting, the rows sorted by
size first (Cox and Higham); in Paige's form the columns of T are sorted so. The rows of R are brought to one size by powers of 2 before the back substitution, and each solution
has a power of 2 of its own, so that no product on the way overflows where the result is finite (tried for weights and variances from 2^-1000 to 2^1000 with right-hand sides from 1e-100 to 1e100; in Paige's form with right-hand sides of ordinary size). Rank: a column whose rest is at most max(m,n) 2^-52 times the largest column of A counts as dependent,
decided on A itself (without rows of weight 0); its element of x is 0 and `used` is false. So a column that is tiny
beside the others is dropped too: scale such columns first. **Weights far apart can make x wrong, without an error or a warning.** Each weighted row is
rounded, and where the heavy rows are dependent and don't fit each other (their part of b isn't in their range), that rounding is multiplied by their
large residual. With h the ratio of the heavy to the light weights, the error of x, relative to its largest element, grows like h. In 20 samples of 300 random 7 by 3 problems with four heavy
rows of rank 1 the median error was about 4e-13 for h = 1e4, 4e-9 for 1e8 and 4e-5 for 1e12. The largest error depends much on the sample: 1e-11 to 3e-10, 3e-7 to 3e-6 and 3e-3 to 2e-2 here, and up to 5e-9, 8e-6 and 4e-2 in other samples; there is no bound. At 1e14 x can be wrong altogether; relative to itself a
single small element can be off by some hundred times more (2e-4 seen at 1e8). At h = 1e20 `std_err` had lost digits
too, and at 1e60 it can be too small by many powers of 10. `rank` and `used` don't show this. The same must be expected of variances in C that are far apart. When the
heavy rows determine x (n of them independent), or fit, no such loss was seen at h = 1e4 to 1e16. mse = r'C^-1 r/(m - rank), 0 when m = rank; zero-weight rows
count in m, as the documented formula has it. `covariance` = mse (A'C^-1 A)^-1 (one right-hand side only), `std_err` the
root of its diagonal. A singular C (or `orthogonal`) uses Paige's form: the shortest e with A x + T e = b, T T' = C; then
mse = e'e/rank(T2), T2 the part of T outside the range of A; for a nonsingular C that is the same number. **This form mixes all elements of b, so a small one beside a much larger one loses
its digits, also when its variance is far smaller, without a warning**: x is then only as exact as about u times the largest element of b allows. The rank of T2 is found with the
tolerance 16 m 2^-52 (for a singular C): a variance below about 1e-29 m^2 of the largest counts as 0 there. `Inconsistent`
when there is no such e up to rounding. C must be symmetric to 8 units of 2^-52 and semidefinite to about m 2^-49, both
after scaling its diagonal to about 1 (a zero on the diagonal can't be scaled: tiny numbers beside it, as in C = [0 1e-20; 1e-20 0], are taken as 0 and not refused). Data that isn't finite is an error. Cost O(m n^2 + m^3 for a C).

**`detrend`** subtracts the least-squares polynomial of the degree between breakpoints, free at each or continuous. An
element at a breakpoint belongs to the piece after it; so a breakpoint at the last sample point leaves that element alone
in its piece (without effect if continuous). Breakpoints before the first sample point, at it, or after the last do
nothing. Default points 1, 2, ... Whether an element is known or NaN doesn't change the pieces.
A continuous trend of degree 0 is one constant. Legendre polynomials on each piece; if continuous, hat functions and
polynomials that vanish at the ends of a piece. Omitted NaN stay NaN; infinite data gives NaN throughout. Cost
O(n k^2), k the number of coefficients of a piece (of all pieces if continuous). With separate pieces (not continuous) a piece with at most degree + 1 points
leaves exactly 0; a continuous trend leaves a rest there in general, as its pieces share their values at the breakpoints: [0 0 0 1 0] of degree 1 with a breakpoint at 4 gives [0.2 -0.1 -0.4 0.3 0]. **High degrees lose digits, without a warning**: for normal data at 40 to 100 equally spaced points, one
piece or two, the largest errors seen were about 4e-13 for degree 20, 1e-11 for 30 and 1e-8 for 40; for higher degrees the
result can be wrong altogether. Clustered sample points lose digits too: about 8 of them for degree 2 at the points 0, 1e-9,
2e-9, 3e-9 and 1.

## What is proved and what is not

Proved, by the papers cited or in a line above: the summation bounds; that ties in Grubbs' and the GESD test and in the nearest filling are decided exactly; that the extreme element is at an end of a sorted
run (|x-m| is convex); the identities behind the pairwise moments and Paige's form.
Not proved, only measured: the accuracy of everything else, convergence of the t quantile, the times between two questions to `Cancel`.
No MATLAB was at hand to compare with.
