# quad.sphere-lebedev: quadrature on the unit sphere
Integrals of f over the unit sphere S of R^3 as sums of w_i f(x_i, y_i, z_i). Weights sum to 4 pi (not to 1).
Called from lib/_packs/scattered_sphere_lebedev.py: SciPy's `lebedev_rule`, and the large rules of `roots_legendre` and NumPy's `leggauss`. RESULTS.md and the folders `check/` and `tools/` named below belong to the pack's own record and are not in this tree.

| Call | Result |
|---|---|
| `lebedev_rule(n)` | Lebedev's rule of degree n; points in the order of SciPy's `lebedev_rule(n)` |
| `lebedev_degrees()`, `lebedev_degree_at_least(d)` | the degrees there are; the smallest that is >= d, or `None` |
| `design(t)`, 1 <= t <= 40 | equal weights 4 pi/N, exact to degree at least t |
| `product_rule(p, m)` | p-point Gauss-Legendre in z times m equal longitudes |
| `product_rule_of_degree(d)` | `product_rule(d/2 + 1, d + 1)` (d/2 rounded down) |
| `gauss_legendre(n)` | nodes (ascending) and weights on [-1, 1] |

`Rule` holds x, y, z, w and `degree`: the exact rule next to it integrates every polynomial in x, y, z of at most that degree exactly.

## Definitions
**Lebedev rules** (Lebedev 1976, (1.2)): invariant under the octahedron group with inversion G8* (order 48). Orbits, with one weight each:
1 (1,0,0): 6 points; 2 (h,h,0): 12; 3 (t,t,t): 8; 4 (a,a,c): 24; 5 (a,b,0): 24; 6 (a,b,c): 48. Degrees and numbers of points:
3:6, 5:14, 7:26, 9:38, 11:50, 13:74, 15:86, 17:110, 19:146, 21:170, 23:194, 25:230, 27:266, 29:302, 31:350, 35:434, 41:590, 47:770, 53:974, 59:1202, 65:1454, 71:1730,
77:2030, 83:2354, 89:2702, 95:3074, 101:3470, 107:3890, 113:4334, 119:4802, 125:5294, 131:5810.
**The rules of degree 13, 25 and 27 have negative weights**, as in SciPy. The entry asks for positive weights: true of the other 29 only.

**Spherical t-design**: N points whose plain mean integrates all polynomials of degree <= t. Here: t <= 2 the tetrahedron (4 points), 3 the octahedron (6), 4 and 5 the icosahedron (12),
6 and 7 McLaren's improved snub cube (24), and for each t = 8..40 a union of k = ceil(e_t/2) orbits of the 12 rotations of the tetrahedron, N = 12 k (Hardin and Sloane, section 6);
e_t is the number of invariant harmonics of degrees 1..t. N = 36 at t = 8, 240 at 21, 480 at 30, 840 at 40. Smaller designs exist for some t; none here is claimed to be the smallest.

**Product rule**: nodes z_i of Gauss-Legendre, longitudes 2 pi j/m, j = 0..m-1, weights w_i 2 pi/m; rings by ascending z. Degree min(2p-1, m-1).

## Errors and limits
`Degree(n)`: no Lebedev rule of degree n (SciPy: `NotImplementedError`). `Empty`: t, p, m or n is 0. `TooLarge`: a bound below. `Memory`: allocation refused. `Cancelled`: `cancel` returned true.
Bounds, none of them a limit on work:
- t <= 40, and the 32 Lebedev degrees: what the tables hold.
- p, n <= 2^24 (`POLAR_MAX`): the node nearest to 1 is about 2.9/n^2 away from it, at 2^24 still some 90 spacings of doubles; Newton's method in doubles needs that room. tests/nodes.txt has single nodes and weights up to this size from an independent calculation in 320-bit integers.
- m <= 2^31 - 1 (`AZIMUTHAL_MAX`): 4 j, j <= m/2, is an index of 32 bits on wasm32.
- p m points must be countable by a usize.

No input is a real number, so there are no NaN cases. Every function takes `cancel`, polled once per orbit and node, every 4096 points, every 1024 longitudes and within a node's recurrences, which at n = 2^24 last longer than a second.
There is no partial result. One Gauss node is at most 8 recurrences of n steps in doubles and 4 in double-double.

## Method
Lebedev rules and designs are expanded from tables with one point of each orbit. The entry asks for rules "generated rather than stored". They are generated, but by tools/make_tables.py and not at run time, for this reason: with the
weights and angles as unknowns and scaled columns, the condition number of the equations grows from 660 at degree 25 to about 10^11 at 101 and above 10^13 at 125 and 131 (tools/condition.py, in doubles; no claim rests on it).
The tool therefore works with 480-bit integers; how many bits are needed was not examined.
The tool solves Lebedev's system: by Sobolev's theorem (Lebedev 1976, section 1) an invariant rule is exact to degree n if it is exact for the invariant polynomials. As a basis it uses invariant harmonics, not Lebedev's polynomials in
G2 = x^2 y^2 + y^2 z^2 + z^2 x^2 and G3 = x^2 y^2 z^2. It starts from the 16-digit nodes in SciPy's file. tools/from_scratch.py uses no table: from a triangular lattice on the octahedron it finds the rules of degree 5, 11, ..., 47
again, one to one; at 53 it ends elsewhere (RESULTS.md). Designs come from random starts (tools/design_search.py), also without a table.

Gauss-Legendre: starting value from an asymptotic formula (PROVENANCE.md), Newton's method in doubles, then in double-double (src/shared/dd.rs); weight 2/((1-z^2) P_n'(z)^2). Longitudes: reduced to an eighth of a turn with integers, then Taylor's series in double-double.
(1-z^2)^(1/2) cos(phi) is multiplied in double-double and rounded once.

## Proved
1. **Lebedev rules, all 32** (check/certify.py; integers with error bounds and a contraction argument written out at the top of that file): there is an exact rule of degree n with the same symmetry such that every coordinate and
   every weight returned is the double nearest to it.
2. **Designs, t = 8..40**: there is an exact t-design next to the points. Every coordinate returned is the double nearest to it, if e_t is even. If e_t is odd (t = 11, 15, 19, 23, 27, 31, 35, 39) the exact designs form a curve, and every coordinate is
   less than 2^-52 from one of them. The weights are the doubles nearest to 4 pi/N. In the design t = 9 each of the two orbits (24 points)
   whose representative has a 0 in src/tables.rs is returned with that coordinate 0; proved is that the exact one is below 10^-50.
3. **Designs of strength 2, 3, 5, 7** by hand. A mean over orbits of a group is exact to degree t if it is for the invariant harmonics of degrees 1..t. The rotations of the tetrahedron have none of degree 1, 2 or 5, and one each of degree 3 and 4
   (series (1+s^6)/((1-s^3)(1-s^4))). Tetrahedron: nothing to show for t = 2. Octahedron: it is centrally symmetric, so odd degrees vanish, and there is none of degree 2.
   Icosahedron (0, a, b), a^2, b^2 = (5 -+ 5^(1/2))/10, one orbit: degree 3 is xyz = 0; degree 4 needs x^4+y^4+z^4 = 3/5, and a^4 + b^4 = 60/100.
   Snub cube, an orbit of the 24 rotations of the cube, whose invariant harmonics up to degree 7 have degrees 0, 4 and 6 (series (1+s^9)/((1-s^4)(1-s^6))): it needs x^4+y^4+z^4 = 3/5 and x^6+y^6+z^6 = 3/7. With x^2+y^2+z^2 = 1 this says that x^2, y^2, z^2 are the roots of
   s^3 - s^2 + s/5 - 1/105; its three roots are real and in (0, 1).
4. **Product rules**: sums over m equal longitudes kill e^(ik phi) for 0 < |k| < m, and p-point Gauss-Legendre is exact to degree 2p-1; so degree min(2p-1, m-1) for exact nodes and weights.
5. Symmetry of Lebedev rules is exact, bit for bit: every permutation and sign change of the coordinates maps the points to themselves with the same weights. No output is -0.

## Not proved
- The rounding of product and Gauss-Legendre rules in general. In the cases of RESULTS.md every node, coordinate and weight was compared and is within 0.5001 ulp.
- The order of the points of Lebedev rules and designs: check/certify.py does not look at it. For Lebedev rules check/compare_scipy.py does.
- Which exact design is returned: check/certify.py accepts every true design of the right strength and size, for example design 8 with x and y exchanged, its mirror image. tests/pins.txt fixes the points of all
  rules and designs, bit for bit and in their order.
- That the rounded points lie on the sphere exactly (they don't: rounding) or that the sum of the weights is 4 pi to the last bit.
- That the rules here are the only ones of their shape, or have the fewest points.

## Cost
Lebedev and designs: O(points). Gauss-Legendre: O(n^2), slow above n = 1000. Products: that plus O(points). Memory: four doubles a point; products also 32 bytes for each of m/2 longitudes and 48 for each of p/2 nodes.

## Differences from SciPy 1.18.1
Same points in the same order, same normalisation. SciPy computes the last coordinate in doubles from a 16-digit table, here every number is the nearest double (RESULTS.md has the distances). Designs and product rules: SciPy has none.
