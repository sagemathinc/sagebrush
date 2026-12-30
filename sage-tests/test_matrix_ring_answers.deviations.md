# test_matrix_ring_answers: Sage 10.10

test_matrix_ring_answers.out is Sage 10.10's output but for lines 34 to 41 (below). The ranks over RealField(p) count a residue of rounding as a pivot
where Sage does (4 for a matrix whose last row doubles the first). Over ComplexField(p) a column that depends on earlier
ones exactly, as the entries are stored, is never a pivot. Sage has its own residues there, so the two can differ for
matrices whose entries were rounded.

## `maxspin` with a vector of integers

Independence over a finite field for a vector of integers: `maxspin` lists v, v A, v A^2, ... as long as they are independent. v A lies over the matrix's field, so Sagebrush asks for independence there; Sage compares the integers that stand for the residues, and refuses some vectors over an extension. Over Z/n with n not a prime there is no such field: Sagebrush raises a TypeError that says so, as both programs do for a vector over Z/n.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 34 | mod 4: `[(1, 3), (3, 1)]` | TypeError |
| 35 | mod 4: `[(1, 2), (2, 1)]` | TypeError |
| 36 | mod 4: `[(2, 0)]` | TypeError |
| 37 | mod 6: `[(1, 0), (0, 1)]` | TypeError |
| 38 | mod 6: `[(1, 1), (2, 3)]` | TypeError |
| 39 | mod 9: `[(1, 1, 4), (4, 1, 1), (1, 4, 1)]` | TypeError |
| 40 | mod 8: `[(1, 1), (3, 5)]` | TypeError |
| 41 | mod 5: `[(1, 4), (4, 1)]` | `[(1, 4)]`: (4, 1) = 4 (1, 4) over GF(5) |
