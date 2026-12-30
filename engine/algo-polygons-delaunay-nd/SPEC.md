# new.delaunay-nd: Delaunay triangulations, convex hulls and Voronoi diagrams in R^d

For points in any dimension d >= 2. All decisions (which cells, which facets, which corners, who is a neighbour) are exact for
the doubles given: a double stands for the binary fraction that it is. Only numbers that are asked for (centres, normals,
volumes, weights) are rounded.

What our own code had before: `al.c-delaunay2` and `al.c-cdt` (the plane), `al.c-power-voronoi` (Voronoi cells in the plane),
`al.c-hull-exact` (hulls in the plane and in space), `al.c-polytope-dd` (hulls by double description, slow for many facets),
`scattered` (a Delaunay triangulation in space, inside interpolation). New here: d >= 4 at all, Voronoi diagrams in d >= 3, facets
with neighbours and equations in every dimension. In the plane and in space the exact signs are those of `al.c-predicates`.

## 1. Results
Input: n rows of d finite numbers. -0 counts as 0. Of equal points only the first takes part; the others are listed (`repeated`)
and appear in no cell. Points are numbered as in the input, from 0.

### Delaunay triangulation: `Delaunay::new(points, d, limits, stop)`
* `simplices`: d + 1 corners a cell. The cells have disjoint interiors and volume > 0, they fill the convex hull, every distinct point
  is a corner, and no point is strictly inside the sphere through a cell's corners. If d + 2 or more points lie on one empty sphere
  several triangulations are possible; section 2 says which one it is.
* Order (ours; it depends on nothing but the points and their numbers): a cell's corners ascend, but for the last two, which are
  exchanged where needed, so that det(p_1 - p_0, ..., p_d - p_0) > 0. The cells are in lexicographic order.
* `neighbors`: for each corner the cell across the opposite facet, 2^32 - 1 across the hull.
* `repeated`: pairs (point, the first one equal to it), ascending.

* `parts` gives all cells, also those at infinity, and `from_parts(points, d, corners, across, stop)` the triangulation again from them, for
  lookups at a later time. It checks that the lists fit together and have every distinct point, not that they are a Delaunay triangulation; other lists that pass
  give wrong results or an error, no panic and no endless loop.

### Looking up points: `locate(queries, tol, weights, stop)`
For each query the first cell, in the order above, that has it (closed cells, exactly); 2^32 - 1 if there is none. A query with a
NaN or an infinity is in no cell. With `weights` the d + 1 barycentric coordinates, in the order of the cell's corners: for a query in a cell
none is negative, and they are 0 exactly on the faces concerned (or if they are below the smallest double); each has an error below 1e-13 max(1, the largest |w_i| of that query). For tol > 0
a query outside the hull gets, of the cells behind the hull's facets that it is strictly outside of, the one where its least
coordinate is largest, if that is >= -tol; the first of equal ones. (This one comparison is made with the computed coordinates.) A negative or NaN tol is 0.

### Convex hull: `hull(points, d, on, limits, stop)`
* `vertices`: the extreme points, ascending. A point that lies on the hull but is not extreme is none.
* `simplices`: d corners a facet, all of them extreme points. Faces with more than d extreme points are cut into simplices;
  which cut it is follows from the coordinates and the numbers, and is not described further. The order is as above:
  ascending but for the last two, so that det(p_1 - p_0, ..., p_{d-1} - p_0, q - p_0) > 0 for q outside; facets lexicographic. In space that is
  counterclockwise seen from outside, in the plane clockwise.
* `neighbors`: for each corner the facet across the opposite ridge.
* `equations`: the outer normal of length 1 and the offset c, with n.x + c = 0 on the facet.
* `volume`: computed exactly, then rounded: a relative error of a few units of 2^-53 (of d / 10 units for large d), whatever the shape. `area`: the (d-1)-dimensional
  content of the boundary, a rounded sum of positive terms.
* `on` (if asked): the input points on the boundary that are no vertices, also those equal to a vertex, each with the first facet
  whose hyperplane has it. It costs points times facets.

### Voronoi diagram: `voronoi(join, stop)` of a triangulation
The cell of p is the set of places no farther from p than from any other point.
* `ridge_points`: pairs i < j whose cells have a common side of dimension d - 1; ascending. Two cells that touch in less are not listed.
* `ridge_vertices`: the vertices of each side, first `INFINITY` if it is unbounded. For d = 3 they are in their order around the side, else
  ascending. A side may be unbounded with a single finite vertex.
* `regions`: the vertices of each point's cell, ascending, first `INFINITY` if it is unbounded; empty for the points in `same`.
* `same`: pairs (point, the one whose cell is its own too), ascending: the repeated points, and with join = true those of section 6.
* `vertices`: with `join` = false, the centres of the empty spheres with d + 1 affinely independent points or more, each once. With `join` = true
  also those are one that only the rounding of the input keeps apart (section 6). SciPy's users expect that: a grid with
  the step 0.1 has cubes for cells, though in doubles its points are not exactly on common spheres.

### Errors (values; no input makes the library panic)
`Dimension` (d < 2, d > 2^16, or a number of coordinates that d doesn't divide); `NonFinite(i)`, the first such point; `Flat { rank }`: the points lie in an
affine space of dimension `rank` < d (`voronoi(true, ..)`: they lie in a hyperplane but for rounding; `rank` is then d - 1 or less, and only a bound); `TooManyCells`: more than `Limits::cells`; `Parts`: `from_parts` was given lists that don't fit; `TooMany`: more than 2^30
points, a list of more than 2^32 entries, or determinants of more than 10^8 bits; `Memory`; `Stopped`: `stop` returned true; `Internal`: a state
that the proofs exclude, returned instead of a wrong answer. Checked in this order: d and the length, finite, number, flat.

The lists that grow with the input are allocated with a check (`Memory`); short ones, of the size of a cell, of a determinant or of the cells around one edge, are not:
where even these find no memory the process ends, as everywhere in Rust.

## 2. Which triangulation, if several are possible
Give the points infinitesimal heights: point i is lifted to (p_i, |p_i|^2 + e_i), where e_i > 0 is infinitely larger for the lexicographically
larger point. The triangulation is the lower hull of the lifted points. It is unique, and since the lexicographic order is a property of the
points alone it doesn't depend on their numbers or on the order in which they are inserted. This is the rule of our `scattered`
pack (d = 2, 3), so both give the same cells.

How a tie is decided (`Geo::inside`). For a cell with corners p_0..p_d, positively oriented, and q on its sphere, q = sum w_i p_i with sum w_i = 1. The height of
the lifted q over the plane of the lifted cell is e_q - sum w_i e_i. The largest e with a coefficient other than 0 decides. Go through the
corners and q, the lexicographically largest first: at q the difference is positive, no conflict; at a corner i with w_i != 0 it
has the sign of -w_i, a conflict if w_i > 0; and w_i has the sign of the determinant with q in the place of p_i.

This is the idea of Edelsbrunner and Muecke, with one difference: only the heights are perturbed, never the points. So
no cell is flat, where a perturbation of the coordinates can leave cells without volume along the hull.

## 3. Building the triangulation
A cell at infinity stands behind each facet F of the hull, so all cells together form a sphere, and each has d + 1 neighbours. Points are
inserted one by one. A finite cell is *in conflict* with q if the lifted q is strictly below its lifted hyperplane (with the
rule of section 2: never on it, unless q is a corner). A cell at infinity is in conflict if q is strictly outside F, or in the hyperplane of F and
the finite cell behind F is in conflict. The cells in conflict are removed, and q is joined to each facet between a removed and a kept cell.

**Why the new cells are not flat.** Let the facet G separate a removed cell A from a kept cell B, and suppose q is in the hyperplane
of G. (a) A and B finite: their lifted hyperplanes agree over the hyperplane of G, so q is below both or neither. (b) One of them at
infinity behind G itself: by definition it says what the finite one says. (c) Both at infinity, behind F_A and F_B, G having a common
ridge R as its finite part; the new hull facet is flat only if q is in the affine hull of R, thus in both hyperplanes. The finite
cells behind F_A and F_B both have R, their lifted hyperplanes agree over its affine hull, and they give both the same answer. Each case is a
contradiction.

**Why the removed cells are connected**, so that a search across facets from one of them finds all. Let f be the convex piecewise linear
function given by the cells, and f_C the linear function of a cell C. For x inside a finite cell in conflict go straight from x to q. The value at q
of the linear functions met on the way never decreases (f is convex), so all of them are above the lifted q too: all cells met are in conflict. If q is
inside the hull all paths end at the cell that has q. If it is outside, they leave the hull through facets that q is strictly outside of (for almost all x), and
the facets of a convex polytope that a point sees are connected through ridges.

**Why the result is the lower hull again.** It is the step "beneath-beyond" for the hull of the lifted points and a point infinitely
far up: the facets that the new point sees go, and the cone over the horizon comes. The heights with infinitesimals are elements of an ordered field, in
which the argument holds as over the reals.

**Finding a first cell in conflict** (`walk`). From a finite cell that is not in conflict go through any facet that strictly separates it from q. Such a
facet exists: a cell with q in it is in conflict (the lifted q is below f there, or q is a corner). The value h(q) of the cells' linear functions at q
strictly increases at each step, with the infinitesimals, as f is strictly convex across each facet. So no cell comes twice and the walk ends.
The same argument is the end of `locate`'s walk.

**The first cell.** The farthest point from the flat of those chosen, again and again, in floating point; if the exact determinant is 0, or there is
no such point, Gauss elimination modulo primes decides the rank (section 4) and gives the first affinely independent points.

**Order of insertion.** Rounds as in Shewchuk's notes, 5.4, with a fixed generator; within a round along a z-order curve through the
points' ranks on each axis. The result doesn't depend on it, only the time.

## 4. Signs
**Filter** (`filter.rs`), u = 2^-53. The points times one power of two are below 1 and exact. For a finite cell M has the rows
fl(p_i - p_0), each entry with a relative error <= u. R is a computed inverse. a = max row sum of |I - R M| is bounded with
the rounding of its own computation and that of M's entries. If a < 1/2, M (the exact one) is regular and |M^-1 v| <= |R v| / (1 - a) in the maximum norm. With
that the residual of the computed centre x gives a bound b for |x - centre| in each entry. The sign of |y|^2 - 2 x.y, y = q - p_0, is taken if it exceeds
(2 d + 12) u (sum |y_j| (|y_j| + 2 |x_j|)) + 2 b sum |y_j|, else the exact sign is computed. The same for the hyperplanes of hull facets (normal n, one entry of which
is 1) and for barycentric coordinates. (2 d + 12) u covers every sum of products here (at most d + 5 roundings on a path), for
d < 2^20. The filter is off for all points if a coordinate is subnormal, or if the largest and the smallest coordinate other than 0 are farther apart than
2^900; so no underflow in it exceeds the 1e-290 that is added.

**Exact signs.** d = 2, 3: `al.c-predicates`. d >= 4: the coordinates of the points concerned are integers times a common power of two, with
differences below 2^b. A determinant has at most N = d! (or (d + 1)!) products, so it is below a known 2^B. It is computed modulo primes
2^30.9 < p < 2^31 whose product exceeds 2^(B+1), by Gauss elimination without divisions in Montgomery's form, and put together by Garner's method with
digits |c_i| <= (p_i - 1) / 2. The part below digit k is at most (p_0 ... p_(k-1) - 1) / 2 in absolute value, so the sign is that of the last digit other than 0.
Primality is decided by trial division.

**Ranks.** Modulo a prime the rank is never above the true one. If it is r modulo primes whose product exceeds every minor of size r + 1, these minors are 0, and the rank is r.

**Rounded numbers.** Centres and normals get one step of refinement with the residual in twice the precision, and a bound as above; if that isn't
below 1e-17 times the size they are computed as quotients of exact determinants. The hull's volume is one exact determinant sum.

## 5. The hull
Quickhull (Barber, Dobkin, Huhdanpaa): each point waits in the outside set of one facet that it is strictly outside of; the farthest point of a set is
the next. Differences: "outside" is an exact sign, with no tolerance, and facets in one hyperplane are not merged. Only facets that q is *strictly* outside of go.

* A new facet (q, R), R the ridge between a removed A and a kept B, isn't flat: otherwise q would be in the hyperplane of A.
* A waiting point p of a removed facet that is outside the new hull sees a new facet. If it sees a kept one, then in the old hull the facets it sees are
  connected, and some ridge R of the horizon lies between a removed A and a kept B that p sees both. The affine function that vanishes on (q, R), positive
  outside, is a combination of those of A and B with coefficients -B(q) >= 0 and A(q) > 0, so it is positive at p. If it sees no kept facet it sees a new one, being outside.
* A corner v that is not extreme lies in the relative interior of a face of dimension >= 1 of the hull. In a facet of the hull that has that face, v is
  no vertex, so at least two of our simplices in that hyperplane have the corner v, and two of them are beside each other across a ridge with v.
  So only the corners of ridges between coplanar facets are in doubt. For these: v is extreme exactly if the normals of the
  facets with corner v span the space (rank modulo primes). If a corner was not extreme the hull is built again from the extreme points.

## 6. The Voronoi diagram
**join = false.** Cells with the same sphere are beside each other across facets (together they triangulate the hull of the points on that sphere), so classes are found across facets
by exact signs. The same for the hull's facets in one hyperplane. The classes are the cells of the Delaunay subdivision, and the outside facets. An edge ab
of the triangulation is an edge of the subdivision exactly if a and b are all that the classes with both have in common (the intersection of all of
them is the smallest face with ab). The edges of the subdivision are dual to the sides of dimension d - 1.

**join = true.** This is a rule, not a theorem: "one vertex if the last digits of the coordinates could make the difference". A *unit* of a coordinate is u = 2^-53 times its *size*, and the size
is found by columns (`src/round.rs`), since a time beside a length says nothing about the length's digits:
* **A column without rounding has size 0.** That is a column of whole numbers, as long as the largest is below 2^52, so that a double there could have a fraction (whole seconds, milliseconds, microseconds since 1970, counts, dates as
  20261229). And one of few steps: let 2^e be the greatest power of 2 of which all its numbers are whole multiples, and `free` the number of zero bits that the largest number of the column then has at its end; free >= 10, at most 2^20 steps of 2^e between the least and the largest number
  (0, 0.25, 0.5, ...), and two different numbers that aren't 0, or free >= 20. All this is read from the bits. Where it is an accident the vertices of that table stay apart, which does little harm. A column of one single value is exact too (its points lie in a hyperplane, so there is no diagram; it matters only when
  repeated points have gone).
* Else the size of x_j is the largest of
  - |x_j|;
  - the column's scale, the median of its |x_j| that aren't 0: a number near 0 has usually come there as a difference of numbers of that size. But at most 1024 times the largest coordinate of the same point (among columns with rounding), unless
    that one is at most 16 units of the scale: then the point is taken for the origin but for rounding;
  - 1/8 of the largest coordinate of the same point in the columns with rounding whose scale is at most 2^20 times this column's: turning a point puts the rounding of its large coordinates into the small ones;
* **What is not in the rule:** a column of exact multiples of a power of 2 is not taken for a damaged one, however long its numbers are. (An earlier version did: it gave such a column half its last step as a unit, so that lattices moved by 1000 and back got their vertices.
  But a clock of 256 ticks a second, bytes over 2^30 and Garmin's degrees give the same numbers with nothing lost, and up to four sides in ten were missing.) So a lattice that was moved by 100 widths and more, and back, may keep vertices apart, with tiny sides between them: too many does less harm than too few.
* A column whose scale is at most 16 units of the points' usual distance from the middle is nothing but rounding of the others and takes that distance for its scale (a plane turned by pi in space: Flat).

So one far point doesn't set the size of the others, and the unit in which one column is measured has nothing to do with the others but through the third point.

*Equal numbers in one column move together:* they were rounded alike. The bounds below are sums over the coordinates of the points in question; in each column the terms of equal numbers are added first, and
then the absolute values. (Rows of one time have it to the same error, so nothing about them depends on it.)

* **Rows that are one.** Two points are one if in every column their numbers are equal, or the column isn't exact, has a number that isn't whole, and they differ by at most **4 units of that column alone**: 4 u times the largest of the two numbers and the column's scale (at most 1024 times the largest coordinate of the two points, as above).
  Never does another column's size count here. The first point, by number, stands for the later ones within 4 units of it, and they are listed in `same`; nothing is one by way of a third. 4 is the smallest whole number that has what a person writes in two ways: i x 0.1 and 0.1 added up to 20 times differ by up to 3.4 units, 0.1 + 0.2 and 0.3 by 1.3,
  x - 32 over 1.8, back again by 2.0, (x + 100) - 100 by 2.5. And times in seconds since 1970 that are a millionth apart stay two until 2038 (4.9 units now). The seam of a closed curve or surface (its last points are the first but for sin(2 pi) = -2.4e-16) is often within 4 units, not always: in a torus nine rows in ten, in roses one in seven.
* **Points nearby.** Points that have an edge and differ by at most 4096 units (of the larger of the two sizes) in every coordinate, and are not one, keep their own cells: all cells with such a point are taken as they are, as with join = false. (Points only some units of rounding apart bend the hyperplanes and spheres of
  the cells around them by more than the bounds below.) So beside a seam that isn't within 4 units there are small cells and sides, and no side is missing.
* q counts as on the sphere of a cell with the centre x if moving q and the corners by 16 units in each coordinate can put it there, to first order: |  |q - x|^2 - r^2 | is less than
  32 u times the sum over the columns j, and over the different numbers in j, of | the sum of w_i (p_ij - x_j) | times the size, w the barycentric coordinates of q in the cell and -1 for q itself. (The centre x is refined for this, section 4;
  and where the rounding of doubles isn't small beside the bound, as with a column of times, the left side is calculated in double-double numbers. A bound 0 leaves it to the exact sign.)
  In the same way q counts as in a hull facet's hyperplane, with the normal in the place of p_i - x. Coordinates below 2^-900 of the largest count as 0 here.
* A cell (a hull's facet) is *thin* if such moves can make it flat: 32 u times the same kind of sum with g_ij, g_i the gradient of w_i, is at least 1. (Where the columns are so different in size that the cell's matrix can't be inverted,
  they are measured in powers of 2 first.)
  Thin cells are the slivers that rounding makes of points in one hyperplane or on one sphere. They count for nothing, but the search for classes goes on through them.
  If all are thin, those of points nearby included, the points are `Flat`.
* Two cells beside each other, or with only thin ones on the way, are one class if all corners of the one are on the sphere of the other,
  the smaller sphere being the one asked. A class is the union of what is joined so; its vertex is the centre of its largest cell.
* **The classes must fit together.** Where digits were lost only some of the cells of a box may be joined, and a side could go with the others. Three things are looked at: (a) all corners of a thin cell are corners of one class: else it isn't nothing; (b) an edge ab goes only if it is a diagonal of what its classes have in common. The corners of that are on one sphere;
  if all but a and b are outside the ball with the diameter ab, that ball and the sphere have a hyperplane between them that has a and b alone, so ab is an edge of their hull and no diagonal. So one of the others, c, must have (c - a).(c - b) <= |ab|^2 / 1024; (c) every point that isn't in `same` has a side.
  The points of (a), a and b, or the point without a side: all cells with them are taken as they are, as with join = false, and the diagram is made again; so, if need be, with more points, after seven rounds with all.
Without any tie or near tie both ways give the same.

*Not proved:* that the classes with join = true are always the cells of a convex subdivision. Where they are not, ridges may be missing or superfluous near the
places concerned. What was checked, with counts, is in RESULTS.md. **What goes wrong, seldom:**
* Points in general position that lie on a common sphere to within the bound are joined, and a side between two of them can go: of about 21000 ridges of 1000 rows [time, x, y] 0 to 4 for times since 1970 with fractions, at 256, 512 and 1024 ticks a second as at 100 and 1000. That is what the last digits allow; whole numbers, or the times less the first one,
  have none of it.
* Lattices moved by 100 widths or more and back keep vertices apart (of 2999 small ones 749; before 40, and 12 with a side missing, now none). So do lattices with a point again more than 4 units off, and closed surfaces whose seam is so: a sphere of 25 x 13 rows from linspace has 102 vertices for 1 and 681 sides for 552. Leaving the last row out gives the one vertex.
* A point 1e13 or more times farther out than the others lie apart: vertices of a turned lattice stay apart; helper points at 1e14 times the distances of the others can take a side.
* A small cluster within about 1e-15 of the origin among points of size 1 counts as rounding.
* Vertices that are near each other for another reason than rounding are not joined.

A vertex beyond the largest double is given as infinite.

For d = 3 the order around a side follows the cells around the edge; in joined classes, common third corners; if that isn't decisive
(only seen in subnormal data), the angles of the classes' centres of mass.

## 7. Time and memory
The number of cells is up to the order of n^ceil(d/2). For points in a bounded part of space at random it is about 6.7 n (d = 3), 29 n (d = 4), more than 100 n (d = 5). The time is about proportional to the cells made, with
d^3 for each. Memory: 16 (d + 1) + 4 bytes a cell for the triangulation, and up to twice that while a list grows; the Voronoi diagram needs several times that for a while.
No limit is built in but `Limits::cells`. `stop` is asked between blocks of work of a few milliseconds each on average; the longest gaps are those of single passes over and sorts of all points or cells (0.6 s for
500000 points in space, RESULTS.md), and in high dimensions single determinants (about 2 s at d = 100).
The worst case of the walk is not bounded better than by the number of cells.

## 8. Not here
* **Tetrahedral meshes by refinement.** Left out. The proof that Delaunay refinement ends (Shewchuk 1998) asks that segments and facets
  that meet project onto each other's outside (the projection condition; roughly, no angle below 90 degrees), and that points put on a facet lie on it. In doubles a new point on a slanted facet doesn't.
  With exact signs, as here, the facet is then no longer flat and the proof doesn't apply.
* Constrained Delaunay triangulations, weights, the furthest-site diagram, adding points later, d = 1.
