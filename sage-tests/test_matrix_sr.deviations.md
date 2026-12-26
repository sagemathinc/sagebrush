# test_matrix_sr: beside Sage 10.10

Every line of test_matrix_sr.out is Sage 10.10's output.

One form of ours is another one, with an equal value, so the test prints it expanded: line 81, the adjugate of the 5 x 5
matrix of the powers $x^{i+j}$ (of rank 1: the adjugate is 0). The last coefficients of its characteristic polynomial are
0, and there Sage groups the products of the matrix with itself in another way.
