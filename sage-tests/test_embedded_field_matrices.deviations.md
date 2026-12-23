# test_embedded_field_matrices: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. `M` is `matrix([[a, 1], [1, 2]])` with `a` in `QuadraticField(2)`. These differ, so they are not in it:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `M + t`, `M - t`, `M / t`, `M == t` for `t` in `QQ['t']` | over `K['t']` | refused: `TypeError` or `NotImplementedError` |
| `M.eigenvectors_right()`, `.eigenspaces_right()`, `.eigenmatrix_right()` and the left ones | 4 entries, two of them for numbers that are not eigenvalues of `M` (they belong to the conjugate matrix) | the 2 eigenvalues that `M.eigenvalues()` has |
| `M.n()`, `M*RR(1/2)` | the last digits come from a rounded generator: `1.41421356237309` | rounded once: `1.41421356237310` |
| `matrix([[a, AA(1)]])` | over `AA` | over `SR`, the same entries |

The two extra values of Sage's eigenvectors: with `N` the matrix of the conjugates (`a` replaced by `-a`), they are the eigenvalues of `N`, and `M*v == l*v` is False for them.
