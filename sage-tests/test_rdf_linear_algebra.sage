# Matrices over RDF, CDF, RR and CC: least squares, eigenvalue options, entries near the ends of the doubles'
# range, orthogonality of the SVD.  Every line compares with a value known exactly, to a tolerance far above the
# rounding of any backward stable method, so that the output does not depend on the last bits.
def close(a, b, tol=1e-12):
    a, b = list(a), list(b)
    return len(a) == len(b) and all(abs(CDF(x) - CDF(y)) <= tol for x, y in zip(a, b))

def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__ if type(e).__name__ == "LinAlgError" else type(e).__name__ + " " + str(e)[:110])

# least squares: the normal equations A^T A x = A^T b, and of their solutions the one in the row space of A
A = matrix(RDF, [[1, 2], [3, 4], [5, 6]])
show("tall, consistent", lambda: close(A.solve_right(vector(RDF, [1, 2, 3])), [0, 1/2]))
show("tall, inconsistent", lambda: close(A.solve_right(vector(RDF, [1, 2, 4])), [2/3, 1/12]))
show("wide", lambda: close(matrix(RDF, [[1, 2, 3], [4, 5, 6]]).solve_right(vector(RDF, [1, 2])), [-1/18, 1/9, 5/18]))
show("1 x 2", lambda: close(matrix(RDF, [[1, 1]]).solve_right(vector(RDF, [2])), [1, 1]))
show("2 x 1", lambda: close(matrix(RDF, [[1], [1]]).solve_right(vector(RDF, [1, 3])), [2]))
show("rank 1, tall", lambda: close(matrix(RDF, [[1, 2], [2, 4], [3, 6]]).solve_right(vector(RDF, [1, 2, 4])), [17/70, 17/35]))
show("rank 1, wide", lambda: close(matrix(RDF, [[1, 2, 3], [2, 4, 6]]).solve_right(vector(RDF, [1, 5])), [11/70, 11/35, 33/70]))
show("zero", lambda: matrix(RDF, [[0, 0]]).solve_right(vector(RDF, [1])))
show("2 x 0", lambda: matrix(RDF, 2, 0).solve_right(vector(RDF, [1, 2])))
show("0 x 2", lambda: matrix(RDF, 0, 2).solve_right(vector(RDF, [])))
show("matrix rhs", lambda: close(A.solve_right(matrix(RDF, [[1, 0], [2, 1], [4, 0]])).list(), [2/3, -1/3, 1/12, 1/3]))
show("left", lambda: close(A.solve_left(vector(RDF, [1, 2])), [5/6, 1/3, -1/6]))
show("complex", lambda: close(matrix(CDF, [[1, I], [1, 1], [0, 1]]).solve_right(vector(CDF, [2, I, 1])), [1 + 3/4*I, -1/4 - 1/4*I]))
show("real, complex rhs", lambda: close(matrix(RDF, [[1, 1]]).solve_right(vector(CDF, [2*I])), [I, I]))
show("infinite entry", lambda: matrix(RDF, [[RDF(oo), 1, 2]]).solve_right(vector(RDF, [1])))
show("square, singular", lambda: matrix(RDF, [[1, 1], [1, 1]]).solve_right(vector(RDF, [1, 1])))

# complex matrices
C = matrix(CDF, [[1, I], [2, 1]])
show("CDF solve", lambda: close(C.solve_right(vector(CDF, [1, 2])), [1, 0]))
show("CDF inverse", lambda: close(C.inverse().list(), [1/5 + 2/5*I, 2/5 - 1/5*I, -2/5 - 4/5*I, 1/5 + 2/5*I]))
show("CDF eigenvalues", lambda: close(sorted(C.eigenvalues(), key=lambda z: z.real()), [-I, 2 + I]))
show("CDF singular values", lambda: close([x^2 for x in C.singular_values()], [(7 + sqrt(29.0))/2, (7 - sqrt(29.0))/2]))
show("CDF rank", lambda: (C.rank(), matrix(CDF, [[1, I], [I, -1]]).rank()))
show("CDF 4 x 4 det", lambda: close([matrix(CDF, 4, 4, [1, I, 0, 2, 0, 1, I, 1, 1, 1, 1, 1, I, 0, 0, 5]).det()], [-3 - 6*I]))
show("CDF singular inverse", lambda: matrix(CDF, [[1, I], [I, -1]]).inverse())
show("CDF singular solve", lambda: matrix(CDF, [[1, I], [I, -1]]).solve_right(vector(CDF, [1, 2])))
show("CC inverse", lambda: close(matrix(CC, [[1, I], [2, 1]]).inverse().list(), [1/5 + 2/5*I, 2/5 - 1/5*I, -2/5 - 4/5*I, 1/5 + 2/5*I]))
show("RDF singular inverse", lambda: matrix(RDF, [[1, 1], [1, 1]]).inverse())

# RR has exponents far beyond the doubles'
show("RR 1e310 solve", lambda: matrix(RR, [[RR("1e310")]]).solve_right(vector(RR, [RR("1e310")])))
show("RR 1e-330 solve", lambda: matrix(RR, [[RR("1e-330")]]).solve_right(vector(RR, [RR("1e-330")])))
show("RR 2 x 2 solve", lambda: matrix(RR, [[RR("1e310"), 1], [0, RR("1e310")]]).solve_right(vector(RR, [RR("1e310"), RR("2e310")])))
show("RR 1e310 inverse", lambda: matrix(RR, [[RR("1e310")]]).inverse())
show("RR 1e-330 inverse", lambda: matrix(RR, [[RR("1e-330")]]).inverse())
show("RealField(30)", lambda: matrix(RealField(30), [[RealField(30)("1e400")]]).solve_right(vector(RealField(30), [RealField(30)("1e400")])))
show("RR singular, consistent", lambda: matrix(RR, [[1, 1], [1, 1]]).solve_right(vector(RR, [1, 1])))
show("RR singular inverse", lambda: matrix(RR, [[1, 1], [1, 1]]).inverse())

# eigenvalues of t*A are t times those of A, for every t
for t in ["1e155", "1e-162", "1e200", "1e-200", "1e300", "1e-300"]:
    t = RDF(t)
    show("scaled rotation", lambda: close([x/t for x in matrix(RDF, [[0, -t], [t, 0]]).eigenvalues()], [I, -I]))
    show("scaled", lambda: close(sorted(RDF(x/t) for x in matrix(RDF, [[t, 2*t], [3*t, 4*t]]).eigenvalues()), [(5 - sqrt(33.0))/2, (5 + sqrt(33.0))/2]))

# the options of eigenvalues
B = matrix(RDF, [[1, 2], [2, 1]])
show("symmetric", lambda: close(B.eigenvalues(algorithm="symmetric"), [-1, 3]))
show("lower triangle only", lambda: close(matrix(RDF, [[3, 10], [2, 1]]).eigenvalues(algorithm="symmetric"), [2 - sqrt(5.0), 2 + sqrt(5.0)]))
show("hermitian", lambda: close(matrix(CDF, [[1, I], [-I, 1]]).eigenvalues(algorithm="hermitian"), [0, 2]))
show("symmetric over CDF", lambda: matrix(CDF, [[1, I], [-I, 1]]).eigenvalues(algorithm="symmetric"))
show("bogus", lambda: B.eigenvalues(algorithm="bogus"))
show("over RR", lambda: matrix(RR, [[1, 2], [2, 1]]).eigenvalues(algorithm="symmetric"))
show("unknown keyword", lambda: B.eigenvalues(foo=1))
show("homogeneous", lambda: matrix(RDF, [[2]]).eigenvalues(homogeneous=True))
show("tol, double", lambda: matrix(RDF, [[1, 1], [0, 1]]).eigenvalues(tol=0.1))
for d, tol in [([1, 1.25, 1.5, 9], 0.25), ([1, 1.25, 1.5, 9], 0.375), ([1, 1.25, 1.5, 9], 0.4), ([1, 3, 1.25, 3.5], 0.75)]:
    show("tol %s" % tol, lambda: matrix(RDF, 4, 4, lambda i, j: d[i] if i == j else 0).eigenvalues(tol=tol))
show("tol negative", lambda: B.eigenvalues(tol=-1))
show("tol a string", lambda: B.eigenvalues(tol="a"))
show("not square", lambda: matrix(RDF, [[1, 2]]).eigenvalues())
show("infinite", lambda: matrix(RDF, [[RDF(oo), 1], [1, 1]]).eigenvalues())

# the SVD: U, V orthogonal and U S V^T = A, whatever the rank and the scale
def svd_ok(A):
    U, S, V = A.SVD()
    return all((M - identity_matrix(RDF, M.nrows())).norm("frob") < 1e-13 for M in (U.transpose()*U, V.transpose()*V)) and (U*S*V.transpose() - A).norm("frob") <= 1e-13*A.norm("frob")
d = RDF(2)^-26
t = RDF(5e-324)
show("SVD, nearly dependent", lambda: svd_ok(matrix(RDF, [[0, 1, 0], [1, -d, 0], [-d, 0, 0]])))
T = matrix(RDF, [[0, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [-t, 0, t, -t]])
show("SVD, subnormal entries", lambda: svd_ok(T))
show("its norm", lambda: T.singular_values()[0])
for k in range(20, 34):
    d = RDF(2)^-k
    show("SVD, 2^-%s" % k, lambda: svd_ok(matrix(RDF, [[1, d, 0, 0], [d, 0, 0, 0], [0, 0, 0, 0], [1, d, 0, 0]])))
show("SVD infinite", lambda: matrix(RDF, [[RDF(oo)]]).SVD())
show("QR infinite", lambda: matrix(RDF, [[RDF(oo)]]).QR())
show("singular values, eps", lambda: [matrix(RDF, [[1, 0], [0, 1e-20]]).singular_values(eps=e) for e in [None, "auto", 1e-19, 0]])
show("norm fro", lambda: B.norm("fro"))
show("norm 3", lambda: B.norm(3))
show("norm 1/2", lambda: B.norm(1/2))

# symmetric matrices with entries near the ends of the doubles' range; a NaN on the right-hand side
for t in [1e-310, 5e-324, 1e-200]:
    show("symmetric, beside 1", lambda: close(matrix(RDF, [[0, t], [t, 1]]).eigenvalues(algorithm="symmetric"), [0, 1]))
    show("hermitian, beside 1", lambda: close(matrix(CDF, [[0, CDF(0, t)], [CDF(0, -t), 1]]).eigenvalues(algorithm="hermitian"), [0, 1]))
show("past the range", lambda: matrix(RDF, [[1.5e308, 1.5e308], [1.5e308, 1.5e308]]).eigenvalues(algorithm="symmetric"))
show("past the range, hermitian", lambda: matrix(CDF, [[1.5e308, 1.5e308], [1.5e308, 1.5e308]]).eigenvalues(algorithm="hermitian"))
nan = float("nan")
for K in [RDF, CDF]:
    show("nan, square", lambda: matrix(K, [[1, 0], [0, 1]]).solve_right(vector(K, [1, nan])))
    show("nan, tall", lambda: matrix(K, [[1], [1]]).solve_right(vector(K, [1, nan])))
    show("nan, matrix", lambda: matrix(K, [[1, 0], [0, 1]]).solve_right(matrix(K, 2, 1, [1, nan])))
