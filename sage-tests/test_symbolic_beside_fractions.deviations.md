# test_symbolic_beside_fractions: deviations from Sage 10.10

The order in which a sum is printed differs; the expressions are equal.

| Input, with `q = 1/(t - 1)` over ZZ, QQ, a quadratic field, Q(i), QQbar and QQ[u] | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `sin(y) + q` | `1/(t - 1) + sin(y)` | `sin(y) + 1/(t - 1)` |
| `q - sin(y)` | `1/(t - 1) - sin(y)` | `-sin(y) + 1/(t - 1)` |
| `f(y) + q` | `1/(t - 1) + f(y)` | `f(y) + 1/(t - 1)` |
| `q - f(y)` | `1/(t - 1) - f(y)` | `-f(y) + 1/(t - 1)` |

Sagebrush prints a function before a negative power; it does not yet follow Sage for this pair of terms.

A symbolic expression that has a variable is not in a ring without one:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `R(z)`, `R(z == 2)` for `R` in several variables over a quadratic field or QQbar, `z` not a variable of `R` | `NotImplementedError` | `TypeError` |
| `z in R`, `(z == 2) in R` for the same `R` | `NotImplementedError` | `False` |
| `R(sin(x))` over one of the rings | `ValueError` | `TypeError` |
| `SR(3) in GF(9)['x, y']` | `True` | `False` |

The last line: `3` is zero in the ring and not zero in the symbolic ring, so the two are not equal, and `in` asks for an equal element.
Sagebrush gives the same answer for every ring of characteristic `p`.
