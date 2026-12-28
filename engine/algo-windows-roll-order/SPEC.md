# tt.roll-order: rolling minimum, maximum, median, quantile and rank

`rolling_min, rolling_max, rolling_median, rolling_quantile, rolling_rank` take a series x of n doubles, `Windows`,
`Options` and a cancel callback, and return one double per window. Standard library only.

## Windows
Result r covers the rows `start[r] <= j < end[r]`, cut to 0..n; `start >= end` is empty. Starts and ends never
decrease. Everything below reduces to that.
- `fixed(n, w, center, closed, step)`: result r belongs to row i = r*step, r < ceil(n/step). Let
  `last = i`, or `i + floor((w-1)/2)` if centred. The interval runs from row `last - w` to row `last`; `closed` says
  which of these two end rows belong to it: Right (last only: w rows), Left (first only), Both (w + 1 rows), Neither
  (w - 1 rows). A row that is both ends needs both. **w = 0**: `last = i - 1`, so only Both has a row, the one before i:
  pandas' behaviour, kept as is.
- `expanding(n)`: rows 0..=i. `around(n, before, after)`: rows i-before ..= i+after.
- `time(t, width, center, closed)`: t non-decreasing integers in any one unit, width > 0. Not centred: from t_i - width
  to t_i; when the right end is closed only rows up to i count, so later rows with the same time are left out, as in
  pandas. Centred: from t_i - width/2 to t_i + width/2, all ties included; compared as 2(t_j - t_i) against width in
  128 bits, so odd widths and all of i64 are exact.
- `listed(n, start, end)`: the caller's bounds, checked: equal lengths, at most n, both non-decreasing.

## Observations
NaN is missing; with `infinite_is_missing` so are +-inf. m = number of observations in the window. The result is NaN
if `m < max(min_periods, 1)`, or, with `Missing::Propagate`, if the window has any missing row. `min_periods` above the
window size is allowed and gives NaN everywhere (pandas raises: the adapter's job).
**Signed zeros**: -0 and +0 are equal for ranks; where a value is picked, -0 sorts before +0. So min of {-0, +0} is -0
and max is +0, whatever their order. All other results are bit-exact copies of an observation or defined below.

## Quantiles
Sorted observations v[0..m), `h = q*(m-1)` **rounded to double**, i = floor(h), f = h - i (exact).
f = 0 gives v[i] under every rule. Otherwise, with a = v[i], b = v[i+1]:
- Lower a; Higher b; Nearest: a if f < 1/2, b if f > 1/2, and at f = 1/2 the one whose position is **even**.
- Midpoint (a+b)/2 and Linear a + (b-a)f: the **double nearest to the exact real value, ties to even**.
- a = b gives that value (+0 for {-0,+0}). An exact zero from a < 0 < b is +0; a tiny value keeps its sign.
- Infinities in Linear and Midpoint (0 < f < 1): a = -inf, b finite: -inf. a finite, b = +inf: +inf. Both the same: that one.
  -inf and +inf: NaN, the one case with observations but no value (Lower, Higher and Nearest return one of the two there).
The rounding of h is deliberate: q = 0.3 with m = 6 means position 1.5, not 1.49999999999999994, and it is what pandas'
output shows. The median is the middle observation or the midpoint of the middle two; it equals Linear and Midpoint
at q = 1/2. q outside [0, 1] or NaN is an error here (pandas 3.1.0 accepts q = NaN: a window with exactly one
observation, if min_periods allows it, returns that observation, every other window NaN, under all five rules. So
rolling(1).quantile(nan) of 1, 2, 3 is 1, 2, 3. An adapter that wants this must do it itself).
Consequences, tested: no overflow, results in [a, b], Linear is non-decreasing in q (except between -inf and +inf, where it is NaN
between the two ends), and median(-x) = -median(x) as numbers: the sign of a zero may differ, as {-1, 1} has median +0 and so has its negative.

## Ranks
The ranked value t is that of the window's last row (`RankOf::Last`, pandas, also for centred windows) or of the row the
result belongs to (`RankOf::Row`; for `listed` that is row r). Missing if t is missing or its row not in the window.
With c observations before t (smaller; larger if descending) and e equal to t (itself included): Min c+1, Max c+e,
Average c+(e+1)/2. pct divides by m, one rounding.

## From the callers' arguments
| call | here |
|---|---|
| pandas `rolling(w, min_periods, center, closed, step)` | `fixed`; min_periods None = w, closed None = Right; `infinite_is_missing: true` |
| `rolling("5s", ...)` | `time`, min_periods None = 1; for a decreasing index negate the times (one series compared, two values of closed) |
| `rolling(BaseIndexer)` | `listed`; min_periods None = the indexer's `window_size` (0 if it sets none), so `FixedForwardWindowIndexer(window_size=2)` gives max 2, 3, NaN for 1, 2, 3, while min_periods 1 would give 3 at the end; bounds that go back are refused here |
| `expanding(min_periods)` | `expanding` |
| `.quantile(q, interpolation)`, `.rank(method, ascending, pct)` | same names; DataFrame and groupby: one call per column and group |
| MATLAB `movmin/movmax/movmedian(x, k)` | `fixed(n, k, center = true, Right, 1)`: also for even k, the current and previous elements in the middle |
| `(x, [kb kf])` | `around(n, kb, kf)` |
| "omitnan" / "includenan" | `Missing::Omit` / `Propagate` (movmedian's default is includenan) |
| "Endpoints" "shrink" | as it is, min_periods 1 |
| "fill", movmin / movmax | rows outside count as Inf / -Inf, so the result is that of "shrink"; only with "omitnan" a cut window without observations gives Inf / -Inf instead of NaN: the caller's job |
| "fill", movmedian | rows outside count as NaN: with "includenan" a cut window gives NaN (min_periods = k, or kb+kf+1); with "omitnan" the same as "shrink" |
| "discard" / a number | the caller drops the results of cut windows / pads x with the number first |
| R `runmed(x, k)` | centred `fixed`, interior rows only; `endrule` and the `na.action` choices are not provided |
MATLAB rows rest on its documentation, not on a run. pandas' `count`, `method="table"` and zero-division on step = 0 are not covered.

## Errors
`Cancelled, Memory, TooLong` (n > 2^32 - 2), `Length, ZeroStep, Width, TimesDecrease, BoundsDecrease, BoundOutside, Quantile`.
The callback is asked at the start, and then fewer than 2^14 steps pass between two questions, plus at most one sort of at
most 2^16 rows. A step handles one row, result or entry in any pass (entering, leaving, popping from the wedge, moving it
when it grows, filling, merging, ties), with its O(log W) tree update if it has one. A single call to the allocator is
not interrupted. The questions are counted in tests/random.rs, and tools/mutants.py removes them loop by loop.

## Method and cost
Extremes: the monotonic wedge of Lemire: every row enters and leaves once, O(n + results).
Others: rows are cut into chunks. When a window [s, e) passes the end of the current chunk, a new one covers
[s, s + 2L), L = max(e-s, 32); its rows are sorted once (runs of 2^16 merged pairwise). The window is then a set of places
in the sorted chunk: a bitmap with a Fenwick tree on its words' popcounts. Insert, delete, "k-th smallest" and "how
many below" take O(log L). Suomela's median filter also sorts blocks of window size; the bitmap replaces his linked
lists because windows here vary in size, and arbitrary quantiles and ranks are needed.

**Theorem.** All chunks together sort at most 4n + 64 rows, for any monotone windows. *Proof.* Let chunk j start for the
window [s_j, e_j). For j >= 1, e_j > s_{j-1} + 2L_{j-1} >= e_{j-1} + L_{j-1}, as e_{j-1} <= s_{j-1} + L_{j-1}. Then
e_j - s_j <= e_j - s_{j-1} <= (e_j - e_{j-1}) + L_{j-1} < 2(e_j - e_{j-1}), and 32 <= L_{j-1} < e_j - e_{j-1}, so
L_j < 2(e_j - e_{j-1}). With L_0 <= 32 + e_0 the sum of the 2L_j is at most 64 + 2e_0 + 4(n - e_0) <= 4n + 64. ∎
Within a chunk each row is inserted and deleted at most once. With W the largest window, the total is
O((n + results) log max(W, 32)) in the worst case: no randomness, no dependence on the data. (std's `sort_unstable`
documents O(n log n) worst case.)
Memory: 8 bytes per result, 16 per row for `time`, and beside these at most 96 max(W, 32) bytes: so up to 3072 bytes however
small the windows are, and 96 per row of the largest window from 32 rows on. (A chunk has at most 2 max(W, 32) rows of
4 + 16 + 16 + 8 bytes and 3/16 for the bitmap and tree; the wedge, at most 48 W or 1024 bytes, also while it grows.)

## Interpolation: why it rounds correctly
Midpoint: if a+b is finite, it is rounded once and halving is exact, unless the half is subnormal; then |a+b| < 2^-1021
was exact and halving rounds once. If a+b overflows, both are at least 2^970, so a/2 + b/2 has exact halves and one rounding.
Linear, `quick`: used when a, b are 0 or in 2^+-600 and f >= 2^-100, so nothing under- or overflows. TwoSum and TwoProduct give
b-a = d+d1, d f = p+p1, a+p = s+s1 exactly, and the value is s + (s1 + p1 + d1 f). If d1 = 0 and s1+p1 is exact, one
rounding remains. Otherwise the bracket is computed with error below 5u²S, S = |s|+|p|, u = 2^-53
(u²|p| from d1 f, 2u²|p| and u²(|s|+2|p|) from the sums, to first order), plus 2u²S for adding +-eps: 7u²S < eps = 2^-102 S.
If s + (t-eps) and s + (t+eps) round to the same double, so does the value, as rounding is monotone (Ziv's test).
Else `exact`: a + b f - a f is an integer multiple of 2^-2148 below 2^1026; it is summed in 51 words and rounded once.

## Differences from pandas 3.1.0 and 3.1.2 (each seen in the output of both; tools/pandas_errors.py, tests/reference.rs)
1. Stale ranks. When rows leave a window and none enters, pandas repeats the previous rank (over the new count for pct).
   1, 3, 2 with rolling(3, center=True, min_periods=1).rank(): the last window is {3, 2}, where 2 has rank 1; pandas says 2.
   With min_periods = 0 it also gives the kept rank (0 at first, NaN after a missing row) to windows without rows, start = end,
   and for pct that rank over 0: inf, or NaN while the kept rank is 0 or NaN. Here those are NaN. Windows with rows but no
   observation are NaN in pandas too, and so is everything if every window is without rows (listed start = end, `rolling(0)`).
2. Overflow: the median and the midpoint 0.5-quantile of {1.7e308, 1.7e308} are 1.7e308, pandas inf; the linear 0.5-quantile of {-1.7e308, 1.7e308} is 0, pandas inf.
3. Linear interpolation is correctly rounded; pandas is not, and under cancellation its error in ulps has
   no bound: 1536 and 8192 ulp were seen, and for {-0.2550690257394217, 0.7652070772182652}, q = 0.25, it gives 0 where the exact
   value is 2^-55 (tools/pandas_errors.py).
4. Zeros: for {0, -0} in this order pandas' max is -0, for {-0, 0} its min is 0; the 0.5-quantile of {-0, -0} is -0, pandas 0.
5. Infinities are values unless `infinite_is_missing`; pandas always drops them, so the max of {1, inf} is 1 there.

## Proved, tested, left out
Proved above: the cost bound, correct rounding, no overflow. Tested, not proved: that the code does what is written here
(tests/, and check/, which decides from the definitions with exact integers). The memory bound is derived; tests measure the
chunk's buffers, with and without merging, but not the wedge.
Left out: bounds that move back, weights, `count`, several quantiles in one pass, integer input above 2^53, runmed's end rules.
