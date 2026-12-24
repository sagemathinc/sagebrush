# Matrices and vectors of polynomials beside numbers, and fractions over SR['t'] beside other polynomials.
def T(n, f):
    try: r = str(f()).replace("\n", ";")
    except Exception as e: r = type(e).__name__
    print(n, r)
S = SR['t']; t = S.gen(); u = GF(5)['t'].gen(); z = ZZ['t'].gen(); w = Zmod(6)['t'].gen(); F.<a> = GF(9); K.<r> = QuadraticField(2); A, B = F['X,Y'].gens(); X, Y = QQ['X,Y'].gens(); x, m = SR.var('x'), SR.var('t')
for i, v in enumerate([vector([t, t + 1]), vector([t, 1])]):
    T(("vector", i), lambda: v + t); T(("vector", i, "left"), lambda: t + v); T(("vector", i, "-"), lambda: v - t); T(("vector", i, "- left"), lambda: t - v); T(("vector", i, "*"), lambda: (t*v, v*t))
P = [(matrix([[u, 1]]), GF(5)(2)), (matrix([[A, B]]), a), (matrix([[w, 1]]), Mod(5, 6)), (matrix([[z, 1]]), GF(5)(2)), (matrix([[1/u, 1]]), GF(5)(2)), (vector([u, 1]), GF(5)(2)), (vector([1/u, 1]), GF(5)(2)), (matrix(SR, [[1, 2]]), GF(5)(2)), (matrix(RR, [[1, 2]]), GF(5)(2))]
for i, (M, c) in enumerate(P):
    T((i, "*"), lambda: M*c); T((i, "left"), lambda: c*M)
N = matrix([[u, 1], [u^2, u + 2]])
T("==", lambda: (N == r, r == N, N != r, r in [N], matrix([[z, 0], [0, z]]) == r, matrix([[z, 1], [z, 1]]) == 2))
f = 1/t
for n, o in [("XY", X + Y), ("ZZ", ZZ['X,Y'].gen(0) + 1), ("u", QQ['u'].gen() + 1), ("K", K['u'].gen()), ("constant", QQ['u'](3)), ("GF(5)", GF(5)['u'].gen()), ("series", QQ[['w']].gen())]:
    for k, g in [("*", lambda: f*o), ("left", lambda: o*f), ("+", lambda: f + o), ("-", lambda: o - f), ("/", lambda: o/f)]: T((n, k), g)
V = [vector([f, t]), vector(SR, [1, 2]), vector([x, m]), vector([X, Y]), vector([QQ['u'].gen(), 1]), vector(QQ, [1, 2])]
M = [matrix([[f, 1], [t, 2]]), matrix(SR, [[1, 2], [3, x]]), matrix([[X, Y], [1, X]]), matrix(QQ, [[1, 2], [3, 4]])]
for i, v in enumerate(V[1:]):
    T((i, "vectors"), lambda: (V[0] + v, v - V[0], v + V[0])); T((i, "times"), lambda: (v*M[0], M[0]*v))
    if i != 1: T((i, "dot"), lambda: (V[0]*v, v*V[0]))
for i, N in enumerate(M[1:]): T((i, "matrix"), lambda: (V[0]*N, N*V[0])); T((i, "matrices"), lambda: (M[0]*N, N*M[0], M[0] + N))
