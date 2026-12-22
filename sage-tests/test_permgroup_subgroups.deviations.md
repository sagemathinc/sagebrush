# test_permgroup_subgroups: differences from Sage 10.10

No mathematical deviation: every line of test_permgroup_subgroups.out is Sage 10.10's output of this file. The rows compare subgroups as sets of elements, or their orders, because these choices differ:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `G.subgroups()` | by order, a class of conjugate subgroups together | the same rule; classes of equal order and size, and the subgroups in a class, can come in another order |
| `DihedralGroup(6).normal_subgroups()`, orders | `12, 6, 6, 6, 2, 3, 1` | `12, 6, 6, 6, 3, 2, 1` (always the largest first) |
| `MathieuGroup(24).normal_subgroups()`, orders | `1, 244823040` | `244823040, 1` |
| generators of these subgroups | GAP's choice | a different generating set of the same subgroup |
