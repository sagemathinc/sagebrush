# al.c-alpha-shape: alpha shapes in the plane and in space

Nothing of this exists in the Sagebrush sources (`engine/`, `lib/`): no Delaunay triangulation, no in-circle or
in-sphere test, no alpha shape. Used from there: big integers (`base/engine/bigint`) only.

## 1. Input
`Filtration::<S, D>::new(points: &[[S; D]], limits, cancel)`, S = `f64` or `i64`, D = 2 or 3.
- Every `i64` and every finite `f64` is taken at its exact value, subnormal numbers included; -0.0 is 0.0.
- Equal points are merged. `representative(i)` is the smallest input index with the same coordinates; all output
  uses representatives.
- n = number of distinct points; S also denotes the set of these points.

| case | result |
|---|---|
| NaN or infinite coordinate | `Error::NotFinite { index }` |
| D not 2 or 3 | `Error::BadDimension` |
| more than 2^31 - 2 points (their numbers have 32 bits) | `Error::TooManyPoints` |
| more simplices at one time than `limits.max_simplices` (default and most: 2^31 - 1), unbounded ones and freed slots included; also, in `alpha_complex`, a list of faces or of radii with 2^32 - 1 or more entries | `Error::TooManySimplices` |
| the fractions of one chain (4.6) may take more than `limits.exact_bytes` bytes (default: no limit) | `Error::ExactBytes` |
| the allocator refuses an array or hash table whose length grows with the input | `Error::OutOfMemory`; exceptions below the table |
| alpha NaN or < 0 | `Error::BadAlpha` |
| threshold NaN or < 0 | `Error::BadThreshold` |
| `cancel()` returned true | `Error::Cancelled` |
| no points, or all on one line (2-D) or one plane (3-D) | not an error: `is_degenerate()`, every shape empty with `degenerate` set, no critical values; `alpha_complex` gives `Error::Degenerate` |

**Memory that is refused.** Two kinds of small allocation cannot give an error value: the digits inside big integers (with the few
short lists around them), and a handful of lists of fixed length, such as the list of the D+1 dimensions. If one of these is refused,
Rust aborts the process or the engine's big integers panic. Most big integers are temporary. Many are stored only for the fractions of a chain
of overlapping radii (4.6) and for one sum per region or hole when coordinates need big integers (4.8). In both places
the estimated room is requested in blocks first and given back; a refusal gives `Error::OutOfMemory`. That makes the abort rare; it does not exclude it.

## 2. Definitions
**Delaunay cells.** The Delaunay subdivision of S consists of the hulls of the sets S ∩ ∂b, b an open ball without
points of S. A full-dimensional cell may have more than D+1 vertices, all on one sphere.

**The triangulation D.** Order the points lexicographically by coordinates. Every cell is triangulated by pulling:
its smallest vertex is joined to the simplices, found in the same way, of the facets that do not contain it.

**Alpha** is a radius, 0 <= alpha <= infinity. R(t) is the circumradius of a full-dimensional simplex t.

**Shape.** S_alpha = the union of the full-dimensional simplices t of D with R(t) <= alpha. The comparison is exact:
R(t)^2 is a rational number and alpha is the exact value of the given `f64`. Alpha = 0 gives nothing, alpha =
infinity the convex hull.

This is the *regularised* shape: isolated points and edges, which Edelsbrunner and Muecke's S_alpha has, are not in
it; the complex of section 5 has them. Their paper compares with < and assumes that no radius equals alpha; here
the closed convention is used throughout.

**Critical values**: the distinct R(t), ascending, numbered 0..m-1. `shape_at(k)` is the shape at the k-th one.
- `critical_alpha(k)` is the *smallest f64 that is >= the exact value* (infinity if that exceeds the largest f64). So
  `shape(critical_alpha(k))` contains the simplices of rank k. Two critical values may round to the same f64; then
  that alpha gives the shape of the last of them. `critical_squared(k)` gives the exact square as a fraction.

**Regions**: classes of kept simplices joined through common facets. Numbered by decreasing measure (exact
comparison; among equal ones the region that has the smallest simplex number comes first).

**Boundary facets**: facets of exactly one kept simplex. Orientation: in 2-D the edge (a, b) has the shape on its left;
in 3-D the normal (b-a) x (c-a) of (a, b, c) points out of the shape.

**Critical alphas** (without thresholds):
- `critical_all_points()`: the first k at which every distinct point is a vertex of a kept simplex;
- `critical_one_region()`: the first k >= that one at which there is also exactly one region. The number of regions
  isn't monotone in alpha; a later shape can have more than one again. The MathWorks page on `criticalAlpha` defines
  `'one-region'` in the same way: all points enclosed, and only one region.

**Holes**: bounded components of the complement of S_alpha. In 3-D these are voids; tunnels are not holes.

**Options.** Names, meaning, defaults and order are those that MATLAB documents. Its page says "maximum" area or volume and does not say
what happens at equality; the closed comparison <= is our reading.
1. `hole_threshold` h: every hole of measure <= h is filled (its simplices are added);
2. `region_threshold` r: the regions are formed again, and those of measure <= r are dropped.
Both default to 0 (no effect: measures are positive) and may be infinite (MATLAB's page asks for finite ones). Both comparisons are exact. After step 2
nothing is filled again.

## 3. Output numbers
- `measure` (area or volume; also of each region): the exact value rounded to the nearest f64, ties to
  even (infinity if it is too large); `measure_exact` gives the fraction.
- `boundary_measure` (perimeter or surface area; `region_boundary` of each region): a sum of square roots, not exact; relative error below 2^-38, as long
  as the result is between 2^-960 and 2^1023. This does not depend on the size of the other coordinates (4.8).
- Simplices are positively oriented: det(v1-v0, ..., vD-v0) > 0. Their order is deterministic but not specified.

## 4. Method and proofs
**4.1 D by a symbolic perturbation.** (The paper cited here speaks of lattice polytopes and of all their lattice points. Our coordinates are
integers after scaling. We pull only the points of S; that is enough: its proof of part 1 lowers one weight in a finite set
of points and does not use that the set holds every lattice point, and in part 2 a cell is a simplex as soon as each of its vertices has been pulled.)
Give the i-th point in lexicographic order the height |p|^2 - e_i with
e_1 >> e_2 >> ... > 0 infinitesimal. The lower hull of the lifted points projects to D. Proof: lowering one vertex by
a small amount refines a regular subdivision by pulling that vertex (Haase, Paffenholz, Piechnik, Santos, Lemma 2.1 and
its proof, part 1); after all vertices are pulled the cells are simplices (part 2), and each cell is the join of the
first pulled vertex with the pulled facets not containing it (part 3), which is the definition above. Consequences:
all simplices have positive measure, they meet face to face, and D depends only on the set S.

**4.2 The perturbed in-sphere test.** For a simplex v_0..v_D and a point q with barycentric coordinates l_i, q lies
below the lifted hyperplane iff (unperturbed difference) + e_q - sum l_i e_{v_i} > 0. If the exact in-sphere determinant is 0, the
smallest point (in the order) with nonzero coefficient decides: q itself gives "inside", v_i gives "inside" iff l_i < 0,
and the sign of l_i is an orientation. The coefficient of q is 1, so the test never ties.

**4.3 Insertion** (Bowyer and Watson with ghost simplices, Shewchuk's notes 3.4, 5.2). The simplices whose perturbed ball
contains the new point are removed, and their boundary is joined to it. A ghost simplex (hull facet f and the point at
infinity) is in conflict with q iff q is strictly outside f, or q lies in the hyperplane of f and the finite simplex t
behind f is in conflict with q. The second rule is right because then the coefficient of the vertex of t not in f is 0,
so both the determinant's sign and the perturbation agree with the test inside the hyperplane.

**4.4 The walk ends.** Point location goes from a simplex to a neighbour whenever q is strictly beyond the common facet.
The perturbed lower hull is strictly convex across every facet, so the value at q of the affine function of the current
simplex strictly increases. No simplex is met twice. If q is in the closed simplex reached and is not a vertex, |q|^2 is strictly
below the affine function by strict convexity, so that simplex is in conflict.

**4.5 Arithmetic.** f64 coordinates are scaled by a common power of two when that is exact. A formula is evaluated in f64
together with P, the same formula with all terms taken absolutely. If every path from an input difference to
the result has at most m <= 40 roundings, the error is at most ((1+u)^m - 1) P, u = 2^-53, which is less than 2^-47 times
the computed P; the sign is accepted only outside this bound. Underflow cannot occur: the f64 path is used only if every
difference is a multiple of 2^-120 and at most 2^100 in size (i64: integers below 2^65); rounding keeps multiples of 2^-q for q <= 1074, and
the degrees are at most 8. Otherwise the formula is evaluated in integers: i128, then 384 or 512 bits (only if a bound on
all intermediate values fits), then big integers. Unit tests in `src/ring.rs` recompute m and the
size bounds from the formulas themselves.

**4.6 Ranks.** R of every simplex gets an enclosing interval (from exact arithmetic if the f64 bound for R^2 is worse than
2^-30). It is R and not R^2, because with a distant point the squares of ordinary radii would be below the smallest f64 in scaled
units, and all of them in one chain. Simplices are sorted by interval; within each chain of overlapping intervals the exact reduced fractions
of R^2 are compared. So equal radii get equal ranks and different ones different ranks.

**4.7 Holes.** If the relative interior of a face of D is not in S_alpha, no kept simplex contains the face, and the simplices
around it (with the unbounded part, on the hull) are connected through facets that are not in S_alpha either. So the components of the complement are the
classes of not kept simplices joined through facets, the unbounded one being the class that reaches the hull.

**4.8 Measures**: area and volume by the divergence theorem on the boundary facets, in exact integers (384 bits if a bound on the sums
fits, else big integers), rounded once. The size of a boundary
facet is the root of an exact or enclosed square with relative error below 2^-39, and it is rounded to f64 in the *input's* units, not in the
scaled ones of 4.5, where a distant point would push ordinary facets below the smallest f64. If it is subnormal the error is
instead below 2^-1072. There are fewer than 2^33 facets, so these errors stay below 2^-1039, far less than 2^-38 times a result
of at least 2^-960. The sum is compensated.

## 5. The full alpha complex
`alpha_complex(cancel)` lists the simplices T of D of every dimension 0..D. b_T is the open ball of the smallest sphere
through the vertices of T, rho_T its radius (0 for points).
- *attached*: b_T contains a point of S; otherwise unattached.
- *value*: the smallest alpha with T in the complex: rho_T if unattached, else the least value of the simplices with one
  more vertex that contain T.
- mu_lo = the least value of the simplices properly containing T, mu_hi = the largest R of the full-dimensional
  simplices containing T (Edelsbrunner and Muecke, 5.2). A full-dimensional T is in no larger simplex; there `mu_lo` and `mu_hi` both hold
  its own value.
- At alpha, T is *absent* for alpha < value, then *singular* for alpha < mu_lo, *regular* for alpha < mu_hi or on the hull, else
  *interior*. For full-dimensional T: absent, then interior.

All four are indices in one sorted list of exact thresholds, number 0 being alpha = 0. `values` are filtration values: a face
never has a larger one than a simplex containing it.

**In degenerate input all this refers to the triangulation D fixed in section 2.** A diagonal of a square is listed; it is
unattached with rho_T equal to the radius of the square's circle.

**Attachment needs only the simplices one dimension higher.** Let z be the centre of b_T and g(x) = |x-z|^2 - rho^2, so g = 0
on T's vertices. The interpolation G of g on D is convex, since g is |x|^2 plus an affine function and D refines the Delaunay
subdivision. If no vertex opposite T in such a simplex is in b_T, then G >= 0 on the star of T and G = 0 on T; so G has a local, hence global,
minimum 0 there and no point of S is in b_T.

`status(i, t)` gives the state of simplex i when exactly the thresholds 0..=t are reached, or `None` if there is no simplex i.

## 6. Cost and range
- 2-D: at most 2n - 5 triangles. 3-D: at most quadratically many tetrahedra; linear in n for most data. The limit on
  simplices turns the bad cases into an error value.
- Insertion order: random rounds of doubling size, each along a z-order curve of coordinate *ranks*. No expected-time theorem is claimed for this
  order with walking. Worst case: quadratic in 2-D and cubic in 3-D.
- Intended range: 10^6 points in 2-D, 5*10^4 in 3-D. Timings are in RESULTS.md.
- `cancel` is asked once per 4096 steps of every loop, and once per 64 where a step may work with big integers. Sorts ask between
  pieces of 2^16 and while they merge. The hash tables of a long chain of fractions are kept in 64 parts, since a table that grows moves all it
  holds without asking. What remains without asking are single linear passes over arrays, such as giving them back.
- One point very far from the others takes the f64 path away from the predicates (4.5): the result stays right, but the
  build is slower (RESULTS.md).

## 7. Not proved, not done
- Points computed on a circle or sphere in f64 are not exactly on it. They are taken as given, so their exact shape can differ
  completely from the ideal one (thin simplices with radius below 1 appear between them; see RESULTS.md).
- No running-time guarantee; no comparison with MATLAB itself (not available here).
- Weighted points, negative alpha, dimensions above 3.
- The engine's big integers may unwind with their own `Interrupted` payload if the *host* has requested a
  process-wide interrupt (`sagebrush_interrupt::request`); this pack never requests one.

## 8. Questions about other points
Both functions take queries as exact values, as section 1 does, and give `u32::MAX` for a query that isn't finite.

`Filtration::regions_at(shape, only, queries, cancel)`: the smallest number of a region whose closed simplices contain the query, or
`u32::MAX`; with `only`, that region alone counts. The walk of 4.4 finds one closed simplex that contains the query, or that it is outside
the hull. From there the search goes on through every facet whose hyperplane contains the query. That finds all of them: the simplices whose closure contains q
form the star of the face F with q in its interior, any two of them are joined within that star through facets containing F, and those are the
facets of such a simplex whose hyperplane contains q. Queries are taken in the order of section 6, so walks are short.
Queries outside the bounding box are left out first, so that a distant one doesn't cost the others the f64 path.

`nearest(points, queries, cancel)`: the number of the nearest point, the smallest of several at the same distance. The points are sorted along the
axis in which they reach furthest and looked at from the query outwards until the difference along the axis alone is larger than the best
distance. Distances have a relative error below 2^-49; two that are within 1e-14 of each other are compared as exact integers. Time per query: the
points in a slab as wide as twice the distance, so all points in the worst case.
