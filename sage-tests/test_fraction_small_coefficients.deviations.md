# test_fraction_small_coefficients: deviations from Sage 10.10

Lines of `test_fraction_small_coefficients.out` that are Sagebrush's; every other line is Sage's.

Sagebrush's rule: a fraction `n/d` of polynomials with real or complex coefficients is the number `n.leading_coefficient()/d.leading_coefficient()` if each coefficient of `n` times the leading coefficient of `d` is the same coefficient of `d` times the leading coefficient of `n`, both products rounded once to the precision of the field. So `(7*x + 7)/(10*x + 10)` is a number over every such field. In Sage it is one over `RR` and none over `RDF`; there the answer depends on the last digit of the coefficients.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 28 | `[True, True, False, False, True, True, True, True, True, True, False, False, True, True, True, True]` | `[True, True, True, True, True, True, True, True, True, True, True, True, True, True, True, True]` |
| 34 | `[True, True, True, False, True, True, True, True, True, True, True, False, True, True, True, True]` | `[True, True, True, True, True, True, True, True, True, True, True, True, True, True, True, True]` |
