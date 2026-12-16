# Integer keys in evalf and Float comparisons

For each pair `a, b`, the outputs give `a == b`, `b == a`, `len({a, b})` and
`len({b, a})`, in that order.

| Input | SymPy 1.14 | Sagebrush |
| --- | --- | --- |
| `0.0, Integer(0)` | `False False 2 2` | `True True 1 1` |
| `Integer(1), Float(1)` | `False False 2 2` | `True True 1 1` |
| `Integer(1), Float(1, 5)` | `False False 2 2` | `True True 1 1` |
| `Integer(1), N(1, 30)` | `False False 2 2` | `True True 1 1` |
| `N(2), 2` | `False False 2 2` | `True True 1 1` |
| `N(1, 5), N(1, 3)` | `False False 2 2` | `True True 1 1` |
| `N(1, 5), 1.0` | `False False 2 2` | `True True 1 1` |
| `Integer(2), Decimal("2")` | `False True 2 1` | `True True 1 1` |
| `Float(2, 5), Fraction(2)` | `AttributeError` for all four | `True True 1 1` |
| `Float(2, 5), Decimal("2")` | `False False 2 2` | `True True 1 1` |

Sagebrush keeps `Integer` as an `int` subclass. A Python float on the left
can compare directly with that integer. To keep equality symmetric, an
exactly equal integer and floating value share a hash and a single set
or dictionary entry in either order. This includes integral Floats at
different precisions, so inserting the integer first or last yields the
same set. A nonzero Float that underflows to `0.0` remains distinct from
zero. The Decimal row also follows Python integer comparison in both
orders. The numeric key test in `test/sympy-facade.test.ts` pins these
cases separately from the reference comparisons in `test_evalf.py`.
