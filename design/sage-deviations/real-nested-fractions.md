# Fractions of nested polynomials over real and complex fields: where Sagebrush differs from Sage 10.10

Pinned by `sage-tests/test_mpoly_mixed_fractions.sage`, `sage-tests/test_frac_real_results.sage`, `sage-tests/test_frac_real_precision.sage` and `sage-tests/test_partial_fractions_nested.sage`. `y` is the variable of `RR['x']['y']`, `Y` that of `QQ['x']['y']` and `X` that of `QQ['t']['X']`.

| Call | Sage 10.10 | Sagebrush |
|---|---|---|
| `1/RR['x'].gen() + 1/ZZ['x']['y'].gen()`: a fraction over a real or complex field beside one of a nested ring | over the fractions of `RR['x']`: `(1.00000000000000/x*y + x/x)/(x/x*y)` | the same value, `(y + x)/(x*y)`, with numerator and denominator over `RR['x']['y']` (`sage-tests/test_frac_real_nested.sage`). Common factors stay in both, unless `reduce()` is called |
| `1/Y + 0.1*a` for `a` of `RR['y,z']`, `1/Y*(0.1*b)` for `b` of `RR['x,y']` | in `RR['x','y','z']` or fractions of it, grouped in several ways | the same value over `RR`, in the fractions of `RR['x']['y']`: the ring of `Y`, where it has all the variables that occur |
| `1/y` for `y` of `RR['x']['y,z']`, and `is_integral_domain()` of that ring | `1.00000000000000/y`, `True` | `TypeError` in words and `False`, as before: there are no fractions with several main variables over `RR['x']` here |
| `X + Y`, `X*Y` for `X` of `RR['z']['x']` and `Y` of `QQ['x']['y']` | in `RR['z']['x']['y']` | `TypeError` in words, as before: there are no polynomials over `RR['z']['x']` here. Beside a fraction there is an answer: `X*(1/Y)` over `RR['z,x,y']`, `(1/Y)*X` over `RR['x']['y']` |
| `float(f)`, `complex(f)` for the constant `f = (0.5*y)/y` | `TypeError` | 0.5, as `RR(f)` in both |
| `(1/x + y)^2` for `x` of `QQ['x']` | `y^2 + 2.00000000000000/x*y + 1.00000000000000/x^2` | the same value with `2.00000000000000*x/x^2`: common factors stay |
| `I*w/y` for `I` of `CC` | `I*w/y` | `1.00000000000000*I*w/y` |
| `f = y/2; f in RR; f`: what `in RR` and `RR(f)` do to `f` | `f` is `0.500000000000000*y` afterwards, as after `reduce()` | `f` stays `y/2.00000000000000`; only `reduce()` changes a fraction |
| `A(0/y)` for `A = RR['x,z']['y']` | `TypeError` | `0` |
| `f in S`, `S(f)` for a constant `f`: `R(2)/R(4)` of `RR['z']['y']` in `RR['w,z']`, `RR['z,w,t']` or `QQ['z,w']`, `(2*z + 2)/(z + 1)` in `RR` | `False` for some rings `S` that have the number, `True` for others | `True` where `S` has the number, as for a polynomial that is one (`sage-tests/test_frac_real_precision.sage`) |
| `1/Y*(0.5/X)` for `X` of `QQ['t']['X']` and `Y` of `QQ['X']['Y']` | in the fractions of `RR['t']['X']` and then of `Y` over them | the same value, `0.500000000000000/(X*Y)`, in the fractions of `RR['t,X,Y']`, as over `QQ` |
| `y//f` for a fraction `f` with a number as its value, `y/y*1.5` | `AttributeError` the first time, `0.666666666666667*y` after `f` has been reduced | `0.666666666666667*y` |
| `(-1/2)/(y + 2)` and `7/(-49.0)` over coefficients in several variables | with the parentheses | without: `-1/2/(y + 2)`, `7/-49.0` |
| `x/(x + 1) + 0/w`, a zero fraction, for `x` of `RR['z']['x']` and `w` of `K['x,z']['y']` | over `CC` for `K` = `CC` and `CDF`, a `TypeError` for `K` = `RealField(100)` and `QQ` | the value, over the field of the two, for every `K` (`sage-tests/test_frac_real_precision.sage`). `1/x + 1/w` is as in Sage, a `TypeError` for these two `K` |
| `1/x == 1/x` for the `x` of `CC['y,x']['z']` and that of `Frac(CC['x'])['y']`, two rings that Sage can't bring together | `False` | `True`: the sum of the two has a value here, and their difference is 0 |
| `y*RIF(1, 2)`, `y/RIF(1, 2)` for `y` of `RR['x']['y']` | over `RIF['x']['y']`: `2.?*y`, `1.?*y` | `TypeError` in words; `y + RIF(1, 2)`, `1/y + RIF(1, 2)` and `1/a + 1/c` for `c` over `RIF` are one in both: an interval never becomes a number |
| `AA(1/3)*z/z == RR(1/3)` | `False`: `RR(AA(1/3))` is one unit in the last place above `RR(1/3)` | `True`: `RR(AA(1/3))` is the number of `RR` nearest to 1/3 |

Where one of two operands of `+ - * /` has real or complex coefficients, so has the result: a rounded number never becomes an exact one. The result has as many bits as the less precise of the two, and it is complex where one of the two is (`sage-tests/test_frac_real_precision.sage`); a number and a zero count as any other operand. The rings alone decide which ring that is, not the variables and coefficients that an element has. Where the lists of coefficient variables fix no one order, or the term orders differ, there is none, and the operation is a `TypeError`, as in Sage. The ring pairs are in `sage-tests/test_frac_real_rings.sage`.

`y/3` is over the fraction field of `RR['x']`, as in Sage, and has quotients: `(y/3 + 0.1)/y`. The same holds over `RDF`, `CC` and `CDF`.
