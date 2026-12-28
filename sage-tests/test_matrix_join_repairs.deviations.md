# test_matrix_join_repairs: deviations from Sage 10.10

Three lines are ours, because Sage refuses what has a clear answer. All others are Sage's.

- `right RR` (line 7): Sage raises NotImplementedError for right eigenspaces over `RR`, though it answers for left ones. Ours are the spaces for 3 and 1: `[1,2;0,3]*(1,1) = 3*(1,1)` and `[1,2;0,3]*(1,0) = (1,0)`.
- `maxspin QQ vector` (line 55): a rational vector and a matrix over `QQ(sqrt(2))`. Sage raises TypeError; ours is the answer that it gives for the same vector over that field.
- `maxspin ZZ in SR` (line 59): an integer vector and a symbolic matrix, the same.
