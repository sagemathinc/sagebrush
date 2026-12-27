# test_dirichlet_better: recorded deviations from Sage 10.10

Every line of test_dirichlet_better.out is Sagebrush's; Sage 10.10 gives a TypeError for each. Write c for DirichletGroup(3).gen().

The values of a character lie in the field of its group, by default Q(zeta_2) for every modulus dividing 24 (Q(zeta_1) for 1 and 2). Sage has no common parent for an element of Q(zeta_1) or Q(zeta_2) and a real number, so `c(2)*2.0` is refused, though the same product over a larger field, `(DirichletGroup(5).gen()^2)(2)*2.0`, is -2.00000000000000, and `ZZ(c(2))*2.0` is too. Here a rational element of a number field with a complex embedding meets a decimal, a Python float, or an element of RDF or of RealField(n) as the rational number that it is, in the parent of the other operand.

- `c(2)*2.0`, `c(2)+2.0`, `c(2)/2.0` and the same with a float, RDF(2) and RealField(100)(2). Proof: c(2) = -1, so the values are -2, 1 and -1/2.
- `DirichletGroup(3)[0](1)*2.5` is 2.5 and `DirichletGroup(24).gen(0)(7)*2.0` is -2. Proof: the values are 1 and -1.
- `CyclotomicField(2)(3/4)*2.0` is 1.5.
- `sum(c(n)*1.0/n for n in range(1, 50))` is 0.618065513678309, what Sage gives for `sum(ZZ(c(n))*1.0/n for n in range(1, 50))`.
- `prod(1/(1 - c(p)*p^-2.0) for p in [2, 5])` is 0.769230769230769. Proof: c(2) = c(5) = -1, and 1/((1 + 1/4)(1 + 1/25)) = 10/13.
