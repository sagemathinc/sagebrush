# test_range_tolerances: a number before the end that Sage loses, and ends of vector ranges

| Row | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `0, 5, 3` (over `ZZ['a,b']`) | `[0]` | `[0, 3]` |
| `GF(2)^2` | `[(0, 0)]` | `[(0, 0), (1, 0)]` |
| `GF(3)^2` | `[(0, 0), (1, 0)]` | `[(0, 0), (1, 0), (2, 0)]` |
| `GF(5)^2` | `[(0, 0), (1, 0), (2, 0), (3, 0)]` | `[(0, 0), (1, 0), (2, 0), (3, 0), (4, 0)]` |

3 lies before 5 whatever the ring; over `ZZ` and `QQ['a,b']` Sage has it too. `[a..b]` contains its end when a step reaches it, as
Sage's own answers for `GF(5)` and for vectors over `QQ` do. See [the list of deviations](../design/sage-deviations.md), "Ranges".
