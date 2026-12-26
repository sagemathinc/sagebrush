# Multivariate polynomials: deviations from Sage 10.10

Every line of `test_mpoly_wrong_b.out` is Sage 10.10's output. The differences
below are pinned in `test/sage-mpoly-wrong-deviations.test.ts`. The rings:
`R.<x,y> = QQ[]`, `S.<s,t> = ZZ[]`, `U.<u,v> = GF(7)[]`, `P.<p,q> = RR[]`,
`W.<k,l>` over `GF(9, "c")` and `M.<m,n>` over `QuadraticField(2, "d")`.

| Input | Sage 10.10 | Sagebrush | Reason |
| --- | --- | --- | --- |
| `(c + 1)*k < c*k, c*k < (c + 1)*k` | `(True, True)` | `(False, True)` | 1 |
| `(d + 1)*m < d*m, d*m < (d + 1)*m` | `(True, True)` | `(False, True)` | 1 |
| `(9*p^2).nth_root(2)` | `ValueError` | `3.00000000000000*p` | 2 |
| `(3*p^3).nth_root(3)` | `ValueError` | `1.44224957030741*p` | 2 |
| `(3*p^6).nth_root(6)` | `1.20093695517600*p` | `ValueError` | 2 |
| `(2.25*p^2).nth_root(2)` | `ValueError` | `1.50000000000000*p` | 2 |
| `((p + q)^2).nth_root(2)` | `TypeError` | `p + q` | 3 |
| `((p + 0.1)^3).nth_root(3)` | `ValueError` | `p + 0.100000000000000` | 2 |
| `((5*p + q + 1)^2).nth_root(2) - (5*p + q + 1)` | `ValueError` | `0` | 2 |
| `(4*u^2*v^2)^(1/2)` | `ValueError` | `2*u*v` | 3 |
| `(u^7 + v^7).nth_root(7)` | `AttributeError` | `u + v` | 3 |
| `(1e300*p^2 + 1).factor().value() == 1e300*p^2 + 1` | `False` | `True` | 4 |
| `(p^2 + 1e-300).factor()` | `p^2` | `p^2 + 1.00000000000000e-300` | 4 |
| `p//P(0)` | `0` | `ZeroDivisionError` | 5 |
| `0.5/R(0)` | `+infinity` | `ZeroDivisionError` | 5 |
| `RDF(2)//(s + 1)` | `TypeError` | `0` | 6 |
| `((m - n)*(n - 2)).gcd((m - n)*(m + n^2))` | `-m + n` | `m - n` | 7 |

1. Two different coefficients whose leading coordinates agree compare as less
   than each other both ways in Sage, so `sorted` depends on the order of its
   input. Sagebrush compares all coordinates, a total order.
2. Over an inexact field Sagebrush gives a root `r` only when `r^n == f`. In a
   sweep of 540 monomials over RR, RDF, RealField(100), CC and CDF, Sage refuses
   93 whose root passes that test in Sage itself (`(3*p)^2 == 9*p^2` is True),
   and returns 7 roots that fail it.
3. These are powers: `(p + q)^2`, `(2*u*v)^2 = 4*u^2*v^2`, and
   `(u + v)^7 = u^7 + v^7` in characteristic 7.
4. Sage's factorization loses the constant term, and its product is another
   polynomial.
5. A division by the zero polynomial has no result.
6. The quotient of a constant by a polynomial of positive degree, 0 as for
   `RDF(2)//s` in both.
7. Both are greatest common divisors; they differ by the unit -1. Sagebrush's sign
   agreed with Sage's for 718 of 720 random pairs.
