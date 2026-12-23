# test_vector_products: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| A dot or inner product's `base_ring()` | the ring | an integer or a rational has none |
| `v.dot_product([1, 2])` for `v` over ZZ, QQ or SR | `TypeError` | the list is read as a vector |
| `v.outer_product([1, 2])`, `v.outer_product(None)` | `AttributeError` | `TypeError` |
| A vector over RR beside one over `QuadraticField(2)` | over RR | `NotImplementedError`, not available yet |
| `n()` of a vector over QQbar whose values are real | over CC | over RR, the same values |
| `n()` and `change_ring` of the vector without entries over ZZ | over ZZ | over the ring that was asked for |
