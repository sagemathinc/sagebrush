# test_nf_embeddings_order: deviations from Sage 10.10

In one cyclotomic field Sage's `<` is always `False` and `>` always `True` for different elements: with $v=\cos(\pi/4)$ and
$u=v+\frac12$ in `CyclotomicField(8)` both `v > u` and `u > v` hold, and `max([1, u])` is 1 while $u=1.207\ldots$. Two elements
of two cyclotomic fields behave like that too, and an `int` is smaller than every element. Here $p<q$ holds when $q-p$ is a positive
real number, by the field's embedding ($\zeta_n=e^{2\pi i/n}$), an order that contradicts itself nowhere.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| Part 1, `min([a, u, v]) == v` | `False` | `True`: $0.707<1.207<1.414$ |
| Part 2, the pairs whose order isn't that of their values | 1 to 17 in most lines, for the reason above, or by a `TypeError` for two fields without a common one | none: each of the 529 pairs is compared with 200-bit values, by all five operators |
| Part 3, triples of seven numbers with a wrong or refused `min`, `max` or `sorted` | 205 of 210 | 0 |
| Part 4, `max([q, RR(0.6), 1/2]) == q` for a cyclotomic `q` | `False` | `True` |
| Part 5, sorted sums $\zeta^k+\zeta^{-k}=2\cos(2\pi k/n)$, which decrease with $k$, and numbers of the size $10^{400}$ | left in the order given | sorted |
| Part 5, `2*v < q` for $q=6369051672525773/2^{52}$, the double nearest to $\sqrt2$, which is larger | `False`, and `q < 2*v` too | `True`, as for `a` |
| Part 6, two fields and a number that is not real | `z < a/2`, `i > z`, `i > v`, `-i > z^2`, though $\operatorname{Im}z>0=\operatorname{Im}(a/2)$ at equal real parts and $\operatorname{Re}i=0<\operatorname{Re}z$; no order for `z` and `e` | by real part, then by imaginary part, from both sides, as in `QQbar` |
| Part 6, `z > z^2` and `z < 1` in one field, numbers that are not real | no order: `<` is `False` both ways | by real part, then by imaginary part, as for two fields (the comment in the test speaks of an earlier version) |
| Part 6, `z < z + 1` and `z < z + v` in one field | `False` | `True`: the difference is a positive number |
