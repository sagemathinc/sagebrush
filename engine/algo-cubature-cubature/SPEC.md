# quad.cubature: adaptive cubature on boxes and simplices

## What exists already
`lib/scipy/integrate.py` has `quad`, `dblquad`, `tplquad`, `nquad` (nested one-dimensional quadrature). This crate is behind its `cubature` (`engine/algos-cubature/src/cubature.rs`, `lib/_packs/cubature_cubature.py`); before it there was no Genz-Malik, Grundmann-Moeller or globally adaptive cubature in `engine/` or `lib/`.

## What is computed
For f: R^n -> R^m, an approximation of the integral of f, with an error estimate for each component:
- `integrate_box(f, m, a, b, options, cancel)`: over the box with corners a, b. A limit may be infinite. Each side with a_i > b_i changes the sign. A side with a_i = b_i gives 0 without calling f.
- `integrate_simplices(f, m, n, vertices, options, cancel)`: the sum over a list of n-simplices (triangles n = 2, tetrahedra n = 3). Volumes are positive whatever the orientation; simplices of volume exactly 0 are skipped.
- `simplex_volume(n, vertices)`. A volume below the range of f64 is rounded to a subnormal number or 0.

f gets blocks of at most 4096 points and writes m values for each. `pointwise` adapts a function of one point.

## Rules
Q is the high rule, q the low rule on the same points; a region has estimate Q and difference |Q - q|.

| rule | n | points | degrees |
|---|---|---|---|
| Genz-Malik (default for n >= 2) | 2..31 | 1 + 2n(n+1) + 2^n | 7 and 5 |
| product of Gauss-Kronrod 15 (default for n = 1) | 1..8 | 15^n | at least 23 and 13 in each variable |
| product of Gauss-Kronrod 21 | 1..7 | 21^n | at least 31 and 19 in each variable |
| Grundmann-Moeller, s >= 1, default 3 | 1..22 | C(n+s+1, s) | 2s+1 and 2s-1 |

The bounds are those of the arithmetic. On boxes a rule has fewer than 2^32 points, the range of `usize` on wasm32. On simplices 22! is the last factorial that is an f64, and s goes as far as the weights' numerators and denominators are exact in 128 bits: `largest_s(n)`, 12 for n <= 2, 11 for n = 8, 10 for n = 22.

Genz-Malik on [-1,1]^n: the centre; one coordinate +-sqrt(9/70); one coordinate +-sqrt(9/10); two coordinates +-sqrt(9/10); all coordinates +-sqrt(9/19). Weights as fractions of the volume:
degree 7: (12824-9120n+400n^2)/19683, 980/6561, (1820-400n)/19683, 200/19683, 6859/19683/2^n;
degree 5: (729-950n+50n^2)/729, 245/486, (265-100n)/1458, 25/729, 0.

Grundmann-Moeller, d = 2s+1: for i = 0..s and all integer beta >= 0 with |beta| = s-i, the barycentric point (2 beta_j + 1)/(d+n-2i) has weight n! (-1)^i 2^(-2s) (d+n-2i)^d / (i! (d+n-i)!) of the volume. Level i of the rule for s has the points of level i-1 of the rule for s-1, so the low rule needs no new points.

## Algorithm
1. Apply the rule to the starting regions (the box cut at `points`, or the simplices).
2. Stop when the goal is met. Otherwise bisect the region with the largest error estimate, apply the rule to both halves, repeat. Of equal errors the region with the smaller number is taken; the half with the lower limits (in a simplex: the one that keeps the first vertex of the edge) keeps the number of its parent, the other one gets the next free number.

**Direction.** Genz-Malik: the side with the largest |f(+-s3) - 7 f(+-s2) + 12 f(0)|, sums over both signs, s2^2 = 9/70, s3^2 = 9/10; this fourth difference is 0 for cubics. Gauss-Kronrod: the side with the largest difference between the Kronrod and the Gauss rule applied in that variable only. Simplices, s >= 2: the edge with the largest second difference over the points with |beta| = 2; s = 1: the longest edge. The sides (edges) are compared in order: one that is more than 1% above the best so far wins, and one within 1% of it wins when it is relatively wider (longer).

**The guard.** `guard` is G (at least 4; infinity = off). A half's error estimate is the larger of |Q - q| and (parent's estimate)/G. The default follows the degree l of the low rule: G0 = 2^max(4, l-1), an eighth of the factor 2^(l+2) by which bisection can reduce |Q - q| of a smooth function. So G0 = 16 for Genz-Malik and for simplices with s <= 3, 2^(2s-2) for s > 3, 2^12 for Gauss-Kronrod 15, 2^18 for 21. If |Q - q| of a half is below 1/(16 G0) of the parent's estimate, the half is cut in its parent's direction next. Reason: a jump close to a face can lie outside all nodes (Genz-Malik: within 2.56% of a width, Gauss-Kronrod 15: 0.4%), and |Q - q| is then about 0. This is a heuristic of ours, not from a paper. A smaller G finds more hidden kinks and jumps and costs more points; RESULTS.md has both for G0, 16 and off.

**Goal.** With t(z) = max(abs_tol, rel_tol |z|): `Individual`: error_j + roundoff_j <= t(estimate_j) for every j. `L1`, `L2`, `Max`: the same for the norms of the vectors. This is at least as strict as SciPy's abs_tol + rel_tol |z|. `Complex`: the components are the real and imaginary parts of m/2 numbers, and each number has to meet its own tolerance, with absolute values in place of the components' (so a part that is 0 but for rounding errors asks for nothing). With `Individual` or `Complex`, and more than one number, errors are divided by the component's tolerance when regions and directions are chosen, and components that have met it, or whose error is at most their roundoff, are ignored; where the tolerance is 0, the component's error takes its place; with R regions the scales are renewed after more than 16 + R/4 splits. The starting regions are evaluated before there are scales: their first cut is chosen with all scales 1.

**Infinite sides.** (-inf, inf): x = t/(1-t^2), -1 < t < 1. [a, inf): x = a + (1-t)/t, 0 < t < 1. (-inf, b]: x = b - (1-t)/t. Regions, directions and widths are then those of t.

**`points`.** Each is made a corner of the regions that contain it; on infinite sides up to the rounding of t. On (-inf, inf) that is an error of at most about 2^-52 x^2 in x (1e-4 at x = 1e6, about 1 at 1e8), and from about 1e16 on the point falls on the end of the side and does not cut it. For some points between about 1e13 and 1e16 the last region is so narrow in t that a node rounds to t = 1: the call then ends in `Overflow` (for example exp(-x^2) with the point 4e13). In our scans this did not happen on half-infinite sides. Points outside the box are ignored. A single point cuts through the whole box in every direction; with several points, each cuts only the regions that contain it. A region is cut on the side with the most points strictly inside it, at their median.

## Results
`estimate`, `error` (sum of the regions' error estimates), `roundoff`, `evals`, `splits`, optionally the regions, and a status:
- `Converged`: the goal is met.
- `RoundoffLimit`: wherever the goal is missed, error <= roundoff. (With a norm: of the norms.)
- `Exhausted`: regions that cannot be divided miss the tolerance by themselves and make up most of the error, or no region can be divided. We do not divide a side of a box when its half width is at most 512 * 2^-53 times its larger limit, 1e-290 (finite sides) or 1e-150 (t of infinite sides), though f64 could; nor an edge of a simplex whose midpoint is not a multiple of 2^-52 in barycentric coordinates.
- `MaxEvals`, `MaxRegions`: the next split would pass `max_evals` or `max_splits` (`MaxEvals`), or `max_bytes`.

In the last four cases the result is the best one found and the caller must look at `error`.

The goal is tested on running totals in double-double, and an end found that way is confirmed on fresh sums over the regions. So a status `Converged` always fits the numbers returned. The opposite can fail: after enormous values (up to 5e59 in the test) that a later split removes, a remainder of them can stay in the running totals, and the refinement goes on to `MaxEvals` although the goal is met. The numbers returned are fresh sums and are right. We saw this only with the guard off and an f that gives random huge values in its first calls (test `numbers_and_status_agree_after_huge_values`).

## Errors (values, never panics)
`Invalid`: n, m (1..=2^26; even for `Complex`), s, tolerances (finite, >= 0), guard, lengths, NaN limits, the same infinity twice, non-finite vertices or points. `BudgetTooSmall { needed }`: the starting regions need more than `max_evals`. A budget of `needed` is enough for them; it is the exact number except when two of the `points` share a coordinate, on infinite sides also after rounding in t, then it can be larger. `NotFinite`: f gave a NaN or infinity, or left a value unset; the point is returned. `Overflow`: a point, a difference of two vertices, or a sum in a rule or over the regions is outside f64; a sum in a rule can be, near 1e308, when the integral is not. Norms are scaled and do not overflow. `OutOfMemory`: also when the starting regions alone need more than `max_bytes`. `Cancelled`, `Integrand(e)`: f's own error.

## Cost
Each split costs two rule applications and O(log R) heap work for R regions. A region takes 16n + 24m + 20 bytes (box) or 8(n+1)^2 + 24m + 36 (simplex); `max_bytes` divided by this is the largest number of regions, also for the starting regions; one region is always allowed. On top come: growing vectors (up to twice the size, three times while one is moved), the copy for `keep_regions`, buffers that do not depend on the number of regions (at most 4096 points and about 2^20 values, and O(nm)), and working memory in proportion to the input: for k `points` their nk coordinates in t and lists of their numbers (a point is in at most 2^n lists at a time), for simplices 16 bytes for the volume of each.

`max_evals` bounds the evaluations. Before the first one:
- k `points` are sorted, and cut along paths of at most n (log2 k + 1) cuts, because each cut at least halves the points strictly inside on that side. A point lies in at most 2^n regions at a time, so the work is at most O(n^2 2^n k log k), and O(k log k) for n = 1. At most min(`max_evals` / points of the rule, regions in `max_bytes`) regions are made.
- the volume of each simplex is computed in integers: 2^n n products of integers of at most about 2100 n bits, 53 n for ordinary coordinates: microseconds for n <= 4, 0.1 ms for n = 8, and twice as long and as much memory (2^n of these integers) for each further dimension.

So every call with a terminating f ends. `cancel` is asked before each block, at each split, at each cut for `points`, every 64 simplices and, for n >= 10, every 1024 sets of columns of a determinant, and while the points of a simplex rule are listed. Not asked in: sorting the `points` (0.3 s for a million), and adding up all regions when the goal seems met.

## Proved
1. **Degrees of Genz-Malik, every n >= 2.** By symmetry only 1, x^2, x^4, x^6, x^2y^2, x^4y^2, x^2y^2z^2 matter. Each moment equation is a polynomial in n of degree <= 4, and `check/prove_rules.py` verifies it exactly for 11 values of n.
2. **Degrees of Grundmann-Moeller, every n and s allowed here.** On barycentric coordinates every polynomial of degree <= d is homogeneous of degree d, so finitely many monomials suffice; `check/prove_simplex_rules.py` verifies all of them in exact arithmetic (44426 up to symmetry, 1 s).
3. **Tiling.** Halves share the same computed midpoint, strictly inside the side, so the final boxes tile the box (in t). Simplex vertices are integers in units of 2^-52 in barycentric coordinates and only edges with an exact midpoint are cut, so the final simplices tile exactly and each bisection halves the volume.
4. **Rounding.** Let S be the exact sum, over the final regions, of exact weight * value * exact volume, with the values that f returned (times the Jacobian on infinite sides). Then |estimate - S| <= roundoff, for at most 2^25 regions. Proof: with u = 2^-53, the relative errors are at most u for each compensated sum (Ogita, Rump and Oishi, Proposition 4.5: |res - s| <= u|s| + g^2 S for k numbers with sum s and sum of absolute values S, g = (k-1)u/(1-(k-1)u); g^2 is below u/8 for these lengths, up to 2^25; `roundoff` has g^2 S more for a rule with more points), for boxes u per weight, 2nu for widths and their product, 5u for multiplying and adding the five groups; products of Kronrod weights add at most 2nu. That is under (4n+16)u times the sum of |weight * value| * volume, which is `roundoff`. For simplices: u for the compensated sum, 3u per weight, 2u for the volume (5.), u for its product, (s+1)u for the groups, u for the sum over the regions, so s+9 <= 2s+16. Underflow: `roundoff` of a region is 0 only when all its values are 0, and then S is 0 too. Otherwise N 2^-1074 * volume + 4 * 2^-1074 is added, N the number of points: each product of weight and value that underflows is wrong by at most 2^-1075, there are at most N of them, and forming the bound itself loses at most 2^-1075 more; the second term covers the two final products with the volume.
5. **Volumes of simplices.** The computed volume is 0 exactly when the volume is 0; otherwise its relative error is below 2.01 u (`simplex_volume`: when the result is a normal number). Proof: the difference of two coordinates is the exact sum of two f64 numbers; the determinant of these sums is expanded over all sets of columns in integers wide enough for every minor; it is rounded once to f64 and once more in the division by n!.
6. **`needed` is enough.** Every cut is made through a point that is strictly inside the side. A point strictly inside i sides of the box lies in at most 2^i regions, as each of them contains one of the 2^i orthants at the point, and only a cut through the point raises this number. So it makes at most 2^i - 1 cuts.

`roundoff` does not contain the rounding errors inside f, of the nodes, or of the Jacobian.

## Not proved
- **`error` is an estimate, not a bound.** No rule with finitely many nodes can bound the error of an arbitrary f. `Converged` can be wrong: a narrow peak between the nodes is not seen (test `an_error_estimate_can_be_wrong`: 1 is returned where the peak adds 5.6e-3). A jump within 2.56% (Genz-Malik) of a width from the outside of the box can be missed without a single split. It can also happen to a smooth f at a loose tolerance: sin(x+y+z) on [0, pi]^3 at rel_tol 1e-2 gives -7.889 after 33 points, with `error` 6.0e-2; the value is -8. (1 + c.x)^-5 in four variables at rel_tol 1e-4 gave a result 1.2% off with `error` 1.6e-7 after 57 points (test `a_smooth_function_can_miss_the_tolerance`). A smaller tolerance made both right. For a jump or kink on known planes parallel to the sides, split the box there; a single one of `points` on them does that.
- **Infinite sides make this worse:** a peak of ordinary width far from 0 is narrow in t. For the normal density on the plane with mean (5, 5) and deviation 0.1, 17 points give 0 with error about 0 and `Converged`.
- **A point at a narrow peak can hide it.** The box is cut there, the mass lies in corners of 2^n regions, and Genz-Malik has no nodes near a corner. For the normal density with mean (5, 5, 5) and deviation 0.1 on [1, 9]^3 at rel_tol 1e-3, the point (5, 5, 5) gives 1/8 and `Converged`; without it the result is right. Give two `points` instead: opposite corners of a small box around the mass. With no other points, that box is then one of the starting regions. With corners 6 deviations from the mean on each side the result was right in every case we tried (test `a_narrow_peak_needs_a_box_around_it`, RESULTS.md); that is an observation, not a proof.
- **Strong singularities at an end can be `Converged` and wrong:** x^-0.9 on [0, 1] at rel_tol 1e-3 has the true error 3.1e-2 and `error` 9.9e-3. Milder ones do it at loose tolerances: x^-0.75 on [0, 1] at rel_tol 1e-2 has 5.8e-2 and 3.5e-2. An infinite end is no different: x^-1.1 on [1, inf) at rel_tol 1e-2 has 4.3e-1 and 9.2e-2.
- **A divergent integral can be `Converged`**, for example 1/x on [1, inf) at rel_tol 1e-2. We do not test for divergence.
- Convergence for every continuous f is not claimed.
- Accuracy near a singular face of a box is limited by f64: with a singularity at x = 1, regions stop at a half width of 512 * 2^-53, and the result can be `Exhausted`. `error` can then be below the true error. On a finite side, moving the singularity to 0 avoids this. **On a half-infinite side it does not:** the finite limit is t = 1 wherever it is. x^-0.9 exp(-x) on [0, inf) ends `Exhausted` with `error` 6.1e-2 and the true error 2.4e-1. Split such a side: a finite box with the singularity at 0, and the rest. On (-inf, inf) a singularity at 0 is at t = 0; give it as a point.
- For simplices there is no such stop: near a singular face nodes can round onto it, and f is then asked there. (1-x-y)^(-1/2) on the unit triangle at rel_tol 1e-9 ends in `NotFinite`.

## Differences from SciPy 1.18.1 `cubature`
- NaN or infinite values are an error with the point, not a result.
- We bisect one side; SciPy cuts a region into 2^n.
- (-inf, b] uses x = b - (1-t)/t. SciPy's result for this case is wrong for integrands that are not even (RESULTS.md).
- One-dimensional Genz-Malik does not exist in either; ours falls back to Gauss-Kronrod 15 only with `Auto`.

## Not included
The null rules and error estimate of Berntsen, Espelid and Genz (1991): we could not get the paper. Several regions in one call of f. Parallel evaluation.
