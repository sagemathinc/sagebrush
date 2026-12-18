# Numerical approximations past the double range in test_rr_range

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `n(pi^-700)` | `9.88755959459496e-349` | `9.88755959459469e-349` |
| `n(10^-400 * pi)` | `3.14159265358979e-400` | `3.14159265358979e-400` |
| `n(pi^-700).exact_rational() * 2^1209` | `8716735577770141` | `8716735577769903` |
| `n(10^-400 * pi).exact_rational() * 2^1380` | `8289796871771114` | `8289796871771115` |

The fixture uses `RR` to reproduce Sage 10.10's intermediate rounding.
Sagebrush [rounds the symbolic result once](../design/sage-deviations.md)
to 53 bits. Scaling the exact rationals by powers of two exposes every bit,
including the one that differs even though the product prints identically.
