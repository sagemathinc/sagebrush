# al.l-dbscan: DBSCAN with weights and a grid, tree or brute-force range search

## What is computed
Input: `n` points in `d` real coordinates with a metric, or integer points, or a symmetric distance matrix, or symmetric neighbour lists (CSR);
a radius `eps > 0`; `min_samples >= 1`; optional real weights `w` (default 1).

- `N(i) = { j : d(i,j) <= eps }`, a closed ball; `i` is always in `N(i)`.
- `i` is a **core point** iff `|N(i)| >= min_samples`, or with weights iff `W(i) >= min_samples`, where `W(i)` is the sum of `w_j`, `j` in `N(i)`,
  taken without rounding: ten weights of 0.1 reach 1, because the double 0.1 is a little more than 1/10. Weights may be zero or negative, so a neighbour can stop a point being core.
- **Clusters** are the connected components of the graph on the core points with an edge where `d <= eps`. They are numbered 0, 1, 2, ... by their
  smallest core index.
- A non-core point with a core point in `N(i)` is a **border point**; it gets the smallest cluster number among the core points in `N(i)`.
- Every other point is **noise**, label -1.

Output (`Clustering`): `labels`, `core` (ascending), `n_clusters`. It does not depend on the search method.

### Equal to the sequential scan
Take the scan "for i = 0..n-1: if i is an unlabelled core point, give the next number to i and to every unlabelled point reachable through core
points" (Ester et al. 1996, 4.1; the same as `sklearn.cluster.dbscan` 1.9.1). It gives the labels above. Proof: a core point's component is
labelled completely when its first member is met, since a core point of the component can't have been labelled earlier: labels only spread
from core points to their neighbours, and all core points so linked are in one component. So numbers follow the smallest core index. A border
point is claimed by the first cluster expanded that has a core point within eps, which is the lowest-numbered one. The code performs this scan.

## Functions
| function | input | `d <= eps` decided |
|---|---|---|
| `dbscan(points, n, d, &Params, weights, cancel)` | f64 coordinates, row-major | by `Params::arithmetic` |
| `dbscan_int(points, n, d, IntMetric, IntRadius, min_samples, Search, weights, cancel)` | i64 coordinates | exactly |
| `dbscan_matrix(dist, n, eps, min_samples, weights, cancel)` | full symmetric matrix | f64 comparison of the given numbers |
| `dbscan_graph(&Graph, min_samples, weights, cancel)` | CSR neighbour lists, with distances and eps, or without | the same, or every listed pair |

Metrics: `Euclidean`, `Manhattan`, `Chebyshev`, `Minkowski(p)` with finite `p >= 1`, or `p = inf`, which is Chebyshev (`p = 1`, `2` are the
named ones too).

## The arithmetic of `d <= eps`
**`Arithmetic::Exact` (default), Euclidean, Manhattan, Chebyshev.** The answer is the truth for the real numbers that the f64 coordinates and
the f64 `eps` stand for, for all finite input, including differences and squares that overflow or underflow. The computed value `s` is used when it is
clear of the threshold by more than its error bound; otherwise the sign is found in exact integer arithmetic.
*Bound.* With unit roundoff `u = 2^-53`, a sum of `d` squares of rounded differences, added in any order, has relative error at most
`g = k u/(1 - k u)`, `k = d + 2`, while nothing overflows or underflows (each difference 1, squared 2, each product 1, at most `d - 1` additions).
`eps*eps` has relative error `u`. The undecided band is `(2d + 16) u` on each side, more than twice what is needed. Underflow: differences are
first multiplied by a power of two if `eps` is outside `[2^-400, 2^400]`, so that `eps` is in `[1, 2)`; the squares then lose
at most `2^-1074` each to underflow, far below `u`; a difference that overflows is greater than any finite `eps`. Manhattan: the same with `k = d` and no products.
Chebyshev: rounding is monotone, so `fl(x-y) < eps` implies `x-y < eps`, `fl(x-y) > eps` implies `x-y > eps`; only equality needs the exact test.

**`Arithmetic::Rounded`.** Euclidean: `s <= eps*eps` where `s` is the f64 sum of `(x_k-y_k)^2` in the order `k = 0..d-1`;
Manhattan: the f64 sum of `|x_k-y_k|` in that order, `<= eps`; Chebyshev: `max |x_k-y_k| <= eps`, rounded. This is meant to be
close to scikit-learn's trees, but at ties it is not the same (deviation 1). Its faults: for `eps < 1e-162`, `eps*eps` is 0, and for `eps > 1.4e154` it is inf and everything is a neighbour.

**`Minkowski(p)`, other p, either mode: rounded.** `max |x_k - y_k| > eps` (rounded differences) is "no"; otherwise `sum |x_k-y_k|^p <= eps^p` in f64, after scaling
by the power of two that puts `eps` in `[1,2)`. For `p > 512` the terms are `(|x_k-y_k|/eps)^p` against 1. An integer `p <= 512` uses multiplications only,
so for integer coordinates and eps with all powers and sums below 2^53 the answer is exact. For non-integer `p`, and for `p > 512`, `f64::powf` is used, and a pair whose
distance is within rounding of `eps` can go either way, and may do so differently on another platform's `powf`. It still is the same for `(i,j)` and `(j,i)` and for every search method.

**`dbscan_int`: exact.** The radius is `eps^p = num/den` as a rational (`p = 1` for Manhattan and Chebyshev, 2 for Euclidean): for integer points
`sum |x_k-y_k|^p <= num/den` iff `sum <= floor(num/den)`. An intermediate over `u128` is larger than any threshold. All i64 values are allowed.

## Why the search methods agree
Every method applies the same pair test, and skips it only when its answer is known:
- *Tree.* For a box `[lo,hi]` and a query `x`, the same operations in the same order on the coordinate gaps to the box give a lower bound `L`, and on
  the largest gaps an upper bound `U`. IEEE subtraction, multiplication and addition are monotone, so `L <= s(x,y) <= U` holds for the *computed* `s` of
  every `y` in the box, without a tolerance. `L` above the band: no point is a neighbour; `U` below it: all are.
  For Minkowski only `max gap > eps` is used, which is part of that pair test. A box of equal points is decided by one of them.
- *Grid* (d <= 3). The cell number `floor(fl(fl(x-min)/side))` is monotone in `x`; cells are taken from that of `x - r` to that of `x + r`, with `r`
  a little larger than `eps`, so that a neighbour's coordinates are always inside.

`Search::Auto` uses brute force for few points or d > 16, otherwise grid (d <= 3) or tree. Where the cells are crowded it takes the tree instead: if the first pass is
certain to need more than 2048 pair tests per point on average, or when the grid has done about that many in both passes, and then the work starts again; the result is the same. An explicit `Search::Grid` that can't be used (d > 3, a coordinate range
that overflows, integer points, `Rounded` Euclidean with `eps` outside `[2^-400, 2^400]`) is the error `GridUnsupported`; Auto takes the tree there.

## Errors (values, never panics)
`Shape` (lengths, d = 0 with n > 0, bad CSR), `BadEps` (<= 0, NaN, inf, a zero numerator or denominator), `BadMinSamples` (0; or above 2^53 with weights), `BadP`, `NonFinite`
(coordinate, distance or weight), `Negative` (a distance), `Asymmetric` (a pair whose two values differ, or of which only one is listed), `Diagonal` (non-zero `d(i,i)`), `Duplicate` (a
CSR index listed twice in a row), `TooLarge` (n >= 2^32 - 1, or a size product overflows), `OutOfMemory`, `GridUnsupported`, `Cancelled`.
`n = 0` and all-noise results are valid. In CSR the diagonal may be left out; the point is counted in its own ball exactly once either way.

## Cost
Memory `O(n d)` beyond the input (CSR: `O(n + nnz)`); neighbourhoods are never stored, apart from the one being summed with weights that are not integers
(or whose absolute values add up to 2^53 or more).
A first pass finds the core points; without weights a count stops at `min_samples`. The second is the scan above; each point is claimed once.
Time: `O(n^2 d)` in the worst case. For d >= 3 and Euclidean distance there is a lower bound of `n^(4/3)` in the
literature, under assumptions on the complexity of the Hopcroft problems (Gan and Tao, as reported in Schubert et al. 2017, section 3), so nothing better than that is claimed.
Real weights cost the whole size of every ball, with any search: n equal points take `n^2`. A ball's weights are added in f64; only if that sum is
within its error bound of `min_samples` are they added once more, as integers.

Work is counted in units of one coordinate or one list entry, in the set-up and in both passes, and `cancel` is asked about once per 2^16 units. A long sort (the points
by cell) is parted at its median first, and asks between the parts. These pieces are *not* interrupted: checking the input (coordinates, distances,
weights, the CSR arrays), allocating and filling arrays, parting a long slice at its median (in a sort, or in a node of the tree; at the root all points), counting the cells, adding the
weights at the end of the tree's set-up, going through one set of equal points in the tree, copying a part of the tree that lies inside a ball, one row of a matrix or graph, collecting the core
points at the end. As wasm in node the longest wait was 61 ms, with 2 million points in two dimensions.

The grid reserves its table of near cells at once, 8 * 3^(d-1) bytes for each cell that has points, so that the memory a call needs is known beforehand.

## Deviations
From scikit-learn 1.9.1; each was run side by side, on 800 random sets and 2400 lattices.
1. By default `Exact` instead of rounded comparison. Example: (0.6, 0.8) as f64 has a squared length above 1, so it isn't in the closed unit ball at 0, though
   the rounded sum is exactly 1. `Rounded` puts them in one cluster, as scikit-learn does. But no mode gives scikit-learn's labels at all ties: its three searches round in different ways and disagree with each other there. On small lattices of step 0.1
   `Rounded` differed from `ball_tree` in 29 and from `kd_tree` in 6 of 2400 sets.
2. scikit-learn adds the weights of a ball with `numpy.sum`, rounded, in the order in which its search returns the neighbours. So real weights whose sum is within rounding of `min_samples` can give another
   core set there, and it can depend on `algorithm`. Here the exact sum decides.
3. An asymmetric matrix is refused; scikit-learn accepts it.
4. A non-zero diagonal is refused; scikit-learn accepts it, and a point can then be missing from its own ball.

From the queue entry: none in the results. The entry leaves the distance arithmetic open; the choice is above.

## Not proved
Speed; the last-bit behaviour of `powf`; anything about how sensible the clusters are.
