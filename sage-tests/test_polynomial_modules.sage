# Submodules of R^m, syzygies and free resolutions over K[x, y, ..] (design/polynomial-modules.md).
# The checks don't use the code that made the resolution: products of the maps, dimensions counted from the leading
# monomials of the ordinary Groebner basis, ranks at points.
from itertools import product, combinations_with_replacement

def dimension(I, d):
    "dim (R/I)_d, counted from leading monomials"
    lead = [tuple(g.lm().exponents()[0]) for g in I.groebner_basis() if g != 0]
    n = I.ring().ngens()
    def monomials(n, d):
        if n == 1:
            yield (d,)
        else:
            for a in range(d + 1):
                for e in monomials(n - 1, d - a):
                    yield (a,) + e
    return sum(1 for e in monomials(n, d) if not any(all(a <= b for a, b in zip(m, e)) for m in lead))

def check(name, I, bettis=None):
    F, n = I.graded_free_resolution(), I.ring().ngens()
    k = len(F)
    faults = []
    if any(F.matrix(i) * F.matrix(i + 1) != 0 for i in range(1, k)):
        faults.append('product')
    if any(c != 0 and c.is_constant() for i in range(2, k + 1) for c in F.matrix(i).list()):
        faults.append('unit')
    if I.ring().ideal(F.matrix(1).list()) != I:
        faults.append('ideal')
    top = max([max(F.betti(i)) for i in range(k + 1)]) + 2
    for d in range(top):
        s = sum((-1)^i * m * binomial(d - a + n - 1, n - 1) for i in range(k + 1) for a, m in F.betti(i).items() if d >= a)
        if s != dimension(I, d):
            faults.append((d, s, dimension(I, d)))
    ranks = [F[i].rank() for i in range(k + 1)]
    if bettis is not None and ranks != bettis:
        faults.append('ranks')
    print(name, ranks, F.betti(k), faults or 'ok')

R.<a,b,c,d> = QQ[]
# by hand: the minors of codimension 2 have the matrix itself as relations (Hilbert and Burch); for I and J without a common zero
# I meet J = I*J has the tensor product of the two resolutions, 2*2 generators, 2 + 2 relations, 1 of degree 2 + 3
A = matrix(R, [[a, b + c, d], [b - 2*d, c, a + 3*d]])
check('minors of linear forms', R.ideal([A[0, i] * A[1, j] - A[0, j] * A[1, i] for i, j in ((0, 1), (0, 2), (1, 2))]), [1, 3, 2])
check('line and conic', R.ideal(a, b).intersection(R.ideal(c, a*b + d^2)), [1, 4, 4, 1])
check('Koszul', R.ideal(a, b, c, d), [1, 4, 6, 4, 1])
check('two lines', R.ideal(a, b).intersection(R.ideal(c, d)), [1, 4, 4, 1])
check('regular sequence', R.ideal(a^2 + b*c, b^3 - 2*c*d^2, c^2 + 3*d^2), [1, 3, 3, 1])
check('with redundant generators', R.ideal(a^2, a*b, a^2 + 5*a*b, a^3, b^2*a), [1, 2, 1])
check('fractions', R.ideal(a^2/3 + b*c/7, a*b/2 - 5*c*d))
check('square of the maximal ideal', R.ideal(a, b, c, d)^2, [1, 10, 20, 15, 4])
for K in (GF(2), GF(32003), GF(4, 'z'), QuadraticField(-1, 'i')):
    S = PolynomialRing(K, 3, 'x'); x = S.gens(); t = K.gen() if K.degree() > 1 else K(1)
    check(K, S.ideal(x[0]^2 + t*x[1]*x[2], x[0]*x[1] + x[2]^2, x[1]^2 - t*x[0]*x[2]))
S = PolynomialRing(QQ, 6, 'x'); x = S.gens()
M = [x[0]*x[4] - x[1]*x[3], x[0]*x[5] - x[2]*x[3], x[1]*x[5] - x[2]*x[4]]
check('2 by 2 minors of a 2 by 3 matrix', S.ideal(M), [1, 3, 2])

# without a grading: the complex is split exact at every point that isn't a zero
def affine(name, I, q):
    F, S = I.free_resolution(), I.ring()
    k, faults = len(F), 0
    D = [F.matrix(i) for i in range(1, k + 1)]
    bad = sum(1 for i in range(k - 1) if D[i] * D[i + 1] != 0)
    units = sum(1 for A in D[1:] for c in A.list() if c != 0 and c.is_constant())
    points = 0
    for p in product(range(q), repeat=S.ngens()):
        p = [GF(q)(v) for v in p]
        if all(g(*p) == 0 for g in I.gens()):
            continue
        points += 1
        r = [matrix(GF(q), A.nrows(), A.ncols(), [c(*p) for c in A.list()]).rank() for A in D] + [0]
        faults += r[0] != 1 or any(r[i] + r[i + 1] != D[i].ncols() for i in range(k))
    print(name, F, 'ok' if not (bad or units or faults) and k <= S.ngens() and S.ideal(D[0].list()) == I else (bad, units, faults), points)
S.<x,y,z> = GF(5)[]
affine('complete intersection', S.ideal(x*y - 1, x*z - y, y^2 - z), 5)
affine('space curve', S.ideal(y - x^2, z - x^3, x*z - y^2), 5)
affine('points', S.ideal(x^2 - x, x*y, y^2 - y, z*x - x, z*y, z^2 - z), 5)
affine('line and point', S.ideal(x*(x - 1), x*(y - 2), y*(x - 1), y*(y - 2), z*x - x), 5)
affine('unit ideal', S.ideal(x, x - 1), 5)

# syzygies
R.<x,y,z> = QQ[]
for G in ([x, y, z], [x^2 - y, x*y - z, y^2 - x*z], [x, 0, x*y], [x + 1, x + 1], [3*x, 2*x], [x]):
    A = R.ideal(G).syzygy_module()
    print(A.nrows(), (A * vector(R, G)).is_zero())
print(R.ideal(R(0)).syzygy_module(), R.ideal(x, y).syzygy_module(), R.ideal(3*x, 2*x).syzygy_module())
print(R.ideal(R(0)).free_resolution(), '|', R.ideal(R(1)).free_resolution(), '|', R.ideal(R(1)).graded_free_resolution())
# the relations follow from those computed: every Koszul relation is in the module of the rows
G = [x^2 + y, x*y - z^2, y^3 + 1]
A = R.ideal(G).syzygy_module(); M = (R^3).submodule(A.rows())
print(vector(R, [G[1], -G[0], 0]) in M, vector(R, [G[2], 0, -G[0]]) in M, vector(R, [0, G[2], -G[1]]) in M, vector(R, [1, 0, 0]) in M)
L.<u,v> = PolynomialRing(QQ, order='lex')
print(L.ideal(u^2 - v, u*v).syzygy_module() * vector(L, [u^2 - v, u*v]), L.ideal(u^2, u*v).graded_free_resolution())

# the Koszul complex and the general way give the same degrees
import _sage_poly_modules as pm
g = [x^2 - y*z, y^3 + 2*x*z^2, z^2 + x*y]
F = R.ideal(g).graded_free_resolution()
koszul, pm._koszul = pm._koszul, lambda *a: False
G = R.ideal(g).graded_free_resolution(); pm._koszul = koszul
print(F, repr(F) == repr(G), F.matrix(2) == G.matrix(2), G.matrix(1) * G.matrix(2) == 0, G.matrix(2) * G.matrix(3) == 0)

# modules
V = R^2
print(V, V.rank(), V.gens(), V == FreeModule(R, 2), V == vector(R, [x, y]).parent(), V == R^3)
M = V.submodule([[x, y], [0, y^2]]); print(M)
print(vector(R, [x^2, x*y]) in M, vector(R, [1, 0]) in M, vector(R, [x, y + 2*y^2]) in M, vector(QQ, [0, 0]) in M, [x, y] in M, vector(R, [x]) in M)
print(M == V.submodule([[x, y + y^2], [0, -y^2], [x^2, x*y]]), M == V.submodule([[x, y]]), M <= V, V.submodule(V) == V, M == V, V == V.submodule([[1, x], [0, 1]]), V == M, V.submodule([]) <= M)
print(M([x^2, x*y]), M.zero() in M.zero_submodule(), (M + V.submodule([[1, 0]])).groebner_basis())
print(M.free_resolution(), '|', M.graded_free_resolution(), '|', V.submodule([[x, y], [y, x]]).graded_free_resolution(shifts=[1, 1]))
for f in (lambda: M([1, 0]), lambda: V([x]), lambda: R.ideal(x^2 - y).graded_free_resolution(), lambda: R.ideal(x).free_resolution('best'),
          lambda: ZZ['s,t'].ideal(2).syzygy_module(), lambda: R.ideal(x).graded_free_resolution(shifts=[1, 2]),
          lambda: R.ideal(x).graded_free_resolution(degrees=[1, 0, 1]),
          lambda: PolynomialRing(QQ, 's,t', order='neglex').ideal(1).free_resolution()):
    try:
        print(f())
    except (TypeError, ValueError, NotImplementedError) as e:
        print(type(e).__name__, e)

# weights: x^2 - y^3 is homogeneous for deg x = 3, deg y = 2
F = R.ideal(x^2 - y^3, y*z - x).graded_free_resolution(degrees=[3, 2, 1]); print(F, F.matrix(1) * F.matrix(2))
