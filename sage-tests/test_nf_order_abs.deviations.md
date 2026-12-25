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
