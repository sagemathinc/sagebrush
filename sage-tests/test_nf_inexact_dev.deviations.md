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
| `(a*u)(T)`, `T(a*u)`, `(a*u)(t) + t`, `(a*u)(RR(1))`, `t(a)`, and at a fraction, a matrix or a polynomial in two variables, and `matrix(K, [[a]])*vector(RR, [1])`, for `a = (w - 1)^50` and `T` of `RealField(40, rnd='RNDD')['t']` | `-8.3886080000e6*t` over `T`'s field, else 0 | `7.26466735693482e-20` times the point | `a` is 7.26e-20; one rule for `a*T`, values and substitution |
| `t((w - 1)^40)`, `t(w)`, `c(w)` | `0.125000000000000`, `1.41421356237309`, `1.414213562373095` | `4.88621515626563e-16`, `1.41421356237310`, `1.4142135623730951` | the nearest number, as in `w*t` |
| `(u^2 - 2)(RR(2).sqrt())`, `(10^20*y^2 - 10^20*y + 1)(RealField(40, rnd='RNDU')(1))` for `y` over `Q(2^(1/3))` | `4.44089209850063e-16`, `1.3421772900e8` | `2.73432346306477e-16`, `1.0000000000` | a value at a number is exact and rounded once; 288 random values are the nearest numbers |
| `(g*s + q)(CC(0, 1))` for the complex `g = 2^(1/3)` and a rational `q` that is its imaginary part to 100 bits | `-2.22044604925031e-16 - 0.629960524947436*I` | `-2.71510297717741e-31 - 0.629960524947437*I` | the same |
| `(y^3)(CDF(1e200, 1e200))` | `NaN + NaN*I` | `-infinity + +infinity*I` | the same |
| `divmod(w, t)`, `w.quo_rem(t)`, `divmod(w, t^2)` | `(1, 0)`, `(1, 0)`, `(1/2*w, 0)` | `(0, 1.41421356237310)` | `(w // t, w % t)`, which is Sage's too: it takes `t` for the field's generator in `divmod`, in any variable |
| `RR(2).quo_rem(u)`, `RR(2).quo_rem(t)` | `(2.00000000000000/t, 0.000000000000000)` | `(0, 2.00000000000000)` | as `divmod(RR(2), t)` |
| `RDF(2).quo_rem(u)`, `CC(2).quo_rem(u)`, `CDF(2).quo_rem(u)` | `TypeError` | `(0, 2.0)` | the same |
| `divmod(RR(2), w)` | `(1.41421356237310, 0.000000000000000)` | `(1.41421356237309, 0.000000000000000)` | the quotient is `RR(2)/w` |

Refused in words, where Sage has a number:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `s(1/t)` for the generator `s` over `A`. Both refuse `s(t)`, and `s` at a matrix or a polynomial in two variables over `RR` | `1.00000000000000/t` | `TypeError` |
| `u // s` for `s` of `RR['s']`, another variable | `1/2*w*t` | `TypeError` |
| `divmod(n, t)`, `divmod(a, t)` for a field without an embedding and for `A` | `(1, 0)` | `TypeError`, as `n // t` and `a // t` in both |
| `p*RR(2)`, `p/RR(2)` for `p` over `A` or `CyclotomicField(1)`: a real field that is embedded in the complex numbers. Both refuse `+`, `-`, `%` and the product with a polynomial over `RR`, and have `p*CC(2)` | a polynomial over `RR` | `TypeError` |

Refused in both, with another error: `float(1.5) % v` and `float(1.5) // v` over a field without an embedding are an `AttributeError` in Sage and a `TypeError` here.

Not changed here: a fraction, a matrix or a polynomial in two variables over `A` and one over `RR` are added and multiplied over `CC` (`s + 1/t`, `matrix(A, [[1]])*matrix(RR, [[2]])`), where Sage has a `TypeError`.

For `E = NumberField(x^2 - 2, 'e', embedding=QQbar(2).sqrt())` and `p = E.gen()*E['t'].gen() + 1`, Sage 10.9 prints
`2.82842712474618` for the leading coefficient of `p*RR(2)` and `RR(2)*p`, `0.707106781186545` for `p/RR(2)`
and `2.82842712474619` for `p*RDF(2)`. Sagebrush rounds the root to the nearest number in the scalar's field,
as for `w*t` above. The coefficients print as `2.82842712474619`, `0.707106781186548` and `2.8284271247461903`.
