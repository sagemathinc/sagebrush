# al.l-linkage: agglomerative clustering, cuts, cophenetic distances, leaf order

Rust crate `linkage`, standard library only. The results have the form and conventions of
`scipy.cluster.hierarchy` (SciPy 1.18.1); the differences are listed at the end.

    linkage(n, d, method, cancel) -> Result<Tree, Error>
    linkage_points(dim, x, method, cancel) -> Result<Tree, Error>
    Tree::from_rows(&[[f64; 4]]), tree.rows(), tree.merges(), tree.points(), tree.leaves()
    tree.cut_distance(t), tree.cut_count(k), tree.cut_inconsistent(&stats, t), tree.cut_last_merges(k)
    tree.inconsistent(depth, formula, cancel)
    tree.cophenetic(cancel)
    correlation(&c, &d, cancel) -> Result<Option<f64>, Error>
    tree.optimal_order(&d, cancel) -> Result<(Tree, f64), Error>

## Input
- `d`: condensed distances d(0,1), d(0,2), .., d(0,n-1), d(1,2), .., n(n-1)/2 numbers, finite and >= 0;
  2 <= n; memory is the caller's to bound (n^2 must fit in a usize). The vector is taken over and used as working memory.
- `linkage_points`: n points of `dim` >= 1 coordinates, row by row, finite; d is the Euclidean distance,
  computed as sqrt of the sum of squares in coordinate order (scaled by a power of two if that sum leaves the range
  2^-900 to 2^900; so equal points have distance 0 and nearly equal ones their distance, however large the coordinates).
- Errors: wrong length, n out of range, NaN, infinite or negative entries, a distance above 2^1000 for
  centroid, median and ward (or overflowing, for points), an invalid tree, options out of range, `Cancelled` (`cancel` is already polled while the entries are checked).

## Tree
n - 1 merges; merge t joins clusters a and b at `height` into cluster n + t with `size` points. As rows [a, b, height,
size] this is SciPy's Z. `linkage` gives a < b. `from_rows` accepts either order of a and b and refuses: ids that are not
integers, are used twice or not yet formed; heights that are NaN, infinite or negative; wrong sizes.

## Methods
After x and y are merged at d_xy, the distance to every other cluster i is (n_* = sizes)
- single: min(d_xi, d_yi); complete: max(d_xi, d_yi);
- average: (n_x d_xi + n_y d_yi)/(n_x + n_y); weighted: (d_xi + d_yi)/2;
- centroid: sqrt((n_x d_xi^2 + n_y d_yi^2 - n_x n_y d_xy^2/(n_x+n_y))/(n_x+n_y));
- median: sqrt((d_xi^2 + d_yi^2)/2 - d_xy^2/4);
- ward: sqrt(((n_x+n_i) d_xi^2 + (n_y+n_i) d_yi^2 - n_i d_xy^2)/(n_x+n_y+n_i)).
The last three mean what their names say if d is a Euclidean distance (not squared): the distance of the centroids, of
the recursive midpoints, and sqrt(2 n_x n_y/(n_x+n_y)) times the distance of the centroids. The formulas are
applied to any d. The radicand is never negative: a merge has d_xy <= d_xi, d_yi, so with m = min(d_xi, d_yi)
it is at least m^2 - d_xy^2/4 for centroid (n_x n_y/(n_x+n_y)^2 <= 1/4) and median, and at least m^2 for ward.

Algorithms, which fix the ties:
- single: Prim's tree from point 0. Each step takes the point with the smallest distance to the tree, ties to the smallest
  index, and records the merge (last point added, new point) (Muellner section 3.3).
- complete, average, weighted, ward: nearest-neighbour chain (Muellner section 3.2). An empty chain starts at the
  smallest live index. The neighbour of the chain's end x is the previous chain element if no distance is
  smaller, otherwise the first index of smallest distance. A merge of x < y keeps the index y.
- These merges are then sorted by height, stably, and numbered by a union-find.
- centroid, median: the generic algorithm (Muellner section 3.1) with a binary heap of candidate distances d(x, neighbour
  of x among the larger indices); merges in the order found, not sorted. A height may be smaller than the
  one before (an inversion).

## Cuts
Labels start at 1 in the first three.
- `cut_distance(t)`: a cluster is a largest subtree in which all heights are <= t; other points are alone.
- `cut_count(k)`, k >= 1: `cut_distance` for the smallest height t (largest in its subtree) that gives at most k
  clusters. With ties there can be fewer than k. If k >= n, point i has label i + 1.
- `cut_inconsistent(stats, t)`: the same with the inconsistency coefficients in place of the heights.
- Order of the labels: walk from the root. At a merge first walk child a if it is a merge, then child b if it is
  one, then label a if it is a point, then b. A cluster gets its number when the walk first meets it.
- `cut_last_merges(k)`, 1 <= k <= n: the k clusters left when the last k - 1 merges are undone, labels from 0,
  numbered as `_hc_cut` of scikit-learn 1.9.1 numbers them for the same rows. For the results of `linkage` these are the labels of
  `AgglomerativeClustering(k)` for complete, average and ward. For single its clusters are the same if there are no ties, but the
  numbers can differ, as its tree does not have a < b: points 7, 0, 1, 3 on a line and k = 4 give 3 2 1 0 there and 3 1 2 0 here;
  rows with the children in its order, through `from_rows`, give its numbers.
  The rule: the places in the array of a binary heap
  of the negated ids, as Python's heapq arranges it (push child a, then push child b and pop the largest id).

## Inconsistency
Row i is about the heights of merge i and of the merges at most `depth` - 1 levels below it (depth 0 acts as 1): [mean,
standard deviation with divisor count - 1, count, (height - mean)/deviation]; deviation and coefficient are 0
if the count is 1, and with `Centered` also if all heights are equal (with SciPy's formula they can then be rounding errors).
- `Formula::Centered` (recommended): sums of differences from the height of merge i. Equal heights give exactly 0.
- `Formula::SciPy`: SciPy's sum of squares minus squared sum, the same operations in the same order.

## Cophenetic distances
`cophenetic`: condensed, the height of the merge that first joins i and j. `correlation(c, d, cancel)`: Pearson's coefficient
of two vectors of equal length, None if one of them is constant or has a
NaN or infinite entry, or if the length is < 2.

## Leaf order
`leaves`: the points from left to right, child a on the left. `optimal_order(d)`: exchanges children so that
the sum of d over neighbouring leaves is smallest among all 2^(n-1) arrangements, and returns the new tree and that sum.
Method: Bar-Joseph, Gifford and Jaakkola's recursion for M(v,u,w), the best sum for the subtree v with end
leaves u and w. Their minimum over pairs (m,k) of inner leaves is done here in two steps,
T(u,k) = min_m M(u,m) + d(m,k), M(u,w) = min_k T(u,k) + M(k,w). This is the same minimum, and costs O(n^3) for any tree
instead of O(n^4): a node with subtrees of l and r leaves costs at most l^2 r + l r^2 = l r (l + r) <= n l r, and the sum of
l r over all nodes is n(n-1)/2, the number of pairs. The sums are rounded, so the arrangement is optimal up to a factor
1 + n 2^-52. A sum above the largest double is returned as
infinity, with an optimal arrangement. Ties: smallest (u,w) by the old positions at the root, then smallest (m,k) at each node.

## Accuracy
Single and complete: heights are input entries, exact. The others are computed by the recursions above in binary64;
no bound is claimed. If two candidate distances differ by less than that error, the
merge chosen may not be the exact smallest one. If a rounded height is smaller than that of a merge
below it (chain methods), the sort changes the two merges as in SciPy; the heights still ascend.
Squares outside the range of binary64 are avoided by powers of two.

## Cost
Time n^2 for single; n^2 for the chain; n^2 log n typically and n^3 at worst for centroid and median. Memory: the input vector, plus O(n)
(for `linkage_points` with single only O(n)). Cuts O(n log n); `inconsistent` O(n min(2^depth, n)); `cophenetic` n^2/2 numbers;
`optimal_order` 2 n^2 numbers. For n = 20000 the condensed vector has 1.6 GB.
If the memory for a result is not available, the allocator ends the program, as always in Rust.

`cancel` is polled about once per 2^14 steps (one step = one or a few numbers), and at least once per point or row, in all
loops that take more than about n log n steps. Not interruptible: `from_rows`, the cuts, `leaves`, the final sort in
`linkage`, one distance between two points (`dim` steps), and freeing the memory before the return, after `Cancelled` too.

## Differences from SciPy 1.18.1, on purpose
1. `cut_count` for trees whose heights are not ascending in a way `linkage` never produces. SciPy bisects the subtree
   maxima in merge order and assumes them sorted. For the results of `linkage` they are, also with inversions:
   let M be the largest height so far. After a merge at height M all distances between live clusters are >= M, except
   those of the new cluster; so a later merge below M involves the cluster that contains M, and its subtree maximum
   is M again. For other valid trees
   the threshold can be too large: rows (0,1,5,2), (2,3,1,2), (4,5,6,4) and k = 3 give 2 clusters in SciPy
   and 3 here. Here the threshold is the smallest one: with sorted maxima s_1 <= .. <= s_(n-1) a
   threshold t leaves n - #{s <= t} clusters, so it is s_(n-k). k < 1 is an error.
2. `Formula::Centered`. SciPy's formula subtracts nearly equal numbers, so for equal heights it can give a
   deviation and a coefficient that are not 0, and for nearly equal ones wrong digits. (Heights that differ only by
   rounding have a deviation of that size with either formula.)
3. `optimal_order` finds the minimum. SciPy's `optimal_leaf_ordering` often does not: it fixes the turn of a node's
   children by the best ends of that node alone, before its parent has chosen the ends. For 4 points with
   d = (4, 8, 7, 1, 3, 6) and average linkage its order has the sum 12, and 11 is possible (all 8
   arrangements tried). It also stores the sums in binary32.
4. Squares that overflow or underflow, and sums that overflow, are scaled; SciPy gives inf, 0 or NaN.
5. `from_rows` also refuses wrong sizes and non-integer ids.
6. Negative distances are an error.

## Not provided
Connectivity constraints, other metrics than Euclidean for points, dendrogram drawing, `leaders`,
`monocrit` criteria, MATLAB's and R's merge formats.
