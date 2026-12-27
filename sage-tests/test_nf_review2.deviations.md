# test_nf_review2 and test_nf_towers: recorded deviations from Sage 10.10

Every line of both .out files is Sage 10.10's output, but for line 78 of test_nf_review2.out (the last section). These inputs differ:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `K.<a> = NumberField(x^2-2); L = K.extension(polygen(K)^2-3, 'e'); L(a) in K, K(L(a))` | `False`, `ValueError` | `True`, `a` |
| `(vector(ZZ, [1,2])*polygen(ZZ)*K.maximal_order()(a)).base_ring()`, with `a` in the maximal order | polynomials over the order | polynomials over `K` |
| `vector(QQ, [1,2])/polygen(QQ)*a`, also `/a`, for `a` in `K` | `TypeError` | `(a/x, 2*a/x)`, over the fractions of `K[x]` |

**Membership in the base field.** `L(a)` is the image of `a` under the inclusion of `K` in `L`, and it is the constant polynomial `a` in the generator of `L`, so it lies in `K`. Sage 10.10 itself says `L(a) == a`. It also answers `True` and `a` when the top polynomial has an irrational coefficient (`polygen(K)^2 - a`); only with rational coefficients does it say no. Sagebrush gives the same answer for every top polynomial. Two rows of test_nf_towers that showed Sage's `False` and `ValueError` were removed. The answer is pinned as a doctest of `NumberField_absolute.__call__` in lib/_sage_nf.py.

**Scaling by an order element.** The entries are equal; Sagebrush has no polynomial ring over an order, so the vector is over the ring with the fraction field as its base.

**A vector of rational functions times an element of K.** $\mathbf{Q}(x)$ lies in $K(x)$, so the product is over $K(x)$. Sage has `a/x` and `vector([a, 1])/x` there, but refuses a vector over $\mathbf{Q}(x)$ times `a`. The six rows of test_nf_review2 that showed the `TypeError` were removed.

**The order without an embedding.** Line 78 of `test_nf_review2.out` (`order`) is Sagebrush's. For the generator `r` of the maximal order
of `NumberField(x^3-2)`, Sage 10.10 prints `(False, True, False, True, False, True)`: `1 > r` and `r > 1` are both True. Sagebrush
has `(False, True, True, False, False, True)`: `r < 1`, from both sides, by the total order described in
`test_nf_edges.deviations.md`.
