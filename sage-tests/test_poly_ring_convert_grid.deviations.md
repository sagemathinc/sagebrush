# test_poly_ring_convert_grid: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. The rows below differ, so they are not in it.
`K` is the number field of `x^2 + 5` with generator `a`.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `QQ['s']([ZZ['s'].gen()])` | `s` | `TypeError`, as Sage's `QQ['s']([ZZ['s'].gen(), 1])` |
| `QQ['s']([[1]])` | `1` | `TypeError` (`QQ([1])` too) |
| `GF(5)['s'](Qp(5)(1/5))` | `ValueError` | `ZeroDivisionError` (`GF(5)` itself too) |
| `Zmod(8)['s'](Qp(5)(1/5))` | `ValueError` | `5` (`Zmod(8)` itself too) |
| `K['s'](QQ['s','t'].gen(1))` | `a` | `TypeError` |
