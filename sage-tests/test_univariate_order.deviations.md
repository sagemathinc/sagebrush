# test_univariate_order: deviations from Sage 10.10

The lines `pair 16`, `pair 17` and `pair 18` of `test_univariate_order.out` are Sagebrush's; every other line is Sage 10.10's.
They compare `CC(1)` with `SR(I)` and with `sqrt(-1)`, and `ComplexField(100)(1)` with `sqrt(-1)`. Sage returns the relations unevaluated
(`1.00000000000000 < I`). Sagebrush compares two numbers as numbers, by real part and then by imaginary part, as both programs
compare `CC(1)` with `QQbar(I)` or `CC(I)`: 1 > I.
