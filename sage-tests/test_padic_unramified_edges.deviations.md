# test_padic_unramified_edges: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. The rows below differ, so they are not in it.

`x = polygen(QQ)`, `R = Qp(5,8)['x']`, `Q = Qp(5,2)`, `K = Qq(25,5,names='t')`, `t = K.gen()`, `P = Qp(5,5)`.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `R((x-1)*(x-26)).roots(Q)` | `[(1 + O(5), 2)]` | `[(1 + O(5^2), 2)]` |
| `R((x-1)*((x-1)^2-1250)).roots(Q)` | `[(1 + O(5), 3)]` | `[(1 + O(5^2), 3)]` |
| `R((x-5)*(x-1/5)).roots(Q)` | `[(5^-1 + O(5^0), 1), (5 + O(5^2), 1)]` | `[(5^-1 + O(5), 1), (5 + O(5^3), 1)]` |
| `((x-2)*(x-1)*(x-27)^2).roots(Q)` | `[(2 + O(5^2), 1), (1 + O(5^2), 1), (2 + O(5^2), 2)]` | `[(2 + O(5^2), 3), (1 + O(5^2), 1)]` |
| `((2*x-1)*(2*x-5)*(2*x+3)^2).roots(Qp(2,3))` | `(2^-1 + O(2), 1)`, the same again, and `(2^-1 + O(2), 2)` | `[(2^-1 + O(2), 4)]` |
| the same in `Qp(2,4)` | multiplicities 1, 1, 2 | `[(2^-1 + 2 + O(2^2), 3), (2^-1 + O(2^2), 1)]` |
| `t.norm(P)`, `t.trace(P)` | `NotImplementedError` | the norm and the trace to the ground field `P` |
| `t^(4/2)` | `NotImplementedError` | `t^2` |
| `K((1,2))` | `NotImplementedError` | `K([1,2])` |

**Roots in a field of smaller precision (rows 1 to 3).** Sage rounds the coefficients to `Q` first, which loses digits that `R` knows. Sagebrush finds the disks at the precision of `R`, shortens each to the digits that `Q` keeps, and counts all the roots in the shortened disk, conjugate ones too. In row 2 the roots are 1 and 1 ± 25*sqrt(2), and all three are 1 modulo 25. Rows 1 and 2 are pinned as doctests of `Polynomial_padic.roots`. In 300 random polynomials with known integer roots, over Q_2, Q_3 and Q_5, every listed disk held exactly the listed number of roots, and the totals matched.

**Equal roots (rows 4 to 6).** Both 2 and the double root 27 are `2 + O(5^2)`. Sage merges such roots only when they are adjacent in its order, so its two entries for the same disk each give a wrong count for it. Sagebrush gives one entry. The next two rows are the same for roots of negative valuation: 1/2, 5/2 and the double root -3/2 are all `2^-1 + O(2)`. In 400 random polynomials with known rational roots, every listed disk held exactly the listed number of roots.
