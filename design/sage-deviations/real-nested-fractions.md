# Fractions of nested polynomials over real and complex fields: where Sagebrush differs from Sage 10.10

Pinned by `sage-tests/test_mpoly_mixed_fractions.sage`. `y` is the variable of `RR['x']['y']`, `Y` that of `QQ['x']['y']` and `X` that of `QQ['t']['X']`.

| Call | Sage 10.10 | Sagebrush |
|---|---|---|
| `1/y`, `x*y/y`: a quotient of two nested polynomials over `RR`, `RDF`, `RealField(n)`, `CC` or `CDF` | a fraction over that field | `TypeError` in words. An exact fraction would be a wrong answer: real numbers are rounded, so `3*(0.1*y/y)` is `3*0.1` there and `3/10` exactly |
| `(0.5*X)/(0.5*X)`, `(0.5*X + 1)/(0.5*X + 2)`: both over `RR['t']['X']`, since `0.5*X` is | a fraction over `RR` | `TypeError` in words, for the same reason |
| `1/RR['x'].gen() + 1/ZZ['x']['y'].gen()`: a fraction over a real or complex field beside one of a nested ring | over the fractions of `RR['x']`: `(1.00000000000000/x*y + x/x)/(x/x*y)` | the same value, `(y + x)/(x*y)`, with numerator and denominator over `RR['x']['y']` (`sage-tests/test_frac_real_nested.sage`). Common factors stay in both, unless `reduce()` is called |
| `(0.5*X)/X`, `1/Y + y`: one of the two over an exact ring | over `RR`: `0.500000000000000*X/X` | exact: `1/2`; the real numbers are taken as the simplest rationals that round to them |
| `1.5/z`, `1/z + 0.1` for `z` of `AA['x']['y']` or `ZZ['x']['y']` | over `RR`: `1.50000000000000/z` | exact, over the ring's own field: `3/2/z`, `(1/10*z + 1)/z`. Compared with a real number both are rounded, as in Sage, so `(1.5/z)*z == 1.5` |
| `1.5/z` for `z` of `QQbar['x']['y']` | a fraction over `CC` | `TypeError` in words |
| `AA(1/3)*z/z == RR(1/3)` | `False`: `RR(AA(1/3))` is one unit in the last place above `RR(1/3)` | `True`: `RR(AA(1/3))` is the number of `RR` nearest to 1/3 |
| `3*(1/Y*(0.1*y)) == 3*0.1` in `RR['x']['y']` | `True` | `False`: the left side is exactly `3/10`, the right side is rounded |

`y/3` is over the fraction field of `RR['x']`, as in Sage, and has quotients: `(y/3 + 0.1)/y`. Over `RDF`, `CC` and `CDF`, whose polynomials have no fraction field here, `y/3` stays in `RDF['x']['y']`.
