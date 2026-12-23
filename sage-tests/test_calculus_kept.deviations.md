# test_calculus_kept: where Sagebrush differs from Sage

`test_calculus_kept.out` is Sagebrush's output. Sage 10.10 differs in these lines:

| Line | Sage 10.10 | Sagebrush |
|---|---|---|
| order 0 at `(x, 0)` of `x`, `x + 1`, `x^2 + x + 1`; at `(x, 1)` of `x` | `x`, `x + 1`, `x + 1`; `x` | `0`, `1`, `1`; `1` |
| `RealField(2)`: 0, 1, 2 to the base 7/8 | `-infinity`, `NaN`, `+infinity` | `+infinity`, `-0.00`, `-6.0` |
| `RealField(3)`: 2 to the base 7/8 | `-6.0` | `-5.0` |
| `RealField(2)`, `RealField(3)`, `RealField(4)`: 2 to the base 17/16 | `+infinity` | `12.`, `12.`, `11.` |
| `canonicalize_radical()` keeps the value at the listed points | not at every one | at every one |

**Taylor polynomials.** The Taylor polynomial of order 0 of f at a is the constant f(a). That is also what Sage's
`taylor(f, x, a, 0)` returns (the second line of the test, the same in both); with the point given as the pair `(x, a)`
Sage keeps the term of degree 1 when f(a) = 0 or f is a polynomial.

**Logarithms.** log(2)/log(7/8) = -5.19..., log(2)/log(17/16) = 11.43..., log(1)/log(7/8) = 0, and log(t)/log(7/8)
tends to +infinity as t tends to 0. The outputs are these values rounded to the field. Sage rounds the base to the
field first: 7/8 rounds to 1 with 2 bits and 17/16 with 2, 3 and 4, and the logarithm to the base 1 is a division by
0. With 3 bits its -6.0 has two roundings: -5.19... rounds to -5.0. With 53 bits both give
`+infinity` and `-0.000000000000000` for 0 and 1. A base that is itself an element of the field, `R(7/8)`, is 1 there,
and then both give Sage's answers.

**Radicals.** `canonicalize_radical` chooses a branch, so no form is right at every point. sqrt(-x/y) is written
sqrt(-x)/sqrt(y), right for positive x and y, where Sage's sqrt(x)/sqrt(-y) has the other sign; sqrt(-x^3) is I*x^(3/2),
right for x of both signs, where Sage's -sqrt(-x)*x is wrong for positive x.
