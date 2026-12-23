# test_dirichlet_values: recorded deviations from Sage 10.10

Every line of test_dirichlet_values.out is Sage 10.10's output. The inputs below are not in that file. Write c for DirichletGroup(3).gen() and p for DirichletGroup(5).gen().

## Values over Q(zeta_2) with other kinds of numbers

The values of a character of order at most 2 lie in the group's field, as in Sage, which is Q(zeta_2) by default at every modulus dividing 24.

- With a decimal, a Python float or RDF, `c(2)*2.0` is -2.00000000000000 here and a TypeError in Sage: test_dirichlet_better.
- With an element of GF(p), Zmod(n) or Qp, `c(2)*GF(5)(2)`, `c(2)*Zmod(6)(5)` and `c(2)*Qp(5)(2)` are a TypeError in both. Write `GF(5)(c(2))*GF(5)(2)`, `ZZ(c(2))*Zmod(6)(5)`, `ZZ(c(2))*Qp(5)(2)`, which are the same in Sage.

## Refused here, computed by Sage

- `.real()` and `.imag()` of a value. Over Q(zeta_2) they are an AttributeError in both. Over larger fields Sage computes, `p(2).real()` is 0 and `p(2).imag()` is 1, and here they are an AttributeError, as the functions `real(p(2))` and `imag(p(2))` are. For `DirichletGroup(3, QQ)` and `DirichletGroup(3, ZZ)`, `.real()` is a TypeError here and -1 in Sage.
- Modular symbols with a character whose values lie in a finite field (Sage refuses modular forms and cusp forms with one, as we do).
- `DirichletGroup(5, RR)`.
- A polynomial or power series over Q(zeta_6) times an element of Q(zeta_12): no common field is made for the coefficients.

## Another answer here

- `c(2).numerator()` is -1, as over larger fields. Sage: AttributeError over Q(zeta_2) only.
- Spaces of modular symbols or forms with a character of order 2 from a group made with a given zeta have base ring QQ. Sage: the group's field.
- `DirichletGroup(10^20 + 39).zeta_order()` is 100000000000000000038. Sage: OverflowError.
