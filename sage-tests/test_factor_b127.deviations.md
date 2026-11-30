# Sage 10.10 deviations

- Not tested: `PolynomialRing(R, 'x', sparse=True)` gives the dense ring in Sagebrush. Its arithmetic and factorizations are the same (row `03 sparse ring arithmetic`), but it prints as `Univariate Polynomial Ring ...` and `is_sparse()` is False, where Sage has a sparse parent (`Sparse Univariate Polynomial Ring ...`) whose factorizations and mixed-parent arithmetic differ in their parents. An honest sparse parent is a follow-up.
- `08 relative field` prints `x` in Sage. Sagebrush raises `NotImplementedError` when asked to construct a relative number field. Its number-field backend uses absolute fields and has no relative-field embedding or coefficient model.
