# test_inexact_poly_operands_dev: recorded deviations from Sage 10.10
The reasons are in `design/sage-deviations.md`, "gcd and resultant over inexact fields".
- `1`, `2`: `f = x^2 - 4` over AA and `p = x^2 - 5*x + 6` have the common root 2. Sage finds it for `gcd(p, f)` and not for `gcd(f, p)`, whose `lcm` and `inverse_mod` are then wrong. Here the same, exact answer in both orders; there is no inverse.
- `3`: Sage ignores the modulus of a negative power, and a modulus that is 0. Here the power of the inverse modulo the polynomial, or an error.
- `4`: a quotient by a polynomial over QQbar is a `TypeError` in Sage over RR, and `lcm(True, p)` too. They are answered here.
- `5`: `//` by a polynomial over AA is a `TypeError` in Sage over RDF, CC and CDF, and by `AA(0)` it gives 0, infinities or NaN. Here the quotient, and a `ZeroDivisionError`.
