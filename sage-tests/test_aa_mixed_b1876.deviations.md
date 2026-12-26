# test_aa_mixed_b1876: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `AA(2)^RDF(3)`, `QQbar(2)^RDF(3)`, `QQbar(2)^float(3)` | 7.999999999999998 | 8.0 | The power is 8, a double. |
| `QQbar.gen()^RDF(3)` | -1.8369701987210297e-16 - 1.0*I | -1.0*I | $i^3 = -i$ exactly. |
| `AA(-2)^float(0.5)` | (8.659560562354934e-17+1.4142135623730951j) | 1.4142135623730951j | The real part is 0. |
