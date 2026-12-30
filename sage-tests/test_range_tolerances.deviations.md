# test_range_tolerances: the ends of vector ranges

| Row | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `GF(2)^2` | `[(0, 0)]` | `[(0, 0), (1, 0)]` |
| `GF(3)^2` | `[(0, 0), (1, 0)]` | `[(0, 0), (1, 0), (2, 0)]` |
| `GF(5)^2` | `[(0, 0), (1, 0), (2, 0), (3, 0)]` | `[(0, 0), (1, 0), (2, 0), (3, 0), (4, 0)]` |

`[a..b]` contains its end when a step reaches it, as
Sage's own answers for `GF(5)` and for vectors over `QQ` do. See [the list of deviations](../design/sage-deviations.md), "Ranges".
