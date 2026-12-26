# test_nf_order_ranges: deviations from Sage 10.10

Every line of `test_nf_order_ranges.out` is Sage 10.10's but those that compare over three fields: the comparisons of polynomials, `sorted`, `max` and `min` over `NumberField(x^3 - 2)`, `NumberField(x^4 + 1)` and
`CyclotomicField(5)` (lines 2 to 17, 23 to 38 and 149 to 164).

The rule for a field of degree above 2 without an embedding: its elements are ordered by their images under the first
embedding into the complex numbers, by real part and then by imaginary part (`test_nf_edges.deviations.md`).
In a cyclotomic field the embedding is $\zeta_n=e^{2\pi i/n}$, and the order is by real part and then by imaginary part too.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `c*t < t`, `t < c*t` and the other pairs whose leading coefficients are `c` and a number | both False, and `>` True both ways | one True, the other False |
| `sorted([c*t, t, c, t^2, -c*t])` | depends on the order given | the order of the coefficients' values |
| `max(c*t, t)`, `max(t, c*t)` | `t`, `c*t`: the first one given | the same polynomial both times |

The ranges themselves (`srange`, `[a..b]`) are unchanged: they count by `(stop - start)/step`, as in Sage.
