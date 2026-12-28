# test_matrix_guards: deviations from Sage 10.10

Lines of `test_matrix_guards.out` that are Sagebrush's; every other line is Sage's. Each is checked by arithmetic in the program.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 3 | `E = A.eigenspaces_left()` over CDF: the spaces found have dimension 0 | the eigenvalue 2 with its space of dimension 1, and v A = 2 v for its basis |
| 9, 10 | refuses `eigenspaces_right()` over SR | both spaces, of dimension 1, with A v = l v; a space of dimension 1 is not its subspace 0 |
