# test_nf_tower_mixed: deviations from Sage

The rows in test_nf_tower_mixed.out are Sage's. These are answered differently on purpose. The file holds our answers for the rows of the second line, and none for the first.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `L(a) in K`, for `L` an extension of an absolute field `K` with generator `a` | `False` | `True` | `K(L(a))` is `a` and `L(a) == a`, in Sage too. Pinned by the doctest of `NumberField_absolute.__call__` in lib/_sage_nf.py. |
| `L(bb) in B`, `L(cc) in C`, `S(q) in Q`, `S(k) in K`, `R(q) in Q`, `S(r) in R`, ...: an element of a lower field, written in an upper one | `False` | `True` | The number lies in the lower field and converts to it: `B(L(bb))` is `bb`. |
| `M(a) in K`, for `M` an extension of `L` | `NotImplementedError` | `False` | The fixture prints `False` where Sage raises this error. Only a rational element held two or more levels up is in a lower field. |
