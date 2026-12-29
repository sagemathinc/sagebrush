# test_matrix_guards: deviations from Sage 10.10

Lines of `test_matrix_guards.out` that are Sagebrush's; every other line is Sage's. Each is checked by arithmetic in the program.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 3 | `E = A.eigenspaces_left()` over CDF: the spaces found have dimension 0 | the eigenvalue 2 with its space of dimension 1, and v A = 2 v for its basis |
| 9, 10 | refuses `eigenspaces_right()` over SR | both spaces, of dimension 1, with A v = l v; a space of dimension 1 is not its subspace 0 |
| 23 | `[(1, 3), (2, 1)] True` | `[(1, 3)] True`: over GF(5) v A = 2 v, so v A depends on v |
| 24 | `[(5, 0)] True [(6, 0), (0, 1)]` | `[] True [(6, 0), (0, 1)]`: (5, 0) is 0 over GF(5) |
| 25 | `[(1, 2), (2, 1)] True` | `[(1, 2)] True`: over GF(9) v A = 2 v |

In lines 23 to 25 Sage compares the integers that stand for the residues; ours asks for independence over the finite field, where v A lies.
