# tt.fill: filling gaps in ordered data
Fills missing entries of a column from known ones: copy the previous, next or nearest known row, or interpolate linearly.
Serves pandas `ffill`, `bfill`, `groupby.ffill/bfill`, `interpolate(method = linear, time, index, values, slinear, nearest, zero)`; zoo `na.locf`, `na.approx`;
MATLAB `fillmissing(previous, next, nearest, linear)` with `EndValues`, `SamplePoints`, `MaxGap`.

**Refused by name** (`pandas_method`, `matlab_method` return `FillError::OtherPack(name)` for the names their own system has, `UnknownMethod` for others): every smooth method (spline, pchip, akima, makima, polynomial, quadratic, cubic, cubicspline,
barycentric, krogh, piecewise_polynomial, from_derivatives). They are not in this crate. MATLAB's constant, movmean, movmedian, mean, median, mode and knn are not gap interpolation
and are refused the same way. Nothing falls back to linear.

## 1. Functions
- `fill_source(missing, index, groups, copy, rules, cancel)`: for every row the row its value comes from (itself if known), or -1. Only a mask is read, so text, categorical, Boolean, integer and
  timestamp columns share it; the caller gathers.
- `fill_linear(values, missing, index, groups, rules, cancel)`: values `&[f64]` or `&[i64]`, result f64 with a state per row (`Known`, `Filled`, `Missing`; MATLAB's `TF` is `Filled`).
- `fill_linear_int(values, missing, index, groups, rules, round, cancel)`: i64 in and out (timestamps), rounding down, toward zero (pandas on datetime64) or to nearest, ties to even.
Missing: the mask if given, else NaN. With a mask, an unmasked NaN is a known value (pandas `Float64` keeps NaN and NA apart).

## 2. Definitions
**Group.** Rows with the same code, in row order; they need not be adjacent. Code -1 (any negative) is no group: those rows get -1, NaN or `Missing`, even known ones, as in pandas groupby. No groups given: one group.
**Index** x: `Position` (0, 1, 2, ... inside the group), `Int` or `Float`. It need not be sorted. -0 equals 0.
**Gap.** A maximal run of consecutive missing rows of the group, by row order: *inside* if it has a known row on both sides, *leading* or *trailing* if on one; a group with no known row is left alone.

Filling answers two separate questions.

**(A) Which rows may be filled** depends on row order alone. For row r of a gap of m rows (r = 1..m), all of these must hold:
1. `max_gap`: `Rows(k)`: m <= k. `Span(d)`: the size of the gap <= d; the size is the distance between the indexes of the known rows around it; for a leading or trailing gap it is 0 if m = 1, else the distance
   from the known row to the far end of the group. A longer gap is left entirely alone.
2. `area`: `Inside` keeps only inside gaps, `Outside` only the others.
3. `direction` and `limit` (l; none = infinite): Forward: the gap has a known row before it and r <= l. Backward: a known row after it and m + 1 - r <= l. Both: either of the two.

**(B) What the value is** depends on the known rows of the group and x alone. Let K be the known rows ordered by x, equal x in row order.
1. If some known row has the same x: `duplicates` = First or Last of them. (`Refuse`: an error as soon as two known rows of a group share x. `RefuseIfMissing`: the same, but only in a group with a missing row, even one that would not be filled.)
2. Else if there are known x' < x and x'' > x: *lower* is the last row of the largest x' and *upper* the first row of the smallest x''.
   Previous: lower. Next: upper. Nearest: the smaller of the exact distances, on equality `tie` = Lower or Upper; an infinite distance is longer than any finite one, also one above the largest double. Linear: the exact y = (y0 (x1 - x) + y1 (x - x0)) / (x1 - x0), rounded once.
3. Else x is beyond the known rows, and `below` (x smaller) or `above` decides: `Leave`; `Hold`: copy the end one (lower or upper as in 2); `Extrapolate` (linear only): the line through the two extreme distinct
   known x (last row of the smaller, first row of the larger), rounded once; with one distinct known x, or an infinite index or value involved, left missing.

For an index in ascending order without repeats, lower and upper are the known rows around the gap, and below and above are the leading and trailing gap. For an unsorted index they are not, and pandas does exactly this split.

**Known rows are never changed** (i64 values returned as f64 are rounded to the nearest double). Filled rows never serve as known ones.

**Infinite values.** Interpolation strictly between works in the extended reals: one infinite neighbour gives that infinity, two equal ones the same, two opposite ones have no value and the row stays missing. A known NaN neighbour also leaves it missing, and so does a known NaN that would be copied (`fill_source` still gives its row number).
**Infinite index.** The limit of the formula: with x1 = +inf (x0 finite) y0, with x0 = -inf (x1 finite) y1, with both no value (for Nearest: a tie). This is decided before the values are looked at: the finite end's value is taken even if the other one is NaN. A NaN index is an error, also in a row of no group.
**Zero results.** y0 if both neighbours have the same bits; else an exact zero is +0. A nonzero result that rounds to zero keeps its sign.

## 3. Mapping
`method` in pandas is the source of B, everything else of A. "Leave/Hold" is `below`/`above`.
| call | here |
|---|---|
| `ffill(limit, limit_area)`, `groupby.ffill` | Previous, Position, Leave/Hold, Forward. `Rules::ffill()` |
| `bfill`, `groupby.bfill` | Next, Position, Hold/Leave, Backward. `Rules::bfill()` |
| `interpolate("linear")` | Linear, Position, Hold/Hold, Forward by default. `Rules::interpolate()` |
| `"index"`, `"values"`, `"time"` | the same with the index, Last |
| `"slinear"` | Linear, index, Leave/Leave, RefuseIfMissing |
| `"nearest"` | Nearest(Lower), index, Leave/Leave, First |
| `"zero"` | Previous, index, Leave/Leave, RefuseIfMissing |
| zoo `na.approx(x, maxgap, rule)` | Linear, index, Both, `Rows(maxgap)`, rule 1 Leave/Leave, rule 2 Hold/Hold |
| zoo `na.locf(maxgap, fromLast)` | Previous or Next as ffill, bfill, with `Rows(maxgap)` |
| MATLAB `previous`, `next`, `nearest`, `linear` | Both, Refuse; Previous Leave/Hold, Next Hold/Leave, Nearest Hold/Hold, Linear Extrapolate/Extrapolate (`EndValues = "extrap"`) |
| `EndValues` none, nearest, previous, next | Leave/Leave, Hold/Hold, Leave/Hold, Hold/Leave |
| `MaxGap`, `SamplePoints` | `Span`, the index |

`pandas_method(name)` returns the row of this table; pad, ffill, bfill and backfill are accepted there although pandas 3 refuses them in `interpolate`.
For the front end: pandas refuses limit 0, except in groupby, where -1 means no limit, and 0 and every other negative limit fill nothing (here 0 fills nothing); it refuses `interpolate` on object, str, category and nullable boolean columns (a NumPy bool column, which cannot have gaps, comes back unchanged), and on datetime64 columns every method but linear; Int64 becomes Float64;
float32 is computed in f64 and converted (error at most 0.5 + 2^-29 ulp of float32, still between the neighbours). With one known point and something missing, pandas raises for slinear, and for nearest and zero fills nothing.
zoo's `na.approx` fills nothing when fewer than two values are known (`na.locf` does fill from one); na.rm = TRUE trims afterwards. MATLAB needs sorted unique sample points. A constant `EndValues` is the caller's: write it where the state is `Missing` at the ends.

## 4. Differences from the references, on purpose
1. pandas computes y0 + slope (x - x0) in doubles: 46% of 40,000 random interpolations were not correctly rounded, the worst off by 183,638 ulp (cancellation near zero). Here the result is the double nearest the exact value.
2. Neighbours -1.7e308 and 1.7e308: pandas and zoo give inf in the middle; the exact value is 0.
3. pandas converts int64 and datetime64 indexes to double: index 2^62, 2^62+1, 2^62+2 with values 0, ?, 10 gives 10; here 5. Int64 values above 2^53 likewise.
   **A datetime64[ns] column at present-day dates therefore differs from pandas in nearly every interpolated value**: pandas goes through double, whose spacing there is 256 ns. Between 2023 and 2027, 1,992,513 of 2,000,247 values differed from the exact floor, the largest difference seen being 256 ns. pandas even changes
   held end values (1700627100203617088 becomes 1700627100203617024). `fill_linear_int` is exact, so it does not reproduce pandas' digits; coarser units (us, ms, s) stay below 2^53 and are not affected this way.
4. Repeated index out of order: pandas' choice among equal x follows an unstable sort (48 of 603 filled rows took the last one); here always First or Last by row. In sorted order pandas takes the last (603 of 603).
5. Nearest compares exact distances; pandas decided 2,407 of 20,000 near-ties (x within 2 roundings of the middle) the other way. Example: known 0.5088922654582463 and 0.6187000112377987, x = 0.5637961383480226: the upper is nearer, pandas takes the lower.
6. zoo averages the values at a repeated x, and changes known rows by that. Not offered: average first. Infinities in zoo: (Inf, NA, 1) gives NaN; here inf, as pandas.
7. pandas silently accepts any `limit_area` in ffill; that is the front end's to decide.
8. slinear, a missing row at the x of a known row that stands beside an infinite value: x = 0, 1, 1, 2 with values 1, 1.5, ?, -inf gives NaN in pandas (its "index" gives 1.5); here 1.5, by B.1.

`tests/data/differences.py` prints the pandas numbers of 1 to 5 and 8.

## 5. Errors
`Length`, `IndexNaN(row)`, `GroupCode(row)` (code >= count), `DuplicateIndex(row)`, `NotSorted(row)` (`Span` needs a non-decreasing index in each group),
`MaxGap` (`Span` of the wrong type for the index, negative or NaN), `Extrapolate` (asked of a copying method), `FloatIndex` (`fill_linear_int` has no f64 index), `OtherPack(name)`, `UnknownMethod`, `Memory`, `Cancelled`.
Extrapolation of i64 beyond the i64 range leaves the row missing.

## 6. Cost
n rows, k known. Position: O(n) time and only the output, plus 8(n + groups) bytes with groups (16 groups for plain ffill and bfill, which have a one-pass path). Index sorted within each group: O(n), extrapolation included (its two pairs of known rows are found once per group), 8n bytes more. Unsorted: O(n log n), 16n bytes more. So `fill_source` with groups and an unsorted index needs at most 32n + 8 groups bytes, output included, where groups is `count`, used or not. One large unsorted group reaches that; many small ones need less, because the second sort buffer (8n) is only made for a group with more than 1,024 known rows: n/2 groups of 2 rows take 28n (tests/memory.rs measures `count` = 2, 2n and n/2).
All vectors are reserved in full with `try_reserve_exact` before use and never grow; running out gives `Memory`. `cancel` is asked at least once per 2^16 row steps, in sorting too (plain memory copies of up to 8n bytes in the last merge excepted); one row step is bounded (section 7: a few passes over 70 limbs).

## 7. Correct rounding: the argument
1. *Integers.* A finite double is m 2^e with |m| < 2^53. y0, y1 are written over a common 2^E, and so are the weights a = x1 - x and b = x - x0, exact integers after scaling (i64 differences fit u64). y = 2^E S / c with S = m0 a + m1 b, c = a + b.
   If the bit lengths of the largest m and the largest weight add up to at most 126 and c < 2^64, then |S| < 2^127 and i128 is exact; otherwise fixed arrays of 70 64-bit limbs are used: a value has at most 2,098 bits, a weight, being a difference of two, at most 2,099 (x1 - x0 for the largest double and its negative, in units of 2^-1074), S at most 4,198.
2. *Quotient.* |S| is scaled by 2^s so that its bit length is that of c plus 63; when that drops bits, a flag remembers whether one was set. Then q = floor(|S| 2^s / c) lies in [2^62, 2^64).
   In the long case one quotient digit is estimated from the top limbs and corrected until 0 <= remainder < c, a loop whose exit is the definition of floor, so the estimate needs no proof for correctness (it is never too small: divisor's top limb is rounded down).
3. *Rounding.* If anything was dropped or a remainder is left, the exact v is strictly between q and q + 1, and the last bit of q is set. Doubles and their midpoints near v, in units of q, are multiples of at least 2^9, because q >= 2^62 and a double has 53 bits
   (fewer when subnormal). So v and the changed q lie strictly on the same side of each, and one rounding of the integer gives the double nearest v, ties to even, subnormals and overflow included. (Rounding to odd: Boldo and Melquiond, section III, theorem 3.)
4. *Shortcut.* For a = b with |y0|, |y1| in [2^-900, 2^1022] or zero: (y0 + y1) is one rounded operation, and halving is exact unless the sum is below 2^-1021; a nonzero sum of such numbers is at least 2^-952.

Consequences, all because rounding is monotone and fixes doubles: a value interpolated between lower and upper lies between their two values; it equals y when y0 = y1; it cannot overflow. On an index in ascending order without repeats, lower and upper are the known rows around the gap, the values along a gap are monotone, and monotone data stay monotone.
With repeated x that is false, although the values are right by section 2: `Rules::interpolate()` on x = 1, 2, 2, 2 and y = 0, ?, 5, 9 gives 0, 9, 5, 9 (B.1 takes the last known row at x = 2), as pandas does for "index" and "time"; with First, x = 1, 1, 1, 2 and y = 0, 5, ?, 9 gives 0, 5, 0, 9.
`fill_linear_int` uses y0 + floor((y1 - y0) b / c) with |y1 - y0|, b < 2^64, exact in u128.

Not proved: agreement with pandas and zoo, which is only measured (RESULTS.md). MATLAB was not run: its column comes from the documentation. Its page gives a single missing value at an end the size 0, and a longer run there a size 1 less than the same run inside
at unit spacing; "distance from the known row to the far end" is our reading of that. How MATLAB breaks a tie in nearest is not documented there, hence `tie`.
