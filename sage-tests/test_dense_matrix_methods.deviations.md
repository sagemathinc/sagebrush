# test_dense_matrix_methods: deviations from Sage 10.10

Two things differ; all other lines are Sage's.

- The transformation matrices of `smith_form` (from line 90 on): they aren't unique, and ours come from another elimination. The program checks `U*A*V == D` for them, and the normal forms `D` are Sage's.
- Line 168, `maxspin` of an integer vector and a matrix over `QQ(sqrt(2))`: Sage raises TypeError (`('TypeError', True)`); ours takes the vector over that field and answers, so no error is reported (`None`).
