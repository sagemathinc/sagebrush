# test_polynomial_methods: a deviation from Sage 10.10

Line 205 (`embedded argument`) of `test_polynomial_methods.out` is Sagebrush's; every other line is Sage 10.10's.
The polynomial `Y` over `RR` at the positive square root of 2 in `QuadraticField(2)` is 1.41421356237310 here and
1.41421356237309 in Sage. The root is 1.41421356237309504880..., and the nearest number with 53 bits,
1.4142135623730951, prints as 1.41421356237310: we round the exact number once
(`design/sage-deviations/number-fields.md`).
