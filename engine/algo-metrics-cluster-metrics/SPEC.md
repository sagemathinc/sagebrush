# Cluster validity measures

## Input
Labels are any `i64`; only equality matters. n = number of points, K = number of distinct labels, u = 2^-53.
Points are row-major `f64` (n rows, d >= 1 columns), all finite. A distance matrix is row-major n x n, finite, >= 0, with zero diagonal; row i
holds the distances from point i, and symmetry is neither needed nor tested.

Errors, tested in this order: `Length` (shapes don't match, d = 0, or label vectors of different length), `Table` (`from_counts`: an index outside the table), `TooMany` (n > 2^31), `Clusters` (internal
measures need 2 <= K <= n-1), `NotFinite(index)`, `Negative(index)`, `Diagonal(i)`; `Beta` (beta negative, NaN or infinite); `Cancelled`; `Memory` (an allocation failed). No other failure.

## Internal measures
- **Silhouette** (`silhouette`): a_i = mean distance from i to the other points of its cluster (divisor size - 1), b_i = least mean distance to
  another cluster, s_i = (b_i - a_i)/max(a_i, b_i); s_i = 0 in a cluster of one point and when a_i = b_i (also 0/0). Score: mean of the s_i. Distances: Euclidean,
  squared Euclidean, Manhattan, or the matrix. Time O(n^2 d), memory at most two copies of the data and O(n).
- **Calinski-Harabasz** (`calinski_harabasz`): B (n-K) / (W (K-1)), W = sum |x - c(x)|^2, B = sum_k n_k |c_k - m|^2. W = 0 gives 1, also when B > 0.
- **Davies-Bouldin** (`davies_bouldin`): S_k = mean Euclidean distance of cluster k to its centroid c_k; the mean over k of
  max_{l != k, c_l != c_k} (S_k + S_l)/|c_k - c_l|, where an empty maximum is 0. So it is 0 when all S vanish or all centroids coincide.

"W = 0", "S = 0" and "c_l = c_k" are decided exactly: coordinates are summed without rounding (as integers of 2200 bits), so a constant cluster has
exactly its value as centroid, and equality of two centroids is tested on n_l sum_k = n_k sum_l. A coordinate of a centroid is kept as a sum of three
doubles, each the nearest to what the ones before it leave.

## External measures
`Contingency` holds n_ij, a_i, b_j, N; from two label vectors or from counts (repeated cells add up; empty rows and columns are no clusters). N <= 2^31, the range of the
arithmetic: products of two counts, up to N^2, and their differences are formed in 64 bits.
- `pair_confusion`: [[TN, FP], [FN, TP]] over ordered pairs of different points, exact. TP = sum n_ij^2 - N, FP = sum b_j^2 - sum n_ij^2, FN = sum a_i^2 - sum n_ij^2.
- `rand` = (TP+TN)/(all), 1 without pairs. `adjusted_rand` = 2(TP TN - FN FP)/((TP+FN)(FN+TN) + (TP+FP)(FP+TN)), 1 if FN = FP = 0. Both are
  the double nearest to the exact quotient of 128-bit integers (ties to even).
- `fowlkes_mallows` = TP/sqrt((TP+FP)(TP+FN)), 0 if TP = 0.
- `entropies` H(rows), H(cols), `mutual_info`, in nats.
- `homogeneity_completeness_v(beta)`: h = MI/H(rows), c = MI/H(cols), 1 where the entropy is 0; V = (1+beta) h c/(beta h + c), 0 if h c = 0.
- `normalized_mutual_info(mean)` = MI/mean(H, H'), mean one of arithmetic, geometric, min, max; 1 if both partitions are trivial (one cluster), 0 if one is.
- `expected_mutual_info`: E[MI] for random tables with the same margins (Vinh, Epps, Bailey 2010, equation (2)).
- `adjusted_mutual_info(mean, rule)` = (MI - E)/(mean - E); 1 for equal partitions, 0 if exactly one is trivial.
- Empty input (N = 0): pair counts 0, rand, adjusted_rand, h, c, V, NMI, AMI 1; Fowlkes-Mallows, MI, E 0; entropy 1. These are scikit-learn's values, except
  that its MI raises a math error there.

h, c, V, NMI are returned as exactly 1 where they are 1 by structure: h when every column of the table has one entry, c when every row has, V when both hold, for every beta.

### Formulas without cancellation
With e = ab/N and t = n/e - 1, and since sum (n - e) = 0,
  MI = sum n/N log(n/e) = sum_{all cells} e/N phi(t), phi(t) = (1+t) log(1+t) - t >= 0.
An empty cell has phi(-1) = 1, and all empty cells together give (N^2 - sum_{nonempty} ab)/N^2, an exact integer. nN - ab is exact too. All terms are >= 0, so
the relative error stays small also for nearly independent partitions, and MI = 0 exactly for independent ones. phi is computed for -0.6 <= t <= 4 as
t s + 2(1+t)(s^3/3 + s^5/5 + ...), s = t/(2+t).
In the same way E = sum_ij e/N sum_n P(n) phi(n/e - 1), P hypergeometric. The weights start with 1 at the mode and follow the ratio of neighbours in double-double
arithmetic; dividing by their sum replaces the factorials. A tail is dropped when its bound w r/(1-r) phi_max (w the last weight, r its ratio to the next,
which falls away from the mode; phi_max the largest phi on that side) is below 2^-70 of the sum. Cells with equal margins are computed once.

### When MI - E vanishes
MI and E are rounded, so a difference of at most 2^-46 times the larger one can't be told safely from 0 and counts as 0. For mean - E that happens only when it is exactly 0 (DERIVATION.md, section 5). `Rule::Exact` (default): then AMI = 0,
agreement no better than chance; for equal partitions AMI = 1 before that. `Rule::ScikitLearn`: numerator and denominator are kept at least 2^-52 from 0, with their sign,
+ for 0; this is the rule in the queue entry. The two differ by at most 2^-52/|mean - E| unless |mean - E| < 2^-52 too (some cases with `min`): with [0,0,1,1] and
[0,1,2,3] the rule gives 1 for partitions that aren't equal (scikit-learn itself 0.67, from rounding), `Exact` gives 0.

## Accuracy
Derived in DERIVATION.md, in units u = 2^-53, under one assumption: `ln` and `ln_1p` are off by at most one unit in the last place. d = number of columns.

| result | error at most | |
|---|---|---|
| pair counts, table | 0 | |
| `rand`, `adjusted_rand` | correctly rounded | |
| MI / E / entropies / Fowlkes-Mallows | 23 / 31 / 7 / 6 | relative |
| h, c / V / NMI | 31 / 37 / 34 | relative |
| s_i: Euclidean / squared Euclidean and Manhattan / matrix | d + 14 / 2d + 18 / 6 | absolute, for all finite input |
| silhouette score | 2 more than s_i | absolute |
| Calinski-Harabasz / Davies-Bouldin | 2d + 22 / d + 17 | relative, see below |
| AMI, `Rule::Exact` | (24 MI + 32 E + abs(AMI) (14 mean + 36 E))/abs(mean - E) | absolute |

To each but the first two add 4 (M u)^2, M the number of summands (nonempty cells, points, or pairs of different margins): half a u for M = 2^25 = 3.3·10^7, less below it. The bound for AMI needs M <= 2^25 and includes it. The largest errors found, a few u, are in RESULTS.md.
- AMI: if MI - E counted as 0, the answer is 0 and off by at most 2^-45 (MI + E)/|mean - E|. The factor |AMI| matters when the mean is close to E: 1000 points, all but one in one row and all but two in columns of their own, have AMI = -499 with `min`.
- `Rule::ScikitLearn` gives the quotient of its rule for differences MI - E and mean - E with the errors derived there; where one of them is about 2^-52 or changes its sign within its error, no bound for the quotient is claimed.
- Calinski-Harabasz and Davies-Bouldin: stated for data whose nonzero coordinate differences between points and centroids, and between centroids, have a size in [2^-448, 2^448]. Outside of it results are computed with a wider exponent range and stay finite or
  are the overflow of the true value (infinite), without a claimed error: differences below the smallest doubles lose their digits. Whether the result is 0 is still decided exactly, unless the result itself is too small for a double.

## Limits
Cost of the external measures: O(n log n) or O(n) for the table; E costs O(min(a, b, 20 sqrt(N))) steps per pair of different margins.
The cancel callback counts coordinates, terms or points and is asked after about 2^16 of them, also within one distance of points with very many columns. Not interrupted: a sort, and simple passes over the labels, keys or
silhouettes. RESULTS.md has the longest gaps measured; in time they depend on the machine and its load. `from_counts` and the measures without a callback (pair counts, Rand, Fowlkes-Mallows, entropies) take O(cells log cells) time.
Internal measures, extra time: a coordinate in which the means of several clusters agree in all three doubles without being exact (as for clusters {0, 0, 1}) is summed a second
time, once per cluster, and about 600 to 1200 bytes are kept per different mean among them, a column at a time (up to about 1600 bytes per mean at the peak, while the list grows). Means that differ but agree in about 90 bits or more make their clusters be summed again for
every such pair. The silhouette uses a slower path, about 5 to 35 times slower depending on metric, columns and machine (RESULTS.md), for all points as soon as one coordinate other than 0 lies outside [2^-400, 2^400] in size,
unless all lie below 2^-400 and none but 0 below 2^-1000.
For Calinski-Harabasz one of the two means can be that of all points: K means that all agree with it so closely without being equal to it cost K more passes over all data.
The gap statistic is not here (entry). Sampling, as in scikit-learn's `sample_size`, is left to the caller.

## Differences to scikit-learn 1.9.1 (runs in RESULTS.md)
1. Davies-Bouldin: it returns 0 when all S or all centroid distances are below 1e-8 or so, and it loses digits far from the origin. Here the value stays the same up to rounding
   (the bound above) under scaling by powers of two and, when the shifted numbers are exact, under shifts.
2. Calinski-Harabasz with constant clusters: rounded centroids there give a huge number instead of 1 for some values such as 0.1.
3. Silhouette far from the origin and for very large or small numbers: its distances lose digits, overflow or underflow.
4. MI, NMI and AMI near independence; AMI where MI = E exactly, under `Rule::Exact`.
5. beta = 0 and the first partition (the truth) trivial, the second not: V = 0 here, a division by zero (`ZeroDivisionError`) there. With the arguments exchanged both give 0.
