# Polynomials in one variable: deviations from Sage 10.10

Every line of `test_poly_parts_parents.out` is Sage 10.10's output. The
differences below are pinned in `test/sage-deviations.test.ts`. The rings:
`R.<x> = QQ[]`, `Z.<z> = ZZ[]`, `A.<u> = AA[]`; `pfd` is
`partial_fraction_decomposition()`.

| Input | Sage 10.10 | Sagebrush | Reason |
| --- | --- | --- | --- |
| `(z^3/((z - 1)*(2*z - 3)^2)).pfd()[0]` | `1` | `0` | 1 |
| `(z^4/((z - 1)*(2*z - 3)^2)).pfd()[0]` | `z + 3` | `0` | 1 |
| `R(2).content()` | `AttributeError` | `1` | 2 |
| `inverse_mod(u, 3)`, `power_mod(u, -1, 3)` | `NotImplementedError` | `0` | 3 |
| `(x - 2).resultant(AA['x'](0))` | `ValueError` | `0` | 4 |
| `inverse_mod(x, [1, 0, 1])` | `0` | `TypeError` | 5 |

1. The fractions are the same in both, and only with Sagebrush's polynomial
   part do they add up to the input. In 983 random fractions over ZZ, Sage's
   answer had another sum for 25, each with a denominator divisible by the
   square of a factor whose leading coefficient is not 1 or -1.
2. The content over a field is a unit; the method is not in Sage.
3. The integer 3 is the constant polynomial 3, modulo which everything is 0;
   Sage gives 0 for `inverse_mod(u, A(3))`.
4. The resultant with 0 is 0, as Sage has it for `RR['x'](0)`.
5. The list isn't an element of the ring, and `x` has the inverse `-x` modulo
   `x^2 + 1`. A list of one polynomial is that polynomial in both.
