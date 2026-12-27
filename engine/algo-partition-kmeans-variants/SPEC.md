# al.l-kmeans-variants: mini-batch, bisecting and spherical k-means from given draws

Rust crate `kmeans-variants`: std only, no `unsafe`. Whatever is random in these methods (batches, replacement rows, start points) is an input, so a run can be repeated and checked.

## 1. What is computed

n points x_i in d columns, weights w_i >= 0 (1 if not given), k clusters, 1 <= k <= n. Mini-batch and bisecting k-means look for small `inertia` = sum_i w_i |x_i - c(i)|^2, with c(i) the centre that point i is given to; spherical k-means looks for a large `objective` = sum_i w_i <x_i/|x_i|, c(i)>. All three are local searches: **nothing is said about how far a result is from the best one.**

- `mini_batch(points, weights, start, counts, k, batches, options, cancel)`, Section 3; `picks_needed(k, b)` = min(k, floor(b/2)).
- `mini_batch_from`: the same, going on from an earlier result with its centres, `counts` and `since`.
- `bisecting(points, weights, k, draws, options, cancel)`, Section 4, and `Tree::predict`, `nodes`, `leaves`, `columns`, `center`.
- `spherical(points, weights, start, k, options, cancel)`, Section 5.

**In the engine beside it:** engine/algo-kmeans has Lloyd's and Elkan's iterations and k-means++; this pack has its own small Lloyd loop for the 2-means of a split.

## 2. Distances, ties, sums

- **D(x, c)**, the computed squared distance: the columns are taken in blocks of 64; within a block the squares (x_q - c_q)^2 go to eight running sums by q mod 8, which are added as ((s0+s1)+(s2+s3))+((s4+s5)+(s6+s7)); the blocks are added in order. All in f64. P(x, c), the computed inner product, is formed in the same way; it is used by the spherical form.
- **Nearest** means least D, and the smallest index if equal. Equality is that of the computed numbers: where two exact distances differ by rounding only, rounding decides.
- **Every other decision too** is taken between numbers as computed in f64: which running weight is 0, below the bar r max W or among the lightest (Section 3), whether the smoothed inertia is below its least value, whether a move is within the tolerance, which leaf has the largest inertia, which trial is better. So running weights 1 and 1 + 2^-80 are equal, and a smoothed inertia that falls by 2^-59 of itself has not fallen: the run can replace another of two such centres, or stop earlier, than exact arithmetic would (`decisions_as_computed` in tests/fixed.rs).
- **Powers of two** (mini-batch and bisecting; the spherical form divides each row by its own length). If the largest |value| of points and start centres is 2^401 or more, all of them are divided by one power of two that brings it into [2^400, 2^401); if it is below 2^-100, by the one that brings it into [1, 2). Results are scaled back. Weights are brought by one power of two to where the largest is in [2^500, 2^501) (in all three forms); since they are at most 2^500 apart, none is then below 1, and no product of a weight with a coordinate or a squared distance is lost because the weight is small. The one exception is in the next point. A prediction chooses the power of two of the values for each row by itself, with the largest |value| of that row and of the points of the fit; so the labels of a row do not depend on the other rows of the call. A result beyond the range of f64 (an inertia, a weight, an objective) is returned as infinity, or rounded to a subnormal number or 0.
- **Underflow: what very wide data lose, without an error.** All this is on the scale just named.
  - A square (x_q - c_q)^2 is 0 if the difference is below about 2^-538, and a square just above that is rounded to a multiple of 2^-1074; so where the differences are that small, D is 0 or wrong by up to a factor of 2, either way. Points with D = 0 count as equal, a tie between centres can arise that way, and an inertia, a variance V or a squared move made of such squares comes out wrong in the same way. Example: points 1e-100, 2e-100, 3e-100, start centres 2e-100 and 1e300, one batch of the three rows: the inertia is 0, not 2e-200.
  - A coordinate below 2^-1022 on that scale is rounded to a subnormal number or 0, also in returned centres. This needs an entry of at least 2^401 in the data and another one more than 2^1422 times smaller: beside 1e300 the number 1e-300 becomes 0.
  - In a mean the products w x of coordinates below about 2^-969 on that scale can lose digits.
  - Products w D have less room where the largest |value| on that scale is in [2^e, 2^(e+1)) with e > 235: there the weights are taken 2^(2e - 470) times smaller for them, so that no sum overflows. Then a product w D (w as a part of the power of two of the largest weight) below about 2^(2e - 2045), which is 2^-1245 for e = 400, counts as 0. This needs weights more than 2^170 apart. An inertia can then come out too small, and with it the choice of the leaf, the choice of the trial and the smoothed inertia of Section 3 can be wrong.
  - Spherical: an entry more than 2^1022 times smaller than its row is long becomes a subnormal number or 0.
- **Means** are compensated sums (Ogita, Rump and Oishi, Algorithms 4.1 and 5.3) of w x and of w, divided, with one correction by the residual.

## 3. Mini-batch

State: centres c_j (from `start`) and running weights W_j (from `counts`, else 0). The weight u_i of a row in a step is w_i, or 1 if `weighted_steps` is off (for batches that were drawn with probabilities proportional to the weights, as MiniBatchKMeans.fit does). A row may be more than once in a batch, and then counts more than once. For each batch B of b rows:

1. **Test for light centres?** Yes if some W_j = 0, or if at least 10k rows have gone by since the last yes, this batch included. The result's `since` is the number of rows since the last yes, below 10k: `mini_batch_from` takes it, so that a run in parts tests, and replaces, where one run does. (scikit-learn's partial_fit counts as many rows for each batch as the first one had.)
2. Each row of B gets its nearest centre j, all by the centres before the step. Batch inertia: E = sum of u_i D over B, divided by b.
3. Each centre whose rows have a positive sum of u becomes (W_j c_j + sum u_i x_i) / (W_j + sum u_i), and W_j grows by sum u_i. The code keeps the sums, not c_j W_j, so rounding does not build up through the centres.
4. **Replacement**, if step 1 said yes and `reassignment_ratio` r > 0: the centres with W_j < r max W, the product as computed in f64, are light (with r = 0.4, which is a little above 2/5 in f64, a weight of 2 beside 5 is not, since 0.4 * 5 is rounded to 2). If there are more than floor(b/2), only the floor(b/2) lightest stay in the list (of equal ones the smaller index). In the order of their index they are replaced by the batch rows at the positions given in `picks`, and their W becomes the smallest W of the centres that were not replaced.
5. **Stop rules**, not after the first step. Smoothed inertia S: E at the second step, then S (1 - a) + E a with a = min(1, 2b/(n+1)). First, if `tol` > 0: stop (`Tolerance`) if sum_j |c_j - c_j before|^2 <= tol V, replacements included, V the mean over the columns of their population variances (without weights). Then, with `max_no_improvement` = m: stop (`NoImprovement`) if S has not gone below its least value so far for m steps in a row (m = 0 stops at the second step). Both rules begin anew where a run goes on from an earlier one.

At the end all points get their nearest centre, and `inertia` is taken with the w_i. If r > 0 each batch must come with picks_needed(k, b) different positions, whether they are used or not. If r = 0, `picks` is empty. No batches at all: the start centres are returned with labels and inertia (on the scale of Section 2, so a coordinate more than 2^1422 times smaller than the largest can come back as 0).

## 4. Bisecting

The leaves form a list from left to right, at first one leaf with all points; its centre is the weighted mean.

1. **Which leaf:** among those in which some point of positive weight differs (D > 0) from the first point of positive weight, the one of largest inertia, or of most points (`Largest::Size`, zero weights counted); the first one from the left if equal. If there is no such leaf, fewer than k clusters are returned: `sizes.len()` tells. A leaf with only one such point (or equal ones) is passed over even if its inertia is the largest. That happens: after a stop by `max_iter` or `tol` a centre need not be the mean of its own points (`a_leaf_of_one_point_is_passed_over` in tests/fixed.rs: inertia 60.0 passed over for 38.3).
2. **Start points** of each of the `trials` trials, from two draws u, v in [0, 1): a row a, the first one (in row order, among the leaf's rows of positive weight) whose running weight exceeds the product of u and the total, as computed in f64; then b in the same way with v, among those that differ from a. If D = 0 between a and all others through underflow, the first two rows that differ are taken.
3. **2-means** by Lloyd's iteration. An iteration forms the two means. If they are the centres already: `Fixed`. Otherwise they become the centres, and all points of the leaf choose again (the left one if equal); then `Tolerance` if the two squared moves add up to at most the bound, else `MaxIter` at the limit. The bound is `tol` times V (Section 3), or `tol` itself with `absolute_tol`. `Rounding`: the new means would leave a side without weight, and the state before them is kept. In every case the labels are those of the returned centres.
4. A later trial replaces the kept one if its inertia is less than (1 - 1e-6) times the kept one's.
5. The two sides replace the leaf in place, left side first.

`labels` number the leaves from left to right. `splits` records leaf, trial, start rows, iterations and end of each split. The tree has 2 L - 1 nodes for L leaves, node 0 the root, children numbered in the order of the splits.
`Tree::predict` returns two labels for each point: the leaf reached by going to the nearer child each time (the left one if equal), and the leaf with the nearest centre. They can differ. For the points of the fit the first is `labels`.
`Tree::into_parts` gives the tree as its nodes, their centres divided by a power of two, that power and the largest |value| of the fit, and `Tree::from_parts` makes the same tree of them: predictions are the same to the bit.

## 5. Spherical

Rows and start centres are divided by their lengths. Labels: the centre of least key, and the smallest index if equal; the key is 2 - 2 P(x, c), or D(x, c) where P > 1 - 2^-20. For unit vectors both are 2 - 2 cos, so this is the largest cosine, as far as the computed numbers tell. Near cosine 1 D tells directions apart that P can't; near cosine -1 nothing does that: centres almost opposite to a row, whose angles to it differ by less than about 1e-8, can count as equal, and the first is taken. (P gives exact ties, for example between centres orthogonal to a row; but it can't tell angles below 1e-8 apart, and D can: `nearly_parallel` and `orthogonal_rows` in tests/properties.rs.) An iteration forms s_j = sum of w_i x_i/|x_i| over the rows of centre j, of weight T_j. If |s_j| <= 2^-46 T_j the old centre stays (the sum may be nothing but rounding); this covers clusters without weight. Otherwise the centre becomes s_j/|s_j|; not far above that bar this is still mostly rounding: check/ allows an entry c of the new centre an error of 2^-47 (A + |c| T_j)/|s_j| + 2^-48 |c|, A the sum of the w_i times the |entries| of the unit rows in this column. If no centre changed, bit for bit: `Fixed`. Rounding can put this off: the direction of a single row, divided by its length once more, can change in its last bit. So a run that stands still in exact arithmetic can take one more iteration, or end as `Tolerance` or `MaxIter`; and of two equal start centres one can become nearer than the other by such a bit. Rounding can also bring `Fixed` forward: a move too small for the last bit of the centre is none, for example that by a row of weight 2^-70 beside one of weight 1 (1 iteration, exactly 2). Otherwise all rows choose again, then `Tolerance` if the squared moves add up to at most `tol`, else `MaxIter` at the limit. `centers` have length 1 up to rounding, so a cosine can come out as 1 + 2^-52 or so, and `objective` a little above the total weight: cut off a mean cosine at 1 before taking its arc cosine. A row of weight 0 gets a label, but moves nothing; it must not be zero either.

## 6. What is proved, and what isn't

**In exact arithmetic:**
- *Mini-batch, step 3:* without replacements, W_j c_j = (start weight) (start centre) + the sum of u x over all rows ever given to j, by induction over the steps. So c_j is the weighted mean of its start and of these rows, and sum W_j is the start weight plus the weight seen. With W = 0 and one batch of all points this is one step of Lloyd's iteration. With weights 1 it is Sculley's Algorithm 1: its rate 1/v averages the rows one after the other.
- *Replacement:* the heaviest centre is never light (r <= 1), so a kept centre exists.
- *Both sides of 2-means keep weight.* At the start each start point is nearer to itself. Later, let A be the points of positive weight of one side, m_A and m_B the new means, m_A the mean of A. The old centres separate the sides: |x - c_B|^2 - |x - c_A|^2 is an affine function of x, >= 0 on one side and < 0 on the other. Its values at the two means are the means of its values, so m_A and m_B differ. If every point of A were at least as near to m_B, then sum_A w|x - m_B|^2 <= sum_A w|x - m_A|^2, but m_A is the only minimiser. So `Rounding` comes from rounding or underflow alone. It does happen: `means_rounded_together` in tests/properties.rs.
- *A split does not raise the inertia:* the two means of the start sides give at most the scatter around the leaf's own mean, which is at most the leaf's inertia around its centre. Later iterations only lower it, and max_iter >= 1. (`Rounding` in the first iteration, which returns the start rows as centres, does not occur in exact arithmetic.)
- *Spherical:* the objective never falls. This is Lemma 3.1 of Dhillon and Modha, with weights: new centres are the best ones for the old labels, by Cauchy-Schwarz (or stay), and new labels are the best ones for these centres.

**From the paper, for the sums:** Ogita, Rump and Oishi, Propositions 4.5 and 5.5: with e = 2^-53 and g = n e/(1 - n e), a compensated sum of n terms is within e |sum| + g^2 (sum of the |terms|), as long as nothing underflows.

**Shown by tests only, and only where nothing underflows (Section 2):** that a mean of equal points is that point bit for bit; that a power of two in the values or the weights changes no bit of labels and centres; the size of the rounding errors of the results. The check accepts an entry c of a centre of a mini-batch or split within 2t|c| + (4 m^2 + 8 m t) X, m = N t, t = 2^-52, and 1e-250 more on the scale where the largest |value| is in [1, 2); N is the number of rows of positive weight in this mean (a start centre with its weight is one of them, a row used twice is two), X the largest |entry| of these rows in this column. Where these entries are all equal, or where no sum, product or quotient is rounded, it accepts the exact mean only. Every result of the tests that it looked at is within that.

**What check/ tells.** `Clear`: each decision of the run was further from a tie than these errors, or was an exact tie. `Possible`: some were not, and the result is that of one of the ways to take them. `Open`: there were too many ways to try, and only the certificates were checked (labels, means, inertias, order of the leaves). The errors allowed are larger than those that occur, so `Possible` doesn't say that this program could have returned the result.

**What check/ lets through.** None of this concerns the library, only how much an accepted result is worth.
- *Spherical, close directions:* a row of length 1 is given one error of 2^-50 for all its entries, not one for each in proportion to it. So where directions differ by less than about 1e-14, in a column that is small beside the length, right results are only `Possible` and wrong labels and centres can be `Open`: rows (1, 0), (1, t), (1, 10t), (1, 11t) with t = 1e-20 and labels 0 0 0 0, or 1 1 0 0, or 0 1 0 1, with t = 1e-15 the last two. The library's results there are held by fixed values (`directions_close_together` in tests/fixed.rs).
- *Mini-batch, `Open`:* only the weights and moments of all centres together are checked, not each centre by itself. A single centre that is wrong, or a single running weight, can pass, the more so the further the weights are apart.
- *Smoothed inertia:* each row x of a batch, with its centre c, is allowed u (2 e |x - c| + e^2 + 2^-51 (d + 8) |x - c|^2), e the length of the errors allowed for the entries of c; this is averaged as the inertias are, with 1e-14 of S more in each step and 1e-12 of S at the end. Far from the origin that is much: for values near 1e6 that spread by 1e-3 a change of S by 1e-6 of itself is accepted, even as `Clear`.
- *Bisecting:* where points are only some units of the last place apart, one iteration too many can be accepted, as `Possible` or `Open`.

**Not claimed:** that a run without `max_iter` would end; closeness to the best clustering; equality with another program where two distances are equal.

## 7. Errors

Of several faults the first in this order is reported.
- All: `NoClusters` (k = 0), `Shape` (points; 0 columns), `TooFewPoints` (k > n), `BadOption` (tol negative, infinite or NaN; ratio outside [0, 1]; max_iter or trials 0), `Shape` (the other lists).
- Bisecting then: `BadDraw` for the number of draws, which must be 2 trials (k - 1).
- All: `TooLarge` (Section 8), and the first look at `cancel`.
- Mini-batch then: `Shape` or `EmptyBatch` for `ends`, `BadIndex` for rows, `BadPick`. Bisecting: `BadDraw` for a draw outside [0, 1).
- All: `NotFinite` for the points, then for the start centres; `BadWeight` (negative, infinite, NaN; `counts` too); `ZeroWeight` (all sample weights 0); `WeightRange` (the exponents of the largest and smallest positive weight are more than 500 apart, `counts` included). With `weighted_steps` off, `counts` are not in the unit of the sample weights: then these three are asked of the sample weights alone, and after them `BadWeight` and `WeightRange` of `counts` together with the weight 1 of the steps.
- Spherical last: `ZeroRow(i)`, `ZeroCenter(j)`.
- `OutOfMemory` and `Cancelled` at any time. `Tree::predict`: `Shape`, `NotFinite`. `Tree::from_parts`: `Shape` if the parts are no tree, `NotFinite`.

## 8. Cost and limits

Time: mini-batch O(b k d) a step and O(n k d) at the end; bisecting O(m d) an iteration for a leaf of m points, and O(k) for each choice of a leaf, so O(k^2) for all; spherical O(n k d) an iteration; prediction O((leaves + depth) d) a point. A predicted row whose power of two (Section 2) is not that of the fit needs all centres of the tree on its scale; they are kept for the next row, so rows of many sizes beyond 2^401 in turn cost O(leaves d) each with a larger constant: 5 to 37 times as long, the most with 900 leaves. One thread.
Limits, all of the arithmetic (`TooLarge`): 2^32 rows and 2^31 leaves, since rows and nodes are numbered in u32; and 2^48 squares in one sum, rows * columns of all points or of all batches together, since each weighted square may be as large as 2^975. They are checked before anything is allocated; any other size is a matter of memory (`OutOfMemory`) and time (`cancel`). `cancel` is asked after every 2^16 units of work, a unit being about one number read, or after the piece of a row or column list that passes that mark; rows of more than 2^16 columns are gone through in pieces, with a question after each. One step does not ask: the choice of the lightest centres (Section 3, step 4) among up to 2^18 of them; among more it asks.

## 9. Differences from scikit-learn 1.9.1

The examples were run against scikit-learn; three of them are in test/packs/partition_kmeans_variants.py.
- *k = 1 with weights* (BisectingKMeans): the centre here is the weighted mean, there the plain one: 3 and 2 for the points 0 and 4 with weights 1 and 3. The weighted mean minimises the inertia.
- *Equal points:* 0 0 1 1 with k = 3 gives two clusters here; there three centres 1, 1, 0, one of them without points.
- *Tolerance of BisectingKMeans* is a squared length, so that its result depends on the unit of the data. Here it is relative by default; `absolute_tol` gives theirs. For 0 1 10 12 from 0 and 1 with tol 1.6, theirs has centres 0.5 and 11, but for the same points divided by 100 it has 0 and 0.0767, not 0.005 and 0.11.
- *Far from the origin* (MiniBatchKMeans.partial_fit): 0 to 0.04 added to 1e8 in two groups: here two clusters are found, there every point gets label 0. D subtracts first, so it does not cancel.
- *The variance V* of 2^53 and 2^53 + 2 is 1; numpy.var says 2, since the mean is rounded. Here V comes from sum (x - m)^2 - (sum (x - m))^2 / n, which is n times the variance for every m, so that the rounding of the mean m does no harm.
- *All points equal* (MiniBatchKMeans): V = 0, and with `tol` > 0 a run stops here at its second step, since nothing moves any more. There a tolerance of 0 turns the rule off: eight points 2 in eight batches make 2 steps here and 8 there.
- *Equally light centres* are taken in the order of their index; there in that of numpy.argsort, which is open for equal weights.
- *A ratio above 1* is an error here; there it ends in a ValueError as soon as no centre is left.
- *Start points of the bisection* are drawn by weight and always differ; theirs are drawn by its `init`.
