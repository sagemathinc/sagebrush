# test_permgroup_intersection: differences from Sage 10.10

No mathematical deviation: every line of test_permgroup_intersection.out is Sage 10.10's output of this file. Groups that neither contain the other are compared as sets of elements, because the generators chosen differ:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `AlternatingGroup(5).intersection(SymmetricGroup(4))` | `[(1,2,3), (2,3,4)]` | `[(2,3,4), (1,2)(3,4)]` |
| `AlternatingGroup(4).intersection(DihedralGroup(4))` | `[(1,3)(2,4), (1,4)(2,3)]` | `[(1,2)(3,4), (1,3)(2,4)]` |

Groups on points other than 1, ..., n are refused (NotImplementedError).
