# test_character_arithmetic: recorded deviations from Sage 10.10

Every line of test_character_arithmetic.out is Sage 10.10's output. The inputs below are not in that file; test/b101-followup.test.ts pins some of ours. Write c for DirichletGroup(3).gen(), p for DirichletGroup(5).gen(), a for QuadraticField(2).gen() and K for CyclotomicField(5). The values of a quadratic character lie in Q(zeta_2), as in Sage; the result of an operation on them that is a number can have the parent ZZ or QQ here and Q(zeta_2) in Sage.

Ours is a value where Sage raises:

- `kronecker_character(10^20 + 39)(5)`. Sage: OverflowError. Ours: 1. Proof: 10^20 + 39 is a prime p = 4 mod 5, so (5/p) = (p/5) = 1 by reciprocity.
- `3^c(1)`, `3^c(2)`, `power_mod(c(2), 3, 5)`. Sage: NotImplementedError twice, TypeError. Ours: 3, 1/3, 4. Proof: c(1) = 1, c(2) = -1 and (-1)^3 = 4 mod 5.
- `c(2).digits()`, `c(2).valuation(2)`. Sage: AttributeError, TypeError. Ours: those of the integer -1.
- `(x^2 + 1)//a` for x in QQ[]. Sage: TypeError, though it computes a//x and x % a. Ours: 1/2*a*x^2 + 1/2*a, the quotient over Q(a).
- `1/x + a`, `a*(1/x)`, `(1/x)/p(2)` for x in QQ[]. Sage: TypeError, though it computes x + a and x/a. Ours: (a*x + 1)/x, a/x, -zeta4/x, in the fraction field over the number field.

Ours is a different value:

- `c(2) < 0`, `c(2) < c(1)`, `sorted([3, c(2)])`. Sage: False, False, [3, -1]. Ours: True, True, [-1, 3]. Proof: -1 < 0 < 1 < 3.
- `hash(p) == hash(p2)` for p2 the generator of DirichletGroup(5, CyclotomicField(8)). Sage: False, though p == p2 is True. Ours: True, as equal objects must have equal hashes.
- `divmod(c(1), x)` for x in QQ[]. Sage: (-1, 0). Ours: (0, 1). Proof: 1 = 0*x + 1, with a remainder of degree less than 1.
- `c(2) == oo`. Sage: the equation -1 == +Infinity. Ours: False, which is its truth value.

Ours is the same number, exact or written differently:

- `vector([c(2), 1]).norm(1)`, `vector(c.values()).norm()`, `vector([K(3), 4]).norm()`. Sage: 2.00000000000000, 1.41421356237310, 5.00000000000000. Ours: 2, sqrt(2), 5, exact.
- `vector([a, sqrt(3)]).norm()` is sqrt(abs(sqrt(3))^2 + abs(sqrt(2))^2) (Sage sqrt(5)), and `sqrt(a)` is sqrt(sqrt(2)) (Sage 2^(1/4)): the symbolic ring's own simplification.
- `RR(a)` is 1.41421356237310, the nearest number of RR (Sage 1.41421356237309).
- `p(2) * RR(2)` is 2.00000000000000*I (Sage 1.22464679914735e-16 + 2.00000000000000*I). Proof: the real part of zeta_4 = i is 0.

Ours refuses a computation that Sage does: `RIF(2) + p(2)`, `RIF(2)*a`, `p(2) + QuadraticField(-1).gen()`, `a.sqrt()`, `numerator(a/2)`, `vector([NumberField(x^3 - 2, 'b').gen(), 1]).norm()`, `numpy.array(p.values()).sum()` and `numpy.array(p.values(), dtype=complex)`.

Refused by both, though it worked here before #19824: arithmetic of a value over Q(zeta_2) with a decimal, RDF, GF(p), Zmod(n) or Qp, such as `c(2)*2.0` and `sum(c(n)*1.0/n for n in range(1, 50))`. Write `ZZ(c(2))*2.0`; test_dirichlet_values.deviations.md lists the forms that work, and says where `.real()`, `.imag()` and `.numerator()` differ from Sage.
