# Polynomials in one variable: deviations from Sage 10.10

Every line of `test_poly_parts_parents.out` is Sage 10.10's output. The
differences below are pinned in `test/sage-deviations.test.ts`. The rings:
`R.<x> = QQ[]`, `Z.<z> = ZZ[]`, `A.<u> = AA[]`; `pfd` is
`partial_fraction_decomposition()`.

| Input | Sage 10.10 | Sagebrush | Reason |
| --- | --- | --- | --- |
| `(z^3/((z - 1)*(2*z - 3)^2)).pfd()[0]` | `1` | `0` | 1 |
| `(z^4/((z - 1)*(2*z - 3)^2)).pfd()[0]` | `z + 3` | `0` | 1 |
| `u//QQbar['u'].gen()` | `TypeError` | `1` | 2 |
| `R(2).content()` | `AttributeError` | `1` | 3 |

1. The fractions are the same in both, and only with Sagebrush's polynomial
   part do they add up to the input. In 983 random fractions over ZZ, Sage's
   answer had another sum for 25, each with a denominator divisible by the
   square of a factor whose leading coefficient is not 1 or -1.
2. The two polynomials meet over QQbar, as they do for `+`, `*` and `%`.
3. The content over a field is a unit; the method is not in Sage.
