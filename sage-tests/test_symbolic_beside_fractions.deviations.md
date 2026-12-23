# test_symbolic_beside_fractions: deviations from Sage 10.10

Only the order in which a sum is printed differs; the expressions are equal.

| Input, with `q = 1/(t - 1)` over ZZ, QQ, a quadratic field, Q(i), QQbar and QQ[u] | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `sin(y) + q` | `1/(t - 1) + sin(y)` | `sin(y) + 1/(t - 1)` |
| `q - sin(y)` | `1/(t - 1) - sin(y)` | `-sin(y) + 1/(t - 1)` |
| `f(y) + q` | `1/(t - 1) + f(y)` | `f(y) + 1/(t - 1)` |
| `q - f(y)` | `1/(t - 1) - f(y)` | `-f(y) + 1/(t - 1)` |

Sagebrush prints a function before a negative power; it does not yet follow Sage for this pair of terms.
