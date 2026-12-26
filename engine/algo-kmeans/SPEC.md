# k-means: Lloyd and Elkan iterations from given centres, and greedy k-means++ seeding from given draws

## 1. Input
`Points`: n points in d dimensions, dense (row by row) or CSR (column indices strictly increasing in each row), values `f64` or `f32`. `f32` values are widened exactly; all work and all results are in `f64`.
Weights w_i >= 0, not all 0 (default 1). k clusters, 1 <= k <= n.

## 2. The computed squared distance
u = 2^-53. D(x, c) is the f64 value of sum_f (x_f - c_f)^2 in one fixed order: features in blocks of 64; in a block eight running sums (feature f goes to sum f mod 8), added as ((s0+s1)+(s2+s3))+((s4+s5)+(s6+s7)); the block sums added in turn.
All decisions compare these numbers. Every operation is on nonnegative numbers after the subtraction, so |D - exact| <= (d/64 + 16) u exact to first order (3 roundings of each square, 7 in its running sum, 3 in the block, d/64 of blocks), for any position of the data, barring underflow (Section 6).
A CSR matrix gives the same bits as the dense matrix with the same entries.

## 3. `kmeans(points, weights, init, k, options, cancel)`
Objective (inertia): sum_i w_i min_j |x_i - c_j|^2. One iteration t = 1, 2, ...:
- **E-step**: label_i = the j with the smallest D(x_i, c_j), the smallest j on a tie.
- **Empty clusters** (total weight 0), if there are any: with D_i = D(x_i, c_label_i), and unless all D_i are 0, the empty clusters in increasing order each take one point: the point with the largest D_i, then the next, and so on; equal D_i by smaller index.
  A point taken is moved out of its old cluster for this M-step (labels are not changed). Points of weight 0 take part.
  "Equal" is meant for the computed D. Two points of the same weight in one cluster are equally far from its mean, but if the mean is not representable, rounding decides between them, and then the order of the points can change the result.
- **M-step**: each centre becomes the weighted mean of its points. A cluster still without weight gets the new centre of the cluster with the largest weight (smallest index on a tie; the computed sums of weights are compared).
- **Stop** (`Labels`) if the labels equal those of the previous iteration and the centres did not change. Else stop (`Tolerance`) if sum_j |c_j new - c_j old|^2 <= tol V, V = mean over the columns of the population variance of X (unweighted; computed by the corrected two-pass algorithm, so that the rounding of the column means does not enter). Else stop (`MaxIter`) after max_iter iterations.
  In the last two cases one more E-step is made. (With tol = 0 the second rule still applies when no centre moved.)

Result: labels, inertia (from D), centres (k x d), iterations t, the reason for stopping. Global optimality is not claimed.

`options`: `algorithm` (Lloyd or Elkan: **the same result, bit for bit**), `max_iter` >= 1 (default 300), `tol` >= 0 and finite (default 1e-4), and
- `center_columns` (default false): subtract the column means of dense X, and add them to the centres at the end, as `KMeans.fit` in scikit-learn does; true is the setting that follows scikit-learn here. The shifted values are rounded, so the two settings can end with different labels, centres and inertia. Three cases where this happens:
  - a point equally far from two centres: rounding can break the tie. X = 1, 2, 4, 1, 1, centres 2, 1: false gives centres 3, 1 and inertia 2; true gives centres 4, 1.25 and inertia 0.75, as scikit-learn 1.9.1 does;
  - values that are very large beside their spread: with true the iteration works with centres that are not yet rounded to the size of the values;
  - an outlier so large that the others, shifted by the mean, become equal. X = 0, 1, 10, 11, 10^20, centres 0, 10, 10^20: false gives centres 0.5, 10.5, 10^20 and inertia 1; true gives 0, 0, 10^20 and inertia 0, although the points 0, 1, 10, 11 are not equal.

  It has no effect on CSR input, as there.
- `stop_on_equal_labels` (default false): scikit-learn's rule, stop as soon as the labels repeat, even if centres were relocated in that iteration.

**Cycles**: a cluster with points of weight 0 only counts as empty. If there are fewer different points of positive weight than clusters, the iteration can alternate between two states and run to `max_iter`: empty clusters take points of weight 0, stay empty and are moved to the heaviest cluster's centre.
In all such runs seen the inertia was already 0. scikit-learn can do the same.
There is a second kind, without empty clusters: if the points lie within some thousand spacings of f64 numbers and a few weights are huge, the rounding of the centres can move a point to and fro until `max_iter`.
Example, in units of 2^-23 above 10^9: X = 28, 33, 11, 21, 31 with weights 10^30, 10^30, 10^30, 1, 1, centres 28, 33: the centre of the first two is 30 or 31 (exactly 30.5) and the point 21 changes its cluster in every iteration, with tol 0 and with the default.
The labels fit the returned centres, the inertia stays the same, and the reason is `MaxIter`. In a survey (points 10^9 + 10^-5 times uniform numbers, 2 % of the weights 10^30) 32 of 720 runs did so; with `center_columns` or without weights none did.

**Outliers and `tol`**: one far point makes V, and so tol V, very large, and the iteration can then stop long before the other points are settled. This is the stated rule, and scikit-learn's. X = 0, 1, 2, 3, 10, 11, 12, 13, 10^8, centres 0, 1, 10^8: with the default tol 1 iteration, centres 0, 52/7, 10^8 and inertia 85.3; with tol = 0 centres 1.5, 11.5, 10^8 and inertia 10. With outliers use tol = 0.

### Guarantees of the default
1. The labels are the E-step of the returned centres (before scaling and shifting back): no label is stale, whatever the reason for stopping.
2. With `Labels`, every centre of a cluster with weight, no cluster being empty, is the mean of its points: |c_f - exact| <= 2u |exact| + (4 n^2 + 12 n) u^2 (sum w|x_f|)/(sum w), up to underflow, for n u < 2^-10. (Compensated sums, and one correction of the quotient by its residual; derived in PROVENANCE.md.)
   Under the same conditions a cluster of at most 2^24 identical points has exactly that point as its centre, if the point's coordinates are 0 or at least 2^-350 times the largest value (proof in PROVENANCE.md). With many more rows the centre can be off in the last places: 487 587 840 rows 0.1 give 0.09999999999999999.
   With `Tolerance` or `MaxIter` the centres are means of the *previous* labels.
3. Elkan = Lloyd, dense = CSR, f32 = the same values as f64, each bit for bit.

## 4. `plus_plus(points, weights, k, trials, first, draws, cancel)`
Greedy k-means++; the uniforms are the caller's: `first`, and (k-1) x `trials` numbers `draws`, all in [0, 1). `default_trials(k)` = 2 + floor(ln k). Returns k row indices.
- First: the first i with W_i > first * W_n, where W_i is the running sum of the weights.
- Then, with D_i the smallest D from x_i to the rows chosen so far, S_i the running sum of w_i D_i and S_n the potential: for each draw r the candidate is the first i with S_i >= r S_n. The candidate with the smallest new potential is kept, the first on a tie.
- The products w_i D_i are rounded, running sums are compensated and rounded at each step, and the products first * W_n and r S_n are rounded to f64 before the comparison. So a draw very near a boundary can give another row than exact arithmetic: five points of weight 1, first = 0.6: 0.6 * 5 is rounded to 3, and row 3 is taken; the exact product is below 3 and would give row 2, which scikit-learn takes. Without weights the sums are 1, 2, 3, ...; equal weights are added as they are given, so there a boundary can round the other way: first = 1/3 (its f64 number) gives row 1 of three points without weights, but row 0 if each has weight 0.3, here and in scikit-learn. If the potential is 0 (fewer than k distinct points) or r = 0, the candidate is row 0 by this rule; so rows can repeat.

## 5. Errors
`Shape` (a length that doesn't fit, no columns, bad CSR structure), `NotFinite` (NaN or infinity in values or init), `NoClusters` (k = 0), `TooFewPoints` (k > n), `BadWeight` (negative, NaN, infinite), `ZeroWeight`, `WeightRange` (the binary exponents of the largest and the smallest positive weight are more than 500 apart; so a ratio up to 2^500 is admitted, one of 2^501 is not, and in between it depends on the mantissas),
`BadOption`, `BadDraw` (not in [0, 1); wrong count; trials = 0), `TooLarge`, `OutOfMemory`, `Cancelled`. Nothing panics.
Order of checks: k = 0; the lengths of the points; k > n; options (or trials and the number of draws); lengths of init and of the weights; `TooLarge`; first poll; the values of the draws; the rows of a CSR matrix; values of the points; init; weights.

Limits: n and d <= 2^31; k d, and n k for Elkan, at most 1/8 of the largest usize. Memory is the caller's to bound (Section 11), and `cancel` ends a long run.

`cancel` is polled at the start and whenever at least 2^16 units of work have been done since the last poll. That is looked at after each point and each centre (so a step can be one row of d numbers, or in Lloyd's algorithm the distances from one point to all k centres),
each row of a k by k table, and each 2^16 entries (2^20 where an array is filled with one value) of a pass over the points, labels or weights.
**Not polled**: selecting the farthest points of n (a linear selection, about 5 ns a point); building the list of draws for one centre, and going through it once (a few ns a draw); single passes over k or d numbers;
answers given at once; giving memory back.

## 6. Extreme magnitudes
If the largest |value| in X and init is outside [2^-100, 2^400], everything is multiplied by a power of two that brings it into [1, 2), and the results are scaled back. Weights are always scaled so. So no intermediate result overflows. An inertia above the largest f64 is returned as infinity; a centre that rounding would take there is returned as +-the largest f64.
Squares below 2^-1022 underflow: differences smaller than about 2^-411 times the largest value can count as 0, and so can a term w D of the inertia or the potential below 2^-1022 after the scaling. Results below 2^-1022 are rounded to subnormal numbers.

## 7. Why Elkan returns Lloyd's bits
Elkan's bounds (his steps 1 to 7) are kept with outward rounding. Let g = (d/64 + 32) 2^-52, t = 2^-500, and let r be the true distance and D the computed squared one. Then r lies in [sqrt(D)(1-g) - t, sqrt(D)(1+g) + t]. An upper bound U on the distance to the point's own centre a and lower bounds L_j are made from these ends, and each later operation on them is followed by a factor 1 +- 2^-50.
If L_j (1-2g) > U (1+2g) + 8t, then D(x, c_j) > D(x, c_a) for the *computed* numbers, because D_a <= (U(1+g) + t)^2 and D_j >= (L_j(1-g) - t)^2. Only then is centre j skipped, where L_j is the kept bound or |c_a c_j| - U. Otherwise D is computed and compared as in Lloyd's algorithm, with the smaller index on a tie.
A skipped j is strictly worse than the current a, which is never better than the final one. So the final label is the smallest index with the least D.

For CSR a quick value q = |c|^2 + |x|^2 - 2 x.c with an error bound e = 4 (g + nnz 2^-52)(|c|^2 + |x|^2) + 2^-900 brackets D; D itself is computed only when brackets overlap.

## 8. Why guarantee 1 needs the extra condition
Labels are the E-step of the centres the iteration began with. If the centres did not change, they fit the returned ones. With no empty cluster, equal labels give the same M-step, hence equal centres, and the rule is the one of the entry. With an empty cluster relocated in the same iteration the centres are new and the labels are stale. Example: X = 20, 20, 0, 1, 5; centres 15, 2, 100; tol 0.
Iteration 1 gives labels 0 0 1 1 1 and moves a copy of 20 to cluster 2. Iteration 2 gives the same labels (ties to the smaller index) and moves the point 5. scikit-learn 1.9.1 stops there: centres 20, 0.5, 5, but the point 5 has label 1, and the inertia is 20.75. Here the iteration goes on: labels 0 0 1 1 2, inertia 0.5.

## 9. Differences from scikit-learn 1.9.1
Each was run:
- the stop rule above (its rule is the option `stop_on_equal_labels`);
- a cluster left without points and with a smaller index than the heaviest one: scikit-learn copies the weighted *sum* of the heaviest cluster, not its mean. X = 0, 0, 4, 4, 4, centres 100, 0, 4: centre 0 becomes 7.2 there, 4 here. This is not rare:
  a relocation can take the only point of a cluster. It is the cause of most differences found from starts with empty clusters, usually only in the names of the clusters. Not reproduced;
- relocation when every point lies on its centre: scikit-learn can relocate all the same, because its rounded centres leave distances near 1e-32. X = 2, -2, 0, -2, -2, centres -2, -2, 0, 2, tol 0: there 2 iterations and centres
  -1.9999999999999998, -2, 0, 1.9999999999999998; here 1 iteration and centres -2, -2, 0, 2;
- the weights and sums of a cluster that loses points are lowered by subtraction there, so rounding can leave a weight like 1e-16, and a meaningless centre, for a cluster without points. Here the sums are made anew;
- several empty clusters: the farthest points are the same, but scikit-learn hands them out in the order `argpartition` leaves them in, not the farthest first;
- equal distances: its Elkan can keep another label than its Lloyd; and which of several equally far points is relocated is left open there;
- distances: its Lloyd uses |c|^2 - 2 x.c, whose error is relative to |x|^2 and not to the distance. Dense data are centred first, which hides this; CSR data are not: 40 points at 1e9 in two groups 1e-3 apart get half their labels wrong there, for CSR input and either algorithm. For f32 input its centres are f32;
- the first row of a seeding, when the draw is very near a boundary: the example of Section 4;
- k = n: the mean of one weighted point is rounded there, which can cost an iteration and leave an inertia near 1e-32 instead of 0.

SciPy 1.18.1, `cluster.vq.kmeans2(X, C, iter=t, minit='matrix')`, from the same centres (1500 fits without empty clusters): the same centres as here with `max_iter` t and tol 0, to 1e-12. It always makes t iterations, and its labels are those of the centres one iteration before the ones it returns. A cluster without points keeps its old centre there.

## 10. Changes to the entry
- The stop rule, as above.
- Relocation when several points are equally far: smallest index, as the entry asks.
- The limits of Section 5.
- The clip to n-1 in the seeding is never needed, because the potential used is the last running sum itself.

## 11. Cost
E-step: O(n k d) for Lloyd (dense, d > 64: a distance is abandoned once it exceeds the best); Elkan O(n k + k^2 d) and the distances it can't avoid. CSR: O(entries * k) plus O(d/64 + 64 entries of the row) for each D needed. M-step O(n d). With tol > 0 one more D for each point, for V. Seeding: O((n + stored) k trials).

**Memory** beyond the input, at most, on a 64-bit machine, in bytes (without what the allocator adds, and some fixed small arrays):
- 8 for each stored value if X has to be copied (f32, scaled or centred), 8 n for weights that are not all equal;
- labels 8 n; centres 32 k d + 24 k at the peak (old and new ones, and compensated sums); for CSR 40 k d + 24 k + 8 k ceil(d/64), since they are also kept column by column: 6.04 GB for k = 100, d = 1.5 * 10^6;
- while an empty cluster is given a point, the larger of 24 n and 16 n + 36 e more, e < k the number of empty clusters, however many points are equally far; for Elkan 8 (n k + n + k^2) more;
- vectors of one row: 8 d with `center_columns`, 8 d for dense seeding, 16 d + 8 ceil(d/64) for CSR seeding;
- seeding: 24 n, 8 k and 48 trials.

## 12. Known limits
- **An exact tie in the stop rule.** If the centres move by exactly tol V, rounding decides whether the iteration stops. X = 2.5, 0, 0, k = 1, centre 0, tol 0.5: 2 iterations, but 1 with `center_columns`; the centres differ in the last place. `check_fit` takes equality of its own rounded numbers for a clear decision, so it can refuse a right fit there: it does so for this example without `center_columns`, with `max_iter` 300 and with 1.
- **`Ok(false)` from `check_fit`** means that some decision was within its margin for rounding. That margin grows with the largest |value|, not with the spread, so for values far from 0 the answer is common: in one test with values near 10^9 and a spread of 0.001 it came for 58 % of the fits with `center_columns` and 29 % without. Exact ties can lead to it as well.
  Then the inertia is still checked, the labels too (not with `stop_on_equal_labels` and an empty cluster), and the means only after `Labels` with no cluster empty, all within rounding. A wrong count of iterations or a wrong reason for stopping can pass, and so can wrong centres where the means are not checked.
- **An inertia above the largest f64.** The right result is then infinity (Section 6), but `check_fit` accepts any inertia except NaN: for X = 0, 10^200, 3 * 10^200 and k = 1 also 5.
- **An inertia below what rounding can cause.** With `center_columns`, `check_fit` allows an inertia t the change that one rounding of the values in each column can cause: 2 e sqrt(t W) + W e^2, W the sum of the weights and e the length of these roundings (PROVENANCE.md, "Shifted columns"). So an error of 1 % can pass for t up to about 4 * 10^4 times W e^2, not only below W e^2;
  it did for 10^12 + (0, 0.01, 0.03), where t is 10^4 times W e^2. The allowance overflows for values from about 10^170 on: then any inertia but NaN can pass beside a right one of 0 (seen from 10^170 for the points 0 and x, from 10^177 for three equal points).
