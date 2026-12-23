# test_cyclotomic_numbers: recorded deviations from Sage 10.10

Every line of test_cyclotomic_numbers.out is Sage 10.10's output. The inputs below are not in that file; test/b101-followup.test.ts pins ours. Write c for DirichletGroup(3).gen(), whose values lie in Q(zeta_2), z for CyclotomicField(4).gen() and K for CyclotomicField(5).

Ours is a value where Sage raises, or a different value:

- `c(2) < 1`, `sorted(c(n) for n in range(6))`, `max(c.values())`, `K(-3/2) < 1`. Sage: False, [0, 1, -1, 0, 1, -1], -1, False. Ours: True, [-1, -1, 0, 0, 1, 1], 1, True. Proof: -1 < 0 < 1 and -3/2 < 1 as rational numbers. Irrational elements are ordered here in a real quadratic field with an embedding only (TypeError elsewhere).
- `2^c(1)`, `2^c(2)`, `K(3)^(1/2)`, `c(2)^(1/2)`. Sage: NotImplementedError twice, sqrt(3), ValueError. Ours: 2, 1/2, sqrt(3), I. Proof: 2^1 = 2, 2^-1 = 1/2, and I^2 = -1.
- `c(2) + AA(1)`, `c(2) + RIF(1)`, `c(2) in RR`. Sage: TypeError twice, False. Ours: 0, 0, True. Proof: -1 is a real number, and -1 + 1 = 0.
- `K(3) + I`. Sage: TypeError, as its I is in Q(i) and not in SR. Ours: I + 3, in SR, where I is here.
- `QQ['t'].gen()/(QQ['t'].gen() + 1) * z`. Sage: TypeError, though it computes the product in the other order. Ours: zeta4*t/(t + 1) in both orders.
- `discrete_log(2^50, 2, bounds=(0, 100), algorithm='lambda')`. Sage: ValueError, no discrete log found. Ours: 50, which is in the bounds. Proof: 2^50 = 2^50. The method is a random walk and either program can miss a logarithm that exists.

Ours is the same number, written or rounded differently:

- `CC(z)`, `z.n()`, `complex(z)`, `z * 2.5`. Sage: 6.12323399573677e-17 + 1.00000000000000*I and its multiples. Ours: 1.00000000000000*I and its multiples. Proof: the real part of zeta_4 = i is 0. In general an irrational element is rounded from its exact value, so the last digit can differ from Sage's product of rounded powers.
- `exp(c(2))` is 1/e (Sage e^(-1)), `sqrt(K(-3/2))` is I*sqrt(3/2) (Sage sqrt(-3/2)), and `SR(K.gen())` has its terms in another order: the symbolic ring's own printing.
- `sqrt(DirichletGroup(5).gen()(4))`. Sage: zeta4. Ours: I. Proof: zeta_4 = i.
- `z + I` is 2*I in SR (Sage 2*zeta4), and `matrix([[z]]).det()` is I in SR (Sage zeta4).
