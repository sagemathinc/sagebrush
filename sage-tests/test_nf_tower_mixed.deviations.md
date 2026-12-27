# test_nf_tower_mixed: deviations from Sage

The rows in test_nf_tower_mixed.out are Sage's. These are answered differently on purpose, and are not in that file.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `L(a) in K`, for `L` an extension of an absolute field `K` with generator `a` | `False` | `True` | `K(L(a))` is `a` and `L(a) == a`, in Sage too. Pinned by the doctest of `NumberField_absolute.__call__` in lib/_sage_nf.py. |
| `M(a) in K`, for `M` an extension of `L` | `NotImplementedError` | `False` | The fixture prints `False` where Sage raises this error. Only a rational element held two or more levels up is in a lower field. |
