# test_symbolic_to_polynomial_grid: where Sagebrush differs from Sage 10.10

A symbolic expression is evaluated in the ring part by part, as in Sage: every number goes into the base ring, and the
sums, products, integer powers and quotients are taken there. Of the 1,830 conversions, 1,755 print the same line.

**An answer where Sage has an error**

- `(x^2 - 1)/(x - 1)` and `(x^2 - 0.25)/(x - 0.5)` are `x + 1` and `x + 0.5` over RR, RDF, CC, Qp(5) and Zp(5), and the
  first also over Z/6: the division leaves no remainder. So is `(125*x^2 + x + 30)/(125*x + 1)` over Z/6: `x`.
- Over GF(9), `(I*x)^2` is `2*x^2`, since it is $-x^2$, and `R([SR(7), SR(3)])` is `1`, as `R([7, 3])` is in both. `R({2: SR(1/2)})` is `2*x^2`.
- With `c = (x + 1)^2 - x^2 - 2*x + 1`, which is 2, `(2*x + 4)/c` is `x + 2` over ZZ, so `x` over GF(2), and `1/c` is a
  `ZeroDivisionError` there. Sage has 0 for both.
- `(1 + sqrt(2))*(1 - sqrt(2))` is `-1` over ZZ: a constant is an integer there when that is proved. Sage has a `TypeError`.

**The last digit.** `sqrt(2)` in RDF is `1.4142135623730951`, the double nearest to $\sqrt 2$. Sage's is one unit lower,
and so are its products. In `x^2 - 2` from `(x + sqrt(2))*(x - sqrt(2))` this shows in the last digit.

**Another error.** Where both refuse, the type of the error can differ:

| Expression | Ring over | Sage 10.10 | Sagebrush |
|---|---|---|---|
| `abs(x)`, `log(x)`, `g(x)`, `factorial(x)`, `integrate(sin(x)/x, x)` | a number field | `NotImplementedError` | `TypeError` |
| the same | AA, QQbar | `NotImplementedError` | `ValueError` |
| `diff(g(x), x)` | AA, QQbar | `NotImplementedError` | `ValueError` |
| `diff(g(x), x)` | any other | `NotImplementedError` | `TypeError` |
| `e`, `e*x`, `e^x` | AA, QQbar | `ValueError` | `TypeError` |
| `I`, `I*x`, `sqrt(-1)*x`, `sqrt(-4)*x` | Q(sqrt(5)) | `ValueError` | `TypeError` |
| `1/(2*x)` | Z/6 | `TypeError` | `ZeroDivisionError` |
| `(x + 1)^3/(2*x + 2)` | Z/6 | `ZeroDivisionError` | `TypeError` |
| `x^3 - x^3/(5*x + 1)` | Zp(5) | `TypeError` | `ValueError` |

The memory a dense polynomial needs is compared with the memory there is before any work: `(x + 1)^(2^40)` over GF(2) is a
`MemoryError` at once.

**Membership.** `y in AA['x']` and `(x + y == y + 1) in AA['x']` are `False`. Sage has a `NotImplementedError`.
