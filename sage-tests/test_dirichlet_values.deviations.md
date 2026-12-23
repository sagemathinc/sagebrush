# test_dirichlet_values: recorded deviations from Sage 10.10

Every line of test_dirichlet_values.out is Sage 10.10's output. The inputs below are not in that file. Write c for DirichletGroup(3).gen() and p for DirichletGroup(5).gen().

## Refused now, as in Sage: values over Q(zeta_2) with other kinds of numbers

Until #19824 the values of a character of order at most 2 were plain integers here. They lie in the group's field, as in Sage. When that is Q(zeta_2), so for the default field at every modulus dividing 24, arithmetic of a value with a decimal, an element of RDF, GF(p), Zmod(n) or Qp, or a Python float is a TypeError, as in Sage. (Over a larger field decimals, RDF and floats work: `(p^2)(2)*2.0` is -2.00000000000000; over QQ too, such as the values of `kronecker_character(5)`.) These worked before #19824 and are refused since:

- `c(2)*2.0`, `c(2) + RDF(2)`, `c(2)*GF(5)(2)`, `c(2)*Zmod(6)(5)`, `c(2)*Qp(5)(2)`
- `sum(c(n)*1.0/n for n in range(1, 50))`, `sum(c(n)*GF(5)(n) for n in range(5))`

What to write instead (each gives the same in Sage):

- `ZZ(c(2))*2.0` is -2.00000000000000, and `sum(ZZ(c(n))*1.0/n for n in range(1, 50))` is 0.618065513678309.
- Exact first, then a decimal: `RR(QQ(sum(c(n)/n for n in range(1, 50))))`.
- `GF(5)(c(2))*GF(5)(2)`, and `ZZ(c(2))*Zmod(6)(5)`, `ZZ(c(2))*Qp(5)(2)`.
- `RR(c(2))`, `RDF(c(2))`, `CC(c(2))` convert one value.

## Refused here, computed by Sage

- `.real()`, `.imag()` and `.numerator()` of a value. Sage refuses them only over Q(zeta_2), where they are an AttributeError in both. Over larger fields Sage computes: `p(2).real()` is 0, `p(2).imag()` is 1, `DirichletGroup(7)[0](2).numerator()` is 1. Here they are an AttributeError over every cyclotomic field. For `DirichletGroup(3, QQ)` and `DirichletGroup(3, ZZ)`, `.real()` is a TypeError here and -1 in Sage. The functions `real(p(2))` and `imag(p(2))` work.
- Modular symbols with a character whose values lie in a finite field (Sage refuses modular forms and cusp forms with one, as we do).
- `DirichletGroup(5, RR)`.
- A polynomial or power series over Q(zeta_6) times an element of Q(zeta_12): no common field is made for the coefficients.

## Another answer here

- Spaces of modular symbols or forms with a character of order 2 from a group made with a given zeta have base ring QQ. Sage: the group's field.
- `DirichletGroup(10^20 + 39).zeta_order()` is 100000000000000000038. Sage: OverflowError.
