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
# (a vector over Frac(SR[t]) equals the symbolic one; one ring for the whole matrix; a number of a field with an embedding beside a symbolic matrix)
W = S.fraction_field()
T("fractions ==", lambda: (vector(W, [1, 2]) == vector(SR, [1, 2]), vector(SR, [1, 2]) == vector(W, [1, 2]), 0*vector([1/t, t]) == vector(SR, [0, 0]), vector(W, [x, 2]) == vector(SR, [x, 2]), vector(W, [x, 2]) != vector(SR, [x, 3]), vector(W, [1, 2]) in [vector(SR, [1, 2])], matrix(SR, [[1, 2], [3, 4]])*vector(W, [1, 1]) == vector(SR, [3, 7]), vector(W, []) == vector(SR, []), vector([1/u, 1]) == vector(SR, [1, 1]), f*vector([1, 1]) == vector([1/m, 1/m])))
for i, (M, c) in enumerate([(matrix([[w, 1]]), Mod(2, 4)), (matrix([[w, 2]]), Mod(3, 4)), (matrix([[1/GF(3)['t'].gen(), 1]]), Mod(5, 12)), (matrix([[u, 1]]), Mod(3, 10)), (matrix([[z, 7]]), Mod(3, 4)), (matrix([[z, 1]]), QuadraticField(-1, 'i').primes_above(5)[0].residue_field()(3)), (matrix([[X, Y]]), t), (vector([X, Y]), t), (vector([K['X,Y'].gen(0), 1]), t)]):
    T((i, "ring", "*"), lambda: M*c); T((i, "ring", "left"), lambda: c*M)
for i, (e, y) in enumerate([(sqrt(2), r), (-sqrt(2), r), (I, QuadraticField(-1, 'i').gen()), (exp(2*pi*I/5), CyclotomicField(5).gen()), (sqrt(2) + 1, r + 1), (sqrt(3), r), (x, r)]): T((i, "symbolic =="), lambda: (matrix(SR, [[e]]) == y, y == matrix(SR, [[e]]), matrix(SR, [[e, 0], [0, 1]]) == y))
