# tb.groupby: group numbers, and aggregates, transforms and running functions per group

A Rust crate (`sagebrush-groupby`, std only, no dependency, `forbid(unsafe_code)`).

**Who calls it.** `lib/_packs/frames_groupby.py`, through the kernels of `engine/algos-frames/src/groupby.rs`: MATLAB's
`findgroups`, `splitapply` and `accumarray`. `lib/_rill/dplyr/groups.py` groups data frames for the dplyr verbs in Python, and
the optional pandas has a grouping of its own; neither asks this crate yet.

## 1. Conventions

- Rows are 0..n-1, n <= 2^31 - 2 (`MAX_ROWS`). Groups are 0..G-1. All indices are zero based.
- A **cell** of a column is *missing* when its validity flag is `false`. In a **value** column a NaN is missing as
  well. In a **key** column a NaN is an ordinary value (equal to every NaN whatever its bits, sorted after
  +infinity), unless `nan_is_null` is set; then it is a null.
- -0.0 and 0.0 are the same key and compare equal as values.
- An output is a `Column`: `data` (i64, f64 or bool) and `valid`. For an f64 column `valid[i]` is false exactly when
  `data[i]` is NaN, so an undefined result (infinity - infinity, a correlation with a constant) is missing too.
  Missing i64 cells hold 0, missing bool cells hold false.
- A bool value column counts as 0/1 in arithmetic; min, max, first, last, nth and mode return bool for it.

## 2. Group numbers: `group(n, keys, options, cancel)`

One or more key columns, each of n cells: `I64`, `F64`, `Bool`, `Code { codes, levels }` (a factor: codes below
`levels`, ordered by code) or `Text { codes, levels }` (coded text: ordered by the bytes of the level's text; two
codes with equal text are the same key).

Two rows are in the same group when all their keys are equal, a null being equal to a null only.
- `nulls: Own`: nulls are a key value. `nulls: Drop`: a row with a null in any key gets g = -1 and takes part in
  nothing below.
- `order: First`: groups are numbered in the order of their first row. `order: Sorted`: lexicographically by the
  keys, first key most significant, nulls last in each key.
- `rep(g)` is the first row of group g.

`group_product` numbers the cartesian product of the levels, last key fastest. The levels of a key are its distinct
values on the rows that aren't dropped (null included, last, with `Own`), and for a `Code` key every code below
`levels`, used or not. They are in sorted order, or with `First` in order of first appearance (null too, at the
place where it first appears) followed by the unused codes in ascending order. A combination without a row has
`rep = NO_ROW` and size 0. The number of combinations is computed in checked u128 arithmetic and compared with
`max_groups` (itself cut to `MAX_ROWS`) before the levels and the table of groups are allocated; `TooManyGroups`
otherwise, also when one key alone has more levels than that.
`Grouping::from_ids` takes numbers made elsewhere (-1..G-1, checked). It allocates 4 G bytes for the G it is given,
with rows or without. The functions below take more per group: usually some tens of bytes, the moments and
correlation some hundreds, `shift`, `diff` and `pct_change` 4 |k| + 1 for |k| <= 8. So a G near 2^31 costs many GB.

**Method.** One key column at a time: the cell becomes a 64-bit code (order preserving), codes become dense numbers
in order of first appearance, and the pair (number so far, number in this column) is the code for the next round. A
code range of at most 2n + 1024 uses a direct table; otherwise a hash table with chaining, keys compared in full, so
a collision can cost time but never merges two groups. For `Sorted` the levels of each
key are sorted, and after each key the groups so far, by (position so far, position of this key's level). Hash: h(x) = ((a x + b) mod 2^128) >> (128 - l), l <= 32.

**Cost.** Thorup, Theorem 3.5: for a, b uniform in [2^128] this h is strongly universal on 64-bit keys, so with a table at least as large as the
number of keys the expected chain is O(1) and k columns cost expected O(k n) for *every* input. a and b come from the
standard library's `RandomState`; the theorem assumes they are uniform, which isn't proved of that source. Where
that source can be predicted (we didn't examine it on any platform, wasm32-unknown-unknown included), somebody who chooses the
keys could make the chains long and the time quadratic. The result never depends on a and b. `Sorted` adds O(k G log G). The L levels of a `Text` key are sorted
whether rows use them or not: O(L log L) comparisons of texts. Memory O(n + G + L); the product keeps the numbers of
all k keys: O(k n + the levels + the number of combinations).

`ragged(g)`: offsets o_0 = 0 <= ... <= o_G and a permutation of the rows with g_i >= 0 such that group g is
perm[o_g .. o_{g+1}], ascending. O(n + G), a counting sort.

## 3. Aggregates: `aggregate(grouping, values, agg, options, cancel)`

x_1..x_c are the valid cells of the group in row order, m the number of its rows.

| aggregate | value | when c = 0 |
|---|---|---|
| `Size` | m | 0 |
| `Count` | c | 0 |
| `Sum` | sum x | 0 |
| `Prod` | product x | 1 |
| `Mean` | sum x / c | missing |
| `Var{ddof}`, `Sd{ddof}` | S/(c - ddof), its root; S = sum (x - mean)^2; missing if c <= ddof | missing |
| `Min`, `Max` | on ties (-0.0, 0.0) the first in row order | missing |
| `IdxMin`, `IdxMax` | row number of the first cell attaining it | missing |
| `First`, `Last` | x_1, x_c | missing |
| `Nth(k)` | x_{k+1}; for k < 0 x_{c+k+1}; missing outside | missing |
| `NthRow(k)` | the same over all m rows; a missing cell gives missing. Ignores the options | missing |
| `Any`, `All` | some / every x is not 0 | false, true |
| `Median` | middle order statistic, or the mean of the two middle ones | missing |
| `Quantile(p)` | type 7: h = fl((c-1)p), j = floor h, x_(j) + (h - j)(x_(j+1) - x_(j)), zero-based order statistics | missing |
| `Nunique` | number of distinct x | 0 |
| `Mode` | most frequent x, the smallest among ties | missing |
| `Skew` | G1 = sqrt(c(c-1))/(c-2) (sum(x - mean)^3/c) / (S/c)^(3/2); missing if c < 3 or x is constant | missing |

- `quantiles(ps)` returns one column per p from one sort; `mode` returns the mode and its count (0 where missing).
- `covariance(x, y, ddof)` and `correlation(x, y)` use the rows where both cells are valid. Correlation is missing
  with fewer than 2 pairs or if either side is constant, and is clipped to [-1, 1].
- Options, for all of these except `Size`, `Count` and `NthRow`: `propagate`: a group with a missing cell gets a missing result
  (for the pair functions: a row with either cell missing); `min_count`: a group with c < min_count gets a missing
  result.
- Median, quantile and mode return a zero as +0.0, also where a negative value underflows to zero: the median of
  {-2^-1074, 0} is +0.0. `Min`, `Max`, `First`, `Last`, `Nth` and `NthRow` give the cell as it is, with its sign.
- A sum that is zero is +0.0, also of cells that are all -0.0, and so is the mean of such a sum; a negative mean that underflows
  is -0.0. A zero product is negative when an odd number of its cells have a minus sign, -0.0 included. The running sum and
  product follow the same rules. The sign of a zero in the other computed results isn't specified.
- Integer (and bool) columns: `Sum` and `Prod` are exact or give `Overflow { group }`, the smallest such group.
  Sums use i128: |sum| <= 2^31 2^63. A product that contains 0 is 0, whatever the partial products were.
- Infinite cells: `Sum`, `Mean` and `Prod` as in exact arithmetic with limits (inf - inf and 0 inf are missing); `Var`, `Sd`,
  `Skew`, covariance and correlation are missing. A quantile between -inf and +inf is missing.

## 4. Transforms (one value per row; missing on dropped rows)

- `broadcast(column)`: a column of G cells sent to the rows; `transform` = aggregate + broadcast.
- `zscore(ddof)`: (x - mean)/sd over the valid cells; missing where sd is 0 or missing. Takes the options.
- `cumulative`: `Sum`, `Prod`, `Min`, `Max` over the valid cells of the group up to and including the row. A missing cell stays
  missing and the run goes on. `Min` and `Max` keep the first of equal cells (-0.0, 0.0). Integers exact or `Overflow`, here also when a later cell would bring the value back.
- `cumcount`: the number of earlier rows of the group (missing cells count as rows).
- `shift(k)`: the value k rows earlier in the group (k < 0: later), missing outside. `diff(k)`: x - shift(k), exact or
  `Overflow` for integers. `pct_change(k)`: (x - y)/y, y = shift(k), as f64; y = 0 gives +-inf or missing (0/0),
  and -0.0 counts as 0.0. Infinite cells as in f64 arithmetic: missing if y is infinite, +-inf if only x is. k = 0 is allowed.
- `rank(method, descending)`: among the valid cells of the group; ties get the mean (`Average`, f64), smallest (`Min`), largest
  (`Max`) of the positions, the number of the distinct value (`Dense`), or consecutive numbers in row order (`Ordinal`, also when
  descending). From 1.

## 5. Accuracy (f64, u = 2^-53)

**Proved in the sources.** Float sums are Neumaier's algorithm IV in row order. His (IV,12), for c u <= 1/3 and no
overflow: |computed - s| <= u |s| + u^2 (3/4 c^2 + c) sum |x_i|. A running sum satisfies it at each row with c the
number of cells so far.

**Proved here.**
- *Overflow.* When a partial sum overflows although all cells are finite, that group is summed again with every cell
  multiplied by 2^-64. c 2^-64 max|x| < 2^(1024-33), so nothing overflows; the last step multiplies by 2^64. So the sum
  is infinite only if the computed sum itself is out of range. Cells below 2^-958 can lose bits there: at most 2^-1011 each after scaling back, while
  the group holds a partial sum of 2^1023 or more, so this is below u^2 sum |x_i|.
- *Integer mean, integer median.* Correctly rounded: the i128 sum N is shifted to at least 2^126, divided by c < 2^31 with a sticky
  bit, and rounded once. The float median of two is correctly rounded: a + b is rounded once and halving is exact unless
  the result is subnormal, and then a + b was exact; if a + b overflows, a/2 + b/2 has exact halves.
- *Deviations.* For integers m is an integer and x_i - m, at most 2^64 in size, is exactly a sum d + e of two doubles. For floats
  TwoSum gives (x_i 2^-k) - m = d + e exactly, with 2^k as under *Scaling*; x_i 2^-k itself is rounded only where it is subnormal,
  by at most 2^-1075, and then the largest cell is scaled to 1 or more. The formula S = sum (x-m)^2 - (sum (x-m))^2/c holds for every m, not only the mean (Chan, Golub and LeVeque (1.7)), so
  an inexact m gives no error in exact arithmetic. A constant group gives exactly 0.

**Measured, not proved** (RESULTS.md): the error of variance, sd, covariance, skewness, product and quantile. S is
accumulated from the pairs d + e with compensated products, which is meant to remove the N u term
and the condition number of the published bound (Table 2.1, line 5: N u + N^3 kappa^2 u^3); no bound is claimed.
Skewness, covariance, correlation and z-scores have a small absolute error against their scale, not a small relative one, when they are
near 0. So have quantiles where the interpolation between a negative and a positive cell nearly cancels: small against the cells, but the
result can be wrong by many units in its last place.

**Scaling.** Moments are computed on x 2^-k with 2^k near max |x| of the group, so squares and cubes neither overflow nor
vanish: sd of {1e200, 3e200} is finite, its variance is infinite.

## 6. Order, threads, cost

Every result is a function of the input only: cells are combined in row order in one thread and the hash seeds don't reach it.
A `Grouping` is immutable and `Sync`, so callers may do several columns at once. Holistic aggregates (Gray et al., section 5: no
constant-size summary) keep all cells of the group. All aggregates and running functions are O(n + G), except
`quantiles`, `mode` and `rank`, O(n log n), and `Nunique`, expected O(n) as in section 2. A single median or quantile selects
instead of sorting: at most 40 partition rounds over a group, and a sort of what is left if those didn't do, so O(n log n) at worst.

## 7. Errors

`KeyCount` (no key column), `Length { expected, got }`, `TooManyRows`, `BadCode { key, row }` (valid cells only: the code under a null isn't looked at), `BadId { row }`, `BadProbability`
(p outside [0,1] or NaN), `TooManyGroups { limit }`, `Overflow { group }` (a group whose result is missing through `propagate` or `min_count`
doesn't count), `OutOfMemory` (allocations that grow with the input are
fallible), `Cancelled`. `cancel()` is asked at least once per 2^16 rows, groups, levels or cells of every
loop. Exceptions: copying or filling an array in one piece, a piece of up to 2^16 cells sorted by the standard library, and
the work for one cell, which may be the comparison of two long texts or a walk along a long chain of the hash table. The tests
count the questions.
No panic is known; the evidence is the fuzz run in RESULTS.md and `forbid(unsafe_code)`, not a proof.

## 8. Differences from pandas 3.1.2, and why

- Integer sum overflow is an error; pandas returns -2^63 for {2^63 - 1, 1}.
- sd of {1e200, 3e200} is 1.414...e200 here and infinite there: the squares are scaled.
- Variance of the integers {2^60, 2^60 + 1} is 0.5 here and 0 there: deviations are taken in integers.
- Integers stay integers: `diff` of {2^60, 2^60 + 1} is 1 here and 0.0 there, where the cells go through f64; `shift` likewise.
  An integer `diff` or running sum outside i64 is an error.
- After an infinite cell the running sum goes on by the rules of exact arithmetic with limits: {1, inf, 1} gives 1, inf, inf here
  and 1, inf, missing there. `pct_change` of the same cells ends with a missing cell here (inf - inf has no value) and -1 there.
- A product whose partial products leave the range, {1e200, 1e200, 1e-300}, is 1e100 here and infinite there.
- `cumcount`, `rank` and `Skew` of a constant (missing) are as in pandas. `Nth` counts valid cells, `NthRow` is pandas' `nth`.
