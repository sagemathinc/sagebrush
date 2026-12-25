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

## The last digit

`a.abs(prec=p)`, `a.abs(i=k)`, and `a.abs()` where that is a real number, are the exact absolute value rounded once
to `p` bits, 53 without `prec`. Sage rounds in several steps, so its last digits differ in some rows. Such rows are not in
the .sage file, which compares 100 bits and holds the others to a few units of the last place. The rounding is pinned in
test/sage-nf-abs.test.ts against integer arithmetic.

With `r` the generator of `QuadraticField(2)`, `z5`, `z8` those of the cyclotomic fields:

| Input | Exact value | Sage 10.10 | Sagebrush |
| --- | --- | --- | --- |
| `r.abs(prec=53)` | 1.41421356237309505 | `1.41421356237309` | `1.41421356237310` |
| `(z5+1).abs(prec=1)` | 1.618 | `1.0` | `2.0` |
| `((1+z5)^-5).abs()` | 0.0901699437494742 | `0.0901699437494745` | `0.0901699437494742` |
| `(1-z8).abs()` | 0.765366864730179543 | `0.765366864730179` | `0.765366864730180` |
