# al.c-delaunay2: planar Delaunay triangulation with exact decisions

What our own code has already (searched on 2026-12-24 for triangulation, in-circle, circumcentre, convex hull, Voronoi, Delaunay):
- `lib/_sage_polyhedra.py`: `_triangulation` (cuts a polytope into simplices, from its face lattice; no Delaunay property) and
  `convex_hull` (of the union of two polyhedra).
- `lib/_sage_polyops.py` and `lib/_sage_padic_ext.py`: `_lower_hull`, the lower convex hull of planar points in the order of x, for Newton polygons.

`engine/py/python/sagebrush/_sagelib` has copies of these files. The other hits are names in lists, texts and interval hulls (`Ball::hull`).
We found no Delaunay triangulation, in-circle test, circumcentre or point location, and this pack does not use the functions above.

Nearest sites (searched on 2026-12-26): `lib/scipy/spatial/_kdtree.py` has `KDTree` and `cKDTree`, in Python, for any dimension, `k` neighbours and
other norms, with rounded distances. `nearest` here is for the sites of a triangulation, decides exactly and has a fixed rule for ties; it replaces neither.

## 1. Input
`delaunay(points: &[[C; 2]], cancel)`, `C` = `f64` or `i64`.
- Every finite `f64` is allowed (subnormals, up to the largest finite number) and every `i64`. A coordinate means
  its exact real value. `-0.0` and `0.0` are the same number.
- `cancel: &mut dyn FnMut() -> bool`; `true` stops the call with `Error::Cancelled`.

Errors (values, never panics): `NotFinite(i)` (NaN or infinity in point or query `i`, the first one; 0 for a single query),
`TooManyPoints` (more than `MAX_POINTS` = 2^29 - 1, so that 4 times a triangle's number fits in 32 bits), `OutOfMemory` (a buffer sized by the input could not be
reserved), `Cancelled`, `Internal` (a state that section 5 proves impossible; it is there so that a bug would be
an error and not a wrong answer or an endless loop).

## 2. Output
`kept[i]` = the smallest index `j` with point `j` equal to point `i`. The *sites* are the points with `kept[i] = i`.

**`Shape::Path`** when there are fewer than 3 sites or all sites are collinear: the sites sorted by (x, y).
Not an error.

**`Shape::Triangulation`** otherwise.
- `triangles`: index triples of sites, counterclockwise, smallest index first, listed in increasing
  (lexicographic) order.
- `neighbours[t][j]`: the triangle across the edge of `t` opposite its vertex `j`, or -1 on the hull.
- `hull`: all sites on the boundary of the convex hull, also those inside hull edges, counterclockwise, starting
  from the lexicographically smallest site (x, then y).
- `cells[t]`: number of the Delaunay cell of `t`, numbered by first appearance. A Delaunay cell is the convex hull
  of all sites on one empty circle that has at least 3 sites on it (Shewchuk's Delaunay subdivision, section 2.2).

Properties: every site is a vertex; the triangles tile the convex hull; no site is strictly inside the
circumcircle of a triangle. A cell with more than 3 vertices is cut into the fan from its lexicographically
smallest vertex. So the set of triangles, as triples of points, depends only on the set of points, not on their
order or repetitions.

Queries (`q` of the same coordinate type):
- `locate(q)`: the smallest index of a (closed) triangle that contains `q`; -1 if `q` is outside the hull.
- `nearest(q)`: the site nearest to `q`, the smallest index among exact ties. Also for `Path` (`None` only if
  there are no points).
- `locate_many`, `nearest_many`: the same for a list, with the cancel check.
- A `Path` has only `sites` and `nearest`; all the other queries here belong to `Triangulation`.
- `circumcentres()`: one `Centre { x, y, err }` per triangle; `voronoi_vertices()`: one per cell. `x` and `y` are
  the exact coordinates rounded once to the nearest `f64` (ties to even, subnormals included; `±inf` exactly when
  IEEE rounding of the exact value overflows; an exact 0 gives `0.0`, a negative value that rounds to 0 gives `-0.0`). `err` bounds `|x - exact|` and `|y - exact|`: half the gap between
  floats at the larger of the two (the smallest subnormal if that half is not a float), `inf` if one of them is infinite. All triangles of one cell get the same bits.

- `regions()`: for every site the cells around it, counterclockwise: the vertices of its Voronoi region.
- `locate_within(q, tol)` (`f64`): a triangle in which all barycentric coordinates of `q` are in [-tol, 1 + tol], SciPy's
  rule for `find_simplex`. In the hull it is `locate`, exact; outside, the coordinates are rounded. If they are all at least -tol, `q` is at most
  2 tol times the triangle's diameter from it (the negative ones add up to at least -2 tol), so a query farther than that from the line of
  the hull edge it is beyond is outside; for the few others the triangles around that edge are tried, then all.
- `tree()`, `from_parts(...)`: the arrays `locate` needs, out and in again, so that a caller can keep them between two calls.

## 3. Method
1. Sort by (x, y, index), drop duplicates, look for a non-collinear triple.
2. Divide and conquer (Guibas and Stolfi, section 9, figure 23), with halving by medians alternately in (x, y) and
   (y, x) order instead of always in (x, y) order. Alternating cuts are a published optimisation: Shewchuk,
   *Triangle* (1996), section 2, who adapted it from Dwyer (1987).
3. Find the interior edges whose four points are exactly cocircular, remove them: the faces left are the cells. Cut each cell into its fan.
4. Orient, sort, link.
5. `nearest`: a search in the median tree of step 2, which is a k-d tree, stopped after 32 leaves, proposes a site (floating point, only a guess); then
   steps to strictly nearer Delaunay neighbours, decided exactly; then all ties are collected.
   `locate`: visibility walk (Devillers, Pion, Teillaud, section "Visibility and stochastic walks") from a triangle at the proposed site.

## 4. Decisions are exact
Three signs are needed: orientation (degree 2), in-circle (degree 4), comparison of two squared distances (degree 2).
Each is first computed in `f64` with an error bound, and if the bound does not decide, with integers.

Let u = 2^-53. In the evaluated formulas each monomial of the expanded determinant passes through at most k
roundings: k = 4 (orientation), 11 (in-circle), 5 (distances). A coordinate difference counts as one rounding for
both types. If nothing under- or overflows, |computed - exact| <= ((1+u)^k - 1) P, where P is the same expression with all signs
positive, and the computed P^ is >= (1-u)^k P. The tests use (k+1) u P^, which is larger, also after its own rounding.
- *No underflow or overflow* is guaranteed if all coordinates are 0 or have absolute value in [2^-150, 2^150]:
  coordinates are multiples of 2^-202, so differences are 0 or in [2^-202, 2^151], products of two and their sums and differences are
  multiples of 2^-404 (rounding keeps this), products of two such numbers are 0 or >= 2^-808, and everything is below 2^610. Every `i64` set
  qualifies too: differences are 0 or in [1, 2^64]. This is tested once for the set and once per query.
- Otherwise each call multiplies its differences by one power of two, at most 2^1000. It brings the largest into [1, 2), or, if that is below
  2^-1000, only to between 2^-74 and 1; the bound below holds all the same, only the integers decide more often. The test
  asks for more than (k+1) u P^ + 2^-900. The differences are then at most 2 and their square sums at most 8, there are fewer than 40 operations, and each
  underflow adds at most 2^-1074 times a factor below 2^10; so the additive term covers it. An overflow or NaN fails the test and goes to the integers.

Integers: the coordinates of one call are written as integers times a common power of two. If they fit in 126 bits
(always for `i64`), the determinant of the differences fits in 512 bits (`i128` when differences are below 2^62 for orientation, 2^30 for in-circle).
Otherwise the determinant in the coordinates themselves is expanded into its 6, 48 or 8 products, which are added exactly into two
sums (positive, negative) of 8704 bits; coordinates are below 2^2098, so the sums stay below 2^8398. Sizes are fixed; nothing is allocated.

Circumcentre: with B = b-a, C = c-a, D = 2(Bx Cy - By Cx) > 0, x = (ax D + Cy|B|^2 - By|C|^2)/D and
y = (ay D + Bx|C|^2 - Cx|B|^2)/D, numerator and denominator as integers (below 2^385 in the small case; in the wide case the same quotient
expanded in the coordinates, below 2^6300), then one integer division with at least 61 quotient bits and a sticky bit, rounded once.

## 5. What is proved
"Proved" means: by the cited theorem or the argument here, given that the code does what is described. The code itself is tested, not formally verified.
- **Signs**: section 4.
- **Delaunay**: Guibas and Stolfi, Lemmas 9.2 to 9.5; they allow cocircular sites. They cut by x with ties by y.
  A cut in (x, y) or (y, x) order also separates the halves by a line (tilt the axis-parallel line a little), and the proof uses
  nothing else; the two starting vertices are the extreme ones in the direction of the cut order.
- **Cells and canonical form**: across an interior edge the in-circle value is 0 exactly when both triangles have
  the same circumcircle. The Delaunay triangles with one common circumcircle triangulate the convex polygon of all sites on it
  (Shewchuk, section 2.3: they project from one face of the lifted hull), so they are connected through such edges, and removing these
  edges leaves exactly the cells. The cells are determined by the point set, and so are their fans.
- **Walk ends**: let P_t(q) = |q - centre|^2 - radius^2 for the circumcircle of t. For triangles t, t' sharing edge e, P_t - P_t' is an affine
  function that vanishes on the line of e. At the apex of t' it is P_t(apex) >= 0 by the Delaunay property, and 0 only if the circles are equal.
  When the walk crosses e from t to t', `q` is strictly on the side of that apex, so P_t'(q) < P_t(q), or the circles are equal.
  The value never increases, so a triangle could only be met again inside one cell. There the triangles form a tree, and the walk never turns
  back over an edge, because `q` is strictly beyond it. So no triangle is visited twice.
- **Nearest**: the Voronoi region of a site is cut out by the bisectors with its neighbours in the Delaunay
  subdivision, whose edges are in every Delaunay triangulation (Shewchuk, Theorem 10). So a site without a strictly nearer neighbour is nearest. Sites
  tied for nearest lie on an empty circle around `q`: two of them form a strongly Delaunay edge, three or more are the
  vertices of one cell; in both cases they are connected by edges of the triangulation, so the flood finds all.

## 6. Cost
- Triangulation: O(n log n) operations in the worst case (medians by `select_nth_unstable`, worst case linear; merges
  linear; O(n log n) sorts), O(n) memory. An exact integer decision costs a bounded number of word operations.
- `locate`: walk from a nearby triangle; short on ordinary data, **O(n) in the worst case**, no better bound is claimed.
- `nearest`: the proposal looks at a bounded number of leaves; then every step costs the degree of the site. **O(n) or worse in the worst case**
  (a hub with n neighbours, all sites on a circle around `q`).
- `Path::nearest`: O(log n).
- The cancel check runs about every thousand elementary steps (in the `_many` forms the steps down the median tree count too), but not inside a library sort or selection of up to 2^17 sites (longer ones are cut up), a copy or
  fill, nor in these plain passes over an array: bucket counts, their prefix sums, ranks, finding the start of the hull, renumbering
  the hull, building a `Path`. Each is linear. A single `locate` or `nearest` has no check; the `_many` forms have.

## 7. Limits
- Queries have the coordinate type of the points (no `f64` query on an `i64` set).
- No constrained edges, weights, insertion or deletion; no coordinates for the unbounded Voronoi edges.
- One thread.
