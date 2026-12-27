# sqrt(x, ...) with options: deviations from Sage 10.10

Every line of `test_sqrt_by_position.out` is Sage's. These calls, not in it, have another answer here.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `sqrt(2.0, 100)`: a number in second place is a precision for every `x`; Sage ignores it for a number whose own `sqrt` has no precision | `1.41421356237310` | `1.4142135623730950488016887242` |
| `sqrt(2.0, None, True)`, and so for every real number: by position the options are prec, extend, all | `[1.41421356237310, -1.41421356237310]` | `1.41421356237310` |
| `sqrt(-2.0, None, True)` | ValueError | `1.41421356237310*I` |
| `sqrt(CC(-4), True)`, `sqrt(2.0, True)`, `sqrt(QQbar(2), True)`: True is a precision of 1 bit | `[2.00000000000000*I, -2.00000000000000*I]`, `1.41421356237310`, `[1.414213562373095?, -1.414213562373095?]` | `2.0*I`, `1.0`, `1.0` |
| `sqrt(Mod(4, 15), False, True)`, `sqrt(Zp(3, 1)(1), True)`: False in second place, or True for a p-adic number, is refused | `[2, 7, 8, 13]`, `1 + O(3)` | ValueError, TypeError |
