# RDF matrices' SVD and eigenvalues at the edges of the exponent range (B105 #1, #2, #7): subnormal entries, eigenvalues
# near 1e155 and 1e-162, and an orthogonal U when a null-space column is completed. Printed as checks, so that the
# output is Sage's whatever its last digits.
t = RDF(5e-324)
A = matrix(RDF, [[0, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [-t, 0, t, -t]])
U, S, V = A.SVD()
print(abs(max(S.diagonal()) - 1) < 1e-15, (U * S * V.transpose() - A).norm() / A.norm() < 1e-15)
for s in (1e155, 1e-162):
    t = RDF(s)
    w = matrix(RDF, [[0, -t], [t, 0]]).eigenvalues()
    print(sorted(abs(CDF(z).imag() / t - sgn) < 1e-12 for z, sgn in zip(sorted(w, key=lambda z: CDF(z).imag()), (-1, 1))), all(abs(CDF(z).real()) <= 1e-12 * t for z in w))
d = RDF(2) ** -26
U, S, V = matrix(RDF, [[0, 1, 0], [1, -d, 0], [-d, 0, 0]]).SVD()
print(max(abs(x) for x in (U.transpose() * U - identity_matrix(RDF, 3)).list()) < 1e-14, max(abs(x) for x in (V.transpose() * V - identity_matrix(RDF, 3)).list()) < 1e-14)
