# al.c-hull-exact: exact convex hull in dimension 2 and 3

## What exists already
Nothing in Rust. `lib/_sage_polyhedra.py` (Python) builds small polyhedra by double description, and
`lib/_sage_polyops.py`, `lib/_sage_padic_ext.py` have a lower hull for Newton polygons. None of them handles
large point sets, merged facets with outward normals, or doubles taken exactly.

## Input
`hull(points, dim, options, cancel)` with `dim` 2 or 3 and a flat list of `n * dim` coordinates, of one kind:
`I64` (any `i64`), `F64` (any finite double, taken as the exact dyadic rational it is; -0.0 is 0),
`Rat` (`BigRational` with positive denominator, reduced or not).
At most 2^32 - 2 points in the plane and 477218588 = floor((2^32 - 1) / 9) in space (`max_points`): what 32-bit numbers of points and of half-edges can name. Points may repeat, and may be collinear or coplanar in any way.

`options`: `seed` of the insertion order (it can't change the result), `measures`, `lattice`, `boundary`.

### Errors (values, not panics; for running out of memory see "Memory")
| error | when |
|---|---|
| `Dimension(d)` | `dim` is not 2 or 3 |
| `Length` | the number of coordinates is not a multiple of `dim` |
| `NotFinite(i)` | coordinate `i` (position in the flat list, the first such) is NaN or infinite |
| `Denominator(i)` | the denominator of coordinate `i` is not positive (possible with `Ratio::new_raw`) |
| `TooManyPoints(n)` | more than `max_points(dim)` points |
| `Cancelled` | `cancel()` returned true |
| `Internal(what)` | an invariant failed. By the proofs below this can't happen; it is there instead of a panic |

They are tested in this order: dimension, length, number of points, coordinates. `Cancelled` can come before an
error in the coordinates is found.

## Output
Write P for the set of points and H = conv(P). A *face* is as usual, the empty face and H included.
* `rank`: r, the dimension of the affine span; -1 for no points.
* `vertices`: the extreme points of H as input indices, the smallest index among equal points, in lexicographic
  order of the coordinates. Everything below names a vertex by its **position in this list**.
* `cycle` (r = 2; else empty): the vertices counterclockwise, from the lexicographically smallest. In 3-space:
  seen from the side to which `normal` points.
* `normal` (r = 2 in 3-space; else `None`): the primitive integer normal of the plane whose first nonzero
  coordinate is positive.
* `facets` (when r = `dim`; else empty). In 3-space: one per 2-dimensional face, so coplanar triangles are
  merged. `cycle` is counterclockwise seen from outside and starts at the lexicographically smallest vertex;
  `normal` is the primitive integer outward normal a, `offset` the exact b with a.x <= b on H and equality on the
  facet; `area_squared`, `area` (double). Order: by `cycle`, lexicographically. In the plane: the edges, `cycle`
  = [u, v] in counterclockwise direction, in the order of `Hull::cycle`; `area` is the length.
* `edges` (r >= 1): pairs u < v, sorted. For r = 3 `facets` = [f, g]: f has the edge in the direction u to v,
  g in the direction v to u. For r < 3 it is `None`.
* `f_vector`: numbers of faces of dimension -1, 0, ..., r. (No points: `[1]`.)
* `lattice` (option): `levels[k]` lists the faces of dimension k-1 as increasing lists of vertex positions, in the
  order of `vertices`, `edges`, `facets`; `covers[k]` are all pairs [i, j], sorted, with face i of `levels[k]`
  contained in face j of `levels[k+1]`.
* `equations`: the affine span as the reduced row echelon form of [A | b], A x = b, `dim` - r rows. For no points
  the span is empty and the only row is [0 .. 0 | 1].
* `measures` (option): `volume` = the `dim`-dimensional volume (area for `dim` = 2; 0 if r < `dim`),
  `measure_squared` = the square of the r-dimensional volume (r = 0: 1; r = -1: 0), `centroid` of H with
  respect to r-dimensional volume (empty for no points), each exact and as doubles.
* `boundary` (option): every input index that is not in `vertices` but lies on a proper nonempty face of H, or is
  a copy of a vertex, with the smallest face containing it, as (dimension, index in that level), in increasing
  order of the input index. Dimension 0 means a copy of a vertex. A point in the relative interior of H is not
  listed (so for r = 1 only copies of the two ends are).

The doubles are the exact values rounded to nearest, ties to even; beyond the largest double: infinity.

The output is a function of the set P and of the index names: nothing in the definitions refers to the input
order except "the smallest index".

## The surface as simplices
`surface(points, hull, cancel)` turns a hull of full rank of doubles into what Qhull gives: `simplices` (each edge in the plane; in space each facet
cut into the triangles at its first vertex, all counterclockwise from outside), `neighbors`, `equations` (outward unit normal u and c, with
u.x + c <= 0 on H; each has an error of a few units in the last place), `area` (the sum of the facets'), `vertices` as input indices
(counterclockwise in the plane, else increasing), and `coplanar`: for each point of `boundary` its index, a simplex of its facet, and the
nearest vertex of that facet. The corners and neighbours are exact; the nearest vertex and the triangle within a facet are found in doubles.

`candidates(points, dim, cancel)` does step 2 below alone and gives the indices that remain, increasing.

## How it is computed
1. **Frame.** Per axis, a monotone map to doubles in [0, 1], and exact integers.
2. **Discard.** With 200 points or more: the hull of the (at most 26) points extreme in the directions
   {-1,0,1}^dim is computed by the same function; a point that the filter proves strictly inside all its facets is
   dropped. Such a point is interior to H, so it is neither a vertex nor in `boundary`.
3. **Sort** lexicographically, join equal points (smallest index).
4. **Plane** (`dim` = 2, or rank 2 in 3-space after dropping the first axis on which the normal is not 0): Andrew's
   two monotone chains, popping on "not a left turn".
5. **Space:** four points not in a plane, O their centre; the other points in (pseudo)random order into a
   triangulated boundary T; each waiting point is kept with the triangle of T that the ray from O through it
   leaves by. Then coplanar neighbours are merged.
6. Normals, areas, volume (cones from vertex 0 over fans of the facets), centroid, lattice.

### Signs
Let ETA = 2^-53. The approximate coordinates f of a point are its image under an increasing affine map per axis
into [0, 1], with error at most ETA each (one rounding of a value at most 1, or a cut at 2^-62 and one rounding).
Such maps change neither the orientation signs nor the order. The rounded map is monotone, so f decides the order
unless two values are equal, and then the exact coordinates are compared.

For a plane through a, b, c let u = b-a, v = c-a in doubles, U and V their largest absolute entries, n = u x v,
s = n.q - n.a in doubles. The entries of u, v have error at most 6 ETA (this covers c = O, the mean of four
points: error at most 4 ETA, plus that of a, plus a rounding). So an entry of n has error at most
12 ETA (U+V) + 72 ETA^2 + 4.1 ETA U V <= 14.1 ETA (U+V) + 73 ETA^2, as UV <= (U+V)/2. In s this counts at most 6 times;
the errors of q and a and the roundings add at most 31 ETA max|n| <= 31.4 ETA (U+V). Together less than
**128 ETA (U+V) + 512 ETA^2**, the bound `e` in the code, with room for the rounding of `e` itself and for
underflow. If |s| > e the sign of s is right. The same count in the plane gives 9 ETA (U+V) + 32 ETA^2, and the code
uses 16 ETA (sum of absolute entries) + 64 ETA^2.

Otherwise the sign is computed exactly:
* If on every axis the coordinates are integer multiples of one number (its own for each axis) with all differences below 2^16, f is
  exact, and n.q, n.a and s are integers below 2^53 in units of a power of two: e = 0 is right.
* If the differences are below 2^60: entries of n below 2^124 (with 4 O - 4 a for O), products with differences
  below 2^60 are summed in 192 bits.
* Else big integers; rationals get one denominator per point, so no common denominator of all points is formed.

### Correctness in the plane
Reading points in lexicographic order, the chain keeps left turns only and removes b from a, b, p only if b is on or
above the segment ap (b lies between a and p in the order), so b is not a vertex of the lower hull. A chain of
strict left turns from the first to the last point with no point below it is the lower hull. The reversed order gives
the upper one. Both chains have only two points exactly when all points are collinear. A point on an edge lies
between its ends in the order, so one more pass finds all boundary points.

### Correctness in space
Invariant: T is a triangulation of the boundary of H_r = conv(points so far) by nondegenerate triangles with
vertices among the points. Let p be the next point.

*Visible region.* p sees a triangle if p is strictly beyond its plane. All triangles in one facet of H_r agree. Move p a
little towards an interior point: strict signs stay, zeros become negative, so the visible region is the part of the
boundary seen from a point in general position: a disc bounded by one cycle, the horizon. It is connected, so the
search from one visible triangle finds it.

*New triangles.* If p were on the line of a horizon edge it would be in the planes of both its triangles and see neither.
So the cones over horizon edges are nondegenerate. Hidden facets stay; a facet G with p in its plane gains
exactly the triangles over those of its edges that p sees in that plane, and these are its horizon edges.
So the invariant holds for H_{r+1}.

*Waiting points.* Let q be kept with triangle t that contains the exit point x of the ray Oq, and let t be removed.
If the new exit point were in the relative interior of a hidden triangle, x would be the same point, which is in t: no.
So the ray leaves through (the closure of) the star of p. The star is a fan around the axis Op whose sectors have
angles below pi, as O is interior; binary search by the sign of (O, p, w_i, q), with the half turn from w_0 kept
separately, finds the sector. If q does not see that triangle, it is in H_{r+1} and is dropped, or, if it lies in it, kept
for `boundary`.

*Merging.* Neighbouring triangles are coplanar iff the far vertex of one is in the plane of the other. A facet is a convex
polygon, so its triangles are connected by such steps, and those of two facets never are. A vertex of T has 0, 2 or at least
3 non-coplanar edge pieces when it is in the interior of a facet, inside an edge, or extreme.

### Cost
Plane: O(n log n) sign tests. Space, with m points inserted in a uniformly random order after the first four:
* **Triangles created: expected at most 15 m + 32 H_m + 14** (H_m the harmonic number), for every input, with any
  number of coplanar or collinear points. *Proof.* Step r creates one triangle per piece of a horizon edge E of
  H_{r-1}: 1 + (points of T inside E). Say p is beyond facet F at E and not beyond G.
  (a) p not in the plane of G: then E is an edge of H_r, and p is the only point off the line of E in the new facet at E. So
  given the set of points, at most 2 choices of the last point per edge of H_r; there are at most 3(r+4)-6 edges, and
  at most r+4 points inside edges, each in one. The expected number is at most (6(r+2) + 2(r+4))/r.
  (b) p in the plane of G: the line of E stops carrying an edge, for good (if it carried one of a later hull, its
  intersection with H_r would be a face). So this happens at most once per creation of an edge line, and a point
  inside E passes once from an edge to the interior of a facet, m+4 times in all. An edge line is new at step r only if p is one
  of exactly two points on it: at most 2 choices per edge, expected number at most 6(r+2)/r, and 6 at the start. Sum over r.
* **Relocations of one waiting point q: expected at most 8 H_m + 1**, if no other input point lies on the line through O and q. *Proof.*
  Let x be the exit point. It is in a triangle of three points of the set; if the last point is none of them, x was the exit
  point before. So x changes with probability at most 3/r. If x stays and its triangle is removed, x is on a horizon
  edge, and not at an end of it, as that would be an input point on the line through O and q. Case (a) has probability at most 2/r,
  case (b) happens at most once per value of x.
* One relocation takes O(log k) sign tests, k the number of triangles created in that step.

So the expected number of sign tests is O(n log n) if no line through O holds two input points. Such lines never affect
the answer, only this bound. The proof is for a uniformly random order. The code uses a fixed generator (xorshift64), so for an input made to
fit the seed the time can be quadratic.

A sign test is constant time for `I64` and grows with the exponent range for `F64` (up to 2098 bits) and with the
digits for `Rat`. The exact volume and centroid of points with unrelated denominators have about as many digits as
all those denominators together; `measures: false` avoids them.

### Cancel
One counter runs through all loops of a call, and `cancel` is asked at least every 1024 steps. A step is the work on
one point, coordinate, triangle, half-edge, vertex, edge or facet in one loop: a bounded number of operations, or a binary search.
When the measures are computed from rationals off the grid (below), whose sums grow long, it is also asked before
every addition to them, and later at least every ten integer operations (products, quotients, gcds) on them.
Sorting is done in runs of 2^14 by the standard library, with an ask before each, and by merging, which counts its steps.
There is no ask inside
* one such run, or one call that allocates, fills, copies, rotates or frees memory;
* one operation on exact numbers, such as a sum, product or quotient of two rationals with its gcds, or one rounding to a double.

So there is no bound in seconds: with coordinates of ordinary length the gaps are some milliseconds; with 4000 rationals with 60-bit denominators there were gaps of 0.25 s in the measures. "Off the grid": the coordinates of some axis have no common
denominator below 2^60, or differences of 2^60 or more over it.

### Memory
Memory is not bounded in advance, and running out of it is not an error value: the process is ended by the allocator or the
system, as for any Rust program. Measured with 32-bit addresses, input included, coordinates of ordinary length:
about 120 bytes for each point in the plane, 320 if all are vertices, 1700 in space if all are vertices. `candidates` takes 100 bytes for each
point, and the hull of what it leaves is the hull of all, so points in the interior need not be held twice. Nothing is promised for longer numbers (doubles with exponents far apart, rationals with
many digits), whose normals, offsets and measures need more (the triangle (0,0), (2^(2^32),0), (0,1), one coordinate of 512 MB, needs more
than 5.8 GB), nor that 2^27 points fit in the memory of a given 64-bit machine.

## Proved and not proved
Proved above: the filter bounds, the correctness of both algorithms, the bounds on triangles and relocations.
Not proved: running time for the pseudorandom order, and anything about the time of big-integer arithmetic. The code
itself is not formally verified. Independent programs in Python tested its answers (an exact certificate, brute force over all pairs
or triples, Qhull and Magma as black boxes); tests/fixed.txt has 51 results of one of them, tests/fixed.py.

## Choices the entry left open
* No points: rank -1, the empty face alone, equation 0 = 1.
* In the plane the edges are also returned as `facets` with primitive outward normals.
* `boundary` also lists copies of vertices, with dimension 0.
* Every waiting point has one location; the full conflict graph is not kept.
