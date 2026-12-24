# test_fraction_hash: deviations from Sage 10.10

In each family all the fractions have the same value. Sagebrush gives them one hash, as Python asks of equal objects: with
two hashes `{a: 7}.get(b)` is `None` though `a == b`.

| Family | Pairs with two hashes, Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `1/(2*x)` over ZZ, QQ and Q(sqrt(2)), in one variable or two, in three orders of the variables | 288 | 0 |
| `(2*x + 1)/(4*x - 6)`, the same rings | 450 | 0 |
| `(x + 2*y)/(3*y^2 - 6*x)`, the same rings | 252 | 0 |
| `1/2` as a rational number and as a constant fraction | 136 | 0 |
| fractions over GF(5) with other units in numerator and denominator | 9 | 0 |
| `1/(3*x)` over QQ and RR | 9 | 0 |

Sage also calls some equal polynomials unequal (18 lines `3*x + 1 unequal`): a fraction with denominator 1 over ZZ or QQ,
and a polynomial over QQ or Q(sqrt(2)) in another order of the variables. Sagebrush has 6 of the 18, the fractions over QQ
beside the polynomials over Q(sqrt(2)), and calls the other 12 equal.

The hash divides numerator and denominator by one coefficient of the denominator. Over RR it takes the first eleven
digits of each quotient, since equal fractions there can differ in the last ones.

A fraction over ZZ equals its image over a finite field. The two have one hash where the denominator's coefficient that is
divided out is 1 and the other coefficients are among 0, ..., p - 1; a residue counts as that integer. Of the 16 quotients
over each field Sage gives one hash to 4 (GF(2)), 6 (GF(5)), 8 (GF(7)), 10 (GF(9)) and 12 (GF(25)), Sagebrush to 4, 12,
16, 10 and 12, and to every one that has it in Sage. More is not possible: `x/(2*y)` and `3*x/y` are different over ZZ
and both equal to one fraction over GF(5), so a hash that agreed with `==` everywhere would have to give almost all
fractions the same value. Within one ring, and between ZZ, QQ, number fields, RR and SR, equal fractions have one hash (the
line `x/(2*y)`, `3*x/y`: Sage has two over GF(5)).

`x/y` over ZZ equals `x.change_ring(SR)/y.change_ring(SR)` here, and the two have one hash; in Sage they are unequal,
with one hash (the four pairs of the last line). A symbolic coefficient that is a number counts as that number.
