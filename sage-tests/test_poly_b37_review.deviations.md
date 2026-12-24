# test_poly_b37_review: deviations from Sage 10.10

The rows after `-- deviations` are Sagebrush's; every row before is Sage's own output.

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `(3*x^2+x+1).discriminant()` over Z/6 | `5` | `1` | The discriminant of degree n is an integer polynomial in the coefficients, so it commutes with reduction mod 6: b^2 - 4ac = 1 - 12 = -11 = 1. Sage uses f' at its true degree (0, not 1), which changes the sign and the power of the leading coefficient. |
| `(2*x^6+1).discriminant()` over Z/6 | `ValueError` (Sylvester matrix of a zero polynomial) | `0` | The same rule: the discriminant of 2x^6 + 1 over ZZ is -6^6 * 2^5, which is 0 mod 6. |
| `(x^2+1).pseudo_quo_rem(x+a)`, x over ZZ or QQ, a = sqrt(2) | `TypeError` | `(x - a, 3)` | Both operands coerce into QQ(a)[x], where (x - a)(x + a) + 3 = x^2 + 1. |
| `(x^2+1).pseudo_quo_rem(1/2)` | `AttributeError` | `(1/4*x^2 + 1/4, 0)` | d^e f with d = 1/2, e = 3 is 1/8 f = 1/4 f * 1/2. |
| `(x^2+1).pseudo_quo_rem(QQ(2))` | remainder 0 in ZZ[x] | remainder 0 in QQ[x] | Quotient and remainder lie in one ring. |
| `f.truncate(2^63)`, `f.truncate(-2^63-1)`, `f.shift(-10^12)` over finite rings, `f.shift(-2^64)` over number fields | `OverflowError` (a C integer) | `f`, `0`, `0`, `0` | The mathematical answers. `shift(n)` for a large positive n is refused by the memory guard. |
| `(x^3).truncate(-1)` over a number field | a zero of degree 2 that is not equal to 0 | `0` | Sage does not normalize the coefficient list it cuts. |
| `R(0).roots(GF(5), multiplicities=False)` | `ZeroDivisionError` without a message | `ArithmeticError: factorization of 0 is not defined` | Sage's own error for the same call with multiplicities. |
| `(t^2+t).valuation(infinity)` over Qp | `SignError` (0 times infinity, for the absent constant term) | `+Infinity` | The least of i * infinity over the terms present, all with i > 0. |
