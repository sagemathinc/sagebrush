# test_group_audits: recorded deviations from Sage 10.10

Every line of test_group_audits.out is Sage 10.10's output. The inputs below are not in that file, because Sagebrush answers them differently.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `PermutationGroup([(1/2,1),(0.5,2)]).order()` | 24 | 4 | The two generators are transpositions without a common point (Sage lists the orbits `(0.5, 2)` and `(1/2, 1)` itself), so they generate a group of order 2 · 2. |
| `G = PermutationGroup([(1/2,0.5),(1/2,1)]); [G(str(g)) == g for g in G.gens()]` | `[False, False]` | `[True, True]` | A printed element is read back as this element: the group's domain says which point `1/2` is. |
| `PermutationGroup([(1,8)], domain={1,8}).domain()` | `{8, 1}` | `[8, 1]` | The same points in the same order, printed as a list. |
| `[C.is_rational() for C in GL(2,3).conjugacy_classes() if C.is_real()]` | False for the classes of elements of order 4 and 6 | True | The generators of a cyclic group of order 4 or 6 are g and its inverse, so a class that holds both, a real class, is rational. The same holds in `SL(2,3)` for order 4 and in `SL(2,5)` for orders 4 and 6. |
| `DihedralGroup(6).blocks_all()` | `[[1, 3, 5], [1, 4]]` | `[[1, 4], [1, 3, 5]]` | The same blocks. No public document gives an order. This holds for every group with more than one block system, with fixed points or without. |
| `AbelianGroup([4]).is_subgroup(1/2)` | False | TypeError | A number has no members. `is_subgroup(5)` is a TypeError in Sage too. |
