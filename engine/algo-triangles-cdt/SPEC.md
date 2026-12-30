# al.c-cdt: constrained Delaunay triangulation, and triangulation of polygons with holes

State of our own code (step 0): nothing in Rust in `engine/` or `lib/` computes a Delaunay or
constrained Delaunay triangulation. `lib/_sage_polyhedra.py:1398` triangulates one convex polytope in
Python for volumes; it takes no constraints and is not Delaunay.

Crate `sb-cdt`, std only, `#![forbid(unsafe_code)]`.

## 1. Entry points

| function | input |
|---|---|
| `triangulate(points: &[[f64;2]], constraints: &[[usize;2]], cancel)` | points, constraints as index pairs |
| `triangulate_i64(points: &[[i64;2]], constraints, cancel)` | the same with integer coordinates, exact over all of i64 |
| `triangulate_polygon(rings: &[&[[f64;2]]], cancel)` | `rings[0]` is the outer ring, the others are holes |
| `triangulate_polygon_i64(rings, cancel)` | the same with integers |

`cancel: &dyn Fn() -> bool` is polled at the start and then on every 2048th step of the work; when it returns true the
call returns `Error::Cancelled`. Which passes have no poll is said in section 3. `&never` never cancels.

### Input range
- Every finite f64 is accepted, subnormal numbers and 1e308 included. `-0.0` equals `0.0`.
- At most `MAX_POINTS` = 357913941 points (their half-edges, fewer than 6 per point, are numbered below 2^31) and
  `MAX_CONSTRAINTS` = 2^32 - 1 constraints or ring edges (numbered in u32). Memory ends sooner. Larger input is
  refused before anything is allocated.
- No points at all is legal (`Collinear` with an empty chain).

## 2. Definitions

**Vertices.** Points with equal coordinates are one vertex, named by the smallest index of the group
(`vertex_of[i]`). Output triangles contain such canonical indices only, and every canonical vertex is used.
*Lexicographic order* is by x, then y.

**Constraints.** A constraint whose two ends are the same vertex is dropped and listed in `zero_length`. A
constraint with the same two end vertices as an earlier one is listed in `duplicates` as (index, earlier index).
Overlapping collinear constraints are legal. The union of all constraints is cut at every vertex that lies on
it; the parts between consecutive vertices are the *pieces*.
A *run* is a maximal segment obtained by joining collinear constraints that overlap or touch, given as the list
of all vertices on it in lexicographic order. Two runs share no piece. Each constraint c that was not dropped is
a stretch of one run. The fields of `Constraints` are `run_vertices` (the lists of all runs, one after the other),
`run_starts` (run r is `run_vertices[run_starts[r]..run_starts[r + 1]]`) and `span` (for each constraint the positions of its two
ends in `run_vertices`, the lexicographically smaller end first whatever the order in the input, or `None` if it was dropped as zero-length; a duplicate keeps its span). `split_vertices(c)` returns the
vertices strictly inside constraint c. This form is linear in the output: listing every split vertex for every constraint could be quadratic.
Runs are numbered by their lexicographically smallest end, then their other end.

**Crossing.** Constraints i and j cross properly if they meet in exactly one point, that point is interior to both,
and it is not a vertex. (If it is a vertex, both are cut there, which is legal.) If any pair crosses the
call returns `Error::Crossing { first, second, x, y }`: `second` is the smallest index i such that constraint i crosses
one with a smaller index, `first` is the smallest index that constraint i crosses, and (x, y) is the exact
crossing point as reduced fractions of arbitrary size. No Steiner point is ever added.

**Triangulation.** A triangulation of the convex hull of the vertices, with all vertices, in which every piece is an edge.
It is *constrained Delaunay* if for every edge that is not a piece and has a triangle on both sides, the
vertex opposite in one triangle is not strictly inside the circumcircle of the other. By the Constrained Delaunay Lemma
(Shewchuk, Lecture Notes, Theorem 13; Shewchuk and Brown, section 4, credit it to Lee and Lin 1986) this says the same as: no vertex visible from
the interior of a triangle is strictly inside the triangle's circumcircle.

**Tie rule.** Join triangles that share an edge which is not a piece and whose four vertices are cocircular. The resulting *cells* are
convex polygons inscribed in circles. Each cell is cut into a fan from its lexicographically smallest vertex.

**Output (`Triangulation`).**
- `triangles[t] = [a, b, c]`, counterclockwise, the smallest index first; the list is sorted. So the output is a
  function of the input alone, not of the order in which things were inserted.
- `neighbours[t][k]`: the triangle across the side opposite to `triangles[t][k]`, or `NONE` (u32::MAX) on the hull.
  (Same convention as `scipy.spatial.Delaunay.neighbors`, which uses -1.)
- `constrained[t][k]`: whether that side is a piece.
- `inside[t]` and `inside_rule`:
  - `EvenOdd` if every vertex is an end of an even number of pieces. `inside[t]` is the parity of the number of
    pieces crossed on a path from the unbounded face to t (each piece counts once, also if several constraints
    cover it). With no constraints at all, every flag is false.
  - `Reachable` otherwise. `inside[t]` is true if no path leads from outside the hull to t without crossing a piece.

**Collinear input.** If all vertices lie on one line (0, 1 and 2 vertices included) the result is
`Outcome::Collinear`: the vertices in lexicographic order, and the same constraint report. There are no triangles.

**Polygons.** A ring is a closed chain of points; the closing point may be repeated, and equal consecutive points
are merged. Orientation does not matter. Points are numbered through all rings in order. Accepted are exactly the inputs in which every ring is a
simple polygon with at least 3 distinct vertices, no two rings have a common point, every hole lies inside the outer ring, and
no hole lies inside another. A vertex with an angle of 180 degrees is legal. The result has the triangles of
the polygon only, exactly n + 2h - 2 of them (n distinct vertices, h holes), and `NONE` as neighbour across every ring edge.
`PolygonTriangulation` has no `constrained` field: a side is on a ring exactly if its neighbour is `NONE`.

If a hole is out of place, the smallest such ring is named: `HoleOutside` if it is not inside the outer ring, else `HoleInHole`.
In polygon mode `Crossing` names a ring edge by the number of the point where it starts.

### Errors
`TooManyPoints`, `TooManyConstraints`, `NonFinite {index}`, `IndexOutOfRange {constraint}`, `Crossing {..}`,
`Cancelled`; for polygons also `NoRings`, `RingTooShort {ring}` (fewer than 3 distinct vertices, so also the ring A, B, A, B),
`RingsTouch {edge, point}` (a repeated vertex, a vertex on an edge, an overlap: point number `point` lies on the ring edge that starts at
point number `edge`, or is equal to that point), `HoleOutside {ring}`, `HoleInHole {ring}`. `Internal(text)` is returned
in place of a panic if an internal invariant fails; no input is known that gives it. For polygons the checks run in
this order: size, non-finite, short ring, repeated vertex, crossing, vertex on an edge, hole position.

## 3. Method and cost

n points, k constraints. "Expected" is over the random numbers of the program (fixed seed; they affect only the time).

1. Sort the points, merge equal ones: O(n log n).
2. Delaunay triangulation by divide and conquer with vertical cuts (Guibas and Stolfi, section 9): O(n log n) worst case.
3. Join constraints into runs: exact sort by direction, then by line, then along the line: O(k log k) worst case.
4. Insert the runs in random order. The start of each piece is looked for from both ends in step (Shewchuk and Brown, section 7).
   The crossed triangles are removed and the two cavities filled: up to 24 chain vertices by gift-wrapping (Shewchuk's
   Lecture Notes, section 3.9), larger ones by random incremental insertion (Shewchuk and Brown, Fig. 5).
5. Tie rule, regions, flags: linear. Sorting the output: O(n log n).

Shewchuk and Brown prove expected O(n log n + n log^2 k) for their insertion. That bound is **not claimed** here: we use Lawson flips where
they use Chew's algorithm a second time, and pieces that share a run are not in independent random order.
After a crossing is found, a binary search over the constraint list finds the pair to report: up to
log2(k) more insertion rounds.

**Polls of `cancel`.** Every loop that evaluates a predicate counts its steps, the sorts included (the standard library sorts short
stretches, which our own code merges), and `cancel` is polled on every 2048th step. A unit test
counts the determinants between two polls on nine inputs with up to 65536 points or constraints; the most is 4918. No poll happens
while memory is allocated or copied, nor in simple passes over an array with a few machine operations per element (looking for NaN and
infinity, copying the input, the global scaling of section 4, filling a table). Such a pass takes time proportional to the size of the array. Measured gaps are in RESULTS.md;
no bound in seconds is claimed.

**Memory.** Measured on points near a grid, input and output included, with at most two constraints: 204 to 214 bytes per point from 2^20 to 2^24
points in 64 bit code, and 212 to 222 in wasm32 at 2^20 and 2^22 points. Constraints add to it: 2^20 points take 230 bytes per point with 100000 short
constraints and 272 with 500000 (64 bit). So 2^24 points need about 3.4 GB, which is near the most that the 4 GB of wasm32 hold.

## 4. Predicates

`cross` = sign of (b-a) x (d-c), `orient` = `cross(a,b,a,c)`, `incircle` = sign of the 3x3 determinant with rows
(p-d, |p-d|^2). Let u = 2^-53.

*orient filter: accept the sign if |det| > 4u P, P = |l| + |r| as computed.* The differences are correctly rounded (for i64 the difference is formed as an integer and
rounded once), so each computed product is the true one times (1+e)^3, |e| <= u, and the error of l - r before its rounding is
at most (3u + O(u^2)) P. The last subtraction is correctly rounded, so it keeps the sign and changes the size by a factor within 1 +- u. So 3u + O(u^2) < 4u suffices.

*incircle filter: accept if |det| > 16u P, P = the same expression with absolute values.* Each term is lift * (x - y): the lift
has relative error 4u (difference twice, product, sum), each product x, y 3u, their difference 1u, the outer product 1u, the two final sums 2u:
together 11u + O(u^2) relative to P, below 16u.

*Overflow and underflow.* The filter is used only if P is in (1e-250, 1e300) for orient, and P > 1e-200 with
the sum of the lifts < 1e60 for incircle. An underflow adds an absolute error of at most 2^-1074 to a product, which later grows by a factor
of at most about 1e60, so it stays far below u * 1e-200. A NaN or infinity fails the comparisons. If the test fails for reasons of scale, it is repeated with
the differences multiplied by a power of two; the same bounds hold.

*Exact stage.* The coordinates are written as integers over a common power of two. If they are below 2^61, 128 bit products and a
256 bit sum are enough (bounds in the comments); otherwise integers of any length are used. So the sign is exact for all finite input.

*Global scaling.* If the largest coordinate is outside [1e-25, 1e25), all are multiplied by one power of two, but only if every
coordinate can be scaled back to its old value. This changes no sign. Crossing points are computed from the original coordinates.

## 5. What is proved

**The result does not depend on the order of insertion.** For a triangulation S of the vertices that contains all pieces,
let f_S be the function on the hull that is linear on each triangle and equal to x^2 + y^2 at the vertices. An edge is
locally Delaunay exactly if f_S is convex across it, and its four vertices are cocircular exactly if f_S is linear across it.

*Claim: if T is constrained Delaunay, f_T <= f_S for every such S.* Take an open edge e of S. It contains no vertex, and it is
either an edge of T, where f_T = f_S, or it crosses only edges of T that are no pieces (the pieces are edges of S). In that case f_T is convex along
e, f_S is linear, and they agree at the ends, so f_T <= f_S on e. The interior of a triangle of S contains no vertex and no
part of a piece, so f_T is locally convex there, hence convex; f_S is linear and f_T <= f_S on the boundary, so also inside.

So any two constrained Delaunay triangulations have the same f. The cells of the tie rule are the connected components of the
hull minus the pieces minus the points where f is not linear, so they are the same for both. The triangles of one cell are inscribed
in one circle, and each edge between two of them is a chord with one of them on each side; so the cell is the convex polygon spanned by its vertices, and
the fan from the lexicographically smallest vertex is defined and unique.

**Cavities.** Every filled cavity is checked before it is used: all triangles counterclockwise, all inner edges locally
Delaunay. Both methods keep the combinatorial form of a triangulated polygon with the chain as boundary; with positive triangles
the number of triangles over a point is the winding number of the chain, 1 in the cavity and 0 outside, so the check proves that the cavity is tiled.
If the check fails, the cavity is redone by gift-wrapping, and checked again. The new triangles together with the old ones satisfy the local
condition also along the rim of the cavity: that is Shewchuk and Brown's section 3 ("all the other triangles remain constrained Delaunay") with the lemma of section 2.

**Flags.** If every vertex has an even number of pieces, the pieces form an even subgraph, and the parity of crossings
is the same on every path between two faces.

**Polygon count.** Once the rings are known to be simple and disjoint, Euler's formula gives n + 2h - 2 triangles; the program also
compares its count with that number.

**Taken from the literature, not proved again:** correctness of divide and conquer (Guibas and Stolfi, section 9) and the Constrained Delaunay Lemma.
**Shown by tests only:** that the code does what this text says. The program does not check its whole output; `check/checker.py` does.

## 6. Limits

- One thread. No Steiner points, no refinement, no removal of points or constraints.
- Inputs whose exponents vary over the whole f64 range need many long integers and are much slower (RESULTS.md).
- `Internal` and the second attempt at a cavity have never been seen in a test, so those paths are untested as a whole. A unit test shows that
  the check refuses wrong cavities, and that gift-wrapping alone gives the same triangles on a cavity of 40 vertices.
- An f64 input is taken literally: points computed with rounding are usually not exactly on a line or circle.
