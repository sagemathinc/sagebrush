# Series and quotient elements beside polynomials: deviations from Sage 10.10

With `t` the variable of `QQ[['x']]`, `K = QuadraticField(2, 'a')`, `q` the generators of
`QQ['x,y'].quotient([QQ['x,y'].gen(0)^2])` and `u, v` those of `K['y,x']`.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `O(t^2) == QQ['x,y'].gen(0)^2`, and in every such pair of the first table | `False` | `True` |
| `q[0] == v`, `q[1] == u`, `v in q` | `False` | `True` |
| `q[0] + u`, `q[1]*v` | `TypeError` | `xbar + ybar`, `xbar*ybar` over K |

`O(t^2) == x^2` is True in Sage too when `x` is the variable of `QQ['x']`: the
difference is 0 as far as it is known.

The variables of a polynomial are matched by name, in any order. Sage does so
for `QQ['y,x']` beside the quotient over QQ, but not when the coefficients
also move to a larger field.
