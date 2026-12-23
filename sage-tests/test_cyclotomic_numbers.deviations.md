# test_cyclotomic_numbers: recorded deviations from Sage 10.10

Every line of test_cyclotomic_numbers.out is Sage 10.10's output. The inputs below are not in that file; test/b101-followup.test.ts pins ours. Write c for DirichletGroup(3).gen(), whose values lie in Q(zeta_2), z for CyclotomicField(4).gen() and K for CyclotomicField(5).

Ours is a value where Sage raises, or a different value:

- `c(2) < 1`, `sorted(c(n) for n in range(6))`, `max(c.values())`, `K(-3/2) < 1`. Sage: False, [0, 1, -1, 0, 1, -1], -1, False. Ours: True, [-1, -1, 0, 0, 1, 1], 1, True. Proof: -1 < 0 < 1 and -3/2 < 1 as rational numbers. Irrational elements are ordered here in a real quadratic field with an embedding only (TypeError elsewhere).
- `c(2)^(1/2)`. Sage: ValueError. Ours: I. Proof: I^2 = -1.
- `c(2) + AA(1)`, `c(2) in RR`. Sage: TypeError, False. Ours: 0, True. Proof: -1 is a real number, and -1 + 1 = 0.
- `K(3) + I`. Sage: TypeError, as its I is in Q(i) and not in SR. Ours: I + 3, in SR, where I is here.
- `z*(t/(t + 1))` for t in QQ[], in both orders. Sage: TypeError. Ours: zeta4*t/(t + 1), in the fraction field over Q(zeta_4).
- `c(2).numerator()`, `K.gen().numerator()`. Sage: AttributeError. Ours: -1, zeta5, the element times its denominator.
- `floor(p)`, `ceil(p)` for p = DirichletGroup(5).gen()(2). Sage: ValueError. Ours: floor(I), ceil(I), unevaluated.
- `discrete_log(2^50, 2, bounds=(0, 100), algorithm='lambda')`. Sage: ValueError, no discrete log found. Ours: 50, which is in the bounds. Proof: 2^50 = 2^50. The method is a random walk and either program can miss a logarithm that exists.

Ours is the same number, written differently:

- `abs(c(2))`, `abs(K(-3/2))`. Sage: 1.00000000000000, 1.50000000000000. Ours: 1, 3/2, exact.
- `exp(c(2))` is 1/e (Sage e^(-1)), `sqrt(K(-3/2))` is I*sqrt(3/2) (Sage sqrt(-3/2)), and `SR(K.gen())` has its terms in another order: the symbolic ring's own printing.
- `z + I` is 2*I in SR (Sage 2*zeta4), and `matrix([[z]]).det()` is I in SR (Sage zeta4).
- `K(3) + 2.0r` is a Python float (Sage: an element of CDF), and `c(2)/2.0jr` is (-0+0.5j) (Sage 0.5j).

Ours refuses (an exception) what Sage computes:

- an irrational element of an imaginary field as an inexact number, or with one: `CC(z)`, `complex(z)`, `z.n()`, `K.gen()*2.5`, `K.gen() == 2.5`;
- the methods `is_rational`, `additive_order`, `complex_embedding`, `vector` and `polynomial` of an element;
- `QQ['a,b'](c(2))`, and sums, products and quotients with elements of `QQ['a,b']`, `PowerSeriesRing(QQ, 'q')` and `LaurentSeriesRing(QQ, 'w')`;
- `matrix(ZZ, 2, 2, lambda i, j: c(i + j))`: write `ZZ(c(i + j))`.
