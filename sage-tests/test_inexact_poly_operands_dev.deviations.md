# test_inexact_poly_operands_dev: recorded deviations from Sage 10.10
The reasons are in `design/sage-deviations.md`, "gcd and resultant over inexact fields".
- `1`, `2`: `f = x^2 - 4` over AA and `p = x^2 - 5*x + 6` have the common root 2. Sage finds it for `gcd(p, f)` and not for `gcd(f, p)`, whose `lcm` and `inverse_mod` are then wrong. Here the same, exact answer in both orders; there is no inverse.
- `3`: Sage ignores the modulus of a negative power, and a modulus that is 0. Here the power of the inverse modulo the polynomial, or an error.
- `4`: a quotient by a polynomial over QQbar is a `TypeError` in Sage over RR, and `lcm(True, p)` too. They are answered here.
- `5`: `//` by a polynomial over AA is a `TypeError` in Sage over RDF, CC and CDF, and by `AA(0)` it gives 0, infinities or NaN. Here the quotient, and a `ZeroDivisionError`.
- `6`: for the root `-I` of `m = x + I` the inverse of `x + 3` is `0.3 + 0.1*I`. Sage gives `0.1*x + 0.3`, which is `0.3 - 0.1*I` there, and as quotient of `x^3` by `m` the number `-1`. Here the right answers.
- `7`: Sage rounds the generator of `CyclotomicField(4)` to `6.12e-17 + I`. Here it is `I`.
- `8`: `0` has no inverse: `ZeroDivisionError`, not `+infinity`. The inverses of `x + 1` modulo `x + 3` and of the constant 3, both over AA, and of `AA(1)` are errors in Sage. They are answered here.
- `9`: Sage leaves a part of about `2e-16` for the pole that cancels, and from `(g*x^4 + g)/(3*g)` a large wrong polynomial. Here the common factor is taken out exactly.
