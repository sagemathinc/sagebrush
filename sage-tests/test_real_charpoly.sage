# charpoly, minpoly and adjugate of real and complex matrices: entries of very different sizes below the diagonal,
# triangular, nilpotent, singular and repeated ones, integers written as reals
def r(f):
    try: return f()
    except Exception as e: return type(e).__name__
M = [[[1, 0, 0], [2^(-30), 2, 1], [1, 0, 3]], [[1, 0, 0], [2^(-60), 2, 1], [1, 0, 3]], [[1, 0, 0], [1e-17, 2, 1], [1, 0, 3]], [[2, 0, 0, 0], [1e-25, 1, 0, 1], [1, 0, 3, 0], [0, 0, 1, 4]],
     [[1, 2, 3], [0, 4, 5], [0, 0, 6]], [[2, 1, 0], [0, 2, 0], [0, 0, 3]], [[0, 1, 0], [0, 0, 1], [0, 0, 0]], [[1, 1, 1], [1, 1, 1], [-2, -2, -2]],
     [[1, 2, 3], [4, 5, 6], [7, 8, 9]], [[0, 0], [0, 0]], [[1/3]], [[1/2, 1/4], [3/4, 5/8]], [[0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], [-24, 50, -35, 10]],
     [[2 if i == j else 1 if abs(i - j) == 1 else 0 for j in range(8)] for i in range(8)], [[i*j + 1 if i <= j + 1 else 0 for j in range(6)] for i in range(6)]]
for F in (RR, RDF, RealField(100), RealField(24), CC, CDF):
    print(F)
    for a in M[:-1] if F is RealField(24) else M:
        A = matrix(F, a); f = A.charpoly()
        print(f, '|', A.characteristic_polynomial('t'), '|', A.charpoly(algorithm='hessenberg') == f, '|', A.minpoly().degree(), A.is_nilpotent(), f.parent() is F['x'])
    for a in M[:3]:
        A = matrix(F, a); print(A.minpoly(), A.adjugate().list(), len(list(A.fcp())))
print(matrix(CC, [[I, 1, 0], [2^(-40), 2*I, 0], [1, 1, 3]]).charpoly(), '|', matrix(CDF, [[0, I], [-I, 0]]).charpoly(), '|', matrix(CC, [[I, 0], [0, I]]).minpoly(), '|', matrix(CC, [[1 + I, 2], [3, 4 - I]]).adjugate())
print(matrix(RR, 0, 0, []).charpoly(), r(lambda: matrix(RR, 2, 3, range(6)).charpoly()) in ('ArithmeticError', 'ValueError'))
# questions that these polynomials decide are decided on the stored numbers, before rounding
t = RDF('1e-200')
for F in (RDF, CDF):
    M = [matrix(F, [[t, 0, 0, 0], [0, 1, 1, 0], [0, -1, -1, 0], [0, 0, 0, -t]]), matrix(F, [[t, t], [-t, -t]]), matrix(F, 5, 5, lambda i, j: int(j > i)), diagonal_matrix(F, [t, 1]), matrix(F, [[0, 0], [0, 0]]), matrix(F, [[1, 1, 0], [-1, -1, 0], [0, 0, t]])]
    print(7, [A.is_nilpotent() for A in M])
    print(7, M[1].fcp(), M[2].fcp(), M[4].fcp())
# NaN and infinite entries keep the field's arithmetic
inf = float('inf'); nan = float('nan')
for F in (RDF, RR, RealField(64)):
    for i, b in enumerate([[[-inf, 0], [0, 2]], [[inf, 1], [2, 3]], [[1, nan], [0, 2]], [[1, 2], [3, nan]], [[inf]], [[1, 2, 3], [4, 5, 6], [7, 8, inf]], [[1, inf, 0, 0], [0, 1, 0, 0], [0, 0, 2, 1], [0, 0, 0, 3]]] + [[[1, 0], [0, inf]], [[-inf, 0], [0, inf]], [[inf, nan], [nan, 0]]]*(F is RDF)):
        A = matrix(F, b)
        print(8, F, i, A.charpoly().list(), A.is_nilpotent())
# powers of 2 very far apart
F = RealField(64); z = F(2)^(-(2^53)); C = ComplexField(64)
A = matrix(F, 9, 9, lambda i, j: z if (i, j) == (0, 1) else int(i == j))
B = matrix(C, 9, 9, lambda i, j: C(0, z) if (i, j) == (0, 1) else C(0, 1)*int(i == j))
print(9, matrix(F, [[1, z], [0, 1]]).minpoly(), matrix(F, [[1, z, 0], [0, 1, z], [0, 0, 1]]).minpoly())
print(9, matrix(F, [[1, z], [0, 1]]).adjugate() == matrix(F, [[1, -z], [0, 1]]), matrix(C, [[1, z], [0, 1]]).minpoly())
print(9, A.adjugate() == matrix(F, 9, 9, lambda i, j: -z if (i, j) == (0, 1) else int(i == j)), A.charpoly() == identity_matrix(F, 9).charpoly(), A.is_nilpotent(), A.fcp())
print(9, B.adjugate()[0, 0] == 1, B.adjugate()[0, 1] == C(0, -z), B.adjugate()[1, 0] == 0, B.charpoly() == diagonal_matrix(C, [I]*9).charpoly())
M = matrix(F, 9, 9, lambda i, j: z if i == j else 1)
print(9, M.charpoly().list(), M.adjugate()[0, 0], M.adjugate()[3, 5], M.fcp(), M.is_nilpotent())
M = matrix(F, 9, 9, lambda i, j: z if (i, j) == (0, 1) else (i*j) % 5 + int(i == j))
print(9, M.charpoly().list(), M.adjugate()[0, 0], M.adjugate()[0, 5], M.is_nilpotent())
M = matrix(RealField(80), 10, 10, lambda i, j: RealField(80)(2)^(10^6) if i == j else 0)
print(9, M.charpoly().list()[:3], M.adjugate()[0, 0], M.adjugate()[0, 1] == 0)
M = matrix(F, 12, 12, lambda i, j: {(0, 0): z, (0, 1): z^2, (1, 0): -1, (1, 1): -z}.get((i, j), 0))
print(9, M.is_nilpotent(), (M + 0*M).charpoly() == zero_matrix(F, 12).charpoly())
M = matrix(F, 20, 20, lambda i, j: F(2)^((7^(i + 2*j)) % 2^50 - 2^49) if j > i else 0)
print(9, M.is_nilpotent(), M.fcp())
