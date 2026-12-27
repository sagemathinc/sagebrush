# al.l-choose-k: gap statistic and consensus clustering from given resamples

Nothing here draws random numbers. Uniforms, index sets and k-means starts are inputs; the clustering
itself is a callback, or label vectors that already exist.
What existed before in our own code (engine/ and lib/ searched for gap statistic, consensus clustering,
k-means, average linkage): nothing. Only the name `kmeans` in a list of R names.

Sources in brackets are listed in PROVENANCE.md: [G] gap paper, [M] consensus paper, [S] ambiguity paper.

## 1. Data

`Matrix`: n rows (items), p columns, row-major `f64`.
Errors: n = 0 or p = 0, wrong length, NaN or infinity, an entry above 2^900 in size (its square, and sums of squares, must be numbers), n > 2^32 - 1
(rows are counted in 32 bits; also for a selection of rows). There is no other largest size: what memory can not hold is `TooLarge`, and `cancel` ends what takes too long. Labels are arbitrary `u32`; only equality matters.

## 2. Within-cluster dispersion

For a labelling with clusters C_r of size n_r,

    W = sum_r (1/(2 n_r)) sum_{i,i' in C_r} |x_i - x_i'|^2  =  sum_r sum_{i in C_r} |x_i - mean_r|^2.

(The first form is [G] (1)-(2), with ordered pairs. Proof of equality: expand
|x_i - x_i'|^2 about mean_r; the cross terms sum to 0 and each square is counted 2 n_r times.)

`within_dispersion` returns W as `mant * 2^exp2`, so W neither overflows nor underflows on the allowed
input; `value()` as a plain `f64` can do both, `ln()` can not.

**W is 0 exactly when all points of each cluster coincide.** Proof, for the computed value: the
computed centre is x_first + mean(x - x_first), so for coinciding points every residual is exactly 0. If
two points differ in a coordinate, one of them differs from the (single) computed centre there, and
a floating-point difference of two different numbers is not 0. Residuals are scaled by a power of two
that brings the largest to [1/2, 1), so its square is at least 1/4; the correction term
(sum d)^2/n_r is only subtracted when the result stays positive.

## 3. Gap statistic ([G] section 4)

For k = 1..K_max: W_k from the data, W*_kb from B reference data sets, natural logarithms,

    l_k = (1/B) sum_b ln W*_kb          Gap(k) = l_k - ln W_k
    sd_k = sqrt((1/B) sum_b (ln W*_kb - l_k)^2)     (divisor B)
    s_k  = sd_k sqrt(1 + 1/B)

k = 1 is one cluster by definition; the callback is only asked for k >= 2. It must return n labels
with at most k different values. Fewer than k is accepted and counted (`clusters_used`, `short_refs`).

**Where the range stops.** If W_k = 0 at some k0 <= K_max, the logarithm does not exist there. The curve
ends at k0 - 1 and `stop` says `DataZero` with k0. The same for a reference set (`ReferenceZero`).
With `lloyd` as the clusterer, always converged, the data curve ends at the latest where k is the number of different rows (section 4, with the exception
given there). If k0 = 1 (all rows of the data, or of a reference set, are equal) the curve is empty and `choose` returns the error `EmptyCurve`.
`gap_from_ln_w` refuses finite logarithms so large that a gap, an s or a square on the way to s would not be finite: one step earlier than
necessary, for deviations above about 1e154 (references 1e200 and -1e200 are refused, though s = 1.2e200 is a number).

**Reference data.** For b = 0..B-1 the caller fills an n x p array u with numbers in [0,1].
(a) `Ranges`: Z_ij = lo_j + u_ij (hi_j - lo_j), lo and hi the observed range of column j, clamped to it.
(b) `PrincipalAxes`: with Xc the column-centred data and Xc = U D V^T, scores T = Xc V; uniform
over the range of each column of T; Z = mean + Z' V^T. Column j of u belongs to axis j.
Conventions, since V is not unique: axes in order of decreasing singular value; the sign of an axis
is such that its score of largest size is positive. When two scores of opposite sign have the same largest size (always so for n = 2),
rounding decides which one is taken, and the box may be the mirror image. Axes with singular value at most
2^-50 max(n,p) times the largest are dropped, so p > n works. This is a convention: such a width can not be told from
rounding error in general, but a true one of that size is dropped too.
The other way round, rounding of the column means can leave an extra axis: 3 rows in 4 columns near 1e8 usually give 3 axes, not 2. Its width is of
the size of rounding errors in the data.
The work for (b) grows like min(n,p)^2 max(n,p) for each sweep: 1024 x 1024 took 52 s natively.

**What is invariant.**
- Scaling X by a power of two leaves Gap, sd and s bit for bit unchanged with the built-in k-means, as
  long as nothing becomes subnormal: every step scales exactly and exponents are subtracted as integers.
  Another factor c changes them by rounding only (ln c^2 cancels), if the labels do not change.
- Scheme (b), rotation: with X' = X Q, Q orthogonal, X'c = U D (Q^T V)^T: scores and the sign rule are
  unchanged and Z' = Z Q. So a rotation-invariant clusterer gives the same Gap, up to rounding. This needs
  distinct singular values and a unique largest |score| per axis. Scheme (a) has no such property.

**Rules** (`Rule`), comparisons exact on the computed numbers, K the end of the curve:

| name | k chosen | source |
|---|---|---|
| `Tibshirani` | smallest k < K with Gap(k) >= Gap(k+1) - s_{k+1}; else K, `NoneQualified` | [G] |
| `GlobalMax` | first k with the largest Gap | documentation of clusGap |
| `FirstMax` | smallest k < K with Gap(k) >= Gap(k+1), else K | documentation of clusGap |
| `GlobalSe` | k* of `GlobalMax`; smallest k with Gap(k) >= Gap(k*) - s_{k*} | the same |
| `FirstSe` | k* of `FirstMax`; smallest k with Gap(k) >= Gap(k*) - s_{k*} | the same |

For the last four the status is `MaxAtEnd` when the maximum used is at K: the curve may still be rising.
The status does not show heaps of equal points. For data that are k0 heaps, clustered into them at k0, the curve ends at k0 - 1 and any
status can come out: with 30 points per heap, K_max = 8 and B = 50, heaps at 0, 5, 11 gave `NoneQualified` with k = 2, but heaps at
0, 5, 10 gave `Qualified` with k = 1. So read `curve.stop` whatever the status is: `DataZero` at k0 says that k0 clusters fit the data exactly.

Errors: K_max = 0 or K_max > n, B = 0, draws outside [0,1] or NaN, a label vector of wrong length or with more
than k different labels (labels for k past the end of the curve are not used: `gap_from_labels` checks only their length), an error from the callback, cancellation.

## 4. Built-in k-means

`lloyd(x, starts, max_iter)`: Lloyd's iteration from given rows as centres; nearest centre, lowest index
on ties. Ties are those of the computed distances: a mean such as 1/3 is rounded, and then a tie of exact arithmetic can be decided either way
(rows 1, 4, 1, 2, 0, 4 from starts 2, 4: exact 1,0,1,0,1,0, here 1,0,1,1,1,0; both converged). Works on (x - c) 2^-e. If all entries of column j have one sign and are at most twice as large as the smallest in size, c_j is that
smallest one: a common offset is taken away. Otherwise c_j = 0. **The subtraction is exact**, so different numbers stay different. Proof, for
0 < c <= x <= 2c: x and c are multiples of the spacing u of the floating-point numbers at c, so x - c is one too, and
0 <= x - c <= c, so it is a floating-point number. (With another c the difference is rounded and can make neighbours equal: -1 taken from 1
and 1 + 2^-52, or 2^-53 taken from 1 + 2^-51 and 1 + 2^-51 + 2^-52.) A common power of two changes nothing. Numbers of very different size
in one data set are still compared in ordinary floating point: distances to a far point do not show small differences. Squared distances underflow: rows that differ by less than about 2^-537 times the largest |x - c| of the data have distance 0 and are
not told apart ([0, 1, 1000, 1001, 1e165] with k = 3 gives two clusters).

The centre of a cluster is computed as its first row plus the mean difference from it, so the centre of equal rows is exactly that row.
An empty cluster takes the point farthest from its centre (lowest index on ties) among clusters with at least two points; if all these
points have distance 0, it stays empty. Stops when no label changes, or at `max_iter` with `converged = false`.
It finds a local optimum, not the best partition.

When `converged` is true:
- Equal rows have equal labels: in the last pass no empty cluster took a point, so each label depends only on the row and the centres.
- If one of the k labels is missing, then W = 0, except for the underflow above: then the points of a cluster can differ, by at most about
  2^-536 times the largest |x - c|. Proof: the labels did not change, so the centres are those of these labels.
  A cluster of one point has its centre there, and in the larger clusters every distance is 0, or the empty cluster would have taken a point.
  Distance 0 without underflow means that the shifted rows equal the centre, and equal shifted rows are equal rows, since the shift is exact.
- So with k at least the number d of different rows W = 0 (same exception): equal rows share a label, so either a label is missing, or k = d and
  each cluster is one repeated row.

When it is false, none of this is certain: the last step may have moved one of several equal rows to an empty cluster.
In exact arithmetic the iteration always ends: a change of labels lowers the sum of squared distances to the centres, or keeps it and
lowers the sum of the labels, new centres never raise it, and there are finitely many labellings. In floating point this is only tested (RESULTS.md).

`maximin_starts(x, k, first)`: start at a given row, then always the row farthest from those chosen, lowest index on ties. A chosen row is
never taken again, also when all others are at distance 0: rows 0, 0, 1 with k = 3 and first = 0 give 0, 2, 1.
**Far blobs.** If the data are k blobs of diameter at most D, and points of different blobs are more than
2D apart, `maximin_starts` followed by `lloyd` returns the blobs. Proof: while a blob has no start, its points are
more than 2D from all starts and points of visited blobs at most D from one, so each new start
opens a new blob. The first assignment then gives the blobs. Each centre lies within D of its own points
(convexity) and more than 2D - D = D from the others, so nothing changes. (Exact arithmetic.)

`starts_from_uniforms(n, u)`: different rows, one per uniform; step t swaps row t with row t + floor(u_t (n - t)) (u_t = 1 counts as the last).
The product is rounded before the floor, so a u_t just below j/(n - t) can give j instead of j - 1.
Errors of this section: no start or more than n, a row index >= n, `max_iter` = 0, a draw outside [0,1].

## 5. Consensus matrix ([M] section 3.2)

Input: n items, H runs; a run is a list of item indices with one label each. For i < j

    M_ij = together_ij / sampled_ij

kept as the pair of integers. A pair never sampled together has no M_ij: `get` returns `None`, it is counted
in `undefined`, and it is left out of everything below (never counted as 0). M is symmetric with diagonal 1, so only
i < j is stored. An item listed twice in a run (bootstrap) counts once if its labels agree and is
an error if they differ. So a clusterer for bootstrap runs must give equal rows equal labels; `lloyd` does when `converged` is true.
The callbacks return labels only: a callback that uses `lloyd` should look at `converged` itself and return an error when it is false. Renaming labels inside a run changes nothing (only equality is used).
Range: n >= 2, 1 <= H < 2^31, with n (n-1) in the range of `usize`: the bounds of the arithmetic. Errors: outside that, an empty run, label length, index >= n.
`consensus_for_k`, `consensus_sweep` and `calibrate` also refuse k = 0, a resample with fewer than k entries (`BadParameter`), more than k different labels in a run,
an error from the callback, and (the last two functions) an empty list of k or bad thresholds.
k, the size of every resample, the list of k and the thresholds are checked before any clustering. An index out of range is found when its resample
is reached, one item with two labels only after all resamples were clustered: same error, but the callbacks have run.
An empty resample is `BadParameter` in these functions (it has fewer than k entries) and `Empty` in `ConsensusMatrix::build`.
Working memory: n (b+1) H/8 bytes, b the bits of the largest cluster count, and 4 bytes a pair, 8 from 65536 runs on.

**Distribution.** Over the N defined pairs, the distinct values x_1 < ... < x_m as reduced fractions with counts.
CDF(c) = #{M_ij <= c}/N, compared exactly in integers, c a fraction. `==` on `Frac` compares the two numbers, so 2/4 is not equal to 1/2 there;
as thresholds they give the same.

**Ambiguity** ([S]): PAC = CDF(u2) - CDF(u1) = #{u1 < M_ij <= u2}/N, as a pair of integers; usual (1/10, 9/10).
A value equal to u1 is not ambiguous, a value equal to u2 is. Errors: a denominator 0, u1 >= u2, u2 > 1. `count_le` and `cdf` also
refuse a denominator 0. A `Distribution` can be read but not made by hand.

**Two areas.** They are different numbers and both are given.
- `area_printed` = sum_{i>=2} (x_i - x_{i-1}) CDF(x_i), as printed in [M] (6).
- `area_step` = integral of CDF over [0,1] = 1 - mean of M over the defined pairs.
  (Proof: the integral over [0,1] of 1{M <= c} is 1 - M.)

(6) takes the value of the CDF at the right end of each step, so
`area_printed` = integral over [x_1, x_m] + sum_{i>=2} (x_i - x_{i-1}) (share of pairs at x_i).
Consequence: **for a perfect consensus (only 0 and 1, both present) `area_printed` is 1 whatever k is**, while
`area_step` is the share of zeros. The figures in [M] fit the second: Figure 3 has Delta(2) near 0.45 and
Delta(3) near 0.5 for a data set whose 3-cluster matrix is almost perfect.
Also, [M] says the area can not decrease in k when the clusterings are nested. That is true for `area_step`
(nesting gives M^(k+1) <= M^(k) for each pair) and false for `area_printed`; a test has a counterexample.
Use `area_step` for reading curves.

**Delta(k)**, from areas A(2), A(3), ..., A(K):
- `AsPrinted`: Delta(2) = A(2); Delta(k) = (A(k+1) - A(k))/A(k) for 2 < k < K; no value at K. This is [M] (7).
- `Shifted`: Delta(2) = A(2); Delta(k) = (A(k) - A(k-1))/A(k-1) for k > 2. This is what [M] Figure 3c shows
  (large at 3, near 0 from 4 on, for 3 clusters); the printed formula would be near 0 at 3.
- `running_max`: the A in the denominator and the subtracted A become the largest area seen up to that k ([M] section 3.3.1).
A denominator 0 gives no value.

**Item and cluster consensus** ([M] (3), (4)): means of M over the pairs inside a cluster, and from an item to the other
members of a cluster; over defined pairs only, with their number. No pair (a singleton): `None`.

**Final partition.** Average linkage on 1 - M until k clusters are left. The dissimilarity of two clusters is the mean of
1 - M over the defined pairs between them; without a defined pair it counts as larger than every number, and
`undefined_merges` counts merges that had to use one. An item in no resample has only undefined links, so it stays alone until no other
kind of link is left and takes one of the k places: two perfect clusters and one such item give, for k = 2, the two clusters joined and
the item alone, with `undefined_merges` = 0. Leave such items out, or look at `undefined`, before choosing k.
If the denominators of M (lowest terms) have a common multiple up to
2^38, 1 - M is kept exactly as an integer over it (`exact = true`; always so when every pair was sampled equally often);
otherwise it is rounded once to a multiple of 2^-38. (From 16384 items on the unit is the largest one whose sums over n^2/4 pairs fit
in 64 bits, 2^-37 at 23000 items; the same bound holds for the common multiple.) After that sums are integers and comparisons are exact, so the mean of two
clusters does not depend on the order of merging. Among equal means the smallest (i, j) wins, a cluster being named by its smallest
item. With `exact = false` two means that are equal or closer than 2^-38 may be taken in the other order. Labels are numbered by
first appearance.

**Suggested k**: smallest PAC, compared as fractions, first in the list on ties. Ties at 0 are common:
three far blobs of which two are nearer to each other are perfectly stable for k = 2 as well, and then 2 is suggested. This is advice, not a test. Data without
clusters can give stable matrices, and k = 1 can not be compared this way ([M] 3.3.1, [S]).

**Calibration.** `calibrate` runs the same procedure (same index sets, same callback) on B reference data sets of the chosen scheme,
normally (b), and returns for each k the observed PAC, the B null values, and how many of these are <= the observed one.
No p-value is claimed. Errors: B = 0 and those of the reference data (section 3).

## 6. Cost

n rows, p columns, K = K_max, H runs, P = n(n-1)/2 pairs, m = min(n,p), b = bits of the largest cluster count.
- Gap: callback time + O(n p) per dispersion, K(B+1) of them; scheme (a) O(n p) per reference set; scheme (b) O(n p m) once,
  O(m^2 p) per Jacobi sweep, O(n p m) per set. Two n x p arrays for the reference sets (data and uniforms).
- `lloyd`: O(n k p) per iteration.
- Consensus matrix: O(P (b+1) H/64) word operations, 4 bytes per pair (8 from 65536 runs on). `consensus_for_k` also keeps the labels of all runs, 4 bytes each:
  1.3 GB at n = 5000 and H = 65535 if every run has all items.
- Average linkage: 12 bytes per pair; O(n^2) as long as few nearest neighbours have to be searched again, O(n^3) at worst.
Long computations ask `cancel` regularly; between two questions there is at most about one pass over the data or over the pairs, together with
the allocation of the arrays for the next step (up to three of the size of the data), for the consensus
matrix the words of one item against all others, and for the
principal axes, their scores and the draws in them about 2^22 multiplications (or one pass). `true` gives the error `Cancelled`.
Sizes are computed so that they fit a 32-bit `usize` as well.
For the large arrays a failed allocation is an error, not an abort. The code uses `std` only, no engine crate.

## 7. Proved and not proved

Proved above: the two forms of W, W = 0, the rotation and scaling statements, far blobs, what a converged k-means result has, the area identities, the area
of a perfect consensus. By construction (integers): M, CDF, PAC, choice of k from them, linkage on the rounded values.
Tested only: size of rounding errors, that `lloyd` ends in floating point, convergence of the Jacobi sweeps (an error `NoConvergence` after 60, so valid data could be refused).
Two rows count as orthogonal when |u.v| <= 2^-50 sqrt(p) |u| |v|. Inner products are summed by a tree of height h = 2 + ceil(p/8)
for p <= 64 and at most 10 + ceil(log2(p/64)) above,
so to first order their error is at most (h + 1) 2^-53 |u| |v|, below that tolerance for every p allowed; a plain loop does not have this property and
failed on wide rows with long constant pieces. This removes one cause of refusal; it does not prove convergence.
Not claimed: that any rule finds the true number of clusters.

## 8. Differences from other software

From documentation only. clusGap: `d.power = 1` is its default, so its W is not this W unless `d.power = 2`; its default rule is
`firstSEmax`, ours is an explicit argument. No random numbers are drawn here, so runs of other software can only be compared through saved W*.
