# Sage 10.10 deviations

- Not a printed difference: a univariate ring made with `sparse=True` over ZZ or QQ is Sage's sparse parent (its repr, `is_sparse()`), but its polynomials are stored densely, a huge degree being refused by the memory guard of the dense conversion; it also compares equal to the dense ring of the same name, where Sage's two parents differ. Over the other bases `sparse=True` gives the dense ring.
- `08 relative field` prints `x` in Sage. Sagebrush raises `NotImplementedError` when asked to construct a relative number field. Its number-field backend uses absolute fields and has no relative-field embedding or coefficient model.
