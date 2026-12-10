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
# right-hand sides: test_numeric_lu_solve.deviations.md)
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

# -- singular and rank-deficient RealField matrices: Sage's determinant (the cofactor formula to 3 x 3,
# then the division-free characteristic polynomial) and its elimination (scaled partial pivoting: the
# entry largest relative to its row's largest, the first on ties; a residue is a pivot), exactly
RU, RD = RealField(53, rnd='RNDU'), RealField(53, rnd='RNDD')
R64 = RealField(64)
FIELDS = [("RU", RU), ("RD", RD), ("R64", R64), ("R100", RealField(100)), ("RZ64", RealField(64, rnd='RNDZ'))]
SING = [[[7, 7], [7, 7]], [[41, 41], [41, 41]], [[1, 2, 3], [4, 5, 6], [7, 8, 9]], [[0.1, 0.2], [0.3, 0.6]],
        [[41] * 4] * 4, [[7] * 5] * 5, [[1, 2, 3, 4], [2, 3, 4, 5], [0.1, 0.7, 0.3, 1], [7, 7, 7, 7]],
        [[0.1, 0.2, 0.3, 0.4], [1, 3, 5, 7], [0.3, 0.1, 0.7, 1.1], [1/3, 2/3, 1, 1/7]],
        [[0.1, 0.2, 0.3], [1/3, 5, 7], [0.3, 0.1, 1/7]]]
for kn, K in FIELDS:
    for k, rows in enumerate(SING):
        A = matrix(K, rows)
        # (a nonsingular one's determinant is the multiprecision core's, correctly rounded, where Sage's
        # own arithmetic is not)
        show("det %s %d" % (kn, k), lambda: A.det() if k < 7 else r10(A.det()))
        show("rank %s %d" % (kn, k), lambda: A.rank())
        if k in [0, 1, 2, 8]:
            # (a nonsingular one is the multiprecision core's, to within units in the last place)
            show("inverse %s %d" % (kn, k), lambda: A.inverse().list() if k < 8 else [r10(c) for c in A.inverse().list()])
            show("echelon %s %d" % (kn, k), lambda: A.echelon_form().list())
show("det 5x5", lambda: matrix(R64, 5, 5, range(1, 26)).det())
show("det 13x13", lambda: matrix(R64, 13, 13, range(1, 170)).det() == 0)
show("det 4x4", lambda: matrix(R64, 4, 4, range(1, 17)).det())
show("det 2^-110", lambda: matrix(R64, [[2^-110, 1], [2^-80, 2^-80]]).det())
show("inverse 2^-110", lambda: matrix(R64, [[2^-110, 1], [2^-80, 2^-80]]).inverse().list())
ECH = [[[1, 1], [41, 41]], [[41, 41], [1, 1]], [[1, 3], [3, 9]], [[1, 1, 100], [2, 1, 1]], [[3, 10], [2, 1]],
       [[-1, 2, -1, -1, -2], [3, -3, 2, -2, 2], [2, -1, 0, -2, 2], [-0.1, 0.2, -0.1, -0.1, -0.2]],
       [[0, -1, -1], [-3, 2, 2], [0, -3, -3]]]
for k, rows in enumerate(ECH):
    for kn, K in [("R64", R64), ("RU", RU), ("RR", RR)]:
        A = matrix(K, rows)
        print("echelon", kn, k, A.rank(), A.echelon_form().list(), A.right_kernel().dimension())
print("RDF echelon", matrix(RDF, [[1, 1], [41, 41]]).echelon_form().rows(), matrix(RDF, [[41, 41], [1, 1]]).echelon_form().rows())
# consistent systems, any rounding
for kn, K in [("RU64", RealField(64, rnd='RNDU')), ("RU", RU), ("R64", R64), ("RD80", RealField(80, rnd='RNDD'))]:
    show("tall %s" % kn, lambda: matrix(K, [[1], [3]]).solve_right(vector(K, [1, 3])))
    show("tall2 %s" % kn, lambda: matrix(K, [[3], [1]]).solve_right(vector(K, [3, 1])))
    show("wide %s" % kn, lambda: matrix(K, [[1, 1], [3, 3]]).solve_right(vector(K, [1, 3])))
    show("square %s" % kn, lambda: matrix(K, [[2, 0], [0, 0]]).solve_right(vector(K, [1, 0])))
    show("tall left %s" % kn, lambda: matrix(K, [[1, 3]]).solve_left(vector(K, [1, 3])))
show("graded solve", lambda: matrix(R64, [[2^-110, 1], [2^-80, 2^-80]]).solve_right(vector(R64, [1, 0])))
show("3x3 solve", lambda: [r10(c) for c in matrix(R64, [[0.1, 0.2, 0.3], [1/3, 5, 7], [0.3, 0.1, 1/7]]).solve_right(vector(R64, [1, 2, 3]))])

# -- a real matrix against a complex right-hand side: solved over the complex field
show("RDF CDF right", lambda: matrix(RDF, [[1]]).solve_right(vector(CDF, [1])).parent())
show("RDF CDF left", lambda: matrix(RDF, [[1]]).solve_left(vector(CDF, [1])).parent())
for K, L in [(RDF, CDF), (RR, CDF), (RDF, CC), (RealField(100), CDF)]:
    A = matrix(K, [[2, 1], [1, 3]])
    x = A.solve_right(vector(L, [1 + I, 2]))
    y = A.solve_left(vector(L, [1 + I, 2]))
    X = A.solve_right(matrix(L, [[1 + I, 0], [2, I]]))
    Y = A.solve_left(matrix(L, [[1 + I, 0], [2, I]]))
    print(K, L, x.parent().base_ring(), y.parent().base_ring(), X.parent().base_ring(), Y.parent().base_ring())
    print([r10(c) for c in x], [r10(c) for c in y], [r10(c) for c in X.list()], [r10(c) for c in Y.list()])

# -- directed roundings of two precisions: the lower one, the left one on a tie
F = [("RU53", RU), ("RU24", RealField(24, rnd='RNDU')), ("R24", RealField(24)), ("RD53", RD), ("RR", RR),
     ("RDF", RDF), ("RD100", RealField(100, rnd='RNDD')), ("RZ64", RealField(64, rnd='RNDZ'))]
for an, KA in F:
    for bn, KB in F:
        if an == bn or (an in ["RR", "RDF", "R24"] and bn in ["RR", "RDF", "R24"]):
            continue
        A = matrix(KA, [[3]])
        print(an, bn, A.solve_right(vector(KB, [1])).parent().base_ring(), A.solve_left(vector(KB, [1])).parent().base_ring() ==
              A.solve_right(matrix(KB, [[1]])).parent().base_ring(), r10(A.solve_right(vector(KB, [1]))[0]))
print(matrix(RU, [[3]]).solve_right(vector(RealField(24, rnd='RNDU'), [1])))

# -- an exact right-hand side with no rows or columns
for kn, K in [("RDF", RDF), ("RR", RR), ("R64", R64)]:
    show("solve_left 0 x 1 %s" % kn, lambda: matrix(K, [[1]]).solve_left(matrix(QQ, 0, 1)).dimensions())
    show("solve_right 1 x 0 %s" % kn, lambda: matrix(K, [[1]]).solve_right(matrix(QQ, 1, 0)).dimensions())
    show("solve_left 0 x 2 %s" % kn, lambda: matrix(K, [[1, 2], [3, 4]]).solve_left(matrix(ZZ, 0, 2)).dimensions())
    show("solve_left bad %s" % kn, lambda: matrix(K, [[1]]).solve_left(matrix(QQ, 0, 2)))

# -- RDF and CDF LU take no arguments; a subnormal complex pivot
for K in [RDF, CDF]:
    show("LU pivot=None %s" % K, lambda: matrix(K, [[1]]).LU(pivot=None))
    show("LU format=plu %s" % K, lambda: matrix(K, [[1]]).LU(format='plu'))
    show("LU positional %s" % K, lambda: matrix(K, [[1]]).LU(None))
show("LU exact pivot=None", lambda: matrix(GF(7), [[1, 2], [3, 4]]).LU(pivot=None, format='plu')[2].rows())
show("LU exact positional", lambda: matrix(GF(7), [[1, 2], [3, 4]]).LU('nonzero')[2].rows())
show("LU RR", lambda: matrix(RR, [[1]]).LU(pivot=None))
import math
x = CDF('1e-310')
for rows in [[[x, 0], [x, 1]], [[CDF(1e-310, 1e-310), 0], [x, 1]], [[CDF(0, 1e-310), 0], [x, 1]]]:
    P, L, U = matrix(CDF, rows).LU()
    # (Sage leaves L[1, 0] unscaled, 1e-310: test_numeric_lu_solve.deviations.md; finite either way)
    print(P.rows(), all(math.isfinite(complex(z).real) and math.isfinite(complex(z).imag) for z in L.list() + U.list()),
          r10(U[1, 1]))

# -- eigenmatrix errors
for K in [RDF, CDF]:
    for M in [matrix(K, [[1, 2]]), matrix(K, [[float('nan')]]), matrix(K, [[float('inf')]]), matrix(K, 0, 0)]:
        show("eigenmatrix_left %s %s" % (K, M.dimensions()), lambda: M.eigenmatrix_left())
        show("eigenmatrix_right %s %s" % (K, M.dimensions()), lambda: M.eigenmatrix_right())

# -- a determinant the multiprecision core calls numerically singular: Sage's division-free arithmetic
# at every size; Sagebrush's to 24 x 24, then the exact determinant rounded once (the cycle with a tiny
# corner was 0 past 12 x 12)
def cycle(K, n, c):
    A = matrix(K, n, n)
    for i in range(n - 1):
        A[i, i + 1] = 1
    A[n - 1, 0] = c
    return A
for kn, K in [("R64", R64), ("RU", RU), ("RD", RD), ("R100", RealField(100))]:
    for n in [4, 12, 13, 14, 24, 25, 30]:
        for c in [2^-100, -3 * 2^-90]:
            A = cycle(K, n, K(c))
            show("cycle det %s %d %s" % (kn, n, c), lambda: (A.det().exact_rational(), A.is_invertible()))
for n in [13, 16, 24]:
    show("range det %d" % n, lambda: matrix(R64, n, n, range(1, n * n + 1)).det())
show("all-41 RU 7", lambda: (matrix(RU, 7, 7, [41] * 49).det(), matrix(RU, 7, 7, [41] * 49).is_invertible()))
# (past 24 x 24 a singular matrix's determinant is its exact 0, where Sage's is rounding noise:
# test_numeric_lu_solve.deviations.md; this one is 0 in both)
show("range det 25", lambda: matrix(R64, 25, 25, range(1, 626)).det() == 0)
