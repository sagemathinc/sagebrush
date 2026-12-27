# test_group_audits: recorded deviations from Sage 10.10

Every line of test_group_audits.out is Sage 10.10's output. The inputs below are not in that file, because Sagebrush answers them differently.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `PermutationGroup([(1/2,1),(0.5,2)]).order()` | 24 | 4 | The two generators are transpositions without a common point (Sage lists the orbits `(0.5, 2)` and `(1/2, 1)` itself), so they generate a group of order 2 · 2. |
| `G = PermutationGroup([(1/2,0.5),(1/2,1)]); [G(str(g)) == g for g in G.gens()]` | `[False, False]` | `[True, True]` | A printed element is read back as this element: the group's domain says which point `1/2` is. |
| `PermutationGroup([(1,8)], domain={1,8}).domain()` | `{8, 1}` | `[8, 1]` | The same points in the same order, printed as a list. |
| `[(C.representative().order(), C.is_rational()) for C in GL(2,3).conjugacy_classes()]` | False for orders 4, 6, 8 and 8, else True | False for orders 8 and 8, else True | Sage's reference manual calls a class rational when it is "closed for powers", and its example says False for the 4-cycles of `SymmetricGroup(4)`. The usual definition asks that g be conjugate to every g^k with k prime to its order (then every character is rational on the class; all characters of S4 are integers). By class: order 4 (size 6) and order 6 (size 8) hold g and g^-1, the only generators, so they are rational; the two of order 8 (size 6) hold g and g^3 only, not g^5, so they are not; at orders 1, 2 and 3 the definitions agree. The same goes for order 4 in `SL(2,3)` and orders 4 and 6 in `SL(2,5)`. |
| `DihedralGroup(6).blocks_all()` | `[[1, 3, 5], [1, 4]]` | `[[1, 4], [1, 3, 5]]` | The same blocks. No public document gives an order. This holds for every group with more than one block system, with fixed points or without. |
| `AbelianGroup([4]).is_subgroup(1/2)` | False | TypeError | A number has no members. `is_subgroup(5)` is a TypeError in Sage too. |
| `PermutationGroup([[1,8]], domain={1,8}).order()` | 2 | 2 in Python, RuntimeError on the command line | A list of images follows the order of the domain. The order of a set depends on the members it has had before (`{1,2,3,4,8}` without 2, 3 and 4 gives 1 in Sage), and the command line's sets don't keep that. The same goes for `[8,1]` as an element of a group on such a set. Lists are read where the order is increasing in any case (`{1,2,3}`), and cycles always. |
| `D = {9}; D.add(1); D.remove(9); D.add(3); PermutationGroup([[1,3]], domain=D).order()` | 2 | 2 in Python, 1 on the command line | The one exception to the line above: 9 kept 1 out of its place in the set, and the command line doesn't know of it. |
| `PermutationGroup(['02,1'])` | SyntaxError | ValueError | Refused in both. |
