# test_group_audits: recorded deviations from Sage 10.10

Every line of test_group_audits.out is Sage 10.10's output. The inputs below are not in that file, because Sagebrush answers them differently.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `PermutationGroup([(1/2,1),(0.5,2)]).order()` | 24 | 4 | The two generators are transpositions without a common point (Sage lists the orbits `(0.5, 2)` and `(1/2, 1)` itself), so they generate a group of order 2 · 2. |
| `G = PermutationGroup([(1/2,0.5),(1/2,1)]); [G(str(g)) == g for g in G.gens()]` | `[False, False]` | `[True, True]` | A printed element is read back as this element: the group's domain says which point `1/2` is. |
| `PermutationGroup([(1,8)], domain={1,8}).domain()` | `{8, 1}` | `[8, 1]` | The same points in the same order, printed as a list. |
