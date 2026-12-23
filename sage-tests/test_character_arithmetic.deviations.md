# test_character_arithmetic: recorded deviations from Sage 10.10

Every line of test_character_arithmetic.out is Sage 10.10's output. The inputs below are not in that file; test/b101-followup.test.ts pins some of ours. Write c for DirichletGroup(3).gen(), p for DirichletGroup(5).gen(), a for QuadraticField(2).gen() and K for CyclotomicField(5). The values of a quadratic character lie in Q(zeta_2), as in Sage; the result of an operation on them that is a number can have the parent ZZ or QQ here and Q(zeta_2) in Sage.

Ours is a value where Sage raises:

- `kronecker_character(10^20 + 39)(5)`. Sage: OverflowError. Ours: 1. Proof: 10^20 + 39 is a prime p = 4 mod 5, so (5/p) = (p/5) = 1 by reciprocity.
- `1/x + a`, `a*(1/x)`, `(1/x)/p(2)` for x in QQ[]. Sage: TypeError, though it computes x + a and x/a. Ours: (a*x + 1)/x, a/x, -zeta4/x, in the fraction field over the number field.

Ours is a different value:

- `c(2) < 0`, `c(2) < c(1)`, `sorted([3, c(2)])`. Sage: False, False, [3, -1]. Ours: True, True, [-1, 3]. Proof: -1 < 0 < 1 < 3.
- `hash(p) == hash(p2)` for p2 the generator of DirichletGroup(5, CyclotomicField(8)). Sage: False, though p == p2 is True. Ours: True, as equal objects must have equal hashes.

Ours is the same number or relation, written differently:

- `c(2) == I`, `p(2) == I`. Sage: False, True. Ours: the equations -1 == I and I == I in the symbolic ring, whose truth values are those. `QuadraticField(2)(3) == oo` is the equation 3 == +Infinity (Sage False).
- `sign(a - 2)`. Sage: -1. Ours: sgn(sqrt(2) - 2), unevaluated.
- `vector([a, sqrt(3)]).norm()` is sqrt(abs(sqrt(3))^2 + abs(sqrt(2))^2) (Sage sqrt(5)), and `sqrt(a)` is sqrt(sqrt(2)) (Sage 2^(1/4)): the symbolic ring's own simplification.
- `sigma(3/2)` and `sigma(K(3/2))` are 4, the sum of `divisors(3/2)`; `number_of_divisors(3/2)` is 0. Sage: TypeError. An error of ours for rational numbers in general, not repaired here.

Ours refuses (an exception) a computation that Sage does:

- a value times a power of the variable of a power series, Laurent series or multivariate polynomial ring over QQ, `sum(c(n)*q^n for n in range(1, 8))` with q from PowerSeriesRing(QQ). Make the coefficients first: `PowerSeriesRing(QQ, 'q')([c(n) for n in range(8)])` is the same in both. In one variable over QQ or ZZ, `sum(c(n)*t^n for n in range(8))` works;
- `real` and `imag` of an element, `abs` of an element that is not real, and `norm` of a vector over a number field;
- an irrational element of an imaginary field with a decimal, or as one: `p(2)*2.0`, `CC(p(2))`, `p(2).n()`, and `RR(a)`;
- a field element as an integer argument: `power_mod(3, c(1), 5)`, `inverse_mod(c(2), 5)`, `3^c(1)` (refused by Sage too), `1 << c(1)`, `matrix(2, c(1))`, `M^c(1)` for a matrix M;
- `c(2)/M` for a matrix M, `divmod`, `%` and `//` with polynomials, `c(1).nth_root(2)`, `c(2).radical()`, `binomial(5, a)`, `ideal(c(2), 2)`;
- `RIF(2) + p(2)`, `RIF(2)*a`, `p(2) + QuadraticField(-1).gen()`, and `sum` of a NumPy array of values.

Decimals, RDF, GF(p), Zmod(n) and Qp with a value over Q(zeta_2): test_dirichlet_values.deviations.md and test_dirichlet_better.deviations.md.
