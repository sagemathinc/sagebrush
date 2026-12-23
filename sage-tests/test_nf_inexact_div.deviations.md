# test_nf_inexact_div: recorded deviations from Sage 10.10

Every line of the `.out` file is Sage 10.10's output. The rows below differ, so they are not in it.

`K = QuadraticField(2,'w')`, `u = K['t'].gen()`, `J = QuadraticField(-1,'j')`, `t = RR['t'].gen()`, `d = RDF['t'].gen()`, `A = NumberField(x^2-2,'a',embedding=CC(1.41))`.

## Different values, on purpose

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `u // t`, `u // (2*t^2+t+1)`, a polynomial over the number field by one over an inexact field | `1/2*w*t`, `(-1/23*w + 5/23)*t` over `K` | `1.00000000000000`, `0` over `RR` | the quotient: `u - (u//t)*t` has to have degree 0. By a number, `u // RR(1.5)` is exact, `2/3*t` over `K`, in both |
| `d/K(0)`, `d` over a maximal order's 0 | `+infinity*t + NaN` | `ZeroDivisionError` | an exact zero, as Sage has it for `d/J(0)` |
| `CDF['t'].gen()/K(0)` | `0` | `ZeroDivisionError` | 0 is wrong |
| `K['t'](0) // RR(0)` | `0` | `ZeroDivisionError` | as `u // RR(0)` |
| `A.gen()*t`, `A['t'].gen()(RR(2))` | `TypeError` | `1.41421356237310*t`, `2.00000000000000` over `CC` | the embedding is given in `CC`, so that is where the two meet, as they do in Sage for `CC['t'].gen()`. `A['t'](2) == RR['t'](2)` is `True` for the same reason (`False` in Sage) |
| `CyclotomicField(1).gen()*t`, `CyclotomicField(2).gen()*t` | `TypeError` | `t`, `-t` | the field is the rational numbers |
| `RDF['t'].gen() // u`, `CC['t'].gen() // u`, `CDF['t'].gen() // t` | `TypeError` | the quotient | |
| `float(1.5) % u`, `float(1.5) // u` | `AttributeError` | `1.5`, `0` over `RDF` | |

## Not there yet

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `RDF(1.5)/u`, `u/CC['t'].gen()`: fractions over `RDF`, `CDF`, `CC` | an element of the fraction field | `NotImplementedError` |
| `t*J(10^325)` | `1.00000000000000e325*t` | `OverflowError`: numbers of `CC` past the doubles are not there |
| `K(2) < t`, `u < t` | an order by coefficients | `TypeError` |
| `divmod(RDF(2), P(3))`, `P` a polynomial ring beside `RR[t]` and the divisor a constant | `(0.666666666666667, 0)`, the zero a Python `int` | the same numbers, both in the polynomial ring |
| `divmod(w, RR['t'].gen())`, `w` in a number field | `(1, 0)`, whose product with `t` is not `w` | `TypeError` |
| `divmod(RR(2), u)` where the quotient lies in the fraction field of `CC[t]`, `CDF[t]` or `RDF[t]` | `(2.00000000000000/t, 0.000000000000000)` | `NotImplementedError` |
