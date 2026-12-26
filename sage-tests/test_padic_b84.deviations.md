# test_padic_b84: recorded deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `Qp(2, 2)(2).sqrt(extend=False, all=True)` | `PrecisionError` | `[]` |

2 has valuation 1 in the 2-adic numbers, and an odd valuation is never that of a square, whatever the digits that aren't known. `Qp(2, 2)(2).is_square()` is `False` in Sage too.
