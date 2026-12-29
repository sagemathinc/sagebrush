# test_poly_operands_none: deviations from Sage

`None`, text and an empty dictionary are never taken for a number beside a polynomial. Every comparison, sum, difference, product, remainder and gcd in test_poly_operands_none.out is Sage's.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `f // None`, `f // '0'`, `f // {}` over QQ, ZZ, number fields, AA, SR and polynomial or series rings | `0`, `ZeroDivisionError` or `RuntimeError`: the operand is read as 0 | `TypeError` | What isn't a number has no quotient. |
