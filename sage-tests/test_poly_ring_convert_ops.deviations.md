# test_poly_ring_convert_ops: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. The rows below differ, so they are not in it.
`s` generates `K['s']` for the number field `K` of `x^2 + 5` with generator `a`.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `s*GF(5)(3)`, `GF(5)(3)*s`, `s/GF(5)(3)` | `3*s`, `3*s`, `2*s`: over the residue field at 5 | `TypeError` |
| `s*c`, `c*s` for `c` in `Zp(5)` or `Qp(5)` | over the completion of `K` at 5 | `TypeError` |
| `s/Zp(5)(7)` | `RuntimeError` | `TypeError` |
| `s/Qp(5)(1/5)` | `(4*a^2 + a^4 + O(a^42))*s` | `TypeError` |
