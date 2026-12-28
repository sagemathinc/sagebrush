# Fractions of nested polynomials over real and complex fields: where Sagebrush differs from Sage 10.10

Pinned by `sage-tests/test_mpoly_mixed_fractions.sage`. `y` is the variable of `RR['x']['y']`, `Y` that of `QQ['x']['y']` and `X` that of `QQ['t']['X']`.

| Call | Sage 10.10 | Sagebrush |
|---|---|---|
| `1/y`, `x*y/y`: a quotient of two nested polynomials over `RR`, `RDF`, `RealField(n)`, `CC` or `CDF` | a fraction over that field | `TypeError` in words |
| `(0.5*X)/(0.5*X)`, `(0.5*X + 1)/(0.5*X + 2)`: both over `RR['t']['X']`, since `0.5*X` is | a fraction over `RR` | `TypeError` in words. With `X` itself on one side, `(0.5*X)/X`, there is a fraction, as in Sage |
| `1/RR['x'].gen() + 1/ZZ['x']['y'].gen()`: a fraction over a real or complex field beside one of a nested ring | over the fractions of `RR['x']`: `(1.00000000000000/x*y + x/x)/(x/x*y)` | the same value, `(y + x)/(x*y)`, with numerator and denominator over `RR['x']['y']` (`sage-tests/test_frac_real_nested.sage`). Common factors stay in both, unless `reduce()` is called |
| `1/Y + 0.1*a` for `a` of `RR['y,z']`, `1/Y*(0.1*b)` for `b` of `RR['x,y']` | in `RR['x','y','z']` or fractions of it, grouped in several ways | the same value over `RR`, in the fractions of `RR['x']['y']`: the ring of `Y`, where it has all the variables that occur |
| `1/Y + z` for `z` of `RR['y,z']` | `z + 1.00000000000000/y` | `TypeError` in words, as before |
| `I*w/y` for `I` of `CC` | `I*w/y` | `1.00000000000000*I*w/y` |
| `AA(1/3)*z/z == RR(1/3)` | `False`: `RR(AA(1/3))` is one unit in the last place above `RR(1/3)` | `True`: `RR(AA(1/3))` is the number of `RR` nearest to 1/3 |

Where one of two operands of `+ - * /` has real or complex coefficients, so has the result: a rounded number never becomes an exact one. The rings alone decide which ring that is, not the variables and coefficients that an element has. Where the lists of coefficient variables fix no one order, or the term orders differ, there is none, and the operation is a `TypeError`, as in Sage. The ring pairs are in `sage-tests/test_frac_real_rings.sage`.

`y/3` is over the fraction field of `RR['x']`, as in Sage, and has quotients: `(y/3 + 0.1)/y`. Over `RDF`, `CC` and `CDF`, whose polynomials have no fraction field here, `y/3` stays in `RDF['x']['y']`.
