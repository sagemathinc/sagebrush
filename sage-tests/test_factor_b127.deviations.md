# Sage 10.10 deviations

- `03 sparse parent` prints `Sparse Univariate Polynomial Ring in x over Rational Field` in Sage. Sagebrush raises `NotImplementedError` because its univariate storage is dense. Dictionary input to a dense parent is supported.
- `08 relative field` prints `x` in Sage. Sagebrush raises `NotImplementedError` when asked to construct a relative number field. Its number-field backend uses absolute fields and has no relative-field embedding or coefficient model.
