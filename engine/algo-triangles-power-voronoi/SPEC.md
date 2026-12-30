# al.c-power-voronoi: power diagrams clipped to a convex window

Nothing of this exists in Rust in `engine/` or `lib/` (a grep for voronoi, delaunay, power diagram and regular triangulation
finds only lists of names of other systems), so this pack is new.

## 1. What is computed
Input: sites p_0..p_{n-1} in the plane, weights w_i (0 when not given), a convex window W with nonzero area.
pow_i(x) = |x - p_i|^2 - w_i.

    C_i = { x in W : pow_i(x) <= pow_j(x) for all j }          (the power cell of site i in W)

Of several sites at one position only the winner (below) has a cell; the lists of the others are empty by convention.

* **Cell.** If C_i has interior points, the output is its list of vertices, counterclockwise, starting at the
  lexicographically smallest one (least x, then least y), strictly convex: no repeated and no straight vertex.
  Otherwise the list is empty.
* **Sides.** Side k joins vertex k to vertex k+1 (cyclically). Its label is `Window(e)` when it lies on the boundary of W,
  else `Site(j)`, the one site j whose cell is on the other side. When a bisector runs along the boundary of W the label
  is the window's (the site beyond has no area in W). No side has length zero.
* **Status.** `Cell`; `Duplicate(j)`: site j has the same position and wins; `Hidden`: the cell has no interior in the whole
  plane; `Outside`: it has interior in the plane, but not in W. All but `Cell` have an empty list.
* **Equal positions.** The largest weight wins, then the smallest index. All the others are `Duplicate(winner)`, also when
  the winner is itself hidden.
* **Numbers per cell.** Area, centroid, and the second moment about the site, the integral over C_i of |x - p_i|^2.
* **Neighbours.** The pairs i < j with a common side of positive length in W, sorted.
* **Lloyd step.** Each site with a cell moves to its centroid (uniform density); the others stay where they are.

### Window
A box [x0,x1] x [y0,y1] has the sides 0 bottom, 1 right, 2 top, 3 left. A polygon is a list of vertices v_0..v_{m-1},
in either orientation; side e joins v_e to v_{e+1 mod m}. Repeated consecutive vertices and straight vertices are allowed and
are dropped. When several input sides lie on one line, the label is the one of them that comes first counterclockwise (also
when the input is clockwise).

### Input modes
| function | input | output |
|---|---|---|
| `power_diagram` | f64 | f64 numbers, rounded as in section 3 |
| `power_diagram_i64` | i64 | rationals |
| `power_diagram_rational` | `BigRational` | rationals |

All decisions (which half-planes bound a cell, statuses, first vertex, labels) are exact for the given numbers in all three
modes: an f64 stands for the binary fraction it is.

## 2. Errors (values, never panics)
`NotFinite`; `LengthMismatch` (weights and sites); `BadWindow` (fewer than 3 vertices, a turn the wrong way, a turn back
along the same line, more than one revolution, no area; a box whose `min` is not below `max` in both coordinates); `TooLarge`
(more than 2^30 sites or window vertices: points and triangles are numbered in 32 bits); `Flat` (`voronoi` only, section 10); `Cancelled` (the caller's `cancel` function returned true);
`Internal` (a state the proof excludes; returned instead of a wrong answer).
No sites is legal: the diagram is empty.

**Rational data.** Let S be the least common multiple of all denominators, as they are given. No length is
refused: long numbers, and in the rational modes cells of many sides, cost time and memory (section 7).

**Several faults in one input.** The first one in this order is returned:
1. `LengthMismatch`, then `TooLarge` for the number of sites, then `TooLarge` for the window. Nothing else was read by then.
2. f64: `NotFinite`, wherever the NaN or infinity stands. Rational: `NotFinite` for a denominator 0.
3. `BadWindow`.

`Cancelled` comes at whatever question `cancel` returns true, so it can precede everything but point 1 (and `NotFinite` in f64).

The counts don't bound the memory: 2^24 sites need several GB (an estimate from
167 MB for 4 10^5 sites), and where the allocator has less (always on wasm32)
the process ends there, as everywhere in Rust. The entry asks for 10^5 sites.

Some operations of `sagebrush-bigint` on very large numbers poll the engine's own interrupt flag; when the *host* sets that
flag they unwind with its `Interrupted` payload. That is the engine's protocol and not an error of this pack.

For callers: `<` and `==` on two `BigRational` with different denominators recurse once per common term of their continued
fractions, and can overflow the stack for numbers of some thousand bits. The pack itself never compares rationals so. The
derived `==` of `Window`, `Measures` and `Diagram` does. The results are in lowest terms, so long ones are better compared by
`numer()` and `denom()`.

## 3. Rounded output (f64 mode)
u = 2^-53.
* **Vertices:** each coordinate is the f64 nearest to the exact coordinate (ties to even). So a vertex shared by
  several cells has the same bits in all of them. (Two different exact vertices can round to the same f64 pair.)
* **Area, second moment:** relative error at most 2^-52.
* **Centroid:** each coordinate c is off by at most 2^-52 |c| + 2^-99 M, M the largest absolute value of a coordinate of
  the window.
* The bounds on the area, the moment and the centroid hold when the result is in the normal range of f64. Results beyond it become infinity (an area of a window
  of side 1e200) or subnormal numbers or zero.

## 4. Method
1. All input is scaled to integers over one common denominator (a power of two for f64).
2. Equal positions are removed. The sites are put into a pseudorandom order (fixed seed).
3. The lower convex hull of the lifted points (p, |p|^2 - w), as a triangulation of the plane, is built by inserting the
   sites one by one. Each site not yet inserted waits in the bucket of a triangle that contains it. "Ghost" triangles with
   a vertex at infinity cover the outside.
4. With weights, sites whose lifted point is not a strict vertex of the hull are found (their cell in the plane has no
   interior) and, if there are any, step 3 is repeated without them.
5. The cell of i is the intersection of W with the half-planes of its neighbours in the triangulation, by one pass over the
   lines in angular order. A cell whose dual triangles are all certified inside W does not look at W.
6. If all sites are collinear, step 3 is replaced by a lower hull along the line.
Every decision is the sign of a determinant: first in f64 with an error bound, then exactly (256-bit integers when the
scaled coordinates have at most 60 bits, else big integers).

## 5. Proofs

### 5.1 The insertion (method, step 3)
Lift a site to (p, |p|^2 - w). The lower hull of the lifted points is the graph of a convex piecewise linear function f on
the convex hull of the sites. The invariant: the triangles are a triangulation of that hull on whose triangles f is linear.
A triangle is *in conflict* with a new site q when the lifted q is strictly below its plane. A ghost (a, b, infinity) is in
conflict when q is strictly outside the hull edge a b, or on the line a b with the lifted q strictly below the line through
the lifted a and b (the plane of the ghost is the vertical plane over a b, turned a little).
* *If the triangle that contains q is not in conflict*, the lifted q is on or above f, and f does not change.
* *The conflict region is star-shaped around q, so a search across sides finds all of it.* For x in a conflict triangle, walk
  from x to q. The supporting planes of f at later points of the walk have larger values at q (f is convex along the
  segment), so if the lifted q is below the first plane it is below all of them. Almost all x give a walk that meets no
  vertex but q.
* *No boundary edge a b of the region is in line with q.* The planes on its two sides agree over the line a b. If q were on
  that line, q would be below both or neither. So q sees each boundary edge from strictly inside, and the triangles
  (q, a, b) are proper. They and the triangles kept have the new f as their function.
* *Buckets.* A waiting site r of a killed triangle lies in one of the new ones: this is clear when the killed triangle is
  finite, and when r is inside the new hull. If r was strictly beyond a killed hull edge u v and is outside the new hull, it
  is strictly beyond one of the two new hull edges a q, q b: the points beyond u v and within both of those lines form a
  triangle with corner q that lies in the new hull.

### 5.2 The half-planes of the neighbours suffice
Fix x. pow_j(x) = (|p_j|^2 - w_j) - 2 x.p_j + |x|^2, so pow_j(x) is the value at the lifted p_j of f plus a linear function
(plus the constant |x|^2), for every site j that is a vertex of the triangulation. That sum g is convex, and linear on each
triangle. If g at i is at most g at all neighbours of i, then g has a local minimum at i, and for a convex function that is
a global one. Sites that are not vertices lie on or above f and don't matter.

### 5.3 Hidden sites and labels
The cell of i has interior in the plane exactly when the lifted i is a strict vertex (extreme point) of the lower hull. Step 4
decides this with the half-planes of 5.2 and keeps only such sites; removing the others does not change f. Then a common side
of positive length of two cells is an edge of the hull between two facets that are not coplanar, and its ends are neighbours
in every triangulation of the hull, because no other lifted site lies on that edge. The label is unique: if pow_i = pow_j =
pow_k on one line, then pow_j - pow_k is linear, zero on the line, and so only one of j and k can have area beyond it.

### 5.4 The intersection in angular order
Lines l_1, l_2, ... come by strictly increasing direction of the outward normal, over less than one turn, each less than
half a turn after the one before. (The window's normals and the normals to the neighbours have this property; of two equal
directions only the tighter line is kept.) Claim: after each step the chain holds exactly the lines that bound Q, the
intersection so far, in order, and Q has interior; or the routine has returned "empty" and Q has no interior.
Let l be the new line, n its normal, and d_1, ..., d_r the chain.
* *Q bounded.* Over Q, n.x is largest at the common point of d_r and d_1. If that point satisfies l, l is redundant and is
  skipped. Else going back from it, and forward from it, n.x decreases to its minimum at a vertex. So the vertices not
  strictly inside l are a run around that point, and the two loops remove exactly them. If none is left, Q cut by l has no
  interior.
* *Q unbounded.* No line was skipped so far, so d_r is the line before l, and n.x does not decrease along the last ray.
  If l is less than half a turn after d_1, n.x goes to minus infinity along the first ray (or the line, if r = 1): nothing
  is empty, and only vertices at the back can fail. Otherwise n.x does not decrease outwards along the first ray either, its
  least value over Q is at a vertex, and the argument for bounded Q applies.
* A line stays exactly when one end of its side is strictly inside l, that is, when it keeps a side of positive length. So
  no side of length zero is ever reported.
* Q becomes bounded exactly when r >= 3 and d_1 is less than half a turn after d_r; it stays bounded.

### 5.5 Signs
In f64 every entry is compared with a majorant, the same formula with absolute values. With exact approximations an entry of
a row has error at most 5u (c) or u (a, b) times its majorant and a determinant at most 12u; the code uses 16u. With rounded
approximations (rational data; integers over 2^53) the figures are 9u, 3u, 20u and 40u. The surplus covers the second-order
terms and the rounding of the bound itself. Turns use 4u (Shewchuk's bound is (3 + 16u) u) and 16u.
Underflow: sums of two products get 1e-290 on top. A determinant with all majorants of c at most 1e90 has all factors of c
below 2^301, so an underflow of less than 2^-1070 in one of its parts contributes less than 2^-768; the code allows 1e-180.
Larger rows are left to the integers. Overflow makes the bound infinite or NaN, which decides nothing.
Integers with |x|, |y| < 2^60 and |w| < 2^120: |a|, |b| < 2^61, c <= 2^124 in absolute value, 2x2 minors
<= 2^123, and the sum of three products stays below 2^249.

### 5.6 Rounded numbers
Double-word operations carry a radius. Joldes, Muller and Popescu prove relative errors of 3u^2/(1-4u) (sum, their
Algorithm 6), 7u^2 (product, Algorithm 10) and 15u^2 + 56u^3 (quotient, Algorithm 17); the code adds 16u^2 each time, and
small absolute terms for underflow. A vertex is rounded when both ends of the interval round to the same f64, else computed
as one fraction of integers. Areas, moments and centroids are taken when the radius is at most 2^-60 relative (centroid: or
2^-100 M), else computed in fixed point with 128, 256, ... fractional bits and a proved error until that holds. This ends,
because area and moment of a cell are positive and the centroid has the absolute alternative.

## 6. The certificate (check/check.py)
An output is right if, exactly: each vertex is the common point of the lines named by its two sides, and turns left; each side
runs forward along its line; the polygon goes round once; each vertex is in W and no site has smaller power there than i; and
the areas add up to area(W). Besides, by definition and not needed for the proof: a side on the boundary of W has the window's
label, the first one of its line. Proof: W and the condition "power of i least" are convex, so each polygon is inside its C_i;
the C_i of different positions have no common interior and cover W; so the sum forces equality for each.
For f64 output it asks for the bounds of section 3; where the exact measure is beyond the range of f64 it accepts infinity, and
below the normal range an error of 2^-1074 more.
The certificate does not tell `Hidden` from `Outside`; the second method (clipping by all n - 1 half-planes) does. The second
method does not look at the measures, the pairs, or the site a `Duplicate` names; the certificate does.

## 7. Cost
n sites, m window sides.
* Memory O(n + m) numbers.
* For sites in general position (no four lifted points in a plane, no three sites on a line): an expected O(n) changes of
  the triangulation and O(log n) rebucketings per site over the random order (Mount, lecture 13: at most 3/i at step i), each
  O(log d) signs for a cavity with d edges. The order comes from a fixed seed; data made against it could cost O(n^2).
  For degenerate data there is no proof here, only the measurements in RESULTS.md.
* The cells: O(d) signs for d neighbours, and O(m) more for each cell not certified to lie inside W. So many sites outside a
  window with very many sides cost O(n m).
* A sign that f64 does not decide costs a few 256-bit products, or big-integer products of up to about 4 times the bits of
  the scaled coordinates (some 8000 bits when f64 exponents range over everything).
* In the rational modes nearly all the time goes into the measures: products of the vertices' denominators, and gcds to
  reduce them. Data with many different denominators are brought to one common denominator, which can be long though each
  one is short. Measured (RESULTS.md): 10^5 sites take 4 s for integers up to 10^6 and 60 s for denominators up to 200; 100
  sites of 4000 bits take 13 s.
* `cancel` is asked between blocks of work, also while the input is read and inside a cell. The work is counted in units
  that grow with the length of the numbers. Not interrupted: the sorts (of all sites, by position), loops over all sites
  that only copy or compare numbers, and one operation on big integers. RESULTS.md has the longest gaps
  that were measured; they are no bound.

## 8. Proved, and not proved
Proved above, given the correct integers of `sagebrush-bigint` and IEEE arithmetic: the combinatorial output, the statuses,
the rounding of the vertices, the error bounds of the measures, the rational results. Not proved: the cost on degenerate or
adversarial data. The proofs are on paper, not formal.

## 9. Limits
Two different exact vertices of a small cell can round to the same f64 pair; use a rational mode when that matters. Only
convex windows, uniform density, one thread.

## 10. The whole plane (`voronoi`)
`voronoi(sites, join, cancel)` gives the Voronoi diagram as a graph: vertices, ridges (pairs of sites with a common side) with
their two ends, and the corners of each region counterclockwise; `INFINITY` stands for the missing end of an unbounded one. No weights.
* **Method.** Steps 1 to 3 of section 4. Two finite triangles beside each other have one centre exactly when the fourth
  corner lies on the circle of the other three (determinant 0). The classes of triangles joined so are the vertices; an edge
  between two classes, or between a class and infinity, is a ridge (5.3); the classes around a site, in order, are its
  region. Each vertex is the centre of its class's largest triangle, rounded once as in section 3.
* **`join = false`:** the exact diagram of the numbers given.
* **`join = true`:** what the last digits of the coordinates can keep apart is joined. A rule, not a theorem. A *unit* of a coordinate is u = 2^-53 times its *size*,
  which is found by columns, x and y each by itself (`src/round.rs`, the same file as in algo-polygons-delaunay-nd, whose SPEC.md, section 6, has all of it): a time beside a length says nothing about the length's digits.
  A column of whole numbers below 2^52, or of few steps of a power of 2 with at least 10 free bits, has size 0. Else the size is the largest of the number itself, the median of
  its column (at most 1024 times the site's larger coordinate, unless that one is nothing but rounding), and 1/8 of the other coordinate if that column isn't 2^20 times as large. That a column's numbers are long and exact multiples of a power of 2 says nothing against it (a clock of 256 ticks a second). Equal numbers in a column move together.
  - Four corners p_i: their determinant is the sum of s_i |p_i - x|^2, s_i the signed double area of the other three, for any x; with x the centre of the circle through all four a move of the corners changes it by
    2 sum s_i (p_i - x) dp_i. They count as on one circle when |det| < 12 u times the sum over the columns k, and over the different numbers in k, of |sum of s_i (p_ik - x_k)| times the size: moves by 6 units (12 in place of the 32 of more dimensions). x is the centre
    of the smallest of the four circles. The determinant is calculated in double-double numbers where doubles aren't enough. Corners that agree to 4096 units in both coordinates are left as they are, since such a move could turn
    their bisector.
  - Three sites count as on one line when moves by 12 units can put them there, by the same sum with the derivatives of the double area.
  - A triangle on the hull whose third corner lies between the ends of its hull edge and on one line with them so counts as flat:
    it belongs to infinity, and its other two edges to the hull.
  - Sites all on one line so with two far apart ones: `Flat`, as for sites exactly on one line.
  So points on a circle or of a turned grid get the vertices they were meant to have, also after a move by its own width and back; after longer ones some vertices stay apart, with tiny sides between them. In general position nearly nothing changes, also far from the origin and with a column of times: of 8900 ridges of 1000 rows
  0 to 5 are lost where the times are milliseconds since 1970 with fractions or seconds with 256 to 1024 ticks, none where they are whole (tests/plane.rs). Only sites at equal places are one. Where such a side is missing its two ends were nearer than the digits can tell.
* **Tests:** tests/plane.rs compares every ridge, end, corner and vertex with the clipped diagram in a window around all vertices.
