# al.c-minkowski-convex: exact Minkowski sums and differences in the plane and in space

## Where it is used
`Polyhedron.minkowski_sum` in `lib/_sage_polyhedra.py` for exact polytopes in the plane and in space (kernel: `engine/algos-polygons/src/minkowski_convex.rs`).
The method it had takes the hull of all pairwise sums by double description; it stays for few vertices, other dimensions and unbounded polyhedra.

## Input
`A` and `B` are nonempty finite lists of points of R^2 or R^3, each list given as `i64`, `f64` or `BigRational`
(the two lists may differ in kind). An `f64` stands for exactly the number it holds. Each list stands for its
convex hull, which may be a point, a segment or flat. Repeated points and points that are not vertices are
allowed. Below, A and B are the hulls and h(A,u) = max{u.a : a in A}.

## Calls
| call | result |
|---|---|
| `sum2`, `sum3` | A + B = {a + b} |
| `obstacle2`, `obstacle3` | A + (-B) = {a - b}: the t for which B + t meets A |
| `difference_body2`, `difference_body3` | A + (-A) |
| `meet2`, `meet3` | where 0 lies in A + (-B): `In`, `On` or `Out` |
| `erode2` | A - B = {x : x + B is contained in A}, plane only |

**Exact numbers** in every result are rationals in lowest terms with a positive denominator.

**Polygon** (`sum2`, `obstacle2`, `difference_body2`): the vertices, counterclockwise from the lexicographically
smallest, no three collinear. A segment has 2 vertices, a point 1. Each vertex has its exact coordinates, the
same rounded to `f64`, and `pair = (i, j)`: positions in the input lists with vertex = A[i] + B[j]
(A[i] - B[j] for the obstacle and the difference body, where B = A). Both points are vertices of their hulls. The points are unique; if a point is repeated in the list, its
first position is given.

**Polyhedron** (`sum3`, ...): the vertices in lexicographic order, as above, and a shape:
- `Solid(facets)`: every facet once, coplanar pieces merged. A facet has `cycle` (vertex numbers,
  counterclockwise seen from outside, starting with the smallest number, no three consecutive collinear),
  `normal` (outward, integers with gcd 1), `offset` (= normal . x on the facet, rational), and `face_a`, `face_b`:
  the vertices of the faces F(A,u) and F(+-B,u) with facet = F(A,u) + F(+-B,u), u the normal, as input positions,
  from 3 on counterclockwise seen from the side u points to; where the list starts is not specified. Facets are sorted by `cycle`.
- `Flat(facet)`: the sum has dimension 2. `normal` is primitive with its first nonzero entry positive, and
  `cycle` is counterclockwise seen from the side it points to.
- `Segment`: 2 vertices. `Point`: 1 vertex.

**Meet**: `In` means that 0 is an interior point of A + (-B) in R^2 or R^3. If A + (-B) has lower dimension the
answer is only `On` or `Out`. So `Out` is exactly "A and B are disjoint"; two crossing segments in the plane
give `In`; two crossing segments in space give `On`.

**Erosion**: the vertices of A - B, counterclockwise from the lexicographically smallest, exact and rounded.
0 vertices: empty; 1: a point; 2: a segment. A must have area. This is not A + (-B).

**Rounded coordinates** are the `f64` nearest to the exact coordinate, ties to even, with gradual underflow;
an exact value that rounds beyond the largest finite `f64` gives an infinity. A negative value that rounds to zero gives `-0.0`;
an exact 0 gives `0.0`. The rounded points need not be
in convex position.

## Limits and errors (values, no panics)
There is no limit on what is computed but the range of the numbering. Memory is not bounded by an error value: an allocation that fails ends
the process, as everywhere in Rust, so a host bounds it before the call (`need` in `engine/algos-polygons/src/minkowski_convex.rs` has a bound for every
part), and `sum3_within` takes the most vertices a sum in space may have.
- `Empty`: a list is empty. `NotFinite`: NaN or an infinity. `ZeroDenominator`: a rational built with
  denominator 0 (`new_raw`); unreduced rationals and negative denominators are accepted.
- `TooManyPoints`: more than 2^30 points in both lists together (a difference body counts its list twice): places, and Quickhull's
  triangles, at most four a point, are 32-bit numbers.
- `TooManyPairs`: in space, 2^32 or more pairs (hull vertex of A, hull vertex of B), known once both hulls are built: the pairs are
  32-bit numbers, and their table takes 4 bytes for each.
- `TooManyVertices`: only from `sum3_within(a, b, most, cancel)`: the sum has more than `most` vertices. |A| |B| are possible; a few times
  |A| + |B| are usual.
- `NoArea`: `erode2` with A a point or a segment.
- `Cancelled`: the callback `cancel` returned true.
- `Internal`: a state that the proofs below exclude. No test has produced it.

`cancel` is called after an estimated amount of work: the loops that compute with coordinates count their steps, weighted by the
length of the numbers. (Passes that only copy, renumber, free memory or look at lengths do not ask; they are linear in the size of the data.) One step is not interrupted. For long numbers a step can be a gcd or several
products of numbers much longer than the input's, so there is no fixed bound in seconds: up to half a second
was measured near 65536 bits. A test in `src/lib.rs` counts the work between two calls. If a host uses the engine's own
interruption (`sagebrush_interrupt::request`), the engine's big integers may answer it by unwinding, as everywhere
in the engine; this pack never requests it.

## Method
**Numbers.** All decisions are signs of exact integers. If all coordinates of both lists are integer multiples of
one unit 2^e/L, and a bound on the multipliers got by adding bit lengths is at most 2^58, the work is done on machine integers
(`Small`); all intermediate values fit, see the comments in `src/kernel.rs`. For `i64` and `f64` input this means: the multipliers are
below 2^57 in absolute value, 2^e being the largest power of two that divides all coordinates. The choice changes the speed, not the result. Otherwise it is done on big integers, on a common grid if that is
short, else with one denominator per point (`Big`), so unrelated denominators never multiply up over the list. In
`Big` a sign is first tried in `f64` with an error bound, and computed exactly if the bound does not decide; the bound is
derived at `Big` in `src/kernel.rs`. It rests on IEEE arithmetic with rounding to nearest, and on the engine's
integer-to-`f64` conversion having a relative error of at most 2^-50 (documented by dashu as rounding to nearest; tested here).

**Plane.** Hulls by sorting and one scan (Mount, lecture 2). Then the edges of both polygons are merged by angle
(Toussaint, section 4, theorem 4.5; Mount, lecture 34).

**Space.** The hulls of A and B are built by Quickhull (Barber, Dobkin, Huhdanpaa, section 2) with exact signs.
The entry suggests the hull of all pairwise sums. We do not form it; the facets are enumerated directly from the
description in Fogel, Halperin, Weibel, section 2 (the overlay of the Gaussian maps):
1. each facet normal u of A (both normals if A is flat), with the face F(B,u);
2. each facet normal u of B, with F(A,u), unless F(A,u) has dimension 2 (then it was found in step 1);
3. each edge e of A and f of B, not parallel, with u = +-(e x f) such that F(A,u) = e and F(B,u) = f: a parallelogram.

A flat sum is computed in its plane by the plane method.

**Erosion.** A - B is the intersection of {x : u.x <= h(A,u) - h(B,u)} over the edge normals u of A. The
lines come sorted by angle. The lower and the upper envelope are built by one scan each (Mount, lecture 6), and
one sweep in x finds where lower <= upper.

## Proofs
**P1. Faces.** F(A+B,u) = F(A,u) + F(B,u) for every u (Mount, lecture 34, "Observation"): u.(a+b) is maximal
iff u.a and u.b are. Hence a vertex of A+B is a+b for exactly one pair, and a and b are vertices.

**P2. Plane.** By P1 the edge vectors of A+B are those of A and B, with parallel ones of the same direction added.
A strictly convex polygon listed counterclockwise from its lexicographic minimum has its edge directions strictly
increasing in the range (-90, 270] degrees when -90 is counted as 270. The merge therefore yields them in order, and
the lexicographic minimum of A+B is the sum of the two minima. Points have no edge; segments have two opposite ones.

**P3. Facets in space.** Let A+B have dimension 3. u is a facet normal iff F(A,u)+F(B,u) has dimension 2. If one of
the two faces has dimension 2, u is a facet normal of that solid, or a normal of that flat set: steps 1 and 2.
Otherwise both have dimension at most 1 and both must be edges, not parallel, and u is orthogonal to both: step 3.
Every facet is found once, since step 2 leaves out what step 1 found, and in step 3 u determines e and f.

**P4. The test in step 3.** Let e be an edge of A, a0 one end, and for each of the (at most two) facets at e let p be
a vertex of it that is not on e. For u orthogonal to e, F(A,u) = e iff u.(p - a0) < 0 for these p.
"Only if" is clear. "If": A lies in the wedge a0 + {t e + r (p1-a0) + s (p2-a0) : r, s >= 0} cut out by the two facet planes
(for flat A: in a half plane; for a segment: on its line, and there is no condition), so u.(x-a0) <= 0 on A with equality
only for r = s = 0, that is on e.

**P5. Quickhull with degenerate input.** A facet is "visible" from p if p is *strictly* above its plane. Let p be
outside the current polytope H, and p' = p + t(c - p) with c interior and t > 0 tiny. The strictly visible facets of p are
visible from p', and those with p in their plane or below are strictly below p'. So the strictly visible set of p is
the visible set of the point p' in general position, which is connected with a simple closed horizon. At a horizon edge e
between v (visible) and n (not visible), p is not on the line of e, since it is not in the plane of v; so the new triangles are not
degenerate. They are facets, or parts of facets, of conv(H + p) by the Beneath-Beyond theorem (Theorem 1 in the preprint named in PROVENANCE.md) in its weak
form. *Points are not lost:* let q be above a removed facet, and outside the new polytope. If q is above no new
triangle, it is above a kept facet g. The visible set of q in H is connected and contains the removed facet and g, so it
contains v and n on both sides of some horizon edge e. With linear forms l_v, l_n, l_t (positive = above) for v, n and the new triangle t at e,
l_t is a positive multiple of l_v(p) l_n - l_n(p) l_v, with l_v(p) > 0 >= l_n(p); so l_t(q) > 0, a contradiction.
At the end adjacent coplanar triangles are merged and the strict planar hull of each group is taken, so points inside facets or edges
disappear. Two adjacent triangles are coplanar iff they belong to the same facet.

**P6. Erosion.** x + B in A iff u.x + h(B,u) <= h(A,u) for all edge normals u of A (A is the intersection of its edge half planes;
compare the inequalities in Gabidullina, theorem 3.4; the paper defines its difference as {a - b}, so only the inequalities are
the same, and we do not rely on it). In the scan a line
is dropped iff it satisfies its constraint at the crossing of its two neighbours, which lies between them in slope, so it is redundant. What remains is the
convex function L (below) and the concave function U (above); {x : L(x) <= U(x)} within the vertical lines is an interval, found
piece by piece, bounded because A is. All degenerate results fall out: an interval of length 0, or L = U on all of it.

## Cost (n, m points; p, q hull vertices of A and B; counted in exact arithmetic operations)
- Plane: O((n+m) log(n+m)) for sorting, then O(p+q) for the sum, `meet2` and the erosion.
- Space, after the hulls: O(p q) for all steps, plus sorting (the faces found, and the output). For p >= 3 a hull has at most
  3p-6 edges (a flat one p) and at most 2p-4 facets, so step 3 tests at most 9 p q pairs of edges.
- Quickhull: no worst-case bound is claimed or proved. Triangles are worked off first in, first out; with the newest first, prisms
  took quadratic time. Points on a helix still take about quadratic time, and points crowded at a corner can take minutes.
- For `Big` one operation is one product or sum of integers of a few times b bits. The output needs gcds of numbers of
  up to about 4b bits and more (a normal is a product of two differences, each over two denominators). Six points
  with numbers of 30000 bits take seconds for 27 facets.

## Not covered
- Erosion in space, unbounded polyhedra, dimension above 3, nonconvex polygons.
- `meet2` and `meet3` build the whole obstacle; they are not a fast collision test for one pair.
- No witness (common point or separating plane) is returned by `meet`.
