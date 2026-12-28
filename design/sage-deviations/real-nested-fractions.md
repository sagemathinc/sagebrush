# Fractions of nested polynomials over real and complex fields: where Sagebrush differs from Sage 10.10

Pinned by `sage-tests/test_mpoly_mixed_fractions.sage` and `sage-tests/test_frac_real_results.sage`. `y` is the variable of `RR['x']['y']`, `Y` that of `QQ['x']['y']` and `X` that of `QQ['t']['X']`.

| Call | Sage 10.10 | Sagebrush |
|---|---|---|
| `1/RR['x'].gen() + 1/ZZ['x']['y'].gen()`: a fraction over a real or complex field beside one of a nested ring | over the fractions of `RR['x']`: `(1.00000000000000/x*y + x/x)/(x/x*y)` | the same value, `(y + x)/(x*y)`, with numerator and denominator over `RR['x']['y']` (`sage-tests/test_frac_real_nested.sage`). Common factors stay in both, unless `reduce()` is called |
| `1/Y + 0.1*a` for `a` of `RR['y,z']`, `1/Y*(0.1*b)` for `b` of `RR['x,y']` | in `RR['x','y','z']` or fractions of it, grouped in several ways | the same value over `RR`, in the fractions of `RR['x']['y']`: the ring of `Y`, where it has all the variables that occur |
| `1/Y + z` for `z` of `RR['y,z']` | `z + 1.00000000000000/y` | `TypeError` in words, as before |
| `1/y` for `y` of `RR['x']['y,z']`, and `is_integral_domain()` of that ring | `1.00000000000000/y`, `True` | `TypeError` in words and `False`, as before: there are no fractions with several main variables over `RR['x']` here |
| `X*(1/Y)`, `X + Y` for `X` of `RR['z']['x']` and `Y` of `QQ['x']['y']` | in `RR['z']['x']['y']` and its fractions | `TypeError` in words, as before: there are no polynomials over `RR['z']['x']` here. `(1/Y)*X` and `1/Y + X` are answered, over `RR['x']['y']` |
| `float(f)`, `complex(f)` for the constant `f = (0.5*y)/y` | `TypeError` | 0.5, as `RR(f)` in both |
| `(1/x + y)^2` for `x` of `QQ['x']` | `y^2 + 2.00000000000000/x*y + 1.00000000000000/x^2` | the same value with `2.00000000000000*x/x^2`: common factors stay |
| `I*w/y` for `I` of `CC` | `I*w/y` | `1.00000000000000*I*w/y` |
| `AA(1/3)*z/z == RR(1/3)` | `False`: `RR(AA(1/3))` is one unit in the last place above `RR(1/3)` | `True`: `RR(AA(1/3))` is the number of `RR` nearest to 1/3 |

Where one of two operands of `+ - * /` has real or complex coefficients, so has the result: a rounded number never becomes an exact one. The rings alone decide which ring that is, not the variables and coefficients that an element has. Where the lists of coefficient variables fix no one order, or the term orders differ, there is none, and the operation is a `TypeError`, as in Sage. The ring pairs are in `sage-tests/test_frac_real_rings.sage`.

`y/3` is over the fraction field of `RR['x']`, as in Sage, and has quotients: `(y/3 + 0.1)/y`. The same holds over `RDF`, `CC` and `CDF`.
