# test_mpoly_text_arithmetic: deviations from Sage 10.10

10 of the 1,540 lines differ.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `x^(2/1)`, `x^(4/2)`, `x^(1/1)` over RR, CC and QQbar, `x^2.0` over QQbar | `TypeError` | the power: the exponent is an integer, and Sage reads these texts over QQ |
| `CC['x,y']('2^(1/2)')` | `1.41421356237309` | `1.41421356237310`, the nearest: $\sqrt2 = 1.4142135623730950488...$, and Sage's RR has it too |
| `GF(2)['x,y']('x^(-1)/2')` | `ZeroDivisionError` | `TypeError`, as Sage for `x^(-1)` alone |
