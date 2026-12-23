# test_nf_matrix_mixed: deviations from Sage

The rows in test_nf_matrix_mixed.out are Sage's. These inputs differ on purpose, and are not in that file.
With `x = polygen(QQ)`, `K.<a> = NumberField(x^2+5)`, `O = K.maximal_order()`, `C5.<z> = CyclotomicField(5)`, `M3 = matrix(QQ, [[1,2,3],[4,5,6]])`, `MZ = matrix(ZZ, [[1,2],[3,4]])`:

| Input | Sage | Sagebrush | Why |
|---|---|---|---|
| `M3*z`, `z*M3`, `M3/z` | `TypeError` | the scalar multiple, over `C5` | A scalar times a matrix of any shape is defined. Sage 10.10 refuses a cyclotomic scalar with a non-square matrix, but gives the product for the square `matrix(QQ,[[1,2],[3,4]])*z`, and for this same `M3` with a scalar of another field (`M3*a` has the rows `[a 2*a 3*a]` and `[4*a 5*a 6*a]`). The entries here are the products `M3[i,j]*z`, printed with `zeta5` as in Sage's square product. Pinned as a doctest in the class docstring of `Matrix` in lib/_sage_matrix.py. |
| `(MZ*O(a)).parent()` | over the maximal order | over `K` | Matrices over an order are not modelled here. The entries are the same. |
| `MQ/O(a)` (`MQ` over QQ) | `RuntimeError` | `MQ` times `1/a`, over `K` | Division by a nonzero element of a field. |
| `matrix(2,2,[a,1,2,b])` (`b` in another field) | `TypeError` | `ValueError` | Both refuse: there is no common ring. |
| `MQ + (x+1)` and other sums with polynomials | a matrix over the polynomial ring | `TypeError` | Matrices over polynomial rings are not available yet. |
| `z + matrix(QQ,[[1,2],[3,4]])`, `matrix(ZZ,[[1,2],[3,4]]) + z`, a 3 by 3 one `+ z`, for `z` of `CyclotomicField(5,'z')` | over `CyclotomicField(5)`, printed with `zeta5` | the same matrix, printed with `z` | The field keeps the name it was given, as in test_nf_cyclo_better, D6 and D20. |
