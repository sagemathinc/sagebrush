# test_nf_tower_membership: deviations from Sage

With `A` = Q(r), `T` = A(t) and `V` = T(g):

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `T(r) in A`, `V(r) in A`, `V(t) in T` and the like | `False` or `NotImplementedError` | `True` when every upper coordinate is constant | The powers of the upper root are independent, so the preimage is unique. |
| `A(T(r))` | `ValueError` | `r` | the same |
| `V(t) in A`, `V(t - r) in A` and the like | `NotImplementedError` | `False` | A coordinate isn't constant. |
| `A(V(t))` | `NotImplementedError` | `ValueError` | the same |
