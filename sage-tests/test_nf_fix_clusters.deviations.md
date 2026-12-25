# test_nf_fix_clusters: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. The rows below differ, so the test leaves them out.

For $p$ = 2, 3, 5, 7 and $r = p^v$ with $v$ = -2, -1, take the exact polynomial $(x - r)(x - r - r p^3)$ and its roots in `Qp(p,4)`.

| Input, for $p = 2$ | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `((x-1/4)*(x-9/4)).roots(Qp(2,4))` | `[(2^-2 + O(2^0), 1), (2^-2 + O(2^0), 1)]` | `[(2^-2 + O(2^0), 2)]` |
| `((x-1/2)*(x-9/2)).roots(Qp(2,4))` | `[(2^-1 + O(2^2), 1), (2^-1 + O(2^2), 1)]` | `[(2^-1 + O(2^2), 2)]` |

The rows for $p$ = 3, 5, 7 are alike. The two roots differ by $r p^3$, of valuation $v + 3 \ge 2v + 4$, the precision of the listed root. So both lie in the same disk, and each of Sage's entries gives a wrong count for it. Sagebrush gives one entry with the number of roots in the disk.
