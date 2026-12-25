# test_nf_order_abs: deviations from Sage

The rows in test_nf_order_abs.out are Sage's. These are not in that file, because Sage 10.10 has no fixed answer for them.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `w.abs()`, for `w = O(1-r)` in the maximal order of `QuadraticField(2, 'r')` | `r - 1` in some sessions, `0.414213562373095` in others | `r - 1` | See below. |
| `abs(v)` and `v.abs()`, for `v = O(c)` in the maximal order of `NumberField(x^3-3, 'c', embedding=1.44)` | `c` in some sessions, `1.44224957030741` in others | `c` | See below. |

Without a precision or an index, Sage's `NumberFieldElement.abs` reads `_embedded_real` from the element's parent, cast to a number field without a check. The parent of an order's element is an order, which has no such field, so what is read is unrelated memory. Sage's documentation gives an exact absolute value when the embedding is real, and Sagebrush always does. Both answers are pinned by the doctest of `ElementMethods.abs` in lib/_sage_nf_more.py.

The same read decides the answer for an order of a field without a real embedding, so none of those rows are in the file either. Sagebrush then gives the value at the specified or the first embedding, as Sage documents: `2.41421356237309` for `O(1-a)` in `NumberField(x^2-2, 'a')`.
