# test_nf_review2 and test_nf_towers: recorded deviations from Sage 10.10

Every line of both .out files is Sage 10.10's output. These inputs differ:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `K.<a> = NumberField(x^2-2); L = K.extension(polygen(K)^2-3, 'e'); L(a) in K, K(L(a))` | `False`, `ValueError` | `True`, `a` |
| `(vector(ZZ, [1,2])*polygen(ZZ)*K.maximal_order()(a)).base_ring()`, with `a` in the maximal order | polynomials over the order | polynomials over `K` |

**Membership in the base field.** `L(a)` is the image of `a` under the inclusion of `K` in `L`, and it is the constant polynomial `a` in the generator of `L`, so it lies in `K`. Sage 10.10 itself says `L(a) == a`. It also answers `True` and `a` when the top polynomial has an irrational coefficient (`polygen(K)^2 - a`); only with rational coefficients does it say no. Sagebrush gives the same answer for every top polynomial. Two rows of test_nf_towers that showed Sage's `False` and `ValueError` were removed. The answer is pinned as a doctest of `NumberField_absolute.__call__` in lib/_sage_nf.py.

**Scaling by an order element.** The entries are equal; Sagebrush has no polynomial ring over an order, so the vector is over the ring with the fraction field as its base.
