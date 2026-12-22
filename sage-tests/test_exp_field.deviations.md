# Numerical approximations past the double range in test_exp_field

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `N(sqrt(10^800)*e)` | `2.71828182845904e400` | `2.71828182845905e400` |
| `N(pi^-700)` | `9.88755959459496e-349` | `9.88755959459469e-349` |

Rounding the operands to `RR` before the product or power reproduces Sage
10.10's results in the fixture. Sagebrush rounds the symbolic result once
to 53 bits, as required by the [rounding ruling](../design/sage-deviations.md).
