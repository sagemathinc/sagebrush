# test_cc_methods: deviations from Sage 10.10

Lines of `test_cc_methods.out` that are Sagebrush's; every other line is Sage's.

The line that counts: how many of the field's own values differ from the exact ones rounded once. All other lines print the exact ones, to several hundred bits, rounded once, and are Sage's output.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

With a zero base or divisor the size of the value is known and its direction isn't: `+infinity + NaN*I`, and $0^0 = 1$, $0^w = 0$ for a $w$ with a positive real part (same section). Sage gives `NaN + NaN*I`; for a power of CDF's 0 to an element of RDF or CDF its C library's value.

At an infinite point the value is the limit where there is one, as in C99's Annex G (same section).

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 45 | `values that differ from the exact one rounded once: 212 of 352` | `values that differ from the exact one rounded once: 0 of 352` |
| 49 | `cot = NaN + NaN*I` | `cot = +infinity + NaN*I` |
| 49 | `csc = NaN + NaN*I` | `csc = +infinity + NaN*I` |
| 49 | `coth = NaN + NaN*I` | `coth = +infinity + NaN*I` |
| 49 | `csch = NaN + NaN*I` | `csch = +infinity + NaN*I` |
| 50 | `cot = NaN + NaN*I` | `cot = -infinity + NaN*I` |
| 50 | `csc = NaN + NaN*I` | `csc = -infinity + NaN*I` |
| 50 | `coth = NaN + NaN*I` | `coth = -infinity + NaN*I` |
| 50 | `csch = NaN + NaN*I` | `csch = -infinity + NaN*I` |
| 51 | `log = 1.00000000000000e-300*I` | `log = 5.00000000000000e-601 + 1.00000000000000e-300*I` |
| 52 | `exp = +infinity + NaN*I` | `exp = +infinity` |
| 52 | `sin = NaN + NaN*I` | `sin = NaN` |
| 52 | `cos = NaN + NaN*I` | `cos = NaN` |
| 52 | `sinh = +infinity + NaN*I` | `sinh = +infinity` |
| 52 | `cosh = +infinity + NaN*I` | `cosh = +infinity` |
| 52 | `tanh = NaN` | `tanh = 1.00000000000000` |
| 52 | `coth = NaN + NaN*I` | `coth = 1.00000000000000` |
| 52 | `sech = NaN + NaN*I` | `sech = 0.000000000000000` |
| 52 | `csch = NaN + NaN*I` | `csch = 0.000000000000000` |
| 54 | `cos = 8.83520460650100 - 4.80282508274303*I` | `cos = 8.83520460650099 - 4.80282508274303*I` |
| 54 | `sec = 0.0873665779621303 + 0.0474925494901606*I` | `sec = 0.0873665779621303 + 0.0474925494901607*I` |
