# al.l-kde-meanshift: kernel density with certified bounds, and mean shift

Notation: u = 2^-53. "Exact" means: in real numbers, on the doubles given.
Points x_1..x_n and queries q lie in R^d, |.| is the Euclidean norm.

## What our own code already had
`lib/statistics.py` (`kde`, `kde_random`: one dimension, Python standard
library interface) and `lib/scipy/stats.py` (`gaussian_kde`: Gaussian kernel, covariance bandwidth,
direct sum, Python). Nothing in Rust under `engine/`; no multivariate kernels other than the
Gaussian, no tree, no error bounds, no mean shift. This pack adds those.

## 1. Density

    f(q) = (1/W) sum_i w_i C_d h^-d k(|q - x_i| / h),    W = sum_i w_i.

| kernel | k(r) | support | 1/C_d |
|---|---|---|---|
| gaussian | exp(-r^2/2) | all r | (2 pi)^(d/2) |
| tophat | 1 | r < 1 | V_d |
| epanechnikov | 1 - r^2 | r < 1 | 2 V_d/(d+2) |
| exponential | exp(-r) | all r | d! V_d |
| linear | 1 - r | r < 1 | V_d/(d+1) |
| cosine | cos(pi r/2) | r < 1 | d V_d I_(d-1) |

V_d is the volume of the unit ball (V_0 = 1, V_1 = 2, V_d = V_(d-2) 2 pi/d) and
I_m = int_0^1 r^m cos(pi r/2) dr. Each constant is 1/(d V_d int r^(d-1) k(r) dr), so each kernel
integrates to 1. Two integrations by parts give, with a = pi/2,
I_m = (1/a - I_(m+2)) a^2/((m+1)(m+2)); it is run downwards from a large m, where an error is
multiplied by a^2/((m+1)(m+2)) in each step.

The exponential kernel is **not** cut off at r = h. (`entry.json` can be read as cutting it; the
reference KernelDensity does not, and its constant is the one for all of R^d.)

Weights: finite, >= 0, not all 0. Points of weight 0 are dropped. Integer weights mean repetition.

### Result
`Kde::eval(q, atol, rtol)` returns
- `lo <= f(q) <= hi` and `log_lo <= ln f(q) <= log_hi`, rounding errors included;
- `log_density`: the logarithm of the middle of the interval (up to rounding), inside the log bounds (exception: see "very far" below);
- `tolerance_met`: true only if hi is finite and hi - lo <= atol + rtol f(q) is certain for the doubles `lo` and `hi` returned. It says
  nothing about the logarithmic bounds. So where the density under- or overflows a double it is mostly false for a relative tolerance, however
  narrow the logarithmic bounds are. False does not prove that the interval is too wide;
- `points`: how many kernel values were computed.

For the four kernels with bounded support and atol = 0, both log bounds are -inf exactly when no point of positive
weight has |q - x_i| < h. (With atol > 0 an unopened node may leave a small positive `hi` there.) This is decided in exact arithmetic when floating point cannot decide.
A log-density stays finite where the density itself underflows; then `lo` = 0 and `hi` is tiny.
**Very far:** for a Gaussian or exponential whose nearest point has a computed exponent of 1e150 or more the log bounds are just [-inf, -1e149], and
`log_density` is some number between them, not an approximation (it is -1.8e308 where the squares overflow).

### Method
k-d tree (median split of the widest side, tight boxes, leaves of at most 32 points). For a node of
weight w and box distances dmin <= dmax the contribution lies in [w K(dmax), w K(dmin)]
(Curtin et al. 2013, section 8, with a tolerance per point; they name Gray and Moore 2003, which we could not read, as the origin). Nodes are visited
depth first, nearer child first. Let D, L, G be the weight, lower sum and gap sum so far. A node with lower
part l and gap g is taken unopened only if

    G + g <= atol' (D + w) + rtol (L + l),          (*)

otherwise it is opened, and a leaf is summed point by point (gap 0).
**Proof of the tolerance.** (*) is an invariant: a leaf raises only the right side. At the end D = W, so
G <= atol' W + rtol L, and L <= the true sum. Dividing by W: the gap is at most atol + rtol f(q). QED.
(atol' is atol in the units of the sum.) The proof is about the gap G in real arithmetic. The program uses 0.99 of both tolerances, which leaves some room for rounding, and then
measures the interval it returns: `tolerance_met` is computed from the final `lo` and `hi`, each step rounded to the safe side. If the
tolerance is below the rounding allowance the flag is false, always so for atol = rtol = 0 unless hi = 0.
Unlike the per-node rule of Curtin et al. this lends unused tolerance to later nodes, and unlike
subtracting node bounds it only ever adds, so nothing cancels.

atol = rtol = 0 is the direct sum, except that rtol is never taken below 2^-55: the gap this allows is
at most u/4 of the sum, is included in the bounds, and lets far nodes be skipped.

Exponentials are summed as exp(t_0 - t_i) with t_0 the exponent of the nearest point (log-sum-exp with a
shift: Blanchard, Higham and Higham 2021, Algorithm 4.1).

### Why the bounds hold with rounding
Only +, -, *, / and sqrt of IEEE arithmetic are used, whose errors are at most u each; exp, ln and
cos are our own (src/fmath.rs). The accounting:
1. Squared scaled distance t = |q-x|^2/h^2: relative error at most (d+6)u (a subtraction, a square,
   d-1 additions of nonnegative numbers, two operations for h^2 and the quotient). Rounding is monotone, so the box
   distances computed with the same operations bound the computed distances of the points in the box.
2. exp(-x), 0 <= x <= 708: relative error at most 8u (reduction by a two-part ln 2, Taylor polynomial of
   degree 13 on |r| <= 0.35 with remainder under 0.05u). The error of the argument adds (d+7)u x and,
   for the common shift, (d+7)u t_0, which is added to the logarithm at the end. x > 708 counts as
   [0, exp(-708)].
3. Bounded kernels: absolute error of k at most (2d+24)u, tophat 0.
4. Sums: a leaf (at most 32 products) relative 33u; leaves are added with compensation.
5. C_d: relative error at most (4d+40)u. This is checked for all 6 x 64 constants up to d = 64 against mpmath
   (check/check.py). Beyond, the same operations go on, each with an error of at most u (mantissa and exponent apart, so
   that nothing under- or overflows); tests/many_dimensions.rs has constants up to d = 170 and densities up to d = 2^21.
6. ln y: a first value z from the library is corrected by our exp: with y exp(-z) = 1 + s,
   ln y = z + ln(1+s). A bad library value can only widen the bounds, never falsify them.

7. The step from ln f to f: exp(-t_0) is taken for t_0 up to 2^20 max(1, d/64); beyond, f is below every double, as h^-d <= 2^(990 d)
   and C_d <= 1. For t_0 > 2^20 the reduction in it rounds, an error of at most t_0 u in the exponent. The error of the exponent
   can pass 0.01 for d > 64: then the upper bound is multiplied by its exponential, the lower one by 1 minus 1.01 times it.

The constants in the program are at least as large. With S the shifted sum and t_i the exponents, the half width of the bounds of f is, relative
to f and in units of u, 6d + 150 + 20 + R/S + 1.01(d+8) t_0; that of ln f = l - t_0 is 6d + 150 + R/S + (14 + 4|e| + 4|l|) + (d+8) t_0 + 2(|l| + |ln f|), e the binary exponent
of exp(l). For points summed one by one R = 45 S + (d+8) sum w_i (t_i - t_0) exp(t_0 - t_i) for the Gaussian and the exponential, R = 45 S for the tophat and
R = 45 S + (2d+24) (weight of the points within h) for the others; a node taken unopened counts 100 in place of 45. tests/fixed_values.rs holds the program to these widths.
This is a hand proof, not a machine-checked one.

**Weak spot.** For bounded kernels item 3 is absolute. If every point that reaches q lies just inside the
edge of its support, the bounds are right but relatively wide, and `lo` may be 0. Nothing better is claimed.

### Cost
Building O(n d log n) time; about 18nd + O(n + d) bytes (the points are kept twice, and up to 2nd are reserved for the boxes). A query is O(n d) at worst (zero tolerance and a wide Gaussian).

### Rules for h
`scott`: n^(-1/(d+4)). `silverman`: (n(d+2)/4)^(-1/(d+4)). As in KernelDensity there is **no** scale
factor of the data, while scipy.stats.gaussian_kde multiplies the covariance of the data by the square
of this number. In one dimension without weights the two agree when KernelDensity gets h = factor * std(ddof=1).
Plain powers in floating point, no error bound.

### Leave-one-out likelihood
`loo_grid(points, weights, kernel, grid)`: for each h, score(h) = sum over points i of positive weight of ln f_(-i)(x_i),
with f_(-i) the density of all other points (total weight W - w_i). The sum over i is not weighted.
Each score comes with bounds. `best` is the first index with the largest `score`, or None if all are -inf.
`separated` says that the bounds prove it is the only maximum; without it `best` is not certain.
`score` is the sum of the `log_density` values, so it has their weak spots: it can be off by several units when a point's only neighbours lie just inside the edge
of the support, and it is no approximation when a term is "very far". A sum below -1.8e308 is reported as -inf, though the true score is finite; its upper bound stays finite. Needs two points of positive weight (else `ZeroWeight`).
An empty grid gives empty lists, `best` = None and `separated` = false.

### Sampling
`sample(uniforms, normals)`: point i is chosen by the uniform number v in [0,1): floor(v n) without
weights, else the first i with w_1+..+w_i > v W, products and sums in floating point (a point of weight 0 is never chosen). Gaussian: x_i + h z. Tophat: x_i + h z P(d/2, |z|^2/2)^(1/d)/|z|,
P the regularised lower incomplete gamma function (DLMF 8.7.1), which has the uniform law because |z|^2/2 has
distribution function P(d/2, .). For d > 64 its series is summed by logarithms. z = 0 gives x_i. Other kernels: error `Unsupported`, as in the reference.
A uniform number outside [0,1) or NaN: error `BadParameter`. A sample that is no finite double: error `Range`.
Accuracy here is ordinary floating point, tested but not certified.

## 2. Mean shift, flat window
B(m) = {i : |x_i - m| <= h}, decided exactly for the doubles m, x_i, h. M(m) is the mean of B(m), each coordinate
summed in double-double arithmetic, divided by the count and rounded to a double.
From a seed m: repeat { if B(m) is empty, stop with count 0; c = #B(m); m' = M(m); m <- m';
stop if |m' - m_old| <= 1e-3 h or `max_iter` rounds are complete }. As in the reference, `max_iter` = k allows k+1 means, and c
is the size of the last window averaged, not of the window around the final m.
`iterations` is the largest number of completed rounds of any path (0 if every first step is short), as `n_iter_` in the reference. `unconverged` counts the seeds
whose path `max_iter` ended although its last step was longer than 1e-3 h; their end points take part like the others.

Seeds: all points, given ones, or bins: the distinct round(x/h) (halves to even) times h, of the bins with at least
`min_count` points; all points if there are as many such bins as points. `min_count` = 0 is `BadParameter`.
An empty list of given seeds, or no bin with enough points, gives `NoSeedReached`.

Modes: end points with c > 0, sorted by (c, coordinates) decreasing. Going down the list, an end point is
kept unless it is within h (<=, exact) of one kept before. Hence kept modes are pairwise more than h
apart. Labels: the nearest mode, smallest index if tied (exact), or -1 on request if it is farther than h (exact).

**Order of summation.** The sum over B(m) is defined by recursion on the tree: (left part) + (right part), an
empty part being skipped, points in tree order in a leaf. A node wholly inside uses the stored value of the same recursion.
So M(m) depends on the *set* B(m) only: two seeds with the same window get the same mean, bit for bit.

**Convergence, in real arithmetic.** The Epanechnikov kernel is the shadow of the flat one: M(m) - m is a positive multiple of the
gradient of the Epanechnikov density at m, where that exists (Comaniciu and Meer 2002, eq. 19), and their Theorem 1 says that this density
does not decrease. Directly: let E(y) = sum_i max(0, 1 - |x_i-y|^2/h^2) and g(y) the same sum over B(m) without the max. Then g <= E
everywhere, g(m) = E(m), and g(M(m)) - g(m) = c |M(m) - m|^2/h^2 with c = #B(m). So E grows by at least that much in each step, and since there are finitely many
windows, hence means, the path stops at a fixed point after finitely many steps. A fixed point need not be a maximum of E.
Also B(M(m)) is not empty if B(m) is not: the sum of |x_i - y|^2 over B(m) is least at y = M(m), so some x_i is within h of it.
For rounded arithmetic these statements are tested, not proved; a path that rounding leads to an empty window would be dropped, as in the reference.
Nor is it proved that a path ends without the help of `max_iter`; with a very large `max_iter` use the cancel function.

### Bandwidth estimate
Mean over the points of the distance to the k-th nearest point, itself included, k = max(1, floor(quantile * n)), the product
rounded to a double first, as in the reference (so 0.3 and n = 10 give k = 3, although the double 0.3 is below 3/10). The usual quantile is 0.3.
Ball radii are carried from one point to the next: |r_k(x) - r_k(y)| <= |x - y|. The bracket so obtained is verified
by counting, and thrown away if it fails, so the k-th smallest computed distance is found in any case.
Distances are measured in units of the largest coordinate; each has a relative error of order (d+6)u, but one below about 2^-500 of that
unit may be lost to underflow, an absolute error of that size. (If all coordinates are subnormal the unit is 2^-1023.) The result is rounded to a double, which costs
up to 2^-1074 in the subnormal range.
**Cost:** no bound better than O(n^2 d) is claimed, and it is quadratic in practice for uniform points in d = 5 and for many equal points (RESULTS.md).

## 3. Mean shift, Gaussian window (extension)
m <- sum x_i e_i / sum e_i, e_i = exp(-|x_i - m|^2/2h^2). The Gaussian is its own shadow: M(m) - m = h^2 grad ln f(m), f the Gaussian density of section 1.
Stops at the first m with |M(m) - m| <= tol h and returns that m, so |grad ln f(m)| <= tol/h up to
rounding, or after `max_iter` moves (`unconverged` counts those seeds; `iterations` is the largest number of moves of any path). Points whose exponent is more than 60 + ln n above the smallest are left out. A seed whose own smallest exponent is not below 1e150 is dropped.
If the smallest exponent is above 1000 (a seed about 45 h or more from all points), differences of rounded exponents would be noise. The numbers
|x_i - m|^2 - |x_p - m|^2, x_p the nearest point, are then computed exactly and rounded once, and the mean is taken relative to x_p. Below 1000 the error of a difference is of the order 2000(d+8)u.
 End points are sorted
by ln f(m), then coordinates, and thinned as above with radius h. `log_density` has no error bound. **Not claimed:** that the end points are maxima, or that two true modes closer than h are both reported.

## 4. Input range and errors
1 <= d <= 2^26 (the limbs of the exact comparisons could overflow from 2^27 on); 1 <= n <= 2^32 - 2 (points and nodes are numbered by u32). Else only memory limits. Coordinates finite, at most 2^990 in size. h in [2^-990, 2^990]. For bin seeds, x/h and
round(x/h) h must stay in range as well. The binary exponents floor(log2 w) of the
positive weights may differ by at most 899 (so a ratio up to 2^899 is always accepted, one of 2^900 or more never). The aim is n up to 1e5, d <= 5; larger d is
correct but the tree gains little.

atol and rtol may be any numbers >= 0, infinity included (the bounds still hold). `quantile` lies in [0,1].

Errors, all values of `Error`: `Empty`, `Shape`, `NotFinite`, `Range`, `BadBandwidth` (h <= 0 or NaN), `BadWeight`, `ZeroWeight`, `BadTolerance`, `BadParameter`,
`TooLarge` (more than the sizes above, refused before any array for the points is allocated; or no memory for an array that grows with the points, bins, seeds, modes, queries or grid), `NoSeedReached` (no point within h of any seed), `Unsupported`, `Cancelled`.
A cancel function is asked after at most 4096 units of work; a node visited and a point looked at in a leaf are at least 1 + floor(d/64) units each. Sorts and selections of more than 65536 rows go piece by piece and ask in between. Every query,
every seed and every sample costs at least one unit, also when the root settles it. Not interrupted: single passes over all points, bins or seeds. `scott`, `silverman` and `norm_const` have no cancel function; `norm_const` takes O(d).
Labels are slow when many points are at (nearly) the same distance from many modes: each such pair is compared exactly.
No `unsafe`. No panic is known; the tests try 30000 wild inputs. The module `fmath` is public only so that check/ can measure it; its functions do not panic outside
their documented arguments, but return meaningless numbers there.

## 5. Where we differ from scikit-learn 1.9.1, and why
1. **Cosine kernel, even d.** The reference's constant is wrong: its density integrates to 0.363 for d = 2, and it gives NaN for d = 4, and 0.0045 for d = 6.
   Its recurrence takes I_1 = 1/a where I_1 = 1/a - 1/a^2 (integrate r cos(ar) by parts once). RESULTS.md has the integrals.
2. Bin seeds are doubles; the reference rounds them to single precision.
3. Windows are decided exactly, so a point at distance h up to rounding can be treated differently.
4. Equal end points with different counts: the reference keeps the count of the last seed, we keep the largest. Our modes do not depend on the order of the seeds.
5. Where no point is within h, the reference can return a finite log-density (the largest seen is about -31) left over from subtracting node bounds; we return -inf.
   Far out in the tail of a Gaussian the reference can also be badly wrong, even with its default tolerances (atol = rtol = 0). With
   `g = numpy.random.default_rng(1); P = g.normal(size=(200,5)); Q = 2*g.normal(size=(200,5))` and h = 0.3, row 164 of Q has ln f = -139.145085259 (50 digits); we return
   that, the reference -64.4975. With seed 2, row 159: -130.264603056 and -66.7227.
   (Of the 200 rows of each, the reference is off by more than 1 in 20 and 14.)
6. Bounds are returned, with rounding included; the reference returns only the middle.
7. Sampling: a point of weight 0 is never drawn (the reference can draw a leading one when v = 0).
8. A bandwidth estimate of 0 (all points equal) is returned as 0; using it as h is `BadBandwidth`.
