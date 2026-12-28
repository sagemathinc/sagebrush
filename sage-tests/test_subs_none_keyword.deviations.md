# test_subs_none_keyword: deviations from Sage 10.10

Lines of `test_subs_none_keyword.out` that are Sagebrush's; every other line is Sage's.

- Line 110, a dense polynomial over GF(4): Sage refuses an unknown name there; over its other rings it is ignored.
- Lines 380 to 390, sparse polynomials over `RR['s']`: the same polynomials; Sage writes the coefficient 1 of a sparse one as `1.00000000000000`.
- Line 870, over `QQ[['s']]`: the same value; Sage gives a polynomial in s for `s=None`, Sagebrush a power series, as without `s=None`.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 110 | `TypeError` | `x^2 + x + 1` |
| 380 | `1.00000000000000*x^2 + 1.00000000000000*x + 2.00000000000000` | `x^2 + x + 2.00000000000000` |
| 381 | `1.00000000000000*x^2 + 1.00000000000000*x + 2.00000000000000` | `x^2 + x + 2.00000000000000` |
| 382 | `1.00000000000000*x^2 + 1.00000000000000*x + 2.00000000000000` | `x^2 + x + 2.00000000000000` |
| 383 | `1.00000000000000*x^2 + 1.00000000000000*x + 2.00000000000000` | `x^2 + x + 2.00000000000000` |
| 387 | `1.00000000000000*x^2 + s*x + s + 1.00000000000000` | `x^2 + s*x + s + 1.00000000000000` |
| 388 | `1.00000000000000*x^2 + 1.00000000000000*x + 2.00000000000000` | `x^2 + x + 2.00000000000000` |
| 389 | `1.00000000000000*x^2 + 1.00000000000000*x + 2.00000000000000` | `x^2 + x + 2.00000000000000` |
| 390 | `1.00000000000000*x^2 + 1.00000000000000*x + 2.00000000000000` | `x^2 + x + 2.00000000000000` |
| 870 | `3*s + 5` | `5 + 3*s` |
