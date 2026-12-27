# B104 algebraic numbers: deviations from Sage 10.10

Lines 3 and 4 of `test_b104_p1.out` (the comparison rows) are Sagebrush's; every other line is Sage 10.10's.

`==` between an algebraic number and a float, a real or a complex number of a fixed precision:

- A rational number is compared with the exact binary value of the inexact side (B1931), so no rounding error decides it.
- An irrational or complex algebraic number is equal to the inexact one when that is its correct rounding at that
  precision: `AA(2).sqrt() == RR(2).sqrt()` and `CDF(1/3,1/3) == QQbar(1/3+I/3)` are True.

Sage 10.10 compares the inexact number with its own rounding of the algebraic one, which is not the correct
rounding: `AA(1/3) == RR(1/3)` is False there and `AA(1/10) == RDF('0.1')` is True.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `AA(1/10) == RDF('0.1')` | `True` | `False` (0.1 is not 1/10) |
| `AA(1/3) == RealField(3)(3/8)` | `True` | `False` |
| `AA(1/3) == RealField(3, rnd='RNDD')(1/3)` | `True` | `False` |
| `AA(1/3) == RealField(3)(AA(1/3))` | `True` | `False` |
| `AA(2).sqrt() == RR(2).sqrt()` | `False` | `True` |
| `CDF(1/3,1/3) == QQbar(1/3+I/3)` | `False` | `True` |

How algebraic numbers round is in `test_b104_exact.deviations.md`.
