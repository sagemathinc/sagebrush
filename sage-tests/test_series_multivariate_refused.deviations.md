# test_series_multivariate_refused: recorded deviations from Sage 10.10

`B[['w', 'z']]`, `B[['w,z']]` and `B[[('w', 'z')]]` are power series rings in two variables in Sage: `Multivariate Power Series Ring in w, z over Rational Field` for B = QQ. Sagebrush has no such rings yet and refuses with a NotImplementedError. Before, a polynomial ring in two variables was given over most rings, where `1/(1 - w)` is a rational function and not a series.
