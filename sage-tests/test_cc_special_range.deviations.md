# test_cc_special_range: where Sagebrush differs from Sage

`test_cc_special_range.out` is Sagebrush's output. Sage 10.9 differs in these lines:

| Line | Sage 10.9 | Sagebrush |
|---|---|---|
| `gamma(1 + 500*I)` | `3.80605627411819e-340 + 2.42550773402737e-340*I` | NotImplementedError |
| `gamma(-200.5 + I)` | `-1.35459834055903e-377 + 2.01910502680868e-377*I` | NotImplementedError |
| `erfc(28 + I)` | `1.55341605145954e-342 + 8.75074005704071e-343*I` | NotImplementedError |
| `erf(27*I)` | `8.33752193433932e314*I` | NotImplementedError |
| `E1(800 + I)` | `2.46929822692704e-351 - 3.85628482262902e-351*I` | NotImplementedError |
| `order 0, x + y` | `x + y` | `0` |

An element of CC is a pair of doubles in Sagebrush, and MPFR numbers with a larger exponent range in Sage. These values
are past the doubles, so they are refused (they were 0, or an infinity).

`taylor(f, (x, a), (y, b), n)` is the sum of the terms of total degree at most n in x - a and y - b. For x + y at the
origin and n = 0 that is the value at the origin, 0; both terms have degree 1. Sage's own `taylor(x, x, 0, 0)` is 0,
and its `taylor(exp(x + y), (x, 0), (y, 0), 0)` is 1.
