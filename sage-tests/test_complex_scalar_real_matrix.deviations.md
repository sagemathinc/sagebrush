# test_complex_scalar_real_matrix: deviations from Sage 10.10

Lines of `test_complex_scalar_real_matrix.out` that are Sagebrush's; every other line is Sage's.

With a zero base or divisor the size of the value is known and its direction isn't: `+infinity + NaN*I`, and $0^0 = 1$, $0^w = 0$ for a $w$ with a positive real part (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage gives `NaN + NaN*I`; for a power of CDF's 0 to an element of RDF or CDF its C library's value.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 83 | `RDF / CC(0): [NaN + NaN*I NaN + NaN*I] ; [NaN + NaN*I NaN + NaN*I]` | `RDF / CC(0): [+infinity + NaN*I +infinity + NaN*I] ; [+infinity + NaN*I +infinity + NaN*I]` |
| 86 | `RR / CDF(0): [NaN + NaN*I NaN + NaN*I] ; [NaN + NaN*I NaN + NaN*I]` | `RR / CDF(0): [+infinity + NaN*I +infinity + NaN*I] ; [+infinity + NaN*I +infinity + NaN*I]` |
| 87 | `RR / CC(0): [NaN + NaN*I NaN + NaN*I] ; [NaN + NaN*I NaN + NaN*I]` | `RR / CC(0): [+infinity + NaN*I +infinity + NaN*I] ; [+infinity + NaN*I +infinity + NaN*I]` |
| 88 | `CC(1)/CC(0): NaN + NaN*I` | `CC(1)/CC(0): +infinity + NaN*I` |
| 89 | `1/CC(0): NaN + NaN*I` | `1/CC(0): +infinity + NaN*I` |
| 90 | `CC(1, 2)/0: NaN + NaN*I` | `CC(1, 2)/0: +infinity + +infinity*I` |
| 91 | `RR(1)/CC(0): NaN + NaN*I` | `RR(1)/CC(0): +infinity + NaN*I` |
| 92 | `~CC(0): NaN + NaN*I` | `~CC(0): +infinity + NaN*I` |
