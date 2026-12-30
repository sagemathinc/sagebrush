# test_algebraic_operations: deviations from Sage 10.10

Lines of `test_algebraic_operations.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

With a zero base or divisor the size of the value is known and its direction isn't: `+infinity + NaN*I`, and $0^0 = 1$, $0^w = 0$ for a $w$ with a positive real part (same section). Sage gives `NaN + NaN*I`; for a power of CDF's 0 to an element of RDF or CDF its C library's value.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 148 | `AA(1/2) ^ CC(1,2) = 0.0917284873716509 - 0.491513870205622*I` | `AA(1/2) ^ CC(1,2) = 0.0917284873716508 - 0.491513870205622*I` |
| 378 | `float(0.5) ^ QQbar(3) = 0.12500000000000003` | `float(0.5) ^ QQbar(3) = 0.125` |
| 525 | `QQbar(-1).sqrt() ^ SR(1.5) = -0.707106781186547 + 0.707106781186548*I` | `QQbar(-1).sqrt() ^ SR(1.5) = -0.707106781186548 + 0.707106781186548*I` |
| 532 | `QQbar(-1).sqrt() ^ CC(1,2) = 2.64608933401720e-18 + 0.0432139182637723*I` | `QQbar(-1).sqrt() ^ CC(1,2) = 0.0432139182637723*I` |
| 811 | `RR(1.5) / QQbar(0) = NaN + NaN*I` | `RR(1.5) / QQbar(0) = +infinity + NaN*I` |
| 819 | `QQbar(0) ^ CC(1,2) = NaN + NaN*I` | `QQbar(0) ^ CC(1,2) = 0.000000000000000` |
| 999 | `CC["t"].gen()/QQbar(0) = (NaN + NaN*I)*t + NaN + NaN*I` | `CC["t"].gen()/QQbar(0) = (+infinity + NaN*I)*t + NaN + NaN*I` |
