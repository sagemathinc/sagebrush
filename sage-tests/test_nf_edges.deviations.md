# test_nf_edges: deviations from Sage

The rows in test_nf_edges.out are Sage's. These inputs are answered differently on purpose, and are not in that file.
With `x = polygen(QQ)`, `K.<a> = NumberField(x^2+5)`, `F` a residue field of `K`:

| Input | Sage | Sagebrush | Why |
|---|---|---|---|
| `abs(a+1)` | `ValueError` | `sqrt(6)` | The two embeddings of an imaginary quadratic field are complex conjugate, so the absolute value at either is the positive square root of the norm, here N(a+1) = 6. No choice of embedding is needed. |
| `abs(NumberField(x^2+4,'f')(2))` | `ValueError` | `2` | As above, the norm is 4. |
| `F.reduction_map() == F.reduction_map()` | `False` | `True` | The same map: equal domain, codomain and values. |
| `abs(p+q)`, `p, q` from `NumberField([x^2-2, x^2-3])` | `0.317837245195778` | `0.317837245195782` | The value is sqrt(3) - sqrt(2) = 0.31783724519578224..., so Sage's last digits are rounding error. |
| `CyclotomicField(0)` | the universal cyclotomic field | `NotImplementedError` | That object is not implemented. Order 0 used to give a wrong field silently. |
