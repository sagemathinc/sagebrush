# al.l-hdbscan: HDBSCAN: mutual reachability tree, condensed tree, stability selection

## Input
`hdbscan(points, n, d, &Params, cancel)`: n points, d f64 coordinates each, row-major, with `Metric::{Euclidean, Manhattan, Chebyshev, Minkowski(p)}`, `p >= 1` (inf: Chebyshev).
`hdbscan_matrix(dist, n, &Params, cancel)`: a full matrix with zero diagonal; `+inf` is allowed and means "no connection". -0 counts as 0.
Two entries (i, j) and (j, i) may differ by at most 1e-9 of the larger one, as rounding makes them differ; then **the larger one counts for both** (this needs a copy of the matrix). A larger difference, or an infinite entry against a finite one, is the error `Asymmetric`.

| parameter | default | meaning |
|---|---|---|
| `min_cluster_size` m | 5 | m >= 2 |
| `min_samples` k | m | 1 <= k <= number of usable points |
| `alpha` | 1 | > 0, finite |
| `epsilon` e | 0 | >= 0, finite |
| `selection` | `Eom` | or `Leaf` |
| `allow_single_cluster` | false | whether the root may be selected |
| `max_cluster_size` | none | for `Eom` |
| `scale_core` | false | whether alpha also divides the core distances |
| `convention` | `Merged` | or `ScikitLearn(Path::Prims)`, `ScikitLearn(Path::Brute)` |
| `search` | `Auto` | how core distances and the spanning tree are found: `Prim`, `Tree` |

A row of coordinates with a NaN gets label -3 and membership NaN; any other row with an infinite entry gets label -2 and membership 0. The rest are the usable points; everything
below is about them, numbered 0..n-1 in input order (`rows` maps back). Fewer than two is the error `TooFewPoints`.

## Definitions
*Distance.* `d(i,j)` is an f64: see "Arithmetic". All statements about ties and heights below are about these computed numbers.

*Core distance.* `c_i` = the k-th smallest of `d(i,j)`, j = 0..n-1, with j = i counted (so k = 1 gives 0).

*Mutual reachability.* For i != j, `r(i,j) = max(c_i, c_j, d(i,j)/alpha)`; with `scale_core`, `r(i,j) = max(c_i/alpha, c_j/alpha, d(i,j)/alpha)`. scikit-learn uses the first in its Prim path (tree
algorithms) and the second in its brute-force path; they are the same for alpha = 1. `ScikitLearn(path)` fixes this choice and ignores the flag.

*Hierarchy.* `P(h)` = the connected components of the graph `r <= h`. They are what the edges of weight `<= h` of any minimum spanning tree connect, so they don't depend on the tree.
- **Merged** (default): one node for each component of `P(h)` that is not one of a smaller height; its children are the components, or single points, it is made of. So a node can have more than two children.
  Children are ordered by their smallest point.
- **ScikitLearn**: binary. Spanning tree edges are taken by weight, equal weights in the order Prim's algorithm (from point 0; the lowest index among equals) found them; each makes a node with children
  (component of the edge's tree end, component of the new point). In the `Brute` path the component of the *previously added* point takes the place of the tree end, as in scikit-learn.
  Of several tree ends with the same weight any one may be recorded: they are already connected by edges of at most that weight that come earlier, so the component is the same.
  This gives the same partitions: see "Proofs", 2.

Nodes have the numbers n, n+1, ... by height, then (Merged) by smallest point, (ScikitLearn) by edge order.

*Condensed tree.* `lambda = 1/height`, inf at height 0 (and for heights so small that 1/h overflows; 0 at height inf). The walk goes breadth-first from the top node, which is cluster n, the root. At a node of cluster C with height h,
call a child big if it has `>= m` points.
- Two or more big children: each becomes a new cluster, numbered in the order met, with the row (C, new cluster, lambda, size); the points of the other children fall out.
- One: it keeps being C; the points of the others fall out.
- None: all points fall out and C ends.

"Fall out" gives the row (C, point, lambda, 1) for each point, in breadth-first order of the child.

*Stability.* `S(C)` = the sum over the rows with parent C of `(lambda - birth(C)) * size`, where `birth(C)` is the lambda of the row that has C as child, 0 for the root, and **inf - inf = 0**.
In `Merged` the rows of equal lambda are added up first (as integers) and then by ascending lambda, so that the f64 result does not depend on the order of the points; in `ScikitLearn` they are added in row order.

*Selection, `Eom`.* From the largest cluster number down, with value V: if C has more than `max_cluster_size` points, or the sum of V over its child clusters is strictly larger than S(C), then C is not selected and V(C) is
that sum (0 without children); else C is selected instead of everything below it and V(C) = S(C). The root takes part only with `allow_single_cluster`. Sums over children: ascending by value in `Merged`, in row order in `ScikitLearn`.
*Selection, `Leaf`.* All clusters without child clusters. The root counts only with `allow_single_cluster`. `max_cluster_size` is not used.

*epsilon > 0.* Let `D(C)` be the height at which C was born (inf for the root). A selected C with `D(C) >= e` stays. Any other is replaced by its first ancestor A with `D(A) >= e`, except that without `allow_single_cluster`
the root is not taken: then the child cluster of the root on the way is. If the root itself is the selection it stays.

*Labels.* The selected clusters are numbered 0, 1, ... by cluster number. A point belongs to the selected cluster that is its parent in the condensed tree or an ancestor of that; to none: label -1, membership 0.
If the root is selected together with others (only in `ScikitLearn`: deviation 5), the points that belong to the root itself get -1 and membership 0, as in scikit-learn; the root keeps its number, which is then the label of no point.
If the root is the only selected cluster, only points that fell out with `lambda >= ` the largest lambda of the rows of the root are labelled, or, with e > 0, at height `<= e`.

*Membership.* `min(lambda_i, L)/L`, L the largest lambda of the rows of the point's selected cluster; 1 if `lambda_i` is inf or L = 0. So a point with finite `lambda_i` in a cluster with L = inf (duplicates) has membership 0.

## Output
`Clustering`: `labels`, `probabilities` (length of the input), `rows`, `core_distances`, `mst` (n-1 edges `(a, b, weight)` of a minimum spanning tree of r), `hierarchy` (nodes with height, children, size; its functions `children` and `size` give `None` for a node that doesn't exist), `condensed` (rows with parent,
child, height, lambda, size), `stabilities` (by cluster number minus n, root first), `selected` (cluster numbers).

## Arithmetic
*Distances.* Euclidean: `sqrt` of the f64 sum of squared differences in coordinate order, if that sum is in `(2^-960, 2^1000)`. Otherwise the differences are divided by a power of two near the largest one first, so there is no overflow or underflow in between.
Minkowski in the same way with `powf`, or repeated multiplication for whole p <= 64, and the root by `powf(1/p)`; Manhattan and Chebyshev directly. If a core distance or an edge of the spanning tree comes out above the largest f64, that is the error `Overflow`; for a matrix, any finite entry whose quotient by alpha does.
Relative error for the exact input, to first order in u = 2^-53, unless the result is subnormal: Euclidean at most `(d/2 + 2) u` (difference u, square 2u + u, d - 1 additions, halved by the root, which adds u), Manhattan `d u`, Chebyshev u. No bound is claimed for Minkowski.
*Heights, core distances and edge weights* are such numbers, chosen by comparisons, without further error (alpha = 1). `lambda` is one more division.

## Guarantees
**Both conventions.** `mst` is a minimum spanning tree of the computed r. At every height the hierarchy gives `P(h)`, which is DBSCAN* at eps = h (points with `c_i > h` single). Every point is in one condensed row. No NaN is produced for usable points.
The `Eom` selection has the largest possible total stability among all sets of disjoint clusters (allowed ones: no root without `allow_single_cluster`, none above `max_cluster_size`, with the size of deviation 3 for the root in `ScikitLearn`), up to the rounding of the f64 sums, before epsilon is applied. The selected clusters are
disjoint, also after epsilon in `Merged`.
*Known limit.* Where a cluster and the clusters inside it have the same total in exact numbers, rounding decides. 0, 2, 5, 7, 13, 15, 18, 20 with m = 2, k = 1: each half has stability 4(1/3 - 1/6) = 2/3, and so have its two pairs together, so exact numbers would keep the halves (2 clusters). The result has 4 clusters;
for the same points times 3 or 7 it has 2, times 0.1 it has 3.

**`Merged` only.** The result is a function of the numbers r(i,j) and the point order; the point order only affects the numbering: permuting the points permutes the memberships and renames the labels, bit for bit, also with ties. (`mst` can be another tree.)
It does not depend on `search`. Multiplying coordinates and epsilon by a power of two leaves labels and memberships unchanged for the Euclidean, Manhattan and Chebyshev metrics, as long as nothing over- or underflows and the sums of squares stay in the range below.

**`ScikitLearn`.** This convention follows scikit-learn 1.9.1's rules on *our* distances. It is not a promise of the same output: scikit-learn's own distances can differ (deviation 10). In the comparisons of RESULTS.md, with points near the origin and of ordinary size, no two equal edge weights
and nothing else under "Deviations", labels were the same and memberships agreed up to rounding. With equal weights, scikit-learn sorts edges with an unstable sort, so its own result is not determined
by its documentation; ours is the stable order. Such results can depend on the order of the points. `Search::Tree` with this convention is the error `Unsupported`.

## Proofs
1. *Any minimum spanning tree gives P(h).* Kruskal's algorithm in an order in which the edges of the given tree come first among equal weights produces this tree, and after all weights `<= h` its components are P(h).
2. *The path of the `Brute` convention.* Let v_0, v_1, ... be Prim's order and w_i the weight with which v_i was added. For s < t, v_s and v_t are connected in the graph `r <= h` iff `h >= max(w_{s+1}, ..., w_t)`, so the path v_0 v_1 v_2 ... with these weights gives the same P(h).
   *Only if:* if some w_i > h with s < i <= t, then every edge between {v_0..v_{i-1}} and the rest weighs at least w_i > h, and v_s, v_t are on different sides. *If:* let a <= s be the largest index with w_a > h, or 0. By the same remark no edge `<= h` joins a point before v_a to one from v_a on. Each v_i, a < i <= t, was added
   by an edge `<= h`, so to one of v_a..v_{i-1}; by induction v_a..v_t are all connected.
3. *The tree search (Boruvka).* In each round every component C gets a lightest edge e_C out of it; these are sorted by weight and added one by one unless their ends are connected already. Claim: this stays inside a minimum spanning tree, also with equal weights. Let e = e_A be added to the forest F, w its weight, K the component of A in F.
   All edges of this round in F weigh `<= w`. Walk through K from A along them. The first edge f_1 leaves A, so it weighs `>= w`, hence w; it isn't e_A, so it is e_C for the component C on its other side, whose lightest outgoing weight is therefore w. The next edge leaves C, so again weighs w and is the lightest one of the component after C; and so on.
   So every component in K has lightest outgoing weight w, e is a lightest edge out of K, no edge of F leaves K, and the usual cut property applies.
4. *Pruning.* A box distance is computed by the same operations as a point distance, which are monotone in IEEE arithmetic, so it is a lower bound of the computed distances. For Minkowski the largest gap, lowered by 2^-40 of itself, is used; this assumes `powf` has relative error below 2^-46; rounding 1/p costs at most 700 u < 2^-43 more, as the sums are between 2^-960 and 2^1000.
5. *Epsilon keeps clusters disjoint (`Merged`).* Siblings have equal D, and D does not grow downwards. Let X, Y be in the result, X inside Y, X != Y, X from the selected S' (inside X), Y from the selected S. If S = Y then S' would be a selected cluster inside the selected Y. So Y was reached by climbing past its child Z towards S, and D(Z) < e. X lies in a child
   of Y, so D(X) <= D(Z) < e. Such an X stays only as a child of the root when the root isn't allowed; then Y is the root, which is not taken: contradiction.
6. *Optimality of `Eom`.* By induction from the leaves V(C) is the largest total of disjoint allowed clusters inside C: either C itself, or the best choices of its children, which are independent.

## Search
`Auto` is `Tree` for `Merged` and d <= 10, else `Prim`. `ScikitLearn` needs the order of Prim's algorithm, so its spanning tree is always found by Prim; only its core distances use the k-d tree, for d <= 10 under `Auto`.

## Errors
`Shape`, `BadMinClusterSize` (< 2), `BadMinSamples` (0 or > usable points), `BadAlpha`, `BadEpsilon`, `BadP`, `NotANumber` (matrix), `Negative`, `Asymmetric`, `Diagonal`, `TooFewPoints`, `TooLarge`, `Overflow`, `OutOfMemory`, `Unsupported`, `Cancelled`.

## Cost
Memory O(n d) beyond the input; no matrix is built. `Prim`: O(n^2 d) time. `Tree`: k-d tree searches, O(n^2 d log n) in the worst case, far less on ordinary data of low dimension. A shape that makes it slow in 2-D: half of the points on a circle, the other half in a tight clump at its centre (20000 points: 1.6 s against 0.1 s for uniform ones; the ratio grows with n). When squares of the distances leave 2^-960 to 2^1000, boxes are bounded by the largest coordinate gap alone, which is weaker by up to sqrt(d).
`Prim` then computes each distance a second time, scaled, and takes about 6 times as long (4000 points in 2-D times 2^510 or 2^-500). This concerns `ScikitLearn`, d > 10 and a forced `Prim`.
The rest is O(n log n). A matrix that is not exactly symmetric is copied: n^2 numbers.
*Cancel.* Loops over distances, tree nodes, edges and rows count their work, in coordinates read for distances, and ask when 2^16 units have been used up; the piece of work begun then is at most 2^16 coordinates, or one distance if d is larger, so there are at most 2^17 coordinates (or 2^16 + 2d) between two requests.
Not interrupted: a single sort or selection (of the edges, of a tree node's points), and single passes over all points, nodes or rows that compute no distances (the copy of the points into columns for `Prim` asks between columns). Measured waits are in RESULTS.md.

## Deviations
From scikit-learn 1.9.1 (each one run, see RESULTS.md):
1. **The default is `Merged`, not scikit-learn's binary tree, and the two differ on ordinary data.** For k > 1 equal heights are normal without any equal distances, because one core distance is the weight of several edges. With default parameters (m = k = 5, 2-D normal data around 4 centres, 100 sets each) the partition differed from
   scikit-learn's in 14 sets of 100 points and 25 sets of 1000 for well separated centres, and in 48 and 62 for overlapping groups; the number of clusters in 1 to 8. Whoever wants scikit-learn's answer must ask for `ScikitLearn`. Smallest example: 6, 4, 4, 5 with m = k = 2: scikit-learn gives 0 1 1 0, and all noise for the reversed order; `Merged` gives all noise for both.
   Label numbers can differ without ties too, since `Merged` orders children by their smallest point.
2. Clusters of duplicates: scikit-learn computes inf - inf = NaN for the stability of a cluster born and ending at lambda = inf, and a comparison with NaN is false, so it keeps such a cluster's ancestors. Here the term is 0 in both conventions. (Seen from its code; in a run on 300 sets with such clusters 1 result differed and 12 raised the KeyError of 8.)
3. `max_cluster_size` with `allow_single_cluster`: scikit-learn takes for the size of the root the sum of the sizes of its child clusters (0 without any), not n. `ScikitLearn` does the same, `Merged` uses n.
4. `Leaf` with `allow_single_cluster` when nothing splits: scikit-learn labels everything noise. `ScikitLearn` too; in `Merged` the root is the leaf.
5. Epsilon: scikit-learn keeps a cluster with 1/lambda >= e but climbs until 1/lambda > e, so for D = e it can select a cluster and its ancestor together. `ScikitLearn` does the same. Malzer and Baum's definition 1 has `>`, their description of Algorithm 1 `lambda <= 1/e`, that is `>=`, used here in both places.
6. A row with finite entries whose sum overflows is an "infinite" row there, and a row with +inf and -inf a "missing" one; here entries are looked at one by one.
7. A non-zero diagonal is refused, and asymmetry above 1e-9 relative (there: above a larger tolerance; below it the matrix is used as it is, here the larger entry counts for both).
8. If one cluster other than the root is selected with `allow_single_cluster`, scikit-learn can raise KeyError, for a point outside it whose lambda passes the test meant for the root. Here such points are noise.
9. With numpy 2.5.1, scikit-learn 1.9.1's epsilon search raises TypeError in many cases; its epsilon results were compared under numpy 2.3.5.
10. Distances. scikit-learn's `brute` path computes Euclidean distances as x.x - 2 x.y + y.y (`pairwise_distances`) and loses digits far from the origin; both paths square without scaling, so distances under- or overflow. Two groups of 20 points at an offset of 1e7 from the origin: `brute` had other labels
   in 50 of 150 sets, at 1e8 in 84; at 1e6 in none, but memberships were off by up to 0.03. `kd_tree` was not affected. For 0, 1, 2.2, 9, 10.1, 11.5 times 1e-170 it calls everything noise; times 1e170 `kd_tree` raises KeyError. Here the distances are those of "Arithmetic", and the labels don't change with offset or scale in these examples.

From the queue entry: it asks for the merged hierarchy "as an option"; here it is the default and scikit-learn's the option, because the result of `Merged` is a function of the distances, and scikit-learn's of the order of the points as well (rates: deviation 1). It asks for an error for asymmetry; here only above 1e-9, since computed matrices are
often not exactly symmetric. The entry's "above it" for epsilon is made precise in 5. Sparse matrices and cluster centres are not part of the entry and not here.
