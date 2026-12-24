# test_nf_embeddings: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `RR(a)`, `a.n()`, `float(a)`, `a + 1.5`, ... for `a` in `QuadraticField(2)`, `NumberField(x^3 - 2, 'b', embedding=1)`, ... | often the neighbor of the nearest number: `RR(a)` is 1.41421356237309, `(1/b).n()` for `b` near -3.146 loses four digits | the nearest number of the field (1.41421356237310). The test's last lines of part 3 prove it: $(v-h)^n < c < (v+h)^n$ for half an ulp $h$ |
| `RR(g^10)`, `g` the root -0.618... of `x^2 - x - 1` | 0.00813061875577858 | 0.00813061875578335, the nearest: $g^{10} = 0.0081306187557833487...$ |
| `embedding=I`, `-I` for a polynomial that does not have that root | the nearest root: `I` is there the generator of `QuadraticField(-1)`, and only `SR(I)` is a `ValueError` | `ValueError`: `I` is `SR(I)` here, and an expression must be a root (as `CC(0, 1)` or `QQbar(I)` it chooses the nearest) |
| an interval | the text of the interval: `a = -2.3?` | the root's digits: `a = -2.236067977499790?` |
| `NumberField(x^2 - 5, 'a', embedding=z)` for `z = 1`, `2.2` and `AA(5).sqrt()` | three unequal fields | one field: the root is the same |
| `embedding=-sqrt(SR(-1))` | the generator's value is `+I` | `-I` |
| `embedding=sqrt(SR(5))`, `RIF(-2.3, -2.2)`, and a value asked for | `RecursionError` | the root |
| `embedding=RR('nan')` | the smallest root | `ValueError` |
| `embedding=float(-2)` | `AttributeError` | as `RDF(-2)` |
| `RIF(b)` for `b` in a field without an embedding | the positive root | `TypeError`: `b` has no value |
| Elements of two fields that are one number, the fields not in each other: $\sqrt2$ in $\mathbb{Q}(2^{1/4})$ and in $\mathbb{Q}(\zeta_{24})$ | unequal | equal |
| Equal elements of `QuadraticField(2)` and `NumberField(x^4 - 2, 'q', embedding=1)` | different hashes | one hash, cyclotomic fields included |
| Elements of `QuadraticField(2)` beside those of `NumberField(x^4 - 2, 'q', embedding=1)` | in the larger field | `TypeError`: inclusions into fields of degree 3 or more are known for cyclotomic fields only |
| An element converted to a field that does not hold it | `ValueError` | `TypeError` |
| `AA(b)`, `RIF(b)` of a number that is not real or has no value | `ValueError` | `TypeError` |
| `abs(5*i)`, `abs(w - 1)` where the norm is no square, but the value is in Sage's real quadratic field | `sqrt3` in `QuadraticField(3, 'sqrt3')` | `sqrt(3)` in SR |
| `SR(b)`, `2^b` for `b` of degree 3 or more that is no positive radical | an expression in radicals | `NotImplementedError` |
| Equal expressions | `1/4*sqrt(5) + 1/4*I*sqrt(...)`, `4^(1/3)` | `1/4*I*sqrt(...) + 1/4*sqrt(5)`, `2^(2/3)` |
| `QuadraticField(2)(u)`, and `u in QuadraticField(2)`, for `u` = `zeta24^3 + zeta24^-3`, which is $\sqrt2$; the same for the five other fields of that line | `TypeError` and `False` when this file is run; the element and `True` in a new session | the element and `True` |
