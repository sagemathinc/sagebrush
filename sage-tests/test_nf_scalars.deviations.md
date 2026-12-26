# test_nf_scalars: deviations from Sage 10.10

Line 33 of `test_nf_scalars.out` is Sagebrush's; every other line is Sage 10.10's. It compares 3 and 3/2 with
`q = r + 2` in the maximal order of `NumberField(x^3 - 2, 'r')`, a field without an embedding.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `3 < q, 3 > q, 3 <= q, 3 >= q` | `False True False True` | `False True False True` |
| `q < 3, q > 3` | `False True` | `True False` |
| `3/2 < q, 3/2 > q` | `False True` | `False True` |

In Sage each of the two is greater than the other. The rule for a field of degree above 2 without an embedding: its elements are ordered by their images under the first
embedding into the complex numbers, by real part and then by imaginary part (`test_nf_edges.deviations.md`).
Here `q` has the real part $2-0.63=1.37$, below 3/2 and 3.
