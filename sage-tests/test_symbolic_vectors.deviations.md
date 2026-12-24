# test_symbolic_vectors: deviations from Sage 10.10

The values are equal unless noted.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| Division by `a`, the generator of `QuadraticField(5)` | `sqrt(1/5)*x` | `1/5*sqrt(5)*x`, the same number |
| Division by a zero divisor of Z/6 | `ZeroDivisionError` | `TypeError`: Z/6 has no map to the symbolic ring |
| A symbolic vector or matrix times, over or plus `QQbar(2).sqrt()`; a matrix over ZZ or QQ over it | the product | `TypeError`, not available yet |
| `v*oo`, `M*oo`, `M/oo`, `matrix([[1, 2]])/oo` | `RuntimeError` or `TypeError`, partly `NotImplementedError` | each entry times (over) infinity |
| `vector([1, 2])/oo`, `matrix([[1, 2]])*oo` | over ZZ, QQ or the infinity ring | over the symbolic ring |
| A matrix over ZZ or QQ times or over `QQbar(2).sqrt()` | the entries printed by their enclosures | the same values over the Algebraic Field |
| A vector or matrix over ZZ or QQ times or over `I` | over the number field Q(I) | over the symbolic ring |
| A Python float as an entry | `0.5` | `0.500000000000000`, an element of RR |
| A power series as an entry of a vector or matrix over SR | `1*u` | `TypeError`: a series has no map to the symbolic ring, as in `SR(u)` |
| `vector(SR, {0: x, 2: y})`, `diagonal_matrix([x, y])` | in a space of sparse vectors or matrices | in the space of dense ones |
| `matrix(QQ, ...)` beside a matrix over another ring in `augment` | `TypeError` | over the common ring |
