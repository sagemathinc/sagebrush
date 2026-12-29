# test_nf_inexact_dev: where Sagebrush differs from Sage 10.10 on purpose

The `.out` file is Sagebrush's. `K = QuadraticField(2,'w')`, `u = K['t'].gen()`, `J = QuadraticField(-1,'j')`, `v = J['t'].gen()`, `t`, `d`, `c` are the generators of `RR['t']`, `RDF['t']`, `CDF['t']`, and `A = NumberField(x^2 - 2, 'a', embedding=CC(1.41))`.

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `w*t`, `w*d` | `1.41421356237309*t`, `1.414213562373095*t` | `1.41421356237310*t`, `1.4142135623730951*t` | the number nearest to sqrt(2), as `RR(w)` and `w*RR(1)` have it here |
| `CyclotomicField(4).gen()*t` | `(6.12323399573677e-17 + I)*t` | `I*t` | the real part is 0 |
| `u // t`, `(w*u^2 + 1) // (2*t^2 + t + 1)` | `1/2*w*t`, a polynomial of degree 2 over `K` | `1.00000000000000`, `0.707106781186548` over `RR` | the quotient: what is left has a smaller degree than the divisor. By a number, `u // RR(1.5)` is exact, `2/3*t` over `K`, in both |
| `c // u` | `TypeError` | `1.0` | the quotient, as `u // c` |
| `(0*u) // RR(0)` | `0` | `ZeroDivisionError` | as `u // RR(0)` |
| `d/K(0)`, `c/K(0)` | `+infinity*t + NaN`, `0` | `ZeroDivisionError` | an exact zero, as Sage has it for `d/J(0)` |
| `c/J(10^-330)` | `0` | `(+infinity + NaN*I)*t` | 0 is wrong; Sage has the infinity for `d/J(10^-330)` |
| `divmod(RR(2), u)` | `(2.00000000000000/t, 0.000000000000000)` | `(0, 2.00000000000000)` | `(RR(2)//u, RR(2) % u)`, which is Sage's too: as `divmod(RR(2), t)` (test_rpoly_rounding) |
| `divmod(CDF(2), u)` | `TypeError` | `(0, 2.0)` | the same |
| `float(1.5) % u`, `float(1.5) // u`, `complex(1, 2) % u` | `AttributeError` | `1.5`, `0`, `1.0 + 2.0*I` | the number in `RDF` or `CDF` |
| `v/t`, `t/v` | `TypeError` | the fraction over `CC` | Sage has it for a real field, `u/t` |

Refused in words, where Sage has a number:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `p*RR(2)`, `p/RR(2)` for `p` over `A` or `CyclotomicField(1)`: a real field that is embedded in the complex numbers. Both refuse `+`, `-`, `%` and the product with a polynomial over `RR`, and have `p*CC(2)` | a polynomial over `RR` | `TypeError` |
