# test_nf_embedded: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. These inputs differ:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `RR(r)`, `RDF(r)` and products of `r` with real numbers, `r = QuadraticField(2).gen()` | can be off by one in the last digit: `1.41421356237309` | the correctly rounded value: `1.41421356237310` |
| `sqrt(zeta5)`, `zeta5 = CyclotomicField(5).gen()` | `zeta5^3` | `-zeta5^3`, the principal root |
| `K(1) in RR`, `K(1) in SR`, `K(1) in QQbar` for a field `K` without an embedding | `False` | `True` |

**Rounding.** $\sqrt 2 = 1.41421356237309504\ldots$; the nearest 53-bit number prints as `1.41421356237310` (15 digits). Sage evaluates the element's polynomial in floating point.

**The principal root.** $\zeta_5^3$ has argument $6\pi/5$, so its real part is negative. $-\zeta_5^3 = e^{i\pi/5}$ has a positive real part and is $\sqrt{\zeta_5}$ in `CC`, `QQbar` and `SR`; the square root in the field now agrees with its image in those.

**Rational elements.** A rational element converts to these rings, and `K(1) == 1`.
