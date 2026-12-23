# test_embedded_field_more: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. With `M = matrix([[a, 1], [1, 2]])`, `a` in `QuadraticField(2)`, and `M0` the same over a field without an embedding, these differ, so they are not in it:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| three roots of one cubic near `10^20`, each compared with the next | equal | different: they are, by 1.8 or more |
| `M^2.0`, `M^RDF(2)`, `M^AA(2)` (and `M0`) | `NotImplementedError` | the exact power `M^2`, as over `GF(5)` in both |
| `M^SR(2)` | a large symbolic expression for `M^2`; `ValueError` for `M0` | the exact power `M^2` |
| `M^SR(1/2)`, `M^t` for a symbolic `t` | `SystemError`, a symbolic matrix; `ValueError` for `M0` | refused: `NotImplementedError` |
| `M^None` | the identity matrix | refused: `NotImplementedError` |
| `ComplexField(100)(1/3) <= complex(1/3)` | `TypeError`, though `CC` and `CDF` compare with a Python complex | compares, as those do |
| `hash(b) == hash(c^2)` for `b^3 = 2`, `c^6 = 2`, where `b == c^2` | `False` | `True`: equal numbers are one key of a dict |
| `M.diff(t)` | `AttributeError` | as `M.derivative(t)` |
| `matrix([[a, sqrt(3)]])*1.0` | `TypeError` | the entries times `1.0` |
| `matrix(AA, [[sqrt(2)]])*1.0` | `[1.414213562373095]` | `[1.4142135623730951]`: a digit more is printed |

Left out for another reason: the eigenvectors and eigenspaces of `M`, for which Sage gives values that aren't eigenvalues too (`test_embedded_field_matrices.deviations.md`).
