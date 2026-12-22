# test_nf_matrix_mixed: deviations from Sage

The rows in test_nf_matrix_mixed.out are Sage's. These inputs differ on purpose, and are not in that file.
With `x = polygen(QQ)`, `K.<a> = NumberField(x^2+5)`, `O = K.maximal_order()`, `C5.<z> = CyclotomicField(5)`, `M3 = matrix(QQ, [[1,2,3],[4,5,6]])`, `MZ = matrix(ZZ, [[1,2],[3,4]])`:

| Input | Sage | Sagebrush | Why |
|---|---|---|---|
| `M3*z`, `z*M3`, `M3/z` | `TypeError` | the scalar multiple, over `C5` | A scalar times a matrix of any shape is defined. Sage gives the product for the square `matrix(QQ,[[1,2],[3,4]])*z`, and the entries here are the same products. |
| `(MZ*O(a)).parent()` | over the maximal order | over `K` | Matrices over an order are not modelled here. The entries are the same. |
| `MQ/O(a)` (`MQ` over QQ) | `RuntimeError` | `MQ` times `1/a`, over `K` | Division by a nonzero element of a field. |
| `matrix(2,2,[a,1,2,b])` (`b` in another field) | `TypeError` | `ValueError` | Both refuse: there is no common ring. |
| `MQ + (x+1)` and other sums with polynomials | a matrix over the polynomial ring | `TypeError` | Matrices over polynomial rings are not available yet. |
