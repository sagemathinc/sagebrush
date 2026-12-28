# test_dense_matrix_methods: deviations from Sage 10.10

Only the transformation matrices of `smith_form` (from line 90 on) differ: they aren't unique, and ours come from another elimination. The program checks `U*A*V == D` for them, and the normal forms `D` are Sage's. All other lines are Sage's.
