# Correctly rounded values of elements of embedded number fields

Sage 10.10 finds the value of an element of `QuadraticField(5)` or `CyclotomicField(5)` in `RealField(p)` or
`ComplexField(p)` from a rounded value of the generator, so its last digits can be wrong, and a real element of a
cyclotomic field gets a small imaginary part. Sagebrush rounds the exact value once, each part to the nearest number
of p bits.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `RealField(100)(a/3 - 1) + RealField(100)(1/4)` | -0.0046440075000701011969421104236 | -0.0046440075000701011969421104228 |
| `ComplexField(100)(1 - 2*z).real()` | 0.38196601125010515179541316564 | 0.38196601125010515179541316563 |
| `RR(z + 1/z)` | TypeError | 0.618033988749895 |
| `CC(z + 1/z)` | 0.618033988749895 - 1.66533453693773e-16*I | 0.618033988749895 |
| `CC(CyclotomicField(4).gen())` | 6.12323399573677e-17 + 1.00000000000000*I | 1.00000000000000*I |

Proof: the test compares each value with the exact algebraic number and checks that it is within half a unit in the last
place, for 39 elements of each field at 20, 53, 100 and 200 bits. $1 - 2\cos(2\pi/5) = 0.38196601125010515179541316563436\ldots$
and $\zeta_5 + \zeta_5^{-1} = (\sqrt5 - 1)/2$ is real.
