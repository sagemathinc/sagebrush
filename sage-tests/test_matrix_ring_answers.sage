# Matrices and vectors, wrong answers against Sage 10.10: ranks of rounded
# matrices, solutions in the ring, blocks of polynomials, eigenspaces over
# QQbar and number fields, numbers of a lower precision, and small ones.
def p(n, f):
    try: print(n, '|', str(f()).replace('\n', ' '))
    except Exception as e: print(n, '|', type(e).__name__)

# ranks: the last row doubles the first
D = [[-2, 0, -4, 0], [4, 4, -2, 3], [-3, 4, -1, 0], [-4, 0, -8, 0]]
for K in (RR, CC, RealField(80), ComplexField(80), RealField(20), ComplexField(200)):
    p('rank %r' % K, lambda: (matrix(K, D).rank(), matrix(K, D).transpose().rank(), matrix(K, 2, 3).rank(), matrix(K, 0, 3).rank()))
p('rank complex', lambda: (matrix(CC, [[1, I], [I, -1]]).rank(), matrix(CC, [[1, I], [I, 1]]).rank(), matrix(CC, [[0, 1, I], [0, I, -1]]).pivots()))

# solutions in the ring of polynomials
t = polygen(QQ, 't'); w = polygen(GF(5), 'w'); z = polygen(ZZ, 'z')
for A, b in (([[t]], [1]), ([[t]], [t^2]), ([[t, 0], [0, 1]], [t, 1]), ([[t, t]], [1]), ([[t, t^2 + 1]], [1]), ([[t^2, t^3 + t]], [t]),
             ([[t^2, t^3 + t]], [1]), ([[t, 1], [t^2, t]], [1, t]), ([[t, 1], [t^2, t]], [1, 2]), ([[w, 1]], [3]), ([[w, w^2]], [3]), ([[z]], [1]), ([[z]], [2*z])):
    A = matrix(A); b = vector(b)
    def solve(extend):
        x = A.solve_right(b, extend=extend)
        return A*x == b, x.base_ring()
    p('solve %s = %s' % (A.list(), b), lambda: solve(False))
    p('solve over fractions %s = %s' % (A.list(), b), lambda: solve(True))

# maxspin with an integral seed
for n, A, v in ((4, [[0, 1], [1, 0]], [1, 3]), (4, [[0, 1], [1, 0]], [1, 2]), (4, [[1, 0], [0, 1]], [2, 0]), (6, [[0, 1], [1, 1]], [1, 0]),
                (6, [[2, 0], [0, 3]], [1, 1]), (9, [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [1, 1, 4]), (8, [[3, 0], [0, 5]], [1, 1]), (5, [[0, 1], [1, 0]], [1, 4])):
    p('maxspin mod %d %s' % (n, v), lambda: matrix(Zmod(n), A).maxspin(vector(v)))
p('maxspin over Z/4', lambda: matrix(Zmod(4), [[0, 1], [1, 0]]).maxspin(vector(Zmod(4), [1, 2])))

# eigenspaces over QQbar and over number fields
for A in (matrix([[0, -1], [1, 0]]), matrix(QQ, [[0, 2], [1, 0]]), matrix([[2, 0], [0, 2]]), matrix(QQ, [[0, 2, 0], [1, 0, 0], [0, 0, 3]])):
    for form in ('all', 'galois'):
        def spaces():
            S, T = [[E for _, E in M.eigenspaces_right(format=form)] for M in (A, copy(A))]
            return [(E.dimension(), E.gen().parent() == E, E.basis_matrix().base_ring(), E.base_ring()) for E in S], [[E == F for F in T] for E in S]
        p('eigenspaces %s %s' % (form, A.list()), spaces)

# blocks
B = matrix([[2]]); P = matrix([[t]]); Q = matrix([[t, 1], [0, t]])
for n, g in (('QQ(0)', [[B, QQ(0)], [0, B]]), ('0', [[B, 0], [0, B]]), ('QQ(1)', [[B, QQ(1)], [0, B]]), ('1/2', [[B, 1/2], [0, B]])):
    p('blocks with %s' % n, lambda: (block_matrix(g).base_ring(), block_matrix(g).is_invertible()))
for n, g in ((1, [[P]]), (2, [[P, 0], [0, P]]), (3, [[P, matrix([[1/2]])]]), (4, [[P, B], [1, P]]), (5, [[Q, 0], [t, Q]]), (6, [[P, x]]), (7, [[P, matrix(GF(5), [[1]])]]),
             (8, [[P, matrix(RR, [[1]])]]), (9, [[P, polygen(QQ, 'u')]]), (10, [[matrix([[w]]), matrix(GF(5), [[3]])]]), (11, [[matrix([[QQ['a, b'].gen(0)]]), 2]]),
             (12, [[matrix([[1/t]]), P]]), (13, [[matrix([[z]]), matrix([[1/2]])]])):
    p('polynomial blocks %d' % n, lambda: (block_matrix(g).base_ring(), block_matrix(g).list(), block_matrix(g).subdivisions(), block_matrix(g, subdivide=False).dimensions()))
p('block_diagonal', lambda: block_diagonal_matrix([P, Q]).base_ring())

# a number of another real or complex field
fields = (RealField(20), RR, RDF, RealField(80), CC, CDF, ComplexField(80))
short = lambda K: str(K).replace(' bits of precision', '').replace(' Field', '')
for K in fields:
    for c in [L(3) for L in fields] + [float(1.5), complex(1, 2)]:
        M = matrix(K, [[2]]); v = vector(K, [2])
        p('%s with %s' % (short(K), type(c).__name__ if type(c) in (float, complex) else short(parent(c))), lambda: sorted({short(u.base_ring()) for u in (M*c, c*M, M/c, M + c, c - M, v*c, c*v, v/c)}))
p('over', lambda: [(short((c/M).base_ring()), (c/M)*M == c) for c in (RR(1), RealField(20)(1), RealField(90)(1)) for M in (matrix(RealField(80), [[2, 0], [0, 4]]), matrix(RDF, [[2, 0], [0, 4]]))])
p('zero of a lower precision', lambda: matrix(RealField(80), [[1, 2]]) + RR(0)); p('zero', lambda: matrix(RealField(80), [[1, 2]]) + 0)
p('bits', lambda: ((matrix(RealField(80), [[2^54 + 1]])*RR(1))[0, 0] - 2^54, (matrix(RealField(80), [[2^54 + 1]])*RealField(90)(1))[0, 0] - 2^54))

# comparisons
R = PowerSeriesRing(QQ, 's'); s = R.gen()
for v in (vector(R, [0]), vector(R, [0, 0]), vector(R, [s, 0]), vector(R, [])):
    p('series %s' % v, lambda: (v == 0, v != 0, 0 == v, v == 1, v.is_zero()))
for M in (matrix([[1]]), matrix(QQ, [[1, 0], [0, 1]]), matrix(SR, [[1]]), matrix([[1, 2]]), matrix(QQ, [[1/2]])):
    p('CDF %s' % M.list(), lambda: [(M == c, c == M, M != c, c != M) for c in (CDF(1), CDF(1/2), CDF(I))])
p('orders', lambda: (matrix([[1, 2]]) < matrix([[1, 3]]), matrix([[1, 2]]) >= matrix(QQ, [[1/2, 3]]), matrix([[1]]) <= matrix([[1]])))
p('orders of shapes', lambda: matrix([[1]]) < matrix([[2, 3]])); p('orders of degrees', lambda: vector([1]) < vector([1, 2]))

# entries by position, empty matrices, powers, bases
for K in (GF(5), RDF, QQ, Zmod(6)):
    p('dict %s' % K, lambda: (MatrixSpace(K, 1, 2)({(0, 0): 1}).list(), MatrixSpace(K, 2, 2)({}).list(), MatrixSpace(K, 2, 2)({(1, 0): 7}).list()))
for K in (ZZ, QQ, SR, GF(5)):
    p('empty %s' % K, lambda: (matrix(matrix(K, 0, 2)).dimensions(), matrix(K, matrix(K, 0, 2)).dimensions(), matrix(K, 2, 0, {}).dimensions(), matrix(K, 2, 0).row(0).base_ring()))
    p('not square %s' % K, lambda: matrix(K, [[1, 2]])^0); p('one %s' % K, lambda: MatrixSpace(K, 1, 2).one())
    p('one row of two %s' % K, lambda: matrix(K, 2, [[1]])); p('two rows of two %s' % K, lambda: matrix(K, 2, [[1], [2]]).list())
p('empty, called', lambda: P[:0, :](t=2).dimensions())
for K in (ZZ, QQ):
    S = MatrixSpace(K, 1)
    p('basis %s' % K, lambda: S.basis()[1, 0]); p('immutable %s' % K, lambda: (S.zero().is_immutable(), S.basis()[0, 0].is_immutable(), S(0).is_immutable()))
M = matrix([[1, 2], [3, 4]])
p('ranges', lambda: (M[range(1), :], M[:, range(1, 2)], M[range(2), range(1)]))
p('infinite', lambda: matrix(RDF, [[float('inf')]]).det()); p('NaN', lambda: matrix(RDF, [[float('nan'), 1], [1, 2]]).det())
p('infinite 4', lambda: (lambda A: (A.__setitem__((0, 0), float('inf')), A.det())[1])(identity_matrix(RDF, 4))); p('infinite complex', lambda: matrix(CDF, [[float('inf'), 1], [1, 2]]).det())
def lines(A):
    A.subdivide([1], [1, 2]); return A.transpose().subdivisions(), transpose(A).subdivisions()
p('lines', lambda: [lines(identity_matrix(K, 3)) for K in (ZZ, QQ, SR, GF(5))])

print("-- directed rounding")
name = lambda P: (P.precision(), P.rounding_mode() if "rounding" in str(P) else "")
for r in ['RNDN', 'RNDU', 'RNDD', 'RNDZ']:
    F = RealField(80, rnd=r); M = matrix(F, [[2^54 + 1]]); v = vector(F, [2^54 + 1])
    for c in [RR(1), RDF(1), CC(1)] + [RealField(m, rnd=s)(1) for m in [60, 80, 100] for s in ['RNDN', 'RNDU', 'RNDD', 'RNDZ']]:
        N = M*c
        p(r, lambda: (name(N.base_ring()), N[0, 0] - 2^54, [name(P) for P in [(c*M).base_ring(), (M + c).base_ring(), (M/c).base_ring(), (v*c).base_ring()]]))

print("-- a pivot lost by rounding")
for m in [20, 53, 80]:
    n = 2^(m//2 + 2); A = matrix(ComplexField(m), [[n, n - 1, 0], [n - 1, n - 2, 1]]); k = A.right_kernel()
    p(m, lambda: (A.rank(), A.pivots(), k.dimension(), (A*k.basis_matrix().T).is_zero()))

print("-- basis keys, entries by position, matrices without rows")
B = MatrixSpace(ZZ, 2).basis()
for key in [(1, 0), (QQ(1), 0), (1.0, False), (1/2, 0), (2, 0), (-1, 0), (0,)]:
    p(key, lambda: B[key].list())
for R in [ZZ, QQ, GF(5), Zmod(4), GF(4, 'z'), RDF, QQbar]:
    p(R, lambda: [MatrixSpace(R, 2)(d).list() for d in [{(1, 0): 1, (-1, 0): 0}, {(1, 0): 1, (-1, 0): 3}, {(-1, 0): 0, (1, 0): 1}, {}]])
    p(R, lambda: [matrix(T, matrix(R, 0, 3)).dimensions() for T in [ZZ, QQ, GF(5), RR, SR, R]] + [matrix(matrix(R, 0, 3)).dimensions()])
