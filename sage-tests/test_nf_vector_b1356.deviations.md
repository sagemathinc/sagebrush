# test_nf_vector_b1356: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `L(sqrt(2))`, for `L` a relative extension of `QuadraticField(2)` | an error | `a` | The base field has an embedding, and its generator is `sqrt(2)`. |
