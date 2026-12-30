# tb.quantiles: sample quantiles of nine types, weighted quantiles, classes

Rust crate `tb_quantiles`: std only, no `unsafe`, no other crate.

## What Sagebrush already has
Only Python, and only parts. `lib/_rill/stats.py` has R's `quantile` (nine types, floating-point positions;
it refuses the argument `fuzz=`, but always applies R's default inside: 4 eps, and 0 for type 7) and `fivenum`; `lib/numpy/__init__.py` has `quantile` and `percentile` with NumPy's rounding and no
`weights=`, and `digitize`; `lib/_scipy_stats_py.py` and `lib/_matlab_data.py` have their own versions;
`lib/_rill/base.py` has `cut`; `lib/_matlab_plot.py` has `discretize`. The Rust engine has none of it. New here:
exact positions, weighted quantiles, linear-time selection for several p at once, a proved error bound, and classes
as a kernel. Those layers imitate the rounding of their references; replacing their formulas by this pack changes
some last digits and the cases listed under "Differences".

## Input common to all functions
Data are `f64`. Infinities are data. NaN is an error (`Error::NanInData`) or removed and counted
(`NanPolicy::Drop`). Results are never NaN except for n = 0, where every value is NaN and `status` is
`Status::Empty`; `position` and the functions that compute edges from data give `Error::Empty` instead. A result that is zero is `+0.0`; `-0.0` and `0.0` in the data are the same number.
At most 2^47 values (`Error::TooLarge`). An allocation refused by the
allocator is `Error::OutOfMemory`: every vector and every label is reserved with a check, and long integers live on
the stack. (A system that promises more memory than it has may still stop the process later.)
`cancel: &dyn Fn() -> bool` is asked at the start (after checks of constant cost) and at least once per 2^20 elements
of work: data, rows, probabilities, edges or labels. Loops ask every 2^16 elements, the weighted functions every 2^10
probabilities; a block of 2^20 may be selected from or sorted between two questions. `true` gives `Error::Cancelled`.
Only `position`, whose cost is constant, has no `cancel`.

A probability is `Prob::Float(p)`, the exact value of the `f64`, or `Prob::Ratio(a, b)`, the exact fraction a/b
with `u64` parts. Outside [0, 1], NaN or b = 0: `Error::BadProbability`.

## 1. Nine types: `quantiles`, `position`
x_1 <= ... <= x_n are the sorted data, x_i = x_1 for i < 1 and x_i = x_n for i > n. With
h = np + m, j = floor(h), g = h - j,

    Q(p) = (1 - w) x_j + w x_(j+1)

| type | m | w |
|---|---|---|
| 1 | 0 | 0 if g = 0, else 1 |
| 2 | 0 | 1/2 if g = 0, else 1 |
| 3 | -1/2 | 0 if g = 0 and j even, else 1 |
| 4 | 0 | g |
| 5 | 1/2 | g |
| 6 | p | g |
| 7 | 1 - p | g |
| 8 | (p + 1)/3 | g |
| 9 | p/4 + 3/8 | g |

(Hyndman and Fan 1996, equation (1), Definitions 1 to 9, Table 3.)

**Positions are exact.** Write p = M/N in integers and h = (A p + B)/D with integers A, B, D depending on n and the
type. Then j and the numerator of g are the quotient and remainder of (A M + B N) by D N, computed in 128-bit
integers. The bounds are A < 2^51, M < 2^64, B <= 3, D <= 8, N <= 2^110, so nothing overflows. If N > 2^110 then
p < 2^-57 and A p < 2^-6; there j = floor(B/D), and g matters only for type 7, where it is (n-1)p.
So `Float(0.1)` with n = 30 gives h slightly above 3, because the `f64` 0.1 is slightly above 1/10: type 1 returns
x_4. For x_3 use `Ratio(1, 10)` or `fuzz`.

**`fuzz`** (off by default): if h is nearer to an integer i than 4 eps max(1, np), eps = 2^-52, then j = i and g = 0.
The comparison is exact too: in integers, also for p < 2^-57, where only type 7 can have g != 0 between two
different ranks and the test is (n-1) M < 2^(s-50) for p = M/2^s.

**Infinities.** x_j = x_(j+1) gives that value. One infinite and one finite neighbour with 0 < w < 1 give the
infinity. x_j = -inf and x_(j+1) = +inf with 0 < w < 1 have no value: `Error::OppositeInfinities(i)`, i the
index of the first such probability in the order given.

**`position(n, p, type, fuzz)`** returns the two clamped ranks and w (with relative error below 2^-52) without data. If both
ranks are the same, w has no meaning. n = 0 is `Error::Empty`.

**Rounding.** Let Q be the exact value for the exact p, u = 2^-53 and M = max(|x_j|, |x_(j+1)|). The returned value
q satisfies x_j <= q <= x_(j+1) and

    |q - Q| <= u |Q| + 2^-100 M + 2^-1074.

If w is 0 or 1, or the neighbours are equal, q = Q. Proof: w is a double-double number with relative error below
2^-104 (integer division to 110 bits), or absolute error below 2^-1073 where w is so small that its lower part
underflows. If M >= 2^1000 both neighbours are first multiplied by 2^-100, so nothing overflows (the smaller one may
lose 2^-1075); if M < 2^-900, by 2^600, which is exact. So M >= 2^-900 or M >= 2^-474 now, and errors by underflow
are far below 2^-100 M. x_(j+1) - x_j is exact as a sum of two `f64` (2Sum). The product and the sum are each
formed with error at most a few 2^-106 times 2M. The last addition rounds once, by at most
u|Q| plus terms already counted. Undoing the scale can round once more in the subnormal range, by at most 2^-1075.
Clamping to [x_j, x_(j+1)] only moves q towards Q, since Q lies there.

Not proved: that q is the nearest `f64` to Q, or that the computed q is monotone in p.

**Properties** (of the exact values; tested by `check/`). Q is continuous in p for types 4 to 9.
Q(x, p) = -Q(-x, 1-p) for types 2 and 5 to 9: for types 5 to 9, h(1-p) = n + 1 - h(p). All these types give the
sample median at p = 1/2. Types 1, 3 and 4 have no such symmetry. With `Float`, 1 - p must itself be exact.

*Property P2* is printed in the paper's Table 1 as Freq(X_k <= Q(p)) >= pn. Read so, it fails for types 3 to 9: for
x = (1, 2), p = 11/20 they give a value below 2, so the count is 1 < 1.1. The errata on the first author's page
(PROVENANCE.md) correct the bound to floor(pn). `check/properties.py` prints both; we claim neither.

**Cost.** The k probabilities are sorted by rank, O(k log k), and the ranks found by selection, not by sorting the data.
The pivots are taken from a sample near the middle rank, which gives about n log k steps on the data tried
(RESULTS.md). Proved is O(n (40 + log k)) for the selection: a segment longer than 2^20 is partitioned with such
pivots at most 40 levels deep. After that the pivot is the median of the medians of pieces of 1024, so at least about
a quarter of the segment is not above it and a quarter not below it, and each part left is at most 15/16 of the
segment (values equal to the pivot are split off if fewer than 1/16 are below it). For one rank that is a geometric
series; with k ranks no level costs more than O(n), and the levels beyond log k form such a series again. Segments up to
2^20 go to the standard library's selection, linear in the worst case by its documentation. Memory: a copy of the data
and O(k).

## 2. Weighted quantiles
Rows (x_i, w_i). Weights must be finite and >= 0 (`Error::BadWeight(i)`), lengths equal (`Error::LengthMismatch`).
Rows of weight 0 are removed first, whatever their x, also NaN. The rest is sorted by x, and among equal x by
weight, so the order of the input never matters. C_k = w_1 + ... + w_k, W = C_m, with m the rows left.
No row left: NaN and `Status::Empty`.

**All sums and comparisons are exact.** Every weight is an integer multiple of the smallest bit present. The sums are
integers in 128 bits, or in as many 64-bit words as needed (at most 34). Ten weights of 0.1 sum to ten times the
`f64` 0.1, not to 1.

**(a) `weighted_inverse_cdf`**: inf{x : F(x) >= p} with F(x) = (sum of w_i with x_i <= x)/W; for p = 0 the
smallest x. With `average`, if F(x_k) = p exactly for a data value x_k with a larger value above it, the mean of x_k
and the next larger value. Tied rows need not be merged: the first k with C_k >= pW has the x that merged
rows would give, and averaging two equal values changes nothing. Hence the result does not change if a row is split
into rows whose weights add up exactly. For integer weights it is the type 1 (with `average`, type 2) quantile of the
data with each x_i repeated w_i times.

**(b) `weighted_interpolated`**: linear interpolation between the points (P_k, x_k),

    P_k = (C_k - a w_k) / (W + (1 - 2a) W/m),    a in [0, 1],

with x_1 below P_1 and x_m from P_m on. `a` is a `Prob`, so a = 1/3 can be exact. P_k increases strictly, because
P_(k+1) - P_k is proportional to (1-a) w_(k+1) + a w_k > 0. For m = 1 the value is x_1.
With equal weights P_k = (k - a)/(m + 1 - 2a): a = 0, 1/3, 3/8, 1/2, 1 are types 6, 8, 9, 5, 7.
Warnings, all part of this definition:
- Rows are **not** merged. The queue entry asked for tied values to be merged first; this pack departs from it here
  on purpose. Splitting a row changes the result: x = (1, 2), w = (2, 2), a = 1, p = 1/4 gives 1.25;
  splitting the first row into two of weight 1 gives 1. Merging would break the reduction to type 7 for
  tied data.
- With unequal weights P_m need not be 1. If a = 1 and the last weight is below the mean weight, P_m > 1 and p = 1
  gives less than the maximum: x = (1, 2, 3), w = (2, 2, 1), a = 1, p = 1 gives 2.6666666666666665.

Values obey the rounding bound of section 1 with Q the exact value for the given `f64` weights. Infinities are
treated as in section 1.

**Cost of (a) and (b).** O(m log m + k log k) comparisons and one sweep of exact additions; the probabilities are sorted by their
exact values and worked off one after the other. Memory O(m + k), without long integers for each row or probability.
The longest integer formed is C_k Da m N (Da, N the denominators of a and p), below 2^(2145 + 1074 + 48 + 1074) =
2^4341, that is 68 words; each is kept in a fixed 72 words.

## 3. Five-number summary: `five_number`
Tukey's hinges by depth. The median has depth d = (n+1)/2, the hinges depth (floor(d) + 1)/2 from each end; a depth
ending in 1/2 is the mean of the two neighbours. Fields: `min`, `lower_hinge`, `median`, `upper_hinge`, `max`.
`Error::OppositeInfinities(i)` with i = 1, 2, 3 for lower hinge, median, upper hinge.

## 4. Classes
Edges are e_0 < e_1 < ... < e_k, k >= 1, no NaN, infinities allowed. At most 2^31 - 2 classes, whose numbers
are `i32` (`Error::BadClassCount`, also for k = 0).
- `equal_count_edges`: e_i = Q(i/k), i/k an exact fraction, for any of the nine types.
- `equal_width_edges(lo, hi, k)` (and `cancel`): e_i = lo + i(hi - lo)/k with the rounding bound of section 1; e_0 = lo and e_k = hi
  exactly. lo, hi finite and lo < hi, else `Error::BadRange`. `equal_width_edges_of(x, k)` takes the least and
  greatest value. Unlike R and pandas it does not widen the range: use `include_lowest`.
- `given_edges` (with `cancel`): the caller's edges, checked. NaN is `Error::NanEdge(i)`, a decrease is `Error::EdgesNotIncreasing(i)`.

Equal neighbouring edges: `Error::DuplicateEdges(i)`, e_i = e_(i-1), or removed and counted
(`Duplicates::Drop`). `equal_width_edges` always gives the error. Fewer than two edges left: `Error::TooFewEdges`.
Computed edges never come out in the wrong order: between two different neighbours x_j, x_(j+1) two edges differ by at
least (x_(j+1) - x_j)/k >= 2^-53 M / 2^31 before the last rounding, far more than the errors made until then, and
the last rounding is monotone.

`classify` returns for each value its class 0..k-1, or -1 outside:

| | class i holds | `include_lowest` adds |
|---|---|---|
| `Closed::Right` | e_i < x <= e_(i+1) | x = e_0 to class 0 |
| `Closed::Left` | e_i <= x < e_(i+1) | x = e_k to class k-1 |

Also the count of each class, `outside`, and `nan`: with `NanPolicy::Drop` a NaN keeps its place with code -1 and is
counted in `nan`, not in `outside`. Comparisons are exact. Cost O(n log k).

`labels` writes the edges with the least number d of significant digits, 3 <= d <= 17, for which all written edges
differ. d = 17 always suffices, since 17 digits determine an `f64`. Rounding of the exact binary value is to
nearest, ties to the even digit (1.125 is `1.12`, 1.375 is `1.38`). The layout is that of C's `%.{d}g`: `1e+06`, `0.25`, `inf`. Class labels are `(a,b]` or `[a,b)`;
with `include_lowest` the first (Right) or last (Left) is `[a,b]`. Labels are for reading: a value can lie outside
the interval as written, so codes always use the exact edges.

## Differences from the references, on purpose
- **NumPy** computes n p in floating point. For x = 1..30, p = 0.1 its `inverted_cdf` gives 3 but its
  `averaged_inverted_cdf` 3.5. Here `Float(0.1)` gives 4 and 4, and `Ratio(1,10)` gives 3 and 3.5: each pair is
  consistent with one value of p.
- NumPy's `linear` gives NaN between two equal infinities and -inf for (-1.7e308, 1.7e308) at p = 0.75. Here the
  results are inf and 8.5e307.
- **pandas** `cut` with a number of classes moves one outer edge outwards (the lowest, or with `right=False` the
  highest), and `qcut` writes a lower lowest edge in its labels only; here edges stay and `include_lowest` does the
  job.
