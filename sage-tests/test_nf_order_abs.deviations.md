# Absolute values of elements of orders

With `x = polygen(QQ)`, let `C = NumberField(x^3-3, 'c', embedding=1.44)`
and `K = QuadraticField(2, 'r')`. For `v = C.maximal_order()(C.gen())`
and `w = K.maximal_order()(K.gen())`, Sage 10.10 printed different answers
in different sessions. Sagebrush prints the exact answers for both
`abs(u)` and `u.abs()` in fields with a chosen real embedding and their orders.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `y = abs(v); print(y, y^3 == 3)` | `c True` or `1.44224957030741 False` | `c True` |
| `z = w.abs(); print(z, z^2 == 2)` | `r True` or `1.41421356237309 False` | `r True` |

## Without an embedding

With `J.<j> = NumberField(x^2+5)`, `P = J.maximal_order()`. The .out file holds only Sage's rows, so these are doctests of `__abs__` and `n` in lib/_sage_nf.py.

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `abs(j+1)` | `ValueError` | `sqrt(6)` | The two embeddings are complex conjugate, so the absolute value at either is the positive square root of the norm, 6. |
| `abs(NumberField(x^2+4,'f')(2))` | `ValueError` | `2` | As above, the norm is 4. |
| `P(-3).n(80)`, `P(0).n(80)` | `RecursionError` | `-3.0000000000000000000000`, `0.00000000000000000000000` | A rational number has one value at every embedding. |
| `P(j).n(80)` | `RecursionError` | `TypeError` | The value depends on the embedding, as in the field, where Sage gives `TypeError` too. |
