# B104 algebraic number rounding deviations from Sage 10.10

Sage 10.10 rounds an algebraic number into RR, RealField(p), RDF, CC, float
and complex through the midpoint of an outward p-bit interval. Near a midpoint,
or for numbers far below the interval's width, the result is not the correctly
rounded value: a positive number can come out as 0. Sagebrush rounds correctly,
and compares by the same correctly rounded conversion, so `x == R(x)` holds and
`AA(2).sqrt() == RR(2).sqrt()` is True. This is a ruled, documented difference:
parity with Sage does not extend to its rounding errors.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `RR(AA(2).sqrt() - q)`, q the 19-digit truncation of sqrt(2) | `0.000000000000000` | `1.68872420969808e-21` |
| `z.n()` for k = 60 in the same construction | `0.000000000000000` | `7.37990732478462e-61` |
| `float(AA(1 + 2^-53) + AA(q) - AA(2).sqrt()).hex()`, q a 34-digit truncation, so the value is 2.1e-35 above the midpoint | `0x1.0000000000000p+0` | `0x1.0000000000001p+0` |
| `float(AA(2).sqrt()).hex()` | `0x1.6a09e667f3bccp+0` | `0x1.6a09e667f3bcdp+0` |
| `AA(1/3) == RealField(3)(1/3)` | `False` | `True` |
| `AA(1/3) == RealField(3)(3/8)` | `True` | `False` |
| `AA(2).sqrt() == RR(2).sqrt()` | `False` | `True` |
| `AA(1/3) == RDF(1/3)` | `False` | `True` |
| `CDF(1/3,1/3) == QQbar(1/3+I/3)` | `False` | `True` |
