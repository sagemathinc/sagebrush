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
