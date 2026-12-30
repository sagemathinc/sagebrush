# itp.scattered: interpolation of scattered data in the plane and in space

Serves `scipy.interpolate.griddata`, `LinearNDInterpolator`, `NearestNDInterpolator`, `CloughTocher2DInterpolator` and MATLAB's
`scatteredInterpolant`, `griddata`, for 2-D and 3-D points.

**Included**: Delaunay triangulation, linear and nearest interpolation in 2-D and 3-D; natural neighbour (Sibson) and Clough-Tocher cubic
interpolation in 2-D.
**Not included**: natural neighbour in 3-D (MATLAB has it); more than 3 dimensions (SciPy's linear and nearest have them); 1-D (`griddata`
passes it to `interp1d`); MATLAB's `'linear'` and `'boundary'` extrapolation and its `'v4'` method; SciPy's nearest options `eps`, `p`,
`distance_upper_bound`; a triangulation given by the caller. MATLAB's `'cubic'` is documented only as "C2": nothing here claims to match it.

## Input
n >= 1 points of R^d, d = 2 or 3, in f64, and nv >= 1 values for each (complex values: two columns). The points are taken as the exact
rationals the doubles are; -0.0 is 0.0. `Options`: `duplicates`, `rescale` (SciPy's: minus the mean, over the range, axis by axis, in
f64, before anything else; if the sum or the range of a coordinate overflows: an `Option` error that says so), `max_cells`, `max_results`. Limits: those of the indices, n <= 2^28 and fewer than 2^29 cells; the caller can set lower ones with `max_cells` and
`max_results` (numbers a call returns, a natural neighbour and its weight counting as two; none by default). In space 2^25 cells take 1.0 GB, and 1.3 GB while they are built (measured with 3.3 * 10^7 cells);
with `at_once` the room for `max_cells` cells is taken at the start and none later. Beyond a limit: `TooLarge`; when there is no memory for the cells or the results: `Memory`. `indices` and `locate` return one entry for each query and ignore `max_results`. `max_cells` counts also the cells at infinity (one for each facet of the hull) and those that an insertion replaces:
n points in the plane make 2 n - 2 cells in this sense, and need some more, however few of them `cells` returns; 5 points with 4 cells were `TooLarge` for `max_cells` up to 9.

| input | result |
|---|---|
| no points / wrong number of values, or nv = 0 | `Empty` / `Length` |
| NaN or infinite coordinate of a data point | `NonFinite(i)` |
| coincident points | first one's values, or the mean of all (MATLAB; if some aren't finite, their sum), or an error, as asked |
| points of an affine space of dimension r < d (one point: r = 0) | `Degenerate { rank: r }`; `Nearest` works all the same |
| NaN or infinite value | the results that depend on it are not finite; a point of weight 0 has no influence |
| query with a NaN coordinate | NaN, whatever the fill value (`Nearest::indices`: None) |
| query with an infinite coordinate | outside the hull; NaN from `Nearest` |
| no queries | an empty result |

**Cancelling.** `stop: &dyn Fn() -> bool` is asked again and again; true ends the call with `Interrupted`. What decides when is the work done since the last question
(steps of a walk, cells and nodes visited, elements of a pass, sums over columns; more for points that need integers), counted on from one query, walk or search to the next, not
the number of queries: so also when every query walks through O(n) cells there are a few milliseconds between two questions. Longer are only single passes of O(n) over an array with
at most a few operations an element: copying, filling or freeing it, taking its extremes, splitting it once for the k-d tree, the plain sums over the edges of one point that has n of them. Longest time seen between two questions (`examples/gaps.rs`, in RESULTS.md; uniform points in the plane and
in space, a parabola, a circle, seconds against a price, a line and two points, 200 columns; every method): 0.05 s for 10^6 points and 0.6 s for 10^7 there, up to 0.07 and 0.8 s on a busier machine. These are measurements, not
bounds. One exception: when a natural neighbour query with 10^7 neighbours needed the exact computation, there were 1.3 to 1.9 s, which the C library spends on the many small blocks of memory freed after it (RESULTS.md). What isn't asked: `cells`, `neighbours`, `representatives`, `with_gradients` and
`gradient_values`, one pass each. Freeing the memory comes after the last question.

## 1. The triangulation (`Interp2::new`, `Interp3::new`)
The Delaunay triangulation of the distinct points. All signs (orientation, in-circle, in-sphere, comparison of distances) are those of
the exact determinants: f64 with a proved error bound, then expansions (Shewchuk), then integers when the exponents are so far apart that
a product of doubles could under- or overflow. The window without that is 2^-264 (lowest bit) to 2^240 in the plane and 2^-210 to 2^185
in space, after multiplying all coordinates by one power of two; the bounds are derived in `src/space.rs`.

**The rule for ties.** When d + 2 points lie on one sphere the triangulation isn't unique. Lift each point p to (p, |p|^2 + e(p)), where
the e(p) > 0 are infinitesimals, each infinitely larger than the next, the largest for the lexicographically largest point; take the
lower convex hull. In a unit square the diagonal is the one that avoids the corner with the largest x and y.
- *The result depends only on the set of points*, not on their order: the rule names no index.
- *It is a Delaunay triangulation*: in the limit e -> 0 no lifted point is below the plane of a cell.
- *No cell is flat*: a flat cell would lift to a vertical facet, and those aren't on the lower hull. (For a 46^3 grid Qhull gives about 664000
  cells, depending on the step and the order of the points; this always 546750.)
- *The sign of a tie*: raising the lift of q moves q out of the sphere; raising that of a vertex p_i raises the cell's plane at q by the
  barycentric coordinate of q at p_i, whose sign is that of the cell's orientation with p_i replaced by q. The largest e with a nonzero
  coefficient decides; q's own coefficient is not 0, so one does.
- *Orientation of the cells returned*: in the plane counterclockwise. In space det(b - a, c - a, d - a) < 0 for the cell (a, b, c, d): a, b, c
  are clockwise seen from d.
- *Points in the plane of a hull facet*: q is in conflict with that facet iff it is with the finite cell behind it, as the lifted plane of
  that cell at q depends only on the facet's vertices (the other barycentric coordinate is 0), infinitesimals included.

Points are inserted one by one (Bowyer, Watson): the cells in conflict with q are connected, their union is star-shaped from q, and
its facets joined to q are the new cells; this holds for the lower hull of points in general position, which the lift provides. The order
is a biased randomized one with a fixed pseudo-random choice. Cost: O(n log n) expected for data whose random subsets have triangulations
of linear size, which is always so in the plane; in space the triangulation itself can have O(n^2) cells. The choice being fixed, an
input built against it could be slower; no result would change.

**Termination of the walk** (location: from a cell, step over any facet that strictly separates it from q). Let h_t be the affine
function through the lifted vertices of cell t. The lower hull is convex, so across a facet, on the neighbour's side, the neighbour's
function is the larger one, strictly, as no d + 2 lifted points are on one plane: h(q) strictly increases at each step. No cell comes
twice, and the walk ends in a cell with q in it or at a hull facet that separates q from all points. The argument needs the signs to be
exact and the ties to be consistent; both hold. (For triangulations that aren't Delaunay the walk can cycle: Devillers, Pion, Teillaud,
Figure 5.) A counter turns a contradiction into `Internal`; no test ever reached it.

## 2. Inside, on the border, outside
With `tol: 0` a query is inside iff it is in the closed hull, exactly. A computed point of a slanted side then is outside about half of the
time. `Outside::tol` > 0 is for those:
- **Admitted**: a query q outside the hull counts as inside iff some cell gives it barycentric coordinates all >= -tol. This is decided exactly (for
  the doubles q and tol), over all cells. `SCIPY_TOL` = 100 * 2^-52 is SciPy's tolerance.
- **The cell used** is the nearest to q of those that admit it; of cells whose distances differ by less than 10^-6 tol diam (diam: the diagonal of the
  points' bounding box), the one with the largest smallest coordinate, compared as computed (relative error 1e-15); if these are the same double, the one with the smaller number.
- Linear and cubic extrapolate from that cell; natural neighbour uses its coordinates with the negative ones set to 0, over their sum.

*All of those cells are found.* Let a cell admit q, N <= d tol the sum of its negative coordinates, sign dropped. Then q - p = N (p - p') for two points
p, p' of the cell, so the cell is within d tol diam of q. The part of the hull within a distance t of q is convex, and removing the faces of dimension
d - 2 doesn't disconnect it, so the cells that meet it are connected through facets. Hence a search which always goes on from the nearest cell met so
far, across all its facets, has met every cell within t when it has met one of them and the nearest one left is farther than t. It ends there: with t = the
distance of the nearest cell that admits q, or, if there is none, t = d tol diam or the distance of the hull. A thin cell on the hull, where q has coordinates
like -0.2 though it is 1e-17 away, is a step on the way and not an obstacle. Distances are computed in double-double from exact differences; a triangle thinner
than 1e-24 of its length is represented by its sides. No bound of their errors is proved in general; they matter only for the choice between cells about equally near, and every admission is decided exactly.
*Cost*: a query within the distance t = d tol diam of the hull that no cell admits has to be compared with all cells within t: for uniform
points O(n tol^d) of them, at worst all. With `SCIPY_TOL` that is nothing, with 0.01 and many points it is slow (RESULTS.md, "Weaker").

Outside: a fill value or the nearest point's.

A query on a face of the triangulation: linear and cubic get their answer from that face alone, at a data point the data exactly, on an edge the
interpolant of its two ends with the parameter computed from the edge, on a facet in space that of the cell with the smaller number. Natural neighbour does so at data points and on
the sides of the hull; on an inner edge it uses all natural neighbours, and starts its sum from the edge's cell with the smaller number. `locate` gives the first of all cells that
have the query, in the order of `cells`. So no answer, of any method, depends on the start of the walk or on other queries, to the last bit and with the neighbours of
`natural_weights` in the same order. (Tested, alone and among others in two orders, on grids of whole and half coordinates in the plane and in space. Until round 3 natural neighbour and
`locate` used the cell where the walk ended: both right, but 1 unit in the last place or a cell apart.)

## 3. Linear
Barycentric coordinates w_i (the determinant with vertex i replaced by q, over their sum). *Proved*: each is within 3e-14 max(1, |w|) of
the exact one, however thin the cell: the f64 values are kept only if their error bounds, over the sum, are below 200 * 2^-53, and
otherwise come from the exact expansions, with a relative error of about 2^-51. The value is v_b + sum w_i (v_i - v_b), b the vertex of
the largest w: constants are reproduced exactly, and the error is at most d * 3e-14 times the range of the values used, plus rounding.
Observed: a few 1e-16.
When the triangulation isn't unique, so is not the interpolant: comparisons with SciPy are made only on data without cospherical points.

## 4. Nearest (`Nearest2`, `Nearest3`; needs no triangulation)
The data point at the smallest exact distance; among equally near ones the smallest index. A k-d tree whose pruning allows for
rounding; the remaining candidates are compared exactly. O(log n) usually, O(n) if most points are equally far. For a query farther than 500 times the
size of the point set f64 can't tell the squared distances apart; there the pruning uses |u|^2 / 2R - u.r / R (u: point minus centre, r: query minus centre,
R: the largest |r_x|), which differs from the squared distance by a constant and a factor and is known to 16 * 2^-53 sum |u_x|.

## 5. Natural neighbour (plane)
Sibson's coordinates: with q added to the points, w_i is the share of q's Voronoi cell that belonged to point i. Defined strictly inside
the hull; on the hull's sides the limit is used, linear interpolation along the side (as q tends to the side a b, the areas taken from a and b
grow without bound and the others don't, and Sibson's identity sum w_i p_i = q leaves the linear weights); at a data point its value. Independent of the rule for
ties: a circle through q takes no area. Outside (within `tol`): section 2.
The areas are sums of cross products of circle centres, one per edge of the cavity. *Certified*: each weight is within 1e-15 of the exact
one, plus two roundings. The first computation is in double-double with an error bound carried along each operation: 2^-100 of each result, over 6 times the
largest bound of the operations used (PROVENANCE.md, "Double-word arithmetic"), and 1e-300 for underflow. If the bound isn't good enough, the sums are done with exact rational
centres and terms rounded to 2^-p, p doubled until the total has 100 bits. That ends, as the area is positive.
The naive f64 formula is known to fail near edges (Liang and Hale, Figure 5) and the hull.
Properties that follow: linear functions are reproduced to 1e-14; the interpolant is continuous, and C1 except at the data points and on circles
where it is C1 only (Bobach and Umlauf, section 3.6). Cost: the size of the cavity, about 6 cells usually, O(n) for points on a circle.

## 6. Clough-Tocher (plane)
SciPy's interpolant: on each cell the C1 cubic element split at the centroid; the derivative across a side, taken towards the
neighbour's centroid, is linear along the side (on the hull: towards the cell's own centroid). It reproduces quadratics when the gradients
are exact, and it is invariant under affine maps, given the triangulation and the gradients.

**Estimated gradients**, `gradients(tol, maxiter)`: they minimize the sum over all edges of the integral of the squared second derivative along the edge
(Nielson, Theorem 2.1: a unique minimum), by Gauss-Seidel from 0 in the order of the data points, until in one sweep no gradient changes by more than
tol max(u, its size): SciPy's iteration and defaults (1e-6, 400). SciPy has u = 1, whatever the units; here u = min(1, range of the values / diam). So
where the data vary by at least their hull's diameter the iterates are SciPy's, up to rounding; with large coordinates there are more sweeps, and they
are needed: linear data of size 1 have errors of 1.6e-3 in SciPy at coordinates near 1e6 and 3.7e-2 near 1e7, here 3e-9.
A tolerance below 1e-14 counts as 1e-14, and that is reached: for random points and values (30, 100, 1000: 200 sets each; 30000: 10 sets) and tolerances from 1e-13 to 1e-14 all converged, in at most 30 sweeps (RESULTS.md).

*The equations.* With E = p_j - p_i, l = |E|, the unknowns g_i satisfy, for each i, sum_j (E / l^3) (6 (f_j - f_i) - 4 E.g_i - 2 E.g_j) = 0. A sweep solves the
i-th for g_i. If the edges at p_i are nearly in one line, at an angle t to each other, that 2 x 2 system has a condition number of 1 / t^2, and forming its right-hand side
in x and y loses everything for t < 1e-8.
*The arithmetic.* At each vertex g = a d + b n: d along the shortest edge, exactly, and n = (d turned by 90 degrees) - k d with k such that the columns (E.d) and
(E.n) are orthogonal in the weights 1 / l^3. E is exact as a sum of two doubles, and E.d, E.n are computed in double-double (in f64 when the edges are
far from being in one line), so both components have a small relative error for each t > 1e-22; the two unknowns no longer mix. Sweeps are in f64.
*What is returned is tested.* The residuals are computed anew from the points, the values and the gradients (kept in double-double), with an error bound: J_i = the
change that solving equation i again would make. First in f64; where that doesn't decide, the terms and their sum in double-double and only the matrix of the 2 x 2 system in f64, whose error is relative
to J_i and not to the much larger terms that cancel in it. If along every edge its slope, plus the error bound, is at most 4 tol times the largest slope at p_i (of the data, of
g_i or of g_j along the edges there, or u), if as a vector it is at most 10 tol max(u, |g_i|) in each component, and the last sweep met the tolerance, `converged` is true. If not, the sweeps go on with the
correction (from residuals in double-double) as the unknown, which is the same iteration with its rounding undone, up to maxiter.
*What that proves.* Write e for the error of the gradients, and N(x)^2 = sum over all i and all edges E at p_i of (x_i.E / l)^2 / l. The matrix A of the equations has the
quadratic form sum over edges (4 / l) (x^2 + x y + y^2), x and y the slopes at the two ends; its diagonal blocks D give (4 / l) (x^2 + y^2). As
x^2 + x y + y^2 >= (x^2 + y^2) / 2, A >= D / 2, whatever the shape of the triangles. So N(e)^2 <= 2 e.Ae / 4 = 2 e.DJ / 4 <= 2 N(e) N(J), and
**N(e) <= 2 N(J) <= 8 tol N(s)**, s_i the largest slope at p_i. That bounds the error of the slopes along the edges, from which the element is computed, in a
weighted mean; short edges have more weight, so for a few long edges among many short ones it says less, see below. For the component of a gradient across nearly
parallel edges there is only the test of J_i, no bound; against the same iteration in 400 bits (the check review's oracle) the gradients agree to about 1e-13 on thin,
nearly collinear and clustered sets, with the same number of sweeps.
In the same way A <= 3 D / 2; A being positive definite, Gauss-Seidel converges. Seen: 10 to 30 sweeps, also for thin data.
*Linear data* are reproduced to about tol times the range of the values: tested for points within 1e-1 to 1e-17 of a line, clusters of these sizes, coordinates up to
1e17, with `converged` true each time; and 5000 sets of clusters inside
clusters over 15 decades (`tools/clusters.py`): largest error 1e-7. Not bounded for every point of every set, for the reason above.
The values must be linear as doubles: rounded to 1e-16, they have wrong slopes inside a cluster of size 1e-12, and the interpolant follows them.

**When `converged` is reliable.** True means these three things, for the gradients as kept in `Gradients`:
1. the last sweep changed no gradient by tol max(u, its size) or more;
2. at every point the exact J_i, not only the computed one, has along each edge there a slope of at most 4 tol s_i. The computed J_i is compared together with a bound for its rounding: of the terms, of their sum, and of the local
   2 x 2 matrix, which is the sensitive part when short edges nearly in one line meet long ones (PROVENANCE.md, "Spread");
3. so N(e) <= 8 tol N(s), and for each single edge |e_i.E / l| <= 8 tol s_max sqrt(m R): s_max the largest of the s_i, m twice the number of edges, R the longest edge of the triangulation over the shortest (edges to points without a finite value left out).

What 3 says about one edge depends on R. Take 1000 points, m about 6000: with tol = 1e-6 and R = 1e4 the slope along every edge is right to 6% of the largest slope of the set in the worst case (much better as a rule), with tol = 1e-14 to
6e-10; from R = 1e7 on, tol = 1e-6 promises nothing for the longest edges, only for the weighted mean. A smaller tolerance helps by its own factor. **It is always false for R > 1e26**: there not even the smallest tolerance, 1e-14, bounds the
slope along the longest edge by the largest slope of the set, as m >= 6 and 8e-14 sqrt(6 R) = 2 (R is taken after `rescale`, if that is asked for); so `converged` would say nothing about it. Data in usual units stay far below: nanoseconds since 1970 over ten years
against prices in steps of 1e-5 have R = 3e22 at most, points 1e-17 apart in a map of 1000 km 1e23.
Not promised, also below that limit: the slope along a long edge relative to that edge's own data. Example: (6e-13, 4e-12), (5e-9, -5e-11), (7e7, 6e14) with values -5, 7, -6 (outside check of round 4), R = 1e23. The slope between the first two is
about 2e9, the one between the first and the third 2e-15; at tol = 1e-6 `converged` is true, 2 and 3 hold, and the gradient at the first point times the way to the third is 1.2e11 instead of -1: the cubic at
(3.5e7, 3e14) is 2.3e10 where the exact gradients (those of a plane) give -5.5. At tol = 1e-14 the gradients are right, but `converged` is false, as the bound for the rounding is too large there. For such sets use
`linear` or `natural`, which stay within the data.

**When false means "can't tell".** R is what to look at:
- R > 1e26, any tolerance: false whatever the gradients are; it says nothing about them. Of 6963 such sets (3 to 6 points, coordinates spread over up to 240 decades, tol = 1e-6) the returned gradients met 2 in 4885 and failed it in 2078.
  4026 of the 4885 were `converged` in round 4: these, and no others, are the sets with a good step that lost the flag.
- R <= 1e26 with short edges within a small angle of one line beside long ones, and a small tolerance: false can be the bound for the rounding, not the step. 1200 sets with points nearly on a turned line and others 1e12 to 1e22 away: at tol = 1e-6 9 were
  false, in 2 of them the step was good; at 1e-9 94 and 87; at 1e-12 190 and 139; at 1e-14 287 and 187. The smaller the tolerance the smaller the R where it begins; none was false with others 1e12 away (R up to 1e15), at any of these tolerances. A larger tolerance may
  give true, and then it holds for that tolerance.
- Other sets with R <= 1e26: false is rare, and mostly means that the step is too large: 123 of 5444 of the first kind of sets, the step too large in 100 of them.

Tested, not proved, is that the bounds for the rounding are complete: `src/cubic.rs` compares 2 with J_i computed exactly (RESULTS.md has the numbers).

`converged` is false if R > 1e26, if maxiter is reached, if a sum overflows, if edges at one point can't be told from parallel ones (t < 1e-22), if rounding could change a local 2 x 2 matrix noticeably (sides that differ by many decades and are nearly parallel), if an edge is shorter than about
1e-414 times the largest coordinate, or if a value is lost in the scaling (below about 1e-170 times the largest one, when the coordinates spread over
more than 500 binary orders of magnitude).

*What the bound is for.* `Gradients` keeps double-doubles, and all of the above is about these. `gradient_values` rounds them to doubles. For points within 1e-12 of a line with unrelated values the gradients are
about 1e15, nearly across the line, and rounding them changes the slopes along the edges by up to 1e-2 of the largest: N(e) / N(s) then was 2e-3 where the bound is 8e-6 (seen by the hostile review). So
pass the `Gradients` itself to `cubic`, not its rounded values through `with_gradients`. `gradient_values` is infinite where a gradient exceeds the doubles, as for points at multiples of 5e-324,
with `converged` true: the gradients inside are scaled and finite, and so is the cubic.
*Not determined*: if values that aren't finite leave a point with edges in one line only, or a single edge, every gradient with the right slope along it is a minimum; the one without a slope across it is
returned (0 if no edge is left), and `converged` is true.

`with_gradients` takes known gradients instead. The element is evaluated in f64 from the slopes along the sides, which are computed in double-double. *Not proved*: an error bound.
Against the exact element with the same gradients (`check.py`, and the check review's own): within 1e-15 of the size of the data (values and gradients) for ordinary and for
thin cells, 1e-12 far from the origin, and up to 5e-9 on clusters of size 1e-9 with unrelated values, where the interpolant itself overshoots by orders of magnitude.
It can overshoot beyond the doubles: with a cluster of size 1e-9 among points 1e300 apart, the slopes of the cluster (1e9) times the size of a large cell are over 1e308, and the cubic there is infinite
(`converged` is false for such a set, as R = 1e309); linear and natural neighbour are weighted means of the data and stay finite.
A point whose value isn't finite has no gradient and is left out of its neighbours' equations.

## Where this differs from SciPy 1.18.1, and why
Each line was observed (`tools/probe_scipy.py`), SciPy as a black box.
1. **A NaN value spoils only what depends on it.** SciPy gives NaN at the *other* data points too (0 * NaN), and in the cubic everywhere
   (the NaN spreads through the iteration). The interpolant at a data point is that point's value: NaN is wrong there.
2. **Thin and badly scaled data.** Five points with y scaled by 1e-12: SciPy has NaN at an interior point (0.3, 0.1e-12). Points within
   1e-13 of a line with values x: SciPy is wrong by up to 3e-6 and gives NaN for more than a third of the midpoints; this is exact to rounding.
3. **Points left out.** Near 1e8 with spacing 1e-3, SciPy's Qhull leaves a data point out of the triangulation (`Delaunay.coplanar` lists it),
   so its interpolant ignores that value. Here every distinct point is a vertex (checked).
4. **Tiny coordinates** (1e-200): an error in SciPy for linear, and the wrong nearest point (the squares underflow). Exact here.
5. **Inside or outside, with SciPy's tolerance.** Both follow the rule "some cell has all coordinates >= -tol"; here it is decided exactly, in SciPy by coordinates
   computed with the inverse of a matrix. On 20000 rounded points of the facets of 300 random points in space SciPy decides 57 against the rule for its own cells, this
   none; in the plane, on turned grids and on turned cubes neither does (`tools/rim_exact.py`). The cell used can be another one than SciPy's, which takes the first it meets.
6. **Ties**: SciPy's choice depends on Qhull; here section 1's rule. In the unit square with values 0, 0, 0, 1 the centre is 0 here and
   0.5 in SciPy: both are Delaunay. Neither is wrong.
7. **A NaN query** gives NaN here, and SciPy's fill value there; an infinite or NaN query of nearest is a ValueError in SciPy. A front end
   can restore both.
8. **Coincident points**: SciPy's answer agreed with "the first one" in the case tried; its documentation promises nothing.
9. **Gradients of thin, clustered or far-flung data.** Points within 1e-8 of a line, linear data: errors up to 0.008 in SciPy, NaN from 1e-10 on; here below 1e-6 (section 6). For large
   coordinates SciPy's absolute stopping rule ends the iteration after a sweep or two.
MATLAB (documentation only, not run): averages coincident points (`Duplicates::Mean`), extrapolates by default (not included here).

## What the check establishes
`check/check.py`, in rational arithmetic and with no code from here: the cells are positive, neighbours mutual, the border is a closed
convex surface, the volumes add up to its volume (in the plane also to that of a separately computed hull), all distinct points are used, and
no far vertex of a neighbour is inside a cell's sphere: by Delaunay's lemma that is the whole empty-sphere property. Ties obey the rule. The
values: see the head of the file. `check/test_check.py` has the broken outputs it must refuse.
Outside the hull with a tolerance all cells are tried, with exact distances. `tools/cases.py` runs it on random and degenerate sets, tolerances from 0 to 0.01.

## Kept numbers
`Interp2::triangulate`, `Interp3::triangulate`, `Nearest2::tree`, `Nearest3::tree` and `Gradients::parts` give the triangulation, the k-d tree and the gradients as plain numbers; the `from_kept` constructors and
`Gradients::from_parts` take them back, for a caller that can keep arrays but no object between two calls. Results are the same to the last bit (`tests/kept.rs`). Numbers that can't be those of the points are an
`Internal` error; a triangulation of other points that fits by its numbers alone isn't recognized.

`RESULTS.md`, `check/`, `tools/` and `examples/`, named above, belong to the pack's own folder and are not in Sagebrush's tree.
