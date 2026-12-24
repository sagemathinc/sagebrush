def st(f):
    try: return f()
    except Exception as e: return type(e).__name__
# exactly singular matrices of doubles
A = matrix(CDF, [[4+I, 0, 1], [2, 1, I], [6+I, 1, 1+I]]); b = vector(CDF, [1, 2, 4])
print(A.rank(), st(A.inverse), st(lambda: A.solve_right(b)))
B = matrix(CDF, 3, 3, range(1, 10))
print([st(f) for f in (B.inverse, lambda: ~B, lambda: B^-1, lambda: B^-2, lambda: B.solve_right(vector(CDF, [1, 0, 0])), lambda: B.solve_right(identity_matrix(CDF, 3)))])
B = matrix(RDF, 3, 3, range(1, 10))
print([st(f) for f in (B.inverse, lambda: ~B, lambda: B^-1, lambda: B^-2, lambda: 2/B, lambda: B.solve_right(vector(RDF, [1, 0, 0])), lambda: B.solve_right(identity_matrix(RDF, 3)))])
# far from singular, or nearly singular: the inverse
for F in (RDF, CDF):
    W = matrix(F, [[1, 1], [1, 1 + 2^-52]]); print(W.inverse().list())
    D = diagonal_matrix(F, [2.0^-600, 2.0^600, 1]); print(D.inverse() == diagonal_matrix(F, [2.0^600, 2.0^-600, 1]))
    H = matrix(F, 6, 6, lambda i, j: F(1)/(i + j + 1)); print(max(abs(x) for x in (H*H.inverse() - 1).list()) < 1e-8)
    print(D.solve_right(vector(F, [1, 1, 1])) == vector(F, [2.0^600, 2.0^-600, 1]), matrix(F, 0, 0).solve_right(vector(F, [])))
print(matrix(CC, 0, 0).solve_right(vector(CC, [])), matrix(RR, 0, 0).solve_right(vector(RR, [])))
# extend=False: every eigenvalue of a complex matrix is in the field
for alg in ("flint", "mpmath"):
    print(matrix(CC, [[I]]).eigenvalues(algorithm=alg, extend=False), matrix(CC, [[0, -1], [1, 0]]).eigenvalues(algorithm=alg, extend=False))
    print(matrix(RR, [[0, -1], [1, 0]]).eigenvalues(algorithm=alg, extend=False), len(matrix(CC, [[2, I], [0, 3*I]]).eigenvalues(algorithm=alg, extend=False)))
print(matrix(CC, [[I]]).eigenvalues(algorithm="pari"), matrix(CC, [[I]]).eigenvalues(algorithm="pari", extend=False))
# complex entries keep their precision
for p in (64, 100, 200, 500):
    K = ComplexField(p); z = K(1/3, 1/3); A = matrix(K, [[z]]); e = RR(2)^(3 - p); e64 = RR(2)^-60
    print(p, abs(A.eigenvalues()[0] - z) < e64, abs(A.singular_values()[0] - abs(z)) < e64)
    print([abs(A.eigenvalues(algorithm=alg)[0] - z) < e for alg in ("flint", "pari")], [A.eigenvalues(algorithm=alg)[0].prec() for alg in ("flint", "mpmath", "pari")])
    w = K(2/7, -5/3); U = matrix(K, [[z, 1], [0, w]])
    print([sorted([min(abs(x - z), abs(x - w)) < 8*e for x in U.eigenvalues(algorithm=alg)]) for alg in ("flint", "pari")])
    S = U.singular_values(); print(abs(S[0]*S[1] - abs(z*w)) < 8*e64, abs(S[0]^2 + S[1]^2 - abs(z)^2 - abs(w)^2 - 1) < 32*e64)
    print(abs(U.det() - z*w) < 8*e, max(abs(x) for x in (U*U.inverse() - 1).list()) < 32*e, max(abs(x) for x in U*U.solve_right(vector(K, [z, w])) - vector(K, [z, w])) < 32*e)
