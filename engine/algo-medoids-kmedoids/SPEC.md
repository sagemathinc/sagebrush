# k-medoids

Choose k of n points (medoids) with small TD(M) = sum_i w_i min_{m in M} d(i, m). d(i, j) is the cost of serving point i from medoid j.

## Input
- `Problem::new(d, n, weights)`: d is n x n, row-major, d[i n + j] = d(i, j); f64 or i64; finite, >= 0, zero diagonal (-0.0 is 0). It need not be symmetric or a metric.
  Weights f64 or i64, finite, >= 0, or none (all 1).
- `distances(points, d, metric)` makes the matrix (f64) for Euclidean, squared Euclidean, Manhattan or Chebyshev distance. With `SquaredEuclidean`, TD is a sum of squares.
- `line(x, weights, k)`: points on a line with d(i, j) = |x_i - x_j|, no matrix; n < 2^32 (its tables hold u32), and a table of k n of them.
- `Start`: `Build(k)`, or `Given(medoids)` in the caller's order. 1 <= k <= n.

## Exact decisions
Every f64 is a whole multiple of a power of two. TD, its changes and all sums that are compared are whole numbers in a common unit, 128, 384 or 4352 bits wide, whichever holds
at least twice the largest possible |sum|. Nothing in them is rounded, so **every comparison, tie and stop is that of the exact sums of the numbers given**. The entry asked for a rounding margin for doubles; none is needed.
What this doesn't do: the entries of D are taken as they are. 0.1 + 0.2 and 0.3 differ, so data in decimals has fewer ties than on paper; pass whole numbers (i64) if ties matter.
The same holds for the rounding in `distances`: two distances that are equal on paper can differ in the last digits, and that decides.

## Methods
| Method | Rule |
|---|---|
| `build` | The first medoid has the least total distance; then always the point that lowers TD most, also if that is by 0. Ties: smallest index. Returned in the order chosen. |
| `pam` | Finds the exchange (medoid, other point x) with the least TD and makes it, while that lowers TD. Ties: smallest x, then smallest position of the medoid in the current list, where a new medoid takes the place of the one it replaces. O(k n^2) a round. |
| `fast_pam1` | The same swaps, O(n^2 + k n) a round. |
| `faster_pam` | Looks at x = 0, 1, ..., n - 1, 0, ...; if the best exchange for x (ties: smallest position) lowers TD, makes it at once. Ends when every other point has been tried in vain since the last swap (or every point, if there was none). |
| `alternate` | Each point joins its nearest medoid (ties: smallest medoid index; a medoid is in its own cluster). In each cluster the member with the least total cost of serving it becomes the medoid; the old one stays unless another is strictly better, then the smallest index. Repeats until nothing changes. |
| `exact` | The optimum; of several the lexicographically smallest set. Branch and bound, at most `max_nodes` nodes, else `NodeLimit` and no result. Exponential time in the worst case. |
| `clara` | `build` and `fast_pam1` on each of the caller's samples (ties by index in the full data, whatever the order of the list); the set with the least TD on all points, ties: first sample. Also returns that sample's number. |
| `line` | An optimum, in O(k n log^2 n) operations on sums; which one of several is not specified. |
| `evaluate`, `gap` | Labels and TD of given medoids; the gap below. |

`max_swaps` and `max_rounds` may be `u64::MAX`; the methods still end, but no useful bound on the number of swaps is known.

## Output
- `medoids`, ascending. `labels[i]`: position in `medoids` of the nearest one; ties: the smallest. With points at distance 0 a medoid's own label can be another medoid.
- `td`: exact TD rounded once, to nearest, ties to even; infinity if it rounds above the largest double. `td_int`: exact TD if everything given was i64 (or no weights) and TD < 2^127.
- `swapped`: how many swaps were made. `swaps`: removed, added, TD after it, only the first ones if `list_swaps` says so (their number has no useful bound, so a caller with a bound on memory needs that); for `clara` the winning sample's, with the sample's TD. `alternate` lists none.
- `passes`: rounds of `pam` and `fast_pam1` (the last one without a swap included); for `faster_pam` passes over all points, medoids included, in which at least one was looked at (so 1 for k = n); rounds of `alternate`, the last one
  included; nodes of `exact`, a measure of its work: the number of partial and complete sets its search entered, for use with `max_nodes`; else 0.
- `status`: `SwapOptimal`: no exchange of one medoid for one other point lowers TD (the optimum may be lower). `Stable`: another round of `alternate` changes nothing; an exchange may still lower TD.
  `Optimal`. `Evaluated`: nothing is claimed (`evaluate`, `clara`). `Limit`: the limit was reached and an improvement was at hand; for `clara` in the winning sample.
- `gap`: per point 1 - d1/d2, d1 and d2 the distances to the nearest and second nearest medoid, 1 if d1 = 0 or k = 1; relative error at most 4 u, u = 2^-53. `mean`: weighted, relative error at most
  (2 n + 10) u or absolute error at most 2^-1000; `None` if all weights are 0.

`distances`: relative error at most (d + 4) u, Chebyshev u, plus at most d + 1 units of the smallest subnormal; relative to the exact distance of the coordinates given, so offsets such as 1.7e12 don't matter.
Whole coordinates give exact results where squares and sums stay below 2^53, and the correctly rounded root.

## Proofs
- `fast_pam1` = `pam`: Schubert and Rousseeuw 2021, appendix A, equation (11) = (4) for every exchange; here both sides are exact, and both take the smallest x, then the smallest position. For k = 1 there is no second
  medoid; with its cost set to 0 and its distance to infinity the removal of the medoid counts as -w d1, and each point adds its cost of the candidate: the exact change again.
- End: each swap, and each round of `alternate` with a change, lowers the exact TD, and there are finitely many sets. In `alternate` clusters are disjoint and contain their medoids, so the medoids stay different.
- `SwapOptimal`: at the end each point that is no medoid was tried against the current medoids, since the last swap changed them.
- `exact`: choosing the points still missing from j, j + 1, ... gives at least the TD with all of these as medoids. A branch is cut if that exceeds the best TD known, or equals it once a set with that TD was found; sets are visited in
  lexicographic order, so the first optimal one is kept.
- `line`: sorted, the points of an optimal solution form k runs, each served by a weighted median of the run. Let c(a, b) be the least cost of the run from a to b. For a <= b <= e <= f:
  c(a, e) + c(b, f) <= c(a, f) + c(b, e). Let z serve a..f and y serve b..e. If z <= y, serve a..e by z and b..f by y: the right side is larger by the sum over the points after e of
  w (|x - z| - |x - y|) >= 0, as z <= y <= x. If z > y, serve a..e by y and b..f by z, in the same way. So the first best cut never moves left when the end moves right, and divide and conquer over the ends finds it.
- `distances`: each difference, square and addition of terms >= 0 has a relative error of at most u; sums of squares outside [1e-280, 1e300] are redone with the differences scaled by 2^600 or 2^-600.

## Errors
`BadShape`, `BadK`, `NotFinite`, `Negative`, `Diagonal`, `BadIndex`, `Repeated`, `BadSample` (no sample, or one with fewer than k points), `TooLarge` (`line` with 2^32 points or more), `Overflow` (a distance above the largest double), `NodeLimit`,
`OutOfMemory`, `Cancelled`. Arrays that grow with n or k are requested fallibly. Memory besides the matrix: O(n + k) sums, 16 n words if d is not symmetric; `exact` 8 n (n + k + 2) bytes; `line` 4 k n bytes; `clara` a copy of the largest sample's matrix.

## Cancel
The callback is polled at the start and then about every 2^18 steps, also in the sort of `line` and inside a distance of more than 2^20 coordinates.
No size is refused for the time it takes: `line` needs about k n log2 n sums (with 128 bits some 0.13 microseconds each), `exact` can take exponential time.

## Not included
Random starts (pass `Given`), silhouettes other than the medoid gap, CLARANS, CLARA without a full matrix, parallel runs.
