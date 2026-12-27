# tt.roll-moments: rolling and expanding moments

Sums, means, variances, standard deviations, standard errors, skewness, kurtosis, covariance and correlation of the rows
start[k] .. end[k] (end excluded) of one or two columns, for every k, in one pass. u = 2^-53.

## Windows (`Bounds`)
Rows are numbered from 0; windows are cut to 0..n; start >= end is an empty window (also from the caller).

| made by | row i sees |
|---|---|
| `fixed(n, w, center, closed, step)` | with L = i, or i + floor((w-1)/2) if `center`: Right (L-w, L], Left [L-w, L), Both [L-w, L], Neither (L-w, L) |
| `around(n, before, after, step)` | i-before ..= i+after |
| `expanding(n, step)` | 0 ..= i |
| `time(times, span, center, closed, step)` | not centred: the times in (t_i-span, t_i] (ends by `closed`), and no row after i, which matters for equal times; centred: (t_i-span/2, t_i+span/2], rows after i included; span/2 is exact for an odd span |
| `grouped([(rows, bounds)])` | the groups one after the other |

An even centred window has one row more before i than after it. Results are for i = 0, step, 2 step, ...: ceil(n/step) of them.
Times are i64 in any unit, nondecreasing or nonincreasing (then the interval is mirrored); the arithmetic is in i128, so nothing
overflows. w = 0 is empty, except that with Both it is the row i-1 (pandas' answer, kept).
No function limits the rows but by memory (the error bounds below are proved for n < 2^40).

The caller's own arrays go straight to `rolling` and `rolling_pair`. They need not be monotone.

## Values
n = the number of values in the window that aren't missing, m their mean, S_k = sum (x-m)^k.
- `Missing::Skip`: a NaN isn't there. `Propagate`: a window with a NaN gives NaN, except for Count, which never counts a NaN and gives a number
  under both options (1, NaN, 3 expanding: 1, 1, 2).
- `Infinite::AsMissing`: an infinity is treated like a NaN. `Propagate`: Sum and Mean are +-inf, or NaN with both signs; every
  other statistic is NaN. Either way it affects no window that doesn't contain it.
- n < `min_periods` gives NaN, and so do fewer than `min_rows` input rows in the window, missing or not (default 0). `min_rows` = the window's length
  asks for complete windows; `min_periods` can't, since it counts values. In a pair a row counts when neither value is missing; n, means and variances are over those rows.

| statistic | value | NaN when |
|---|---|---|
| Count | values that aren't NaN (infinities count) | fewer than `min_periods` *rows* in the window |
| Sum | 0 for n = 0 | |
| Mean | m | n = 0 |
| Var, Std, Sem | v = S_2/(n-ddof), sqrt(v), sqrt(v/n) | n <= ddof |
| Skew | g1 = sqrt(n) S_3/S_2^1.5; unbiased: G1 = g1 sqrt(n(n-1))/(n-2) | S_2 = 0; unbiased: n < 3 |
| Kurt (excess) | g2 = n S_4/S_2^2 - 3; unbiased: G2 = ((n+1) g2 + 6)(n-1)/((n-2)(n-3)) | S_2 = 0; unbiased: n < 4 |
| Cov | sum (x-mx)(y-my) / (n-ddof) | n <= ddof |
| Corr | sum (x-mx)(y-my) / sqrt(S_2x S_2y), within [-1, 1] | a variance is 0 |

Zero variance: Var, Std, Sem and Cov are exactly 0; Skew, Kurt and Corr are NaN. `single_is_zero`: Var, Std, Sem, Cov with ddof = 1 of
one value (weighted: one value with a weight other than 0) are 0 (MATLAB), not NaN.

`weighted(x, weights, before, step, ...)`: weights[j] belongs to row i-before+j; rows outside the input are left out. W = the sum of the
weights present; sum w x; mean = sum w x / W (NaN if W = 0); Var = (sum w (x-m)^2 / W) n'/(n'-ddof), n' = the number of values with
a weight other than 0 (NIST's definition for ddof = 1). `min_rows` holds here too: it counts the rows of the window that lie inside the input, whatever they hold and whatever their weight. `min_periods` and `Missing` look at every value, also one of weight 0; for the rest a weight of 0 takes its value out, also
an infinite one. Negative weights are allowed for sums and means only (a variance refuses the call). One negative weight among
those given, -0.0 not counting, makes sum w x and W exact sums in every window, also where that weight is beyond the first or last row or on a missing value; so W = 0 and the sign of W
(which matters for an infinite value) are decided exactly.

## Callers
| call | here |
|---|---|
| pandas `rolling(w, min_periods, center, closed, step).f()` | `fixed`; min_periods defaults to w, and min_periods > w is the caller's ValueError |
| `rolling("3s", ...)` | `time`; min_periods defaults to 1; NaT and an unsorted index are errors |
| `rolling(indexer)`, `expanding(mp)` | the arrays, min_periods defaults to the indexer's window size; `expanding`, min_periods defaults to 1 |
| `groupby().rolling()` | rows sorted by group, `grouped` |
| `rolling(w, win_type=)` | `weighted`, before = w-1, or w-1-floor((w-1)/2) centred; `closed` has no effect; pass max(min_periods, 1) |
| R `rollapply(x, k, f, fill = NA)`, f = sum, mean, var, sd | `around(n, before, after, 1)` for the alignment, before + after + 1 = k; `Infinite::Propagate`; min_periods = 0; min_rows = k. Default na.rm: `Missing::Propagate`; na.rm=TRUE: `Missing::Skip`. Without `fill` the caller drops the incomplete rows; with `partial = TRUE` min_rows = 0. All NA with na.rm=TRUE: sum 0, mean NaN, var and sd NA, here NaN |
| R cov, cor in a window | the same; `use = "na.or.complete"` is `Skip`, `"everything"` is `Propagate` |
| R skewness, kurtosis (e1071) | types 1 and 2 are `unbiased` false and true |
| MATLAB `movsum/movmean/movvar/movstd(A, k)` | `fixed` with `center`; [kb kf]: `around`; `Infinite::Propagate`; min_periods = 0; `Missing::Propagate`, or `Skip` for "omitnan". Weight w = 0: ddof 1 with `single_is_zero`, w = 1: ddof 0 |
| their Endpoints | "shrink": nothing more. "discard": the caller drops the rows whose window is incomplete. "fill" puts NaN outside the array: min_rows = k, but with "omitnan" those NaN are omitted as well, so nothing more. A number: the caller pads the array with it |

min_periods = 0 decides only what a window without any value gives: sum 0, everything else NaN. This is what MathWorks' pages say for "omitnan" when all
elements of the window are NaN: 0 for movsum, NaN for movmean, movvar and movstd. R's NA and NaN are not told apart: both are NaN here.
The rows on R and MATLAB rest on their documentation, and "fill" with "omitnan" on reading two of its sentences together.

## Errors
`Length`, `Bounds{row}` (end > n), `NotMonotone{row}` (times), `Step`, `Span`, `Weight{index}`, `Work` (the caller's own `max_work`), `Memory`, `Cancelled`, and `TooLong`:
a covariance in doubt over more than 2^28 rows (`MAX_ROWS`; its divisor has to fit the arithmetic), or groups whose rows together pass the range of an index.

## Method
Measured alternatives are in RESULTS.md. Compensated add/remove loses everything once values of very different size have passed, whatever the
working precision; recomputing costs O(n w). Two stacks never subtract a value that leaves. In plain f64 they still lose the variance
of data with a large level, so here they hold double-word power sums about a *row of the window*:

A window [s, e) is held as sums over [s, c) and [c, e) of the powers of d_i = x_i - x_c, with c inside the window. When s passes c, the new c is
e-1 and the front sums are built backwards from there. Missing values are taken out first, with running integer counts.

Cost: with nondecreasing bounds a row enters the front sums at most once and the back sums at most once, not counting the centres
themselves (the next front starts after the old centre, the next back at or after the old back's last row), so at most 2n + the rows of the result are counted. Bounds in any other order use the same code: a row that steps back beyond
the sums held rebuilds its window, which is as accurate and costs its length. `cancel` ends that, or the caller's own `max_work` (none by default) with `Work`; how long it takes is in the table below; `weighted` counts
two passes over each window. A window in doubt (see Cancelling and Infinities) is computed again in integers. For Sum, Mean and Cov the integers move along with these windows, by adding and taking away rows, which
is exact, or start again at a window where that is shorter: with nondecreasing bounds at most 2n more visits in all, whatever the windows' length, and 64 are counted for reading each result (7 microseconds on a quiet machine, 12 to 15 seen on a busy one).
In any other order it is at most the window's length each time. A weighted sum in doubt costs one or two more passes over its window. Where rounding errors could hide an overflow somewhere in a weighted call, each of its windows is read once more for its largest term, in doubt or not. A certain infinity costs nothing, and a huge row
puts no window in doubt that doesn't contain it. A covariance in doubt over more than 2^28 rows ends with `TooLong`. Memory: 16 bytes per power sum (1 to 5 of them; 24 on the slow path) times the longest window, and up to 3 times that at the moment it grows, old and new buffer together; 8 to 16 + 32 bytes a row if anything is NaN or infinite; the result.
Nothing is allocated without `try_reserve`. `cancel` is asked about every 4096 visits. (`Bounds::grouped` takes no cancel: it copies.)

Minutes for 2^34 visits (a possible `max_work`) by a call whose windows jump between two ends of the column (10,000 rows each; `examples/limit.rs`: 2^27 visits measured, times 128, one thread of the machine in RESULTS.md when it is quiet; a busy one takes longer):

| | Sum, Mean | Var, Std, Sem | Skew | Kurt | Cov | Corr | weighted Sum, Mean; Var | weighted Sum, a weight < 0 |
|---|---|---|---|---|---|---|---|---|
| ordinary data | 1.3 | 2.8 | 5.1 | 6.4 | 3.9 | 5.9 | 2.5; 3.5 | 3.2 |
| one 1e300 (slow path) | 8 | 15 | 20 | 26 | 25 | 33 | 4.4; 10 | 3.4 |
| each covariance in doubt | | | | | 20 | | | |

## Error bounds
For finite data, |result - exact| <= u |exact| + 1.01 u^2 C B, where n >= 1 is the number of values:

| statistic | C | B |
|---|---|---|
| Sum | 0 | the nearest f64, ties to even |
| Mean | 42 | itself |
| Var | 36n^2 + 90n + 29 | Var |
| Std, Sem | 18n^2 + 45n + 24 | itself |
| Cov | 36n^2 + 119n | sqrt(Var x Var y), same ddof |
| Corr | 72n^2 + 222n | 1 |
| Skew g1 | 310 n^2.5 + 870 n^1.5 | 1; G1: times sqrt(n(n-1))/(n-2) |
| Kurt g2 | 1155 n^3 + 3300 n^2 | 1; G2: times (n+1)(n-1)/((n-2)(n-3)) |
| weighted, all weights given >= 0: sum, mean | 3n + 7, 6n + 22 | sum of abs w x, the same / W |
| weighted, some weight given < 0 (on a value or not): sum, mean | 13, 42 | itself |
| weighted Var, Std | 12n^2 + 80n + 100 | itself |

If |exact| < 2^-1022 the result may be off by one more unit of 2^-1074.

**Cancelling.** The double-word sum S of a window errs by at most (12n + 21) units of A = sum |x| ("The sums" below), and dividing by n adds 3. That is no bound
beside S if the terms cancel: 1e60 - 1e60 + 1. So A is kept too, and a window where 1.02 (12n + 24) u^2 A more or less (for the mean: over n) could change the rounding to f64 is computed
again in integers and rounded once (a mean of more than 2^28 values: from the 129 leading bits, below 42 units). A is the window's own, so nothing outside it matters. A column whose sums are all exact as they are computed needs no such question, and most columns are of this kind: if q is
the least last place of its values, every number held is a multiple of q, and the low words, at most 16 u A, are exact as long as they are below 2^53 q, so if A < 2^102 q.
A <= w max|x| for the longest window of w rows, and min|x| < 2^53 q, so w max|x| <= 2^49 min|x| over the values other than 0 is enough. There a sum is rounded once and a mean errs by the quotient's 3 units.

**Infinities.** Sum, Cov and the weighted sum are +inf or -inf only if the exact value rounds to that, sign included; if it does and the result is finite, the result is the largest f64
of that sign. Their bounds can exceed the f64 range (Cov: from sqrt(Var x Var y) of about 1e338/n^2 on, so with a few rows both columns near 1e168 are enough;
weighted sums with weights >= 0 about the same with max|w|), so a window whose computed value leaves the overflow or the sign in doubt is computed again in integers and rounded once. Mean, Skew, Kurt and Corr are
never infinite, and NaN only by their definition. For the others (Var, Std, Sem, weighted Mean, Var and Std) the bound is relative: the sign is always right, but an
infinity may stand for an exact value below the overflow limit 2^1024 - 2^970 by a relative 1.01 u^2 C, where the largest f64 would be the nearest.

The bounds contain no earlier window and, for Var, Std and Sem, no condition number. 1.01 u^2 C < u/20 for Var up to n = 3.4e6, for Skew (g1) up to n = 7.2e4 and for Kurt (g2) up to
n = 7200 (worst cases; the errors seen are far smaller).

Consequences: Var, Std, Sem, Cov of a constant window are exactly 0, since every d is 0; the mean of n equal values v is v, since the
double-word quotient is then too close to v to round to another f64 (n < 2^45); Var is not 0 for a window that isn't constant, unless it underflows.

## Proof
Numbers of theorems are those of Joldes, Muller and Popescu 2017. Relative errors in u^2: double-word sum 3, product 7, quotient 15, quotient by an f64 3
(3.1, 5.1, 7.1, 6.2). "Units" below are u^2; products of errors are covered by the factor 1.01. n < 2^40.

**The product.** Its bound of 7 can be seen directly (P = xh yh, 1 <= |xh|, |yh| < 2, |xl|, |yl| <= u). The two small products err by at most 1 unit each and
xl yl, left out, is 1 more. If P < 2, |xh| + |yh| < 3, so their sum errs by at most 2 and adding it to the error of P (at most u) by 2: 7 in all. If P >= 2 the last two are 2 and 4, 9 in all,
of a product of at least 2. The last step is exact.

**The sums.** d_i = x_i - x_c is exact (2Sum); powers cost 7 units a product. A sum is a pair (s, r): adding (h, l), |l| <= u|h|, does s + h = s' + e exactly and r' = r + (e + l).
Every 8 steps 2Sum normalizes (s, r) exactly. With T the sum of the absolute values: after normalizing |r| <= uT; 8 steps add at most 8uT + uT; so
|r| <= 10uT, and a step's two roundings err by at most 2 + 10 = 12 units of T. Joining front and back: (r1 + r2) + e errs by at most 10 + 11 units, then 2Sum is
exact. Together 12n + 21 units of T. This is the Sum before the question in "Cancelling"; the Mean adds 3. (With extended exponents each step is a double-word sum, 3 units.)

**The centre.** Let D_k = sum |d|^k, R = max |d|, M = S_2, N = nM = n D_2 - (sum d)^2. x_c is a value of the window, so (x_c - m)^2 <= M(n-1)/n
(from the sum of the other deviations being its negative, and Cauchy-Schwarz), hence D_2 = M + n(x_c - m)^2 <= nM = N. Also R^2 <= 2M, since the
two ends of the range contribute at least R^2/2; and D_1^2 <= n D_2, D_1 <= nR.

**Var.** N is computed as n*b - a*a. Errors in units of n D_2 <= nN: b 12n+28, times n 12n+35; a*a 24n+49; difference +3 each: 36n+90. So N has relative error
36n^2+90n units. Divisor and quotient at most 29, then one rounding. Std, Sem: half of that and the root's 6.

**Cov, Corr.** The same with D_1x D_1y <= n sqrt(D_2x D_2y) and D_2x D_2y <= N_x N_y. Corr adds the relative errors of the two roots and 42.

**Skew.** N3 = n^2 S_3 = n^2 c - a(3N + a^2), g1 = N3/N^1.5. In units of n^2 R D_2 the terms give 12n+49 and 168n+436, the difference 12: 180n+497. And
n^2 R D_2 <= n^2 sqrt(2N/n) N = sqrt(2) n^1.5 N^1.5. With |g1| <= sqrt(n) times 1.5(36n^2+90n) + 56 for the other operations this is below the table's C.

**Kurt.** N4 = n^3 S_4 = n^3 d - a(4n^2 c - a(6N + 3a^2)), n S_4/S_2^2 = N4/N^2. In units of n^3 R^2 D_2 <= 2n^2 N^2: 540n+1526. With n S_4/S_2^2 <= n times 2(36n^2+90n) + 25,
and 68n for the unbiased form, this is below the table's C.

**Square root.** r = sqrt(h) rounded; h - r^2 is exact in two steps up to a rounding, at most (2u + u^2)h; with l, |l| <= uh, the numerator is at most
3.01uh and errs by 5.02 units of h. Halved, 2.51; the division 1.51; the next Taylor term 1.13: below 6 units.

**Weights.** The centre is the finite value of the largest weight w_c, so sum w d^2 <= sum w (x-m)^2 (1 + W/w_c) <= (n+1) times it. The count is as for Var
with 3n for each sum: 12n^2+66n+84.

**Weights of both signs.** w and w x are added without error into an integer accumulator of 136 digits of 32 bits, from 2^-2148 up: a product's 106 bits enter in two parts, each adding
less than 2^32 to a digit, at most 2^29 times before the digits are carried (every 4096 rows), so an i64 digit can't overflow and the top (2^2204) is out of reach. After carrying, the sum is 0 only if every digit is, and its sign is
that of the last carry. Its five leading digits, at least 129 bits, are added as double words: 4 sums of 3 units and the cut, below 13. The mean's quotient: 13 + 13 + 15, below 42.

**Infinities.** Let v be a computed Sum or Cov before its last rounding and E a bound of its error. If |v| - E >= 2^1024 the infinity and its sign are certain; if |v| + E <= M, the largest f64, there
is none. (The test's own rounding is some 2^920, far less than the 2^970 between either number and the limit 2^1024 - 2^970.) Otherwise the window is computed exactly.
Which E: let E' be the table's bound for a window of all n rows that count (finite values, in a pair both) with sum |x| <= n max |x| and sqrt(Var x Var y) <= max|x| max|y| n/(n-ddof), n/(n-ddof) <= n, the maxima over the whole column.
- E' < 2^970 (Cov, and Sum below about 1.9e7 rows whatever the values). Only infinite values are asked about, Cov with E = 0: an exact value differs from a |v| >= 2^1024 by less than the 2^970 to the limit. A finite v needs no question: if the exact value
  reaches the limit, |v| > 2^1024 - 2^971 = M, so the result is M at least.
- E' >= 2^970. Every value is asked about. Cov then also keeps the sums of squares, and E is the table's bound with the window's own Var x and Var y, as computed (relative error below 2^-20 for n <= 2^40; the
  code's factor 1.02 for 1.01 covers it). So a huge row matters only to the windows that contain it. Sum keeps the column's maximum: E <= 13 n^2 u^2 M is below 3e-15 M for n = 2^27, so
  only sums that close to the limit are in doubt.
For Cov N = n sum xy - sum x sum y is an integer multiple of 2^-2148 below 2^2104, which fits the 136 digits; dividing by n(n-ddof) <= 2^56 with remainder gives the nearest f64, ties to
even. The digits are carried after at most 4096 rows, so any number of rows can come and go; a Sum of n <= 2^40 rows is below 2^1064 and has no other limit. On the fast path no result can overflow and
nothing is asked. Weighted sums with weights >= 0 do the same with the window's largest |w x| times n for the sum of abs w x (a product that underflows doesn't matter: with a largest term below 1 the sum is far from overflowing). In a call where the maxima of x and of the weights
give E' >= 2^970 every window is read once more to find that term, in doubt or not, unless a weight is negative. The other statistics
have relative bounds and ask nothing, so no other row can matter to them. Mean and weighted Mean with weights >= 0 are at most
max|x|, and their errors are too small to pass the largest f64. Skew, Kurt and Corr are quotients of numbers with their own exponents, finite unless a variance is 0; that is
decided exactly, since N has a relative error below 1.

**No overflow or underflow on the fast path.** If all nonzero |x| of the rows that count are in [2^-A, 2^A], every d is a multiple of q = 2^(-A-52) and every k-th power sum, product and exact error of
one is a multiple of q^k. A = 400 for second powers and A = 180 for up to four keep q^k, the errors of the quotients, and n^4 times the largest powers within the
range of f64 (sums and means: [2^-900, 2^980]; weighted: [2^-250, 2^250] with weights in [2^-100, 2^100]). Other columns take the same path with an integer exponent for each number, where a term 2^-160 smaller than
another is dropped and a low word below 2^-300 of the high one is cleared; both are far below one unit.

**Not proved**: the constants above were counted by hand, not by machine; `check/` compares them with exact values for every window tested.

## Where pandas 3.1.0 differs (`tools/differences.py`; exact values by rational arithmetic)
| input | pandas | exact, and here |
|---|---|---|
| sum, window 20, after 1e40 and 1e25 (10 rows later) have left | 1.8593896593503274 | 6.735078659256224 |
| mean, the same | 0.09296948296751636 | 0.3367539329628112 |
| var of 1e9 + 0.001 uniform, window 20 | 6.006687975083256e-08 | 6.034139124273296e-08 |
| var of 1e160 uniform | NaN | inf (beyond the largest f64) |
| sum, mean of -0.0 only | -0.0 | 0.0 |
| skew, kurt of values near 1e-160 or 1e160 | NaN | 0.0097.., -1.21.. |
| corr, y near 1, x near 1e160 | -0.0 | -0.2877892073379282 |
| mean of 0.1 and its successor | 0.10000000000000002 | 0.1 |
| var with gaussian weights (4, 1.5) of 1 2 4 8 16 32 | 7.908, 34.86, 179.0 | 7.908, 31.63, 126.5: x doubles, so the ratio must be 4 |
| var with 4 boxcar weights, min_periods 1, row 2 of 1 2 4 | 0.333 | 0.5, as without weights |
| sem of a window with an infinity, always; for example 1 inf 3 (with a NaN in its place both give 1.0) | 0.816: std of 2 values over sqrt(3) | 1.0 |
| std, var, sem with ddof 0 of a window that has shrunk to one value: 7 7 7 0.1 0.3, window of 7 looking forward, min_periods 1, last row | 1.7590905992720866e-07, 3.0943997364474285e-14, 1.7590905992720866e-07 | 0 |

pandas' weighted var depends on the number of rows before the window: for the window 1 2 4 8 with the gaussian weights it gives 7.9077 when
nothing comes before and 9.8073 after three other rows, whatever they hold. (pandas has no weighted skew or kurt; neither has this pack.)

## Left out
Rolling apply, rank, median, extremes (tt.roll-order), exponential weights (tt.ewm), several statistics in one pass, multithreading,
window functions (the caller passes the weights), R's type 3 skewness.
