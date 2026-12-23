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

Sage also calls some equal polynomials unequal (18 lines `3*x + 1 unequal`): a polynomial of `QQ['x,y']` and a fraction
of `ZZ['y,x']` with denominator 1.

The hash divides numerator and denominator by one coefficient of the denominator. Over RR it takes the first eleven
digits of each quotient, since equal fractions there can differ in the last ones.
