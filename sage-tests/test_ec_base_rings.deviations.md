# test_ec_base_rings: recorded deviations from Sage 10.10

Every line of test_ec_base_rings.out is Sage 10.10's. The following inputs are not in it, because Sagebrush answers differently on purpose. They are tested in test/ec-base-rings.test.ts.

- `[0, 0, 0] in E` is False, and so is `[0, 3, 3] in C` for C over Zmod(15). Sage raises ValueError. (0 : 0 : 0) is not a point of the projective plane, so it is not on E. `E([0, 0, 0])` is a ValueError in both, as is `C([0, 3, 3])`, a multiple of a zero divisor.
- `cardinality(extension_degree=0)`, `-1` and `1/2` are refused. Sage 10.10 returns the count over the base field (9 for y^2 = x^3 + x + 1 over GF(5)). There is no extension of those degrees.
- `cardinality(algorithm='subfield')` gives the count whatever the j-invariant (Sage: a ValueError when j is not in a subfield), and an unknown algorithm is always refused (Sage: only when the count isn't cached yet).
- `del L[0]` and `L.clear()` on `L = E.points()` are refused as every other change in place is (Sage lets both through, although the sequence says it is immutable). `L += M` makes L a new list.
- Over ZZ and Zmod(n), n composite: `P + 0`, `P - P` and `2*P` for P = -P are computed (the identity, and an inverse, need no division). Sage refuses every sum when 6 is not a unit. Other sums are refused in both when 6 is not a unit; Sagebrush refuses them also when it is.
- `3.0*P` over QQ: an integral float is its integer. Sage raises TypeError.
- `E.an(5/2)`, `E.an(5.5)`, `E.an(5.0)` and `E.ap(float(5))` are a TypeError (Sage: PariError; `E.ap(5.0)` is an ArithmeticError). `E.ap(QQ(5))` is a_5, as `E.an(QQ(5))` is in both (Sage: ArithmeticError, "p must be prime").
- `E.aplist(x)` and `E.anlist(x)` refuse a non-integer x such as 5/2 or pi. Sage truncates it.
- `analytic_rank('rubinstein', leading_coefficient=True)` gives the leading coefficient (Sage: NotImplementedError). Every algorithm name runs Sagebrush's own computation.
- `analytic_rank(algorithm='dokchitser')` computes on enclosures (Sage: ValueError, it has no such name).
- `analytic_rank` has a further argument, `proof`, by keyword only. Sage has no such argument; its two positional arguments are Sage's.
- `E(S)`, for E over ZZ or Zmod(n) and any other ring S (QQ, RR, GF(p), Zmod(m)), is the group of points of the curve over S: equal to `E.change_ring(S)(0).parent()`, with base ring S, and the points of the curve over S are in it. In Sage it prints the same, but differs from that group, has the base ring of E, and its points have the group over the base ring of E as parent.
- `S in E` is False for a ring S. Sage raises AttributeError or ValueError.
- Over Zmod(n), n composite, `lift_x`, `is_isomorphic` and `division_polynomial` are refused (NotImplementedError). Sage has them, `is_isomorphic` with a ZeroDivisionError for some curves.
- A curve with coefficients in SR, CC, Qp or another ring Sagebrush has no curves over is refused (NotImplementedError), also when another coefficient is a real number (`EllipticCurve([sqrt(2), 1.0])` is over SR in Sage). Coefficients in SR used to be read as rational approximations. Coefficients in an absolute number field make the curve over that field, as in Sage, but not when one of them is a real number: `EllipticCurve([QuadraticField(2).gen(), 1.0])` is refused (NotImplementedError), where Sage makes it over RR with the field's real embedding.
