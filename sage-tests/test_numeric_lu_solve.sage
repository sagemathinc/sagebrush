# Numerical matrices: RDF and CDF LU with partial pivoting, RealField solves that need a pivot, directed
# rounding in a solve, the field of a solve over two numerical fields, no right-hand sides, and the left
# eigenmatrix.  Floating-point entries are printed rounded (LAPACK's last bits are not Sage's contract);
# exact quantities exactly.
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__, e)

def r10(x):
    z = complex(x)
    return "%.10g" % z.real if z.imag == 0 else "%.10g%+.10gj" % (z.real, z.imag)

def rounded(M):
    return [[r10(x) for x in row] for row in M.rows()]

def far(M, N):
    return max([abs(complex(x) - complex(y)) for x, y in zip(M.list(), N.list())] or [0])

# -- LU: P L U = A, L unit lower triangular, U upper triangular, the pivot the largest entry (not a tall
# matrix: Sage's L there holds unset memory below its first columns)
for K in [RDF, CDF]:
    for rows in [[[1e-20, 1], [1, 1]], [[1e-20, 1, 2], [-3, 1, 1], [3, 5, 7]], [[0, 1], [2, 3]],
                 [[1, 2, 3], [4, 5, 6]], [[0, 0], [0, 0]], [[2, -7, 1, 0], [1, 1, 1, 1],
                 [-8, 3, 0, 2], [4, 4, -9, 1]]]:
        A = matrix(K, rows)
        P, L, U = A.LU()
        m, n = A.dimensions()
        unit = all(L[i, i] == 1 for i in range(m)) and all(L[i, j] == 0 for i in range(m) for j in range(i + 1, m))
        upper = all(U[i, j] == 0 for i in range(m) for j in range(min(i, n)))
        print(K, A.dimensions(), P.rows(), rounded(L), rounded(U), unit, upper, far(P * L * U, A) < 1e-12,
              P.parent() == L.parent(), U.parent())
A = matrix(RDF, [[RDF('1e-20'), 1], [1, 1]])
P, L, U = A.LU()
print((P[0, 1], U[1, 1], (P * L * U)[1, 1]))
# the complex pivot: LAPACK's |re| + |im|
P, L, U = matrix(CDF, [[1.2, 2], [0.7 + 0.7*I, 3]]).LU()
print(P.rows(), rounded(L), rounded(U))
P, L, U = matrix(CDF, [[1, 2], [I, 3]]).LU()
print(P.rows(), rounded(L), rounded(U))
show("RDF LU pivot", lambda: matrix(RDF, [[1, 2], [3, 4]]).LU(pivot='nonzero'))
show("RDF LU format", lambda: matrix(RDF, [[1, 2], [3, 4]]).LU(format='compact'))
for K in [RR, RealField(64), CC, ComplexField(80)]:
    show("LU over %s" % K, lambda: matrix(K, [[1, 2], [3, 4]]).LU())

# -- RealField(p): equations of very different scales, solved with a pivot as Sage's elimination does
for p in [64, 100, 200]:
    R = RealField(p)
    t, u = R(2)**-(p + 46), R(2)**-(p + 16)
    A = matrix(R, [[t, 1], [u, u]])
    x = A.solve_right(vector(R, [1, 0]))
    print(p, x, (A * x)[1] / u, (A * x)[0])
    y = A.solve_left(vector(R, [0, 1]))
    print(p, [c.exact_rational() * u for c in y], (y * A)[0] / u)
    X = A.solve_right(matrix(R, [[1, 2], [0, 3]]))
    print(p, (A * X - matrix(R, [[1, 2], [0, 3]])).list(), X.parent())
    print(p, A.det() == -u, [c.exact_rational() for c in (A.inverse() * matrix(R, [[u, 0], [0, 1]])).list()])
    B = matrix(R, [[t, 1, 1], [1, 1, 2]])
    print(p, B.echelon_form().rows())
# a consistent system and singular matrices stay so
R = RealField(64)
show("singular solve", lambda: matrix(R, [[1, 2], [2, 4]]).solve_right(vector(R, [1, 2])))
show("singular inverse", lambda: matrix(R, [[1, 2], [2, 4]]).inverse())
show("singular det", lambda: matrix(R, [[1, 2], [2, 4]]).det())
print(matrix(RR, [[1e-20, 1, 1], [1, 1, 2]]).echelon_form().rows())

# -- directed rounding: a solution, a left solution and an inverse round as the field does (positive
# quotients: test_numeric_lu_solve.deviations.md)
for p in [53, 40, 24]:
    for rnd in ["RNDU", "RNDD", "RNDZ", "RNDN"]:
        R = RealField(p, rnd=rnd)
        T = matrix(R, [[3]])
        row = [sign(T.solve_right(vector(R, [1]))[0].exact_rational() - 1 / 3),
               sign(T.solve_left(vector(R, [1]))[0].exact_rational() - 1 / 3),
               sign(T.solve_right(matrix(R, [[1, 2]]))[0, 0].exact_rational() - 1 / 3),
               sign(T.solve_right(matrix(R, [[1, 2]]))[0, 1].exact_rational() - 2 / 3),
               sign((~T)[0, 0].exact_rational() - 1 / 3),
               sign(matrix(R, [[7]]).solve_right(vector(R, [2]))[0].exact_rational() - 2 / 7)]
        print(p, rnd, row, T.solve_right(vector(R, [1])).parent())

# -- two numerical fields: the solution over their pushout
F = [("R100", RealField(100)), ("R20", RealField(20)), ("RR", RR), ("RDF", RDF), ("R40", RealField(40))]
for an, KA in F:
    for bn, KB in F:
        if an == bn:
            continue
        A = matrix(KA, [[3, 1], [1, 2]])
        x = A.solve_right(vector(KB, [1, 1]))
        y = A.solve_left(vector(KB, [1, 1]))
        X = A.solve_right(matrix(KB, [[1], [1]]))
        print(an, bn, x.parent().base_ring(), y.parent().base_ring(), X.parent().base_ring(),
              [r10(c) for c in x], [r10(c) for c in X.list()])
X = matrix(RealField(100), [[3]]).solve_right(matrix(RealField(20), [[1]]))
print(X.parent(), X[0, 0].exact_rational())
X = matrix(RealField(100), [[3]]).solve_right(matrix(QQ, [[1]]))
print(X.parent())

# -- no right-hand sides
for K in [RDF, CDF, RR, RealField(100)]:
    for n in [1, 2, 3]:
        A = matrix(K, n, n, lambda i, j: i + 2*j + (1 if i == j else 0))
        print(K, n, A.solve_right(matrix(K, n, 0)).dimensions(), A.solve_left(matrix(K, 0, n)).dimensions(),
              matrix(K, [[0] * n] * n).solve_right(matrix(K, n, 0)).dimensions())

# -- the left eigenmatrix: P A = D P, rows of length 1
for rows in [[[1]], [[1, 2], [3, 4]], [[0, 1], [-1, 0]], [[4, 1], [2, 3]]]:
    A = matrix(RDF, rows)
    D, P = A.eigenmatrix_left()
    # (D: Sage's is a sparse matrix over CDF, sagebrush's dense over P's field, as eigenmatrix_right's)
    print(P.parent(), [r10(D[i, i]) for i in range(D.nrows())], rounded(P),
          far(P * A, D * P) < 1e-12, all(abs(sqrt(sum(abs(complex(x))**2 for x in r)) - 1) < 1e-12 for r in P.rows()))
