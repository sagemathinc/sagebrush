# test_padic_roots: recorded deviations from Sage 10.10

Every line of test_padic_roots.out is Sage 10.10's output for this exact file. Rows that this file had before were removed from it because Sagebrush's root lists for them differ from Sage 10.10's: either Sage's answer is wrong or omits a root, or Sagebrush's is more precise. Each is listed below. `R.roots()` over Qp is described in test_padic_clusters.deviations.md, which states what a listed root means, why the answers are right, and how they were checked.

An independent check found these failures of Sage's answers on polynomials within the precision; Sagebrush's answers passed it. The check counts the roots in each listed disk by Newton polygon and finds the roots in Qp(p, 40) of the converted rational polynomial, the lifted polynomial, and 20 random polynomials within the precision. Rows 1 and 5 are pinned as doctests of `Polynomial_padic.roots` in lib/_sage_padic_ext.py. An exact root that Sage omits, as in the last row, is pinned in `exact_padic_roots`.

`x = polygen(QQ)` throughout.

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `Qp(2,5)['x'](x^2-17).roots()` | `[(1 + 2^3 + 2^4 + O(2^5), 1), (1 + 2 + 2^2 + O(2^5), 1)]` | `[(1 + 2^3 + O(2^4), 1), (1 + 2 + 2^2 + O(2^4), 1)]` | Sage's answer is wrong. g = x^2 + 15 is within the precision (-15 = -17 + 2^5). Its roots satisfy (r' - r)(r' + r) = -2^5 with v(r' + r) = 1, so they differ from those of x^2 - 17 at 2^4. |
| `Qp(2,5)['x'](2*x^2-x-1).roots()` | `[(2^-1 + 1 + 2 + 2^2 + O(2^3), 1), (1 + O(2^5), 1)]` | `[(2^-1 + 1 + 2 + 2^2 + 2^3 + O(2^4), 1), (1 + O(2^5), 1)]` | Sagebrush is more precise. For the root -1/2, min_i(N_i + i v(r)) = min(5, 5 - 1, 6 - 2) = 4 and v(f'(-1/2)) = v(-3) = 0. |
| `Qp(5,5)['x'](x^3+5*x+25).roots()` | `[(4*5 + 2*5^3 + 5^4 + O(5^5), 1)]` | `[(4*5 + 2*5^3 + 5^4 + 2*5^5 + O(5^6), 1)]` | Sagebrush is more precise: min(7, 6 + 1, 5 + 3) - v(3r^2 + 5) = 7 - 1 = 6. |
| `Qp(5,5)['x'](x^2-25).roots()` | `[(4*5 + 4*5^2 + 4*5^3 + 4*5^4 + O(5^5), 1), (5 + O(5^5), 1)]` | `[(4*5 + 4*5^2 + 4*5^3 + 4*5^4 + 4*5^5 + O(5^6), 1), (5 + O(5^6), 1)]` | Sagebrush is more precise: min(7, 5 + 2) - v(2r) = 7 - 1 = 6. |
| `Qp(3,5)['x'](x*(x-1)^2).roots()` | `[(0, 1), (1 + O(3^3), 2)]` | `[(0, 1), (1 + O(3^2), 2)]` | Sage's answer is wrong. g = x((x-1)^2 + 3^5) is within the precision, and its roots near 1 have v(x-1) = 5/2 < 3. |
| `Qp(3,5)['x']((x-1)^2).roots()` | `[(1 + O(3^3), 2)]` | `[(1 + O(3^2), 2)]` | Sage's answer is wrong, as above, with g = (x-1)^2 + 3^5. |
| `Qp(2,7,print_mode='terse')['x'](2*x^3-41*x^2-89*x+88).roots()` | `[(7/2 + O(2^5), 1), (57 + O(2^7), 1), (88 + O(2^7), 1)]` | `[(7/2 + O(2^6), 1), (57 + O(2^7), 1), (472 + O(2^10), 1)]` | Sagebrush is more precise. 472 = 88 + 3*2^7, and 88 has valuation 3, so its relative precision 7 reaches 2^10. |
| `Qp(5,7,print_mode='terse')['x'](5*x^5-30*x^4-36*x^3+38*x^2-49*x+80).roots()` | `[(6595 + O(5^7), 1)]` | `[(84720 + O(5^8), 1)]` | Sagebrush is more precise (84720 = 6595 + 5^7). |
| `(9*x^2+17*x-2).roots(Qp(3,2))` | `[(1 + 2*3 + O(3^2), 1)]` | `[(3^-2 + O(3^0), 1), (1 + 2*3 + O(3^2), 1)]` | Sage omits a root. The polynomial is exact with roots 1/9 and -2 (discriminant 19^2). Sage's precision for a root of valuation -2 at cap 2 keeps no digit, and it drops the root. Sagebrush keeps it to K's relative precision. |

The rows of `g.factor()` for the two polynomials in the loop `for p, n, f in ...` (2x^3 - 41x^2 - 89x + 88 and 5x^5 - ...) were removed with their roots. Their factorizations are unchanged and the same as Sage's.
