# test_matrix_ring_answers: Sage 10.10

test_matrix_ring_answers.out is Sage 10.10's output. The ranks over RealField(p) count a residue of rounding as a pivot
where Sage does (4 for a matrix whose last row doubles the first). Over ComplexField(p) a column that depends on earlier
ones exactly, as the entries are stored, is never a pivot. Sage has its own residues there, so the two can differ for
matrices whose entries were rounded.
