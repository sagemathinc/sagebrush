# test_nf_embeddings_more: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| Part 2, `embedding=10^30` for a polynomial with the roots $31\cdot10^{25} \pm \sqrt3$ | the smaller root | the larger one, which is nearer |
| Part 6, a real field's element of degree 3 beside `pi` and `sqrt(2)`: `d < sqrt(2)`, `pi > d` for `d` = 0.347... | `False` | `True` |
| Part 8, one number in fields that differ: `i` and `z8^2`, $\sqrt2$ in `QuadraticField(2)` and in `CyclotomicField(8)`, `z8` and `z24^3` | equal, with different hashes (7 of the 11 pairs) | equal, with one hash |
| Parts 4 and 7, the last digit: `M/1.5`, `M*CC(0, 1)`, `(z^50 + 1/3).n(60)`, ... | off in the last digit or two | the nearest number for each entry's value, then the operation in the field |
| Parts 1 and 5, an element that is not in the field or not real | `ValueError` | `TypeError` |

`QQbar.zeta(101)` and the comparison with `CyclotomicField(1009)` did not finish in 100 seconds in Sage; their lines follow from the
mathematics: $\zeta^{101} = 1$, $\zeta^{50} = \zeta^{-51}$, and $\sqrt{1009}$ is a Gauss sum in $\mathbb{Q}(\zeta_{1009})$ as $1009 \equiv 1 \pmod 4$.
