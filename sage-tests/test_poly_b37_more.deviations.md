# test_poly_b37_more: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `(x^2).newton_slopes(5)` over ZZ and QQ | `TypeError: Unable to coerce PARI +oo to an Integer` | `[+Infinity, +Infinity]` | The slopes are the valuations of the roots, and both roots are 0. |
| `(x^3 + 5*x).newton_slopes(5)` over ZZ and QQ | the same `TypeError` | `[+Infinity, 1/2, 1/2]` | One root is 0, the other two have valuation 1/2. |
