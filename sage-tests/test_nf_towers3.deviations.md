# test_nf_towers3: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `N(b) in M`, for `b` in `L` below `M` below `N` | `False` | `True` | The number lies in `M`: `M(N(b))` is `b`. |
