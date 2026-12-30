# test_series_vectors_beside_symbolic: recorded deviations from Sage 10.10

test_series_vectors_beside_symbolic.out is SageMath 10.10's output, verbatim. These rows are not in the .sage file, because Sagebrush's answers differ on purpose. They are pinned in test/sage-ff-deviations.test.ts. `q` is the variable of `ZZ[['q']]`, `Q` that of `SR[['q']]`, `s = vector(ZZ[['q']], [q, 2])`, `k = vector(SR[['q']], [Q, 2])`.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `s == k`, `k == s` | `False` | `True` (sagebrush only) | `q == Q` is `True` for the single series here (`design/sage-deviations.md`, "Series over fraction fields beside other rings"), and `s - k` is 0. |
| `s - k`, `s + k` | `(q - q, 0)`, `(q + q, 4)` | `(0, 0)`, `(2*q, 4)` | Sage turns the `q` of `ZZ[['q']]` into a symbol, a constant of `SR[['q']]`; here it stays the variable of the series. |
