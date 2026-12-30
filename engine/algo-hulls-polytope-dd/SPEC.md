# al.c-polytope-dd: exact conversion between inequalities and generators, and volume

## What exists already
No Rust. `lib/_sage_polyhedra.py` in our tree has a pure Python version (`_convert`, `_v_to_h`, `_h_to_v`,
`_triangulation`, `volume`) that keeps Sage's listing order, not a canonical one, has no size limit, no cancel check,
no redundancy report and no centroid. This pack shares no code with it; it is used as a timing and answer reference.
Besides std and the frozen `sagebrush-bigint` the pack names `num-traits` and `num-integer`, because the methods of that crate's integers are the traits defined there; it uses both itself.

## Input
`dim = d` >= 1. Numbers are exact rationals (`Q = BigRational`).
- `HInput`: rows `[b, a_1, ..., a_d]`: `inequalities` mean b + a.x >= 0, `equations` mean b + a.x = 0.
  No rows at all is the whole space.
- `VInput`: `points`, `rays`, `lines`, each of length d: P = conv(points) + cone(rays) + span(lines).
  Rays or lines without a point: the origin is added (`VReport::origin_added`). Nothing at all: the empty set.
  Zero rays and zero lines are allowed and mean nothing. (So a single zero ray gives the point 0.)
- `rational_from_f64` turns a finite f64 into the dyadic rational it is; NaN and infinities are an error.
  **Warning.** Rounded data are not the data you had in mind: points that should lie on one facet usually do not after
  rounding, so the exact answer for them typically has many more facets (a facet is split into nearly parallel ones).

## Output (`Polyhedron`), the canonical form
Write the rows homogeneously, with x_0 = 1 for points and x_0 = 0 for rays and lines.
- `equations`: a basis of all affine equations valid on P, rows `[b, a]`, in reduced row echelon form for the column
  order a_1, ..., a_d, b (pivots are 1 and increase). A pivot is never in column b, since P is not empty.
- `inequalities`: one row `[b, a]` per facet, zero in the pivot columns of the equations, coprime integers, sorted
  lexicographically as `[b, a_1, ..., a_d]`.
- `lines`: a basis of the lineality space in reduced row echelon form.
- `rays`: one per extreme ray of the recession cone modulo the lines, zero in the pivot columns of the lines, coprime
  integers, sorted lexicographically.
- `points`: one per minimal face of P (the vertices, if there are no lines), zero in the pivot columns of the lines,
  sorted lexicographically by value.
- The two echelon lists stay in echelon order (that is what the form means); only the other three lists are sorted.
- Empty: `inequalities = [[-1, 0, ..., 0]]` (0 >= 1), nothing else. The whole space: no rows, the point 0, d lines.

**Uniqueness.** The affine hull and the lineality space fix their reduced echelon bases. A facet inequality is unique up
to a positive factor and adding equations; being zero in the pivot columns removes the second freedom, coprime
integers the first. The same argument modulo the lines fixes rays and points. So equal polyhedra give equal output.

## Other results
- `dim()`: affine dimension, -1 for the empty set.
- `incidence_points()`, `incidence_rays()`: entry (g, j) is true iff generator g lies on facet j (for a ray: a.r = 0).
- `vertex_adjacency()`: points p != q are adjacent iff no third point or ray of the output lies on all the facets
  that p and q share. Without lines this says: the segment [p, q] is an edge of P.
- `f_vector()`: `[f_-1, f_0, ..., f_dim]`, f_-1 = 1 (the empty face), f_dim = 1 (P). For the empty set `[1]`. With an
  l-dimensional lineality space the first l numbers after f_-1 are 0. Unbounded faces count, faces at infinity do not.
- `volume()`: Lebesgue measure in R^d and centroid. If dim < d (also empty): volume 0 and no centroid. Unbounded and
  full-dimensional: the error `Unbounded`.
- `triangulation()`: simplices (index lists into `points`) of the pulling triangulation; full-dimensional, bounded only.
  The order of the simplices, and of the indices inside one, is not promised.
- Reports. For inequalities (`RowStatus`):
  `Needed` (first input row that defines its facet), `DuplicateOf(i)` (defines the same facet as the earlier needed row i),
  `Implicit` (equality on all of P, and not a combination of the input equations alone), `Redundant` (all others; also 0 >= 0 and 5 >= 0).
  For points and rays the same words: `Needed`, `DuplicateOf(i)` (the same modulo the lines; i counts in the same list),
  `Implicit` (rays only: minus the ray is also a direction of P, and it is not a combination of the input lines alone),
  `Redundant`. Input equations and lines: `Needed`, or `Redundant` if they depend linearly on earlier ones.
  If P is empty every row of an `HInput` says `Vacuous`.
  Deleting all `Redundant` and `DuplicateOf` rows together does not change P (proof below), with one condition: if
  `origin_added` is set, the added origin must stay as a point. It has no row and no status of its own. Without it the set
  becomes empty exactly when all rays and lines given are zero: `rays: [[0, 0]]` alone is the point 0, its ray is `Redundant`,
  and with no row left the input is the empty set.
- `peak_rays` in both reports: the largest number of generators, lines not counted, among the cones after each insertion of the
  double description (0 if nothing is inserted, and if the input equations already contradict each other).

## Errors (values, never panics)
`BadDimension` (0, or so large that a square matrix of that size has no address), `BadLength`, `ZeroDenominator`, `NotFinite`, `TooManyRays{count}`, `TooMuchMemory{bytes}`,
`TooManyFaces{count}`, `TooManySimplices{count}`, `Cancelled`, `Unbounded`, `NotFullDimensional`.
`Limits` holds the caller's caps; by default there are none, and the number of rows, the length of the numbers and the dimension have no cap either. `max_rays` bounds the generators (lines not counted) of every intermediate cone. It is tested before the next
generator is stored in case 2 below, and after the insertion in case 1, which adds one.
`max_bytes` is compared with an estimate of the size of each of these, one at a time, not of their sum:
- the input rows as coprime integers, tested after each row;
- each intermediate cone: its rays and lines with their numbers and zero sets, and the values h.g of the row being inserted; tested before each
  new vector is stored, also while lines leave the basis;
- the reduced facets and generators of the output, tested after each row;
- the faces stored by `f_vector` and `volume`, and the lists `f_vector` makes inside one face.

Not in the estimate: the input itself, copies of the output as rationals, single vectors being computed, second copies of the zero sets, and in `volume` the vertices
as integers, the equations on the way down and the lists of facets of the faces on the way down (in `triangulation` too: for each
dimension at most one vertex set per facet), and the echelon rows of the equations and lines. Measured: the volume of the cyclic polytope with 150 vertices in dimension 4
(11025 facets) held 0.9 MB before it stopped at `max_bytes` = 16 KB. So the process can use several times `max_bytes`. `vertex_adjacency` takes no `Limits`; for p points its answer has at most p (p - 1) entries.

`max_faces` bounds the faces `f_vector` visits. For an unbounded set these include faces at infinity, which are not in its answer, so a cap equal to the sum of the answer can
be too small (the quadrant in the plane: the answer adds up to 5, 8 are visited). In `volume` it bounds the faces whose volume is stored.
The number in `TooMuchMemory` from `f_vector` can differ between equal calls, because the faces of one dimension are visited in the random order of std's `HashSet`. No limit
tried gave a result in one call and an error in another; that this can never happen is not claimed.

**Stopping.** Work is counted in units of about one word operation (a product of numbers of a and b words counts a b, a gcd 8 a b, a copy or a comparison of long
numbers their words), and the cancel function is asked when about 2^20 units have come together; also at every insertion, vertex and face.
Vectors of long numbers cannot be copied without counting: their type has no `Clone`. The counts are estimates, not a proof of a bound on the time.
Not divided: a single product or quotient of two integers, a single copy or comparison of two numbers, the enlargement of one array, and freeing memory.
Gcds of numbers above 2^17 bits are done in steps with questions in between. So the time between two questions is not bounded by a constant,
it grows with the length of the numbers inside: a quotient of 10^7 by 5 * 10^6 bits took 0.45 s (the generators reach 10^7 bits for d = 12 and fractions of 65536 bits).
Measured gaps are in RESULTS.md. `incidence_points` and `incidence_rays` only copy a table and take no cancel function.
The engine's own Stop (`sagebrush_interrupt::request`) is not this function: very long products in the engine poll it
and unwind with its private payload, as everywhere in the engine. Nothing here requests it.

## Method and proofs
**Double description** (Fukuda and Prodon 1996, Lemma 3, Propositions 5 and 7, Lemma 8). The cone is C = {x : e.x = 0, h.x >= 0} in
R^(d+1). We keep a basis L of the lineality space of the current cone and one representative of each extreme ray of the
cone modulo L, with its zero set Z (the inserted inequalities it satisfies with equality).
Inserting a row h:
1. If some l in L has h.l != 0, take h.l > 0 (else negate l) and replace every other generator g by (h.l) g - (h.g) l.
   Now all of them lie on h = 0 and l is the only one off it. The new cone is {h >= 0}: the span of the new L, the old
   rays moved along l (the same extreme rays modulo the old L), and l as one more extreme ray, with Z(l) = all earlier
   rows. If h is an equation, l is dropped instead.
2. Otherwise h is defined modulo L, where the cone is pointed, and Lemma 8 applies: keep the rays with h.r >= 0
   and add (h.p) q - (h.q) p for each adjacent pair with h.p > 0 > h.q. This is again a minimal set.
   Adjacent (Proposition 7): no third ray r has Z(r) containing Z(p) and Z(q)'s intersection. Before this scan a pair is refused if
   the intersection has fewer than k - 2 members, k the rank of the inserted rows: adjacency needs rank k - 2.

**Rows left out.** Proposition 7 may use any system that defines the current cone K (modulo L) and has its rank. A row
that is >= 0 on all of K is redundant and gets no place in Z. When the table of Z is full, a row is dropped that is positive at every ray of K,
unless it was inserted by case 1; nothing is dropped if K has no rays. The rest still defines K: let K' be the larger cone. Near each nonzero y in K
the dropped rows are positive, so K and K' agree there. Suppose x is in K' but not in K, and y != 0 in K. The last point of K on the
segment from y to x cannot be nonzero, so it is 0 and x is a negative multiple of y. Then all kept rows are >= 0 at y and at -y, so they vanish
at y; but the rows of case 1 have full rank modulo L, a contradiction. The full sets Z of the final rays are computed anew from all rows.

Equations are first put in echelon form, so each of them is a case 1 step.
Order of insertion (lexmin, section 3 of the paper; an empirical choice, not a guarantee). H to V: x_0 >= 0, then the distinct rows, as coprime integers, in
lexicographic order. V to H: the distinct rays, as coprime integers, in lexicographic order, then the distinct points in lexicographic order of their values.
The output does not depend on the order, `peak_rays` does.

**H to V.** The rows are the input and x_0 >= 0. Rays with x_0 > 0 give points, x_0 = 0 rays; if none has x_0 > 0, P is empty.
**V to H.** The same routine on the dual cone {h : h.g >= 0 for points and rays, h.l = 0 for lines}: its lineality space is
the space of equations, its extreme rays are the facets of the homogenized cone. The one with a = 0 modulo the equations, if present, is x_0 >= 0, the face at
infinity; it is not a facet of P and is left out.

**Choosing the needed rows** needs no rank. A face of a cone is generated by the generators on it, so faces and their
generator sets correspond one to one and keep inclusions. Among a system of valid inequalities that contains every
facet, a row is a facet iff its set of tight generators is not everything and is not strictly inside another such set; two rows define the same facet iff the sets
are equal. x_0 >= 0 takes part in this comparison. The dual statement picks extreme generators.

**Deleting together.** A row h that is an equality on P has, by Farkas' lemma, -h = a nonnegative combination of rows plus a
combination of equations; evaluated on P every row used is itself an equality on P (and x_0 >= 0 is not used since x_0 = 1
there). So the `Implicit` rows and the input equations alone cut out the affine hull, and inside it one row per facet is
enough. If a row is a combination of the input equations alone it is not needed for this. Dually for the generators of the
homogenized cone, with the lines as equations. An origin that was added is one of these generators, so the statement for a `VInput` holds with it kept as a point.

**f-vector.** Faces are the closed sets of the incidence relation; from each closed set we go to the minimal closed sets
above it (the method of Kaibel and Pfetsch 2002, section 2). The face lattice is graded, so the number of steps gives the dimension.
The closure of a set of atoms is the set of atoms that contain the intersection e of their members; it is found by testing all atoms, or, if e is small, by intersecting
the rows of the transposed table over e.
We walk on the side (facets or generators) with fewer elements. For unbounded P the row x_0 >= 0 is added; faces with
no point are at infinity and not counted.

**Triangulation and volume.** For a face F with first vertex v (in output order), F is the union of the pyramids conv(v, G)
over the facets G of F that do not contain v, and their interiors are disjoint: a ray from v through a point of F leaves F in such a G,
and in only one of them for almost all points. By recursion this is a triangulation. The volume uses the same decomposition but computes
each face once. The affine hull of F has a set of pivot columns
(leading columns of its equations, a_1 first), which depends on the hull only; let m(F) be k! times the volume of F projected to the
other k columns. If h is the equation of G inside F, reduced to zero in the pivot columns of F, and p its first nonzero column,
then G has the pivots of F and p, and k! vol(conv(v, G)) = m(G) h(v) / |h_p| (height times base, both divided by the same length).
The sum s(F) of |det| times the sum of the vertices over all simplices obeys s = sum (h(v)/|h_p|) (s(G) + m(G) v). These
numbers are kept as integers over one common denominator per face. Then volume = m(P) / d! and centroid = s(P) / ((d+1) m(P)). A face with k + 1 vertices is a simplex
and m is a determinant.

## Cost
n = largest intermediate number of rays, m = rows (at most twice the rows in use, rounded up to 64, inside the pair loop). An insertion with P positive and N negative rays costs at most
P N (m/64 + m n/64) word operations, plus O(n d) multiplications. n is not bounded by input plus output size: this method
is not output-polynomial (Bremner, quoted in Fukuda's notes, section 9.1). Hence the caller's limit.
Numbers: let the numerators and denominators of the input have at most B bits. Each input row is first multiplied by its common
denominator. Its entries then have at most B' bits: B' = B for integers, (d + 1) B for fractions in an `HInput`, d B for fractions in a `VInput`
(l p/q has at most the bits of p and of the other denominators). A generator of an intermediate cone, or a row of the output as coprime integers, is
fixed up to a factor by at most d of these rows and by zeros at given places, so by Cramer's rule it divides a vector of minors of order at most d: at most
d (B' + log2 d) bits. So the growth is about d times for integers and up to about d (d + 1) times for fractions, and random input comes close to
that. (For intermediate rays: a line leaves the basis with entries only at its own place and at those of the lines that left before, so with r lines gone all rays lie in a coordinate space
of dimension r, and an extreme one is fixed there by r - 1 rows.) The products made on the way, before the gcd is divided out, are about twice as long. No bound is claimed for the
numbers inside `volume`.
Machine words are used while all entries are at most 2^61 in size and d <= 12, big integers otherwise; the results do not depend on this.

## Not claimed
No bound on time for a given input, and converting back can take far longer than converting (RESULTS.md). No comparison with Sage, PPL, cddlib, lrs or Magma was run. The limits on memory are
estimates of the main arrays, not of the process ("Errors"). Integer hulls, lattice points and floating-point answers are not offered.
