# al.c-tri-interp: linear and C1 cubic interpolation on a given triangulation

Notation. `u = 2^-53`. `[a,b,c] = (ax-cx)(by-cy) - (ay-cy)(bx-cx)` is twice the signed area of the triangle
a, b, c (positive: counterclockwise). All statements about signs and "contains" are about the exact real
numbers that the f64 inputs represent.

## 1. Input

`Triangulation::new(points, triangles, neighbours, cancel)`.

- `points`: n points in the plane, finite, each |coordinate| <= 2^1000.
- `triangles`: T triples of point indices, each counterclockwise by the exact sign.
- `neighbours` (optional): `neighbours[t][i]` is the triangle on the other side of the edge opposite to corner
  i of t, or -1. If given it is compared with the table computed here; any difference is an error.
- Points that belong to no triangle are allowed. They take no part in anything.
- Limits: n <= 2^32 - 2 points, (2^32 - 1)/3 triangles, 2^30 - 1 tetrahedra, because points, sides and faces are numbered in u32. No limit on values or results. The tables are requested with `try_reserve`, so a
  failed request is the error `Memory`. (An allocator that overcommits can still be killed by the system.)

Errors (`Error`): `Empty`, `TooLarge`, `Memory`, `Cancelled`, `NotFinite`, `CoordinateTooLarge`, `Index`,
`Degenerate` (exact area 0, repeated corners included), `Clockwise`, `EdgeOverlap` (three triangles on an edge,
or two on the same side of it), `NeighbourMismatch`, `Shape`, `Tolerance`, and for estimated gradients (section 5)
`EdgeTooShort`, `NotConverged`, `GradientTooLarge`.

What is **not** refused: triangles that overlap without sharing an edge, a corner of one triangle inside an edge
of another, holes, several components. Definitions below still have a meaning for these, but the
interpolant need not be continuous there. `is_convex()` tells when all this is excluded:

**Proposition 1.** Suppose the checks pass and the boundary edges (those with one triangle) form one closed
polygon that turns left or goes straight on at each vertex and turns round once. Then the triangles cover exactly
the convex region inside that polygon, their interiors are disjoint, and two of them meet in nothing, a common
corner or a common edge.
*Proof.* Let N(p) be the number of triangles containing p, for p on no edge. The triangles are counterclockwise, so
N(p) is the sum of the winding numbers of their boundaries around p. Each edge shared by two triangles is run
through once in each direction and cancels. So N(p) is the winding number of the boundary polygon, which is
convex: 1 inside, 0 outside. That gives covering and disjoint interiors. Suppose a corner v of T1 lies in T2 and is not
a corner of T2 (as an index). If v is no boundary vertex, the triangles around v, continued across shared edges,
close up and cover a neighbourhood of v; T2 has interior points in that neighbourhood, so some N(p) >= 2. If v
is a boundary vertex, the triangles around v from its one outgoing to its one incoming boundary edge cover the
region near v; T2 lies in the region and has interior points near v; again N(p) >= 2, unless T2 is one of the
triangles around v, which was excluded. So no corner lies in another triangle except as a common corner. If two
different triangles had a common point other than in a common corner or edge, then, interiors being disjoint, edges
would overlap or cross; crossing edges give overlapping interiors, and overlapping collinear edges with no corner
inside the other edge have the same two ends. QED

`is_convex()` decides the hypothesis with exact signs. It is a sufficient test: `false` proves nothing.

## 2. Location

`locate(q)` is the smallest index t such that the closed triangle t contains q, or -1 if there is none. This
holds for every accepted input, also with overlaps. A query with a NaN or infinite coordinate gives -1.

Method. If `is_convex()`: walk from the previous triangle or from a triangle near q (uniform grid of hints),
crossing an edge that has q strictly on its other side; crossing a boundary edge proves that q is outside, by
convexity. The triangle reached is unique unless q is on an edge or a corner; then the smallest index is the
smaller of two, or the least triangle of that corner, stored beforehand (Proposition 1 says there are no others).
A walk can cycle on a triangulation that is not Delaunay, so after 64 + 4 sqrt(T) steps it stops and the search below is used.
Otherwise (and as the fallback): a tree of bounding boxes over the triangles, in which *every* triangle whose
closed box contains q is tested exactly. This gives the same answer as testing all triangles.

Signs of `[a,b,c]` are exact for all finite inputs. Three stages: rounded with error bound; double-double with
error bound; an integer sum of the six products a.x b.y - a.x c.y - c.x b.y - a.y b.x + a.y c.x + c.y b.x in a
fixed-point accumulator that covers the whole exponent range (no rounding, no overflow). Bounds: section 7.

## 3. Linear interpolation

For t = locate(q) with corners p0, p1, p2: `b_i = [p_{i+1}, p_{i+2}, q] / [p0,p1,p2]`, `f(q) = sum b_i f_i`.

- b_i >= 0, and b_i = 0 exactly when q is on the edge opposite to corner i. (A computed weight is also 0 when the exact one
  is below the f64 range.)
- Computed weights differ from the exact ones by less than 2^-45, whatever the shape of the triangle
  (exact products are used where rounded ones are not good enough).
- The result is clamped to [min f_i, max f_i] of the triangle; the exact value lies there, so clamping never
  increases the error. So the bounds hold exactly, not up to rounding, and no overflow occurs for finite f.
- At a corner the weights are exactly 1, 0, 0 and the result is exactly f_i (of the triangle located).
- Error of f(q): less than 2^-43 max|f_i| + 2^-1072. (The second term is for products below the normal f64 range: with values near 1e-323 the relative
  error can be large.) So affine functions are reproduced up to that and the rounding of f_i.
- Continuous on the covered region if the triangles meet as in Proposition 1 (both sides of a common edge use
  the same two values and the same ratio on it).
- If a corner value of the located triangle is NaN or infinite, the result is NaN.

**Tetrahedra** (`TetMesh`): corners in either orientation; a face shared by three tetrahedra, or by two on the same side,
is refused. `locate` is the smallest index of a closed tetrahedron of nonzero volume that contains q, by the tree and exact
signs. Tetrahedra of exact volume 0 (Qhull makes them on grids) are accepted and counted by `flat_count()`, but never
returned. Weights are ratios of signed volumes, computed ones within 2^-38; exactly 0 for a corner whose opposite face contains q; result clamped; error of f(q) less than
2^-36 max|f_i| + 2^-1072. Outside: fill value or nearest vertex.

## 4. C1 cubic (Clough-Tocher)

Data: f_i and gradients g_i. Triangle V1 V2 V3, S its centroid, split into (Vi, Vj, S). On each part a cubic in
Bezier form (Kosinka and Barton, section 2.1). With e_ij = Vj - Vi, the ordinates are

    on the edges      b_ij = f_i + g_i.e_ij / 3                      at (2 Vi + Vj)/3
    near the corners  c_i  = (f_i + b_ij + b_ik) / 3                 at (2 Vi + S)/3
    centre of (i,j,S) m_k  = (c_i + c_j)/2 - [ r (f_i - 2 b_ij + b_ji) + (1-r)(f_j - 2 b_ji + b_ij) ] / 2
    inner             d_i  = (c_i + m_j + m_k) / 3                   at (Vi + 2 S)/3
    centre            s    = (d_1 + d_2 + d_3) / 3                   at S

r = r_ij belongs to the edge ij: the line through the centroids of the two adjacent triangles meets the line ViVj
at r Vi + (1-r) Vj; on a boundary edge r = 1/2. With Vl the far corner of the other triangle,

    r = (1 + P/(D + D'))/3,   P = [Vj, Vk, Vl],  D = [Vi,Vj,Vk],  D' = [Vj,Vi,Vl].

*Proof of the formula for r.* Vl has barycentric coordinates (li, lj, lk) in the triangle with li = P/D and
lk = -D'/D. The centroids are (1,1,1)/3 and (1+li, 1+lj, lk)/3; their line has third coordinate 0 at
parameter 1/(1-lk), and there the first coordinate is (1 + li/(1-lk))/3. QED. D + D' > 0 always.

**Theorem 2.** Let r be any real number. The formula for m_k holds if and only if the derivative across ViVj in the direction w from
S to r Vi + (1-r) Vj is an affine function along the edge.
*Proof.* w = r (Vi-S) + (1-r)(Vj-S). The derivative in direction w along the edge is a quadratic with Bezier ordinates
q0 = 3(r f_i + (1-r) b_ij - c_i), q1 = 3(r b_ij + (1-r) b_ji - m_k), q2 = 3(r b_ji + (1-r) f_j - c_j).
It is affine iff 2 q1 = q0 + q2; solved for m_k this is the formula. QED

**Theorem 3 (C1).** On triangles that meet as in Proposition 1, the surface has values f_i and gradients g_i at the
vertices and is C1. *Proof.* Inside a triangle: c_i, d_i, s are the averages required by condition (6) of Kosinka and Barton
with tau = 1/3, so the three parts join C1. Values and gradients at Vi: the ordinates f_i, b_ij, b_ik. Across an
edge: both sides are the same cubic on the edge (f_i, b_ij, b_ji, f_j), so the derivative along the edge
agrees. The line through the centroids is the same line for both sides, so both have an affine derivative in
its direction (Theorem 2), with the same end values g_i.w and g_j.w. This line crosses the edge line, because the centroids lie strictly
on different sides, so two independent directional derivatives agree along the edge. QED

**Theorem 4 (affine invariance).** If the plane is mapped by an invertible affine map x -> Mx + c and the gradients by
g -> M^-T g, the surface is carried along unchanged. (If det M < 0, two corners of each triangle must be swapped to
keep them counterclockwise.) *Proof.* g.e, centroids, midpoints and the crossing point r Vi + (1-r)Vj are unchanged; everything else is built
from these by affine combinations, symmetrically in the corners. QED

**Theorem 5 (quadratics).** If f_i and g_i are values and gradients of a polynomial p of degree <= 2, the surface is
p. *Proof.* Write p in each part in cubic Bezier form. Its ordinates satisfy the formulas for b (values and gradients), for c, d, s
(p is C1 across the inner edges) and for m (its derivative in a fixed direction is affine). These formulas
determine all ordinates. QED. Cubics are not reproduced in general.

At a corner the result is exactly f_i if the ordinates are finite. NaN or infinite f_i or g_i at a corner of the located triangle
gives NaN. There is no clamping: a C1 surface may leave the range of the data.
There is no protection against overflow, and r is not bounded: it is large where a triangle is thin or the two triangles at an edge lie far
apart along it. Inside a triangle the arithmetic stays in range if (1 + |r|) B <= 2^1000 for its three r, where B bounds
the three |f_i| and the sums |g_x e_x| + |g_y e_y| for its edges. (The second differences are at most 3B, so |m_k| <= 5 (1+|r|) B, and
no intermediate result of the evaluation exceeds 2^5 (1+|r|) B.) Beyond that a result can be NaN although the exact one is an f64 number.
**Rounding is weaker here than in the linear method.** In a triangle with a very small angle, a large gradient multiplied by an edge
vector cancels, and no error bound that is independent of the shape is claimed for the cubic.

## 5. Gradients from values

Each edge ij of length L, with a = g_i.e_ij, a' = g_j.e_ij, d = f_j - f_i, carries the cubic Hermite interpolant
of f_i, f_j and the two slopes. The integral of its squared second derivative is

    E_ij = (4/L^3) (a^2 + a a' + a'^2 - 3 d (a + a') + 3 d^2).

The gradients are the minimiser of the sum of E_ij over all edges, each counted once (Nielson's minimum norm network of 1983; the paper itself could not be
opened, the statement was read in Vlachkova's paper, problem (P_p) for p = 2). Normal equations, for each vertex i:

    sum_j L^-3 [ 2 (g_i.e) e + (g_j.e) e ] = 3 sum_j L^-3 d e.

**Theorem 6.** Write the matrix as A, and D for its diagonal 2x2 blocks. Then D/2 <= A <= 3D/2 as quadratic forms, D is
positive definite, the minimiser exists and is unique, and D^-1 A has condition number at most 3, for every triangulation.
*Proof.* x'Ax = sum over edges of 2 L^-3 (a^2 + a a' + a'^2), x'Dx = sum of 2 L^-3 (a^2 + a'^2), and |a a'| <= (a^2+a'^2)/2.
Each vertex has two edges that are not parallel (sides of a triangle of nonzero area), so D is positive definite. QED

Consequence. Scaled by R^-T A R^-1 with R'R = D (block by block), the system is M y = b with M = I + K, and the eigenvalues of K lie
in [-1/2, 1/2]. Therefore |y - y*| <= 2 |b - M y| for any y. The energy is a sum over the connected pieces of the triangulation
(triangles with a common corner are in one piece), so all this holds for each piece by itself.

**Method, first part.** Chebyshev iteration from y_0 = 0, with r_k = b - M y_k computed anew from y_k in every step:

    y_1 = y_0 + r_0,   y_{k+1} = y_{k-1} + w_{k+1} (y_k - y_{k-1} + r_k),   w_2 = 8/7,  w_{k+1} = 1/(1 - w_k/16).

*Proposition 7.* In exact arithmetic y_k - y* = T_k(-2K)/T_k(2) (y_0 - y*), T_k the Chebyshev polynomial. So on each piece the 2-norm of the error is
at most 2 (2 - sqrt 3)^k = 2 (0.268)^k times that of y*. *Proof.* Let t_k = T_k(2), so t_{k+1} = 4 t_k - t_{k-1}, and w_{k+1} = 4 t_k/t_{k+1};
then w_2 = 8/7, w_{k+1} - 1 = t_{k-1}/t_{k+1}, and 1/w_{k+1} = 1 - t_{k-1}/(4 t_k) = 1 - w_k/16. With e_k = y_k - y* and r_k = -(I+K) e_k the step is
e_{k+1} = -w_{k+1} K e_k - (w_{k+1} - 1) e_{k-1}, which is T_{k+1}(X) = 2 X T_k(X) - T_{k-1}(X) at X = -2K, divided by t_{k+1}.
The eigenvalues of X lie in [-1, 1], where |T_k| <= 1, and t_k = (c^k + c^-k)/2 with c = 2 - sqrt 3. QED

**Method, second part.** In f64 this can come to a standstill above the tolerance of the test below. The last bits of the large y keep changing from step to step, the changes run on to the
neighbours, and where y is many powers of ten smaller they are not small. So, if after 30 or more steps the largest residual of the test has not fallen to half within two steps, the rest is done with plain steps:

    y_i := y_i + r_i   if |r_i| > 16 u |y_i|,   otherwise y_i stays as it is,

with r computed in double-double arithmetic and rounded once. Here |x| is the sum of the sizes of the two components.

*Proposition 8.* If r is exact and nothing underflows, every plain step that changes some y_i lowers J(y) = y'My/2 - b'y. So the plain steps come to rest after finitely many, and then |r_i| <= 16 u |y_i| at
every vertex, which meets the test for every permitted `tol`. *Proof.* Let R be r on the vertices that are changed and 0 elsewhere, |.|_2 the 2-norm. The change is s = R + e, e from rounding the sums, at one vertex at most u (|y_i| + |r_i|)
<= (1/16 + u) |r_i| <= h |r_i|_2 with h = sqrt 2 (1/16 + u) < 0.0884. As M <= 3/2 (Theorem 6), J changes by -s'r + s'Ms/2 <= (-(1 - h) + 3 (1 + h)^2/4) |R|_2^2 < -0.02 |R|_2^2. No y can come back, and there are finitely many f64 vectors.
The test allows tol + (d_i + 8) u >= 19 u. QED. The r of the program is not exact (its error is of the size u^2 t_i, t_i as in the test), so this explains the rule; it is not a proof that the program never returns `NotConverged`.

**Difference from the entry**, which names a direct or conjugate gradient method. Round 1 used conjugate gradients. Their step lengths are quotients of sums over
all vertices, and so was the test for stopping; the smallest or steepest triangles dominate these sums, and the
gradients elsewhere, even in other pieces, were returned unfinished. Neither part above has such sums. It is not a fixed number of sweeps: it stops by the test
below, or the call fails.

**Test, at every vertex i** (every second step). |x| is the sum of the sizes of the two components. t_i is the sum of the sizes of all products
that make up r_i: those of b_i, |y_i|, and those of the sum over the edges, the two products of each slope g_j.e (one for each component of y_j) included. Accepted if

    |r_i| <= (tol + (d_i + 8) u) (t_i + tol F v_i)   for all i,

d_i the number of edges at i (at least 2), F the greatest minus the least value on the piece, and v_i such that a change of y_i below F v_i changes g_i.e by less than F
on every edge at i. So each vertex is judged by its own numbers. The last term only stops the pursuit of influences that have died out (below tol^2 of the
range of the piece). `tol` is between 1e-15 and 0.1, default 1e-14. The report has the number of steps and the largest |r_i| / (t_i + tol F v_i).
This is a statement about residuals. No bound for the error of each single gradient is proved; the bound above is one for the 2-norm over a piece. The residual is that of
the scaled system as set up in f64, not of the real-number one. check/verify.py computes the residual of the real-number system, per piece and per vertex.

An outlier in the same piece: if one value exceeds the others by more than a factor of about 1/tol, the gradients far away from it are only determined up to
tol^2 F, as the test says.

**Numbers.** R comes from plane rotations in a frame along the shortest edge at the vertex, with the perpendicular components from accurate signed
areas. The perpendicular direction has its own power of two at each vertex, so the height of a thin triangle may lie below the f64 range. Every
piece has its own power of two for the values.

**Errors.**
- `NotConverged`, for one of two reasons; the number in the error is the residual or the estimated loss.
  (a) The test is not met after 800 steps. This was not seen in any run since the second part of the method was added (RESULTS.md), but it is not excluded by a proof.
  (b) Digits have cancelled. The slope g.e on an edge is a sum of two products, and these can cancel. Then even the exact minimiser, rounded to f64, does not give the slope. This is
  estimated on every edge at both ends and in two ways: with the components of y, from which the gradient is computed, and with those in x and y that are returned and that the surface uses. The estimate is u times the sizes of the two products; if it exceeds
  2^-20 of |slope| + F in one of the two ways, the call is refused. Below that the loss is accepted and not reported: `GradientReport` has only the residual. It is an estimate, not a bound: the true error can be a small multiple of it. Seen at the default `tol`: a slope wrong by 2.3e-6 of |slope| + F, where one edge is about 1e-11 times as long as its neighbours.
  Causes: a short edge with a jump of the values gives a gradient that is large compared with the slope on a long edge at the same vertex. If the two edges are almost parallel, the products cancel in both ways. If they are perpendicular, they cancel
  only in x and y, and only if the edges are oblique to the axes: the same mesh, turned so that the edges lie along the axes, is accepted. It also happens at a vertex without a short edge, when its gradient is large because
  of a short edge at a neighbour. The rounding error of the slope is about u F times the ratio of the long length to the short one (for a thin triangle: to its height), so expect refusals from ratios of about 1e10 on.
  With gradients that the caller gives, nothing of this is tested (section 4).
- `GradientTooLarge`: a component of a gradient, as computed, is beyond the f64 range.
  **The other end of the range is not an error.** A gradient component below about 2.2e-308 is rounded to the few digits that f64 has there, or to 0, and the surface then follows the rounded gradient; neither
  the report nor an error shows it, because the residual is measured before. Seen: slope 1e-310/1e10 comes back as 1e-320, slope 1e-125/1e200 as 0. It needs values
  of about 1e-308 times the coordinates, or less: scale the values or the points first.
- `EdgeTooShort`: an edge shorter than 2^-600 times the larger of width and height of the triangulation (compared after rounding).

The gradient estimate is not affinely invariant (lengths occur in it). In exact arithmetic it is invariant under similarities; whether digits
cancel, and so whether the call is refused, can depend on how the mesh is turned.

The edge lengths come from the library function `hypot`, whose last bit may differ from one platform to the next. So estimated gradients are not the same to the last bit everywhere, and a single component
that is far below the rounding error of the slopes at its vertex can differ completely (seen between wasm32 and x86-64, only for data with exponents of +-200 and more). The slopes agree up to rounding.

**Values that are NaN or infinite** (column by column): only edges of triangles with three finite corner values enter the sum; a
vertex in no such triangle gets the gradient NaN. Theorem 6 holds for the rest. So every triangle with three
finite values has finite gradients, and the triangles touching a bad value give NaN. The gradients
are those of the triangulation without the bad triangles. The surface is not: r at an edge still comes from both triangles that share it, also if one of them is
bad, while without the bad triangle the edge would be a boundary edge with r = 1/2.

## 6. Outside

For locate(q) = -1, by choice:
- `Fill(v)`: v (NaN is usual).
- `Nearest`: the value at the nearest vertex that belongs to a triangle, smallest index among equal computed distances. It is returned as it is, also if
  it is infinite (inside a triangle an infinite corner value gives NaN).
- `Linear`: **our own definition.** Let p be the nearest point to q on the boundary edges (computed distances; ties: smallest triangle,
  then smallest edge number), T the triangle of that edge. The result is s(p) + grad s(p).(q - p), s the interpolant on T. For the linear
  method this is the affine function of T continued to q. It is continuous across the hull at p, but not everywhere outside:
  it can jump where the nearest edge changes. There is no protection against overflow here: far outside, or for large values, the result can be infinite or NaN.

**The linear continuation can be very bad beside slivers at the hull**, which Delaunay triangulations often have. The gradient of the interpolant on a triangle of height h can be of size
(range of the values)/h, and it is continued as it is: for 20000 random points in the unit square and values between 1 and 3, results of size 10^4 were seen at a distance of at most 0.2 (RESULTS.md). Rounding
errors are enlarged in the same way; the error is small only relative to the sizes of the terms (weights of q in T times ordinates), not to the result. For the cubic the rounding of p comes on top, enlarged by the distance of q
divided by the length of the edge (5.2e-14 of the terms seen at a ratio of 2700). No bound is claimed. Use `Nearest` or a fill value if the hull has slivers.

**Distances.** All coordinates, of q too, are multiplied by one power of two that brings the largest of them to between 1/2 and 1 (to between 1 and 4 if q has a coordinate of 2^1022 or more; to less than 1/2 if all are
below the normal f64 range). Then f64 values of the squared distances are compared. So near ties are decided by rounding. For `Linear`, "near" is meant relative to the whole, not to the two distances: the nearest point of an edge
is itself rounded, and an edge can be taken that is farther from q than the nearest one by about 1e-16 of the largest coordinate, whatever the ratio of the two distances (2.3 was seen). Seen for queries in gaps of 2^-56 of the extent between two edges and less, not for gaps of 2^-52.
Also, differences below about 2^-511 (after the scaling) have squares below the normal f64 range: among vertices or edges that close to q, one that is not the nearest can be chosen, however large the ratio of the distances.
A query with a NaN or infinite coordinate gives NaN for every choice (also with `Fill`).

## 7. Error bounds used for signs

Stage 1. l and r are the two rounded products, S = |l| + |r|. With 2^-900 <= S <= 2^1000, each product has relative error
at most 3u + 4u^2 (two differences, one product; an underflow in a product is below u^2 S), so |computed - exact| <= 4.01 u S. The
sign is accepted if |computed| > 4 u S, where S may be low by a factor 1-2u: the rounded products then differ by more
than 4u(1-4u)S > (3u+13u^2)S, their largest possible error.
Stage 2. Nonzero differences between 2^-400 and 2^400. If all four differences are exact, the products as pairs (p, e), p the rounded product, compare
lexicographically, because rounding is monotone: exact sign. Otherwise each product is p + s with an error of at most 8u^2 |p| in s, and
the total error is at most 16 u^2 S + 2u |value|; accepted if |value| > 64 u^2 S.
Stage 3 is exact; its result as f64 has relative error below 2^-52.
For tetrahedra: stage 1 with 10 u times the permanent (at most 8 roundings per term), then stage 3 with 24 triple products.

## 8. Cost

Setup O(T log(max degree)) time and O(n + T) memory, and for a triangulation that is not convex the tree, O(T log T). Queries: convex
case usually a few steps from the hint, at most 64 + 4 sqrt(T) and then the tree. Tree: proportional to the number of boxes that
contain q (for `locate` and for queries inside), usually O(log T), at worst T: long thin slanted triangles, or a vertex of very high degree, where the walk goes round the vertex and gives up
and the tree meets a fixed share of the triangles (RESULTS.md). For `Nearest` and `Linear` outside, the nearest vertex or boundary edge is
searched in a tree, and all of them are visited if all are about equally far from q, as at the centre of a ring. Gradients: O(n + T) per step. The number of steps grows with the logarithm of 1/tol and of the ratio of
the sizes of the triangles (Proposition 7; counts in RESULTS.md); steps of the second part take longer. One thread. `cancel` is asked in the
loops of the package after at most 1024 items (points, triangles, edges, queries, columns of one query) and, inside queries, when 2^16 steps of walk or tree
and columns have added up. It is not asked inside a library sort or selection, nor while a table is filled with a constant or copied.

## 9. Differences from SciPy 1.18.1

Shown by `check/differences.py`, with exact arithmetic as the judge; numbers in RESULTS.md.
- Within about 1e-14 of the hull SciPy's rounded test can give the wrong side; here inside and outside are exact.
- On a common edge or corner the triangle returned here is the one with the smallest index.
- The error of the linear method does not depend on the shape of the triangle here; SciPy's grows for thin triangles.
- One NaN value: here NaN only in the triangles touching it. In SciPy's cubic it spreads through the gradients.
- **Stricter here:** Qhull can return triangles that are clockwise or flat by the exact sign (seen for clusters of very different sizes).
  SciPy uses them; they are refused here (`Clockwise`, `Degenerate`). A caller can drop them with `orient2d_sign`; the small
  gaps are then outside, and the slower tree is used because the boundary is no longer convex.
- Not here: complex values, more than three dimensions, building the triangulation, `rescale` (scale the points before triangulating).
