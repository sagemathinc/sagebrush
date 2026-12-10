# Inexact matrices (audit B1894): empty eigenvectors and conjugate_transpose, as Sage 10.10
for R in [RDF, CDF]:
    r = matrix(R, 0, 0).eigenvectors_right(); l = matrix(R, 0, 0).eigenvectors_left()
    print(type(r).__name__, r, r[1].parent(), l, l[1].dimensions())
A = matrix(CDF, [[1 + I, 2 - I], [3*I, 4]])
print(A.conjugate_transpose()); print(A.conjugate_transpose().parent()); print(A.H == A.conjugate_transpose())
print(matrix(RDF, [[1, 2], [3, 4]]).conjugate_transpose())
print(matrix(CDF, 0, 3).conjugate_transpose().dimensions(), matrix(CDF, 2, 3, range(6)).conjugate_transpose().dimensions())
print(matrix(QQ, [[1, 2], [3, 4]]).conjugate_transpose().list(), matrix(ZZ, [[1, 2]]).conjugate_transpose().parent())
print(matrix(CC, [[1 + I, 2], [3, 4]]).conjugate_transpose().list())
print("end")
