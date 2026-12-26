# test_order_symbolic_grid: deviations from Sage

Six algebraic numbers beside eleven symbolic expressions, on both sides of `+ - * / ^`: the result, its `exp`, ten digits, the real and the imaginary part, with `x = 2` for the last three.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `I*pi*AA(2).sqrt()`, `exp(I*pi + AA(2).sqrt())`, `I/AA(2).sqrt()` in `SR` and the like | `TypeError` | the value | `I` and a real algebraic number both lie in `QQbar`. |
| real and imaginary part of an expression with `AA(2).sqrt()` | `1.414213562373095?`, or a `TypeError` | `sqrt(2)` where a closed form is found | The same number, as a radical. |
| `exp` of an expression with `pi` | `cosh(pi + 1) + sinh(pi + 1)` | `e^(pi + 1)` | the same value |
| `exp(I)^QQbar(I)`, `(pi^I)^QQbar(I)` | `e^(-1)`, `1/pi` | `(e^I)^I`, `(pi^I)^I` | The same value, not simplified; ten digits of it are refused. |
| `I^QQbar(1+I)` to ten digits | `5.328668963e-13 + 0.2078795764*I` | `NotImplementedError` | The real part is 0, which isn't certified. |
| `AA(2).sqrt()^e` for a symbolic exponent `e`, and `exp` of `AA(2).sqrt() + I*sqrt(2)` | the value | `TypeError` | not there yet |
| parts of powers of `I` | terms with `log(1)` | without them | `log(1)` is 0. |
| real part of `1/pi^I`, where the number is `AA(1)` | `cos(-log(pi))` | `cos(log(pi))` | the same value |
| the last of ten digits | off by one in a few rows | rounded once | |
