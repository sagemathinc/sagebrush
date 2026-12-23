# test_fraction_real_hash: deviations from Sage 10.10

Over a field of approximate numbers a fraction isn't reduced: `(r^2 - 1)/(r - 1)` keeps its denominator `r - 1`, and
equals `r + 1`, by the products of numerators and denominators.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `len(set([r + 1, (r^2 - 1)/(r - 1), F(2*r + 2, 2), (r + 1)/r*r, F1]))`, all five equal | 4, their hashes differ | 1 |
| `len(set([1/y, 1/r, F(2*r, 2*r^2), F(3, 3*r)]))`, all equal | 3 | 1 |
| `len(set([3/(2*z), 3/(2*y), 3/(2*r)]))`, `z` over `ZZ`, `y` over `QQ`, `r` over `RR`, all equal | 2 | 1 |
| zeros with different denominators, all `== 0` | 4 different hashes | the hash of 0 |

Python asks for equal hashes of equal objects: with different ones, `{a: 7}.get(b)` is `None` though `a == b`. Sagebrush
hashes the reduced fraction. The fractions themselves stay as they are, unreduced. Where the reduction in floating point
finds no common factor, because of rounding, two such fractions can still have two hashes, as in Sage:
`(r + 1)/(3*r + 2)` and `(r^2 - 1)/((3*r + 2)*(r - 1))`.
