# test_permgroup_calls: differences from Sage 10.10

Every line of test_permgroup_calls.out is Sage 10.10's output of this file. The same holds for test_permgroup_domains and test_permgroup_backlog. Not in them:

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `PermutationGroup([(1,2)], domain=[1,2,3,4])` after the same group on `[1.0,2.0,3.0,4.0]` | prints (1.0,2.0) | prints (1,2) | Sage keeps the first of several equal domains of a session; Sagebrush prints the points given |
| `SymmetricGroup([1.0,2.0,3.0])` | (1.0,2.0,3.0) or (1,2,3), by what was asked before | (1,2,3) | the same |
| `SymmetricGroup(3)([2.5,1,3])`, `[1.5,2,3] in SymmetricGroup(3)` | (1,2), True | ValueError, False | 2.5 is no point |
| `PermutationGroup([(1,2,3)], domain=[AA(1),AA(2),AA(3)])`, also with QQbar and RIF | KeyError | the group on 1, 2, 3 | the points equal 1, 2, 3 |
| `G.is_subgroup(SymmetricGroup(4))` for a group G on Zp(7)(1), ..., Zp(7)(4) | False | True | the points equal 1, ..., 4; Sage says G == H for the same group H on 1, ..., 4 |
| `SymmetricGroup(3)((ZZ['y'](1),2))` | (1,2) | TypeError | a constant polynomial is found as an argument, `g(ZZ['y'](1))`, but not read in a cycle |
| `PermutationGroup([(1,2)]).domain()` | {1, 2} | [1, 2] | a list here |
