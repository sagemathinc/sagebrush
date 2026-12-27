# Standard bases in local term orders, and the ring of a block matrix (the
# review of #22740).  Every row is an answer or an error class of Sage 10.10.
def row(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
# a nonunit constant is not a unit of the localization
for K in (ZZ, Zmod(4), Zmod(9)):
    R = PolynomialRing(K, 'x,y', order='neglex'); x, y = R.gens(); n = 2 if K is not Zmod(9) else 3
    row("%s units" % K, lambda: [list(R.ideal(g).groebner_basis()) for g in ([x + 1], [y + 1, x], [R(1)], [x + x*y], [x, x^2], [x, y], [n*x], [n*x, x^2], [R(n)], [R(0)])])
    row("%s equal" % K, lambda: (R.ideal(n) == R.ideal(1), R.ideal(x, x*y) == R.ideal(x), R.ideal(x + 1) == R.ideal(1)))
    row("%s dimension" % K, lambda: R.ideal(x).dimension())
    row("%s variety" % K, lambda: R.ideal(x, y).variety())
    row("%s vector space" % K, lambda: R.ideal(x, y).vector_space_dimension())
R = PolynomialRing(ZZ, 'x,y', order='neglex'); x, y = R.gens()
row("ZZ constants", lambda: [list(R.ideal(g).groebner_basis()) for g in ([x + 2], [-x - 2], [2 - x], [6*x + 4], [2*y + 4*x], [2 + x, y], [2, x], [2*x, y], [4*x, 2*x], [2*x*(1 + y)], [x - x^2])])
row("ZZ is_one", lambda: (R.ideal(x + 1).is_one(), R.ideal(2, x).is_one()))
Rg = PolynomialRing(ZZ, 'x,y'); row("ZZ, global order", lambda: Rg.ideal(Rg.gen(0)).dimension()); row("ZZ, global variety", lambda: Rg.ideal(Rg.gen(0)).variety())
# no variables
for K in (QQ, GF(5)):
    for order in ('neglex', 'negdegrevlex', 'degrevlex'):
        S = PolynomialRing(K, 0, 'x', order=order)
        row("no variables", lambda: [(I.dimension(), list(I.groebner_basis()), I.is_one()) for I in (S.ideal(S(1)), S.ideal(S(2), S(0)), S.ideal(S(0)))])
        row("no variables, variety", lambda: S.ideal(S(1)).variety())
# varieties: the dimension is checked first, then the order
for K in (QQ, CDF, QQbar):
    R = PolynomialRing(K, 'x,y', order='neglex'); x, y = R.gens()
    for i, g in enumerate(([x], [x*y], [x, y], [x - 1, y], [x*(x - 1), y], [R(0)], [x^2 - y^3])):
        row("variety over %s %s" % (K, i), lambda: R.ideal(g).variety())
R = PolynomialRing(CDF, 'x,y', order='neglex'); x, y = R.gens(); j = CDF(0, 1)
for g in ([x - j, y], [x - j*y, y], [j*x], [x*(x - j), y]):
    row("CDF", lambda: (R.ideal(g).dimension(), R.ideal(g).variety()))
row("CDF bases", lambda: [R.ideal(g).dimension() for g in ([x^2 + y^2, x - j*y], [x + j*y, x - j*y], [x*y, x - j])])
# standard bases: the division by a generator need not end
for order in ('neglex', 'negdegrevlex', 'negdeglex'):
    R = PolynomialRing(QQ, 'x,y', order=order); x, y = R.gens()
    for g in ([x - x^2, x^2], [x - x^2], [x - x*y], [x - x^2, y - y^2], [x^2 - y^3, x*y - y^4], [x^2 + y^2, x^3], [x + y + y^2, y + x^2],
              [y + x^3, x + y^2], [x^2 + x^3, y^2], [x*(x - 1), y*(x - 1)], [x + y^2, y^3], [x + 2*y, 3*y], [x*y, x^2*(1 + y), y^4]):
        J = R.ideal(g)
        row("%s %s" % (order, g), lambda: (list(J.groebner_basis()), J.dimension(), x^2 in J, x in J, x + x^2 in J, J == R.ideal([(1 + x)*h for h in g])))
    row("quotients", lambda: [R.ideal(g).vector_space_dimension() for g in ([x^2 - y^3, x*y - y^4], [x^2 + y^2, x^3], [x + y^2, y^3 - y^4], [x^2 - x^3, y^2 + x*y])])
    row("standard monomials", lambda: [sorted(map(str, R.ideal(g).normal_basis())) for g in ([x^2 - y^3, x*y - y^4], [x^2 + y^2, x^3])])
    row("reduce", lambda: [R.ideal(g).reduce(f) for g, f in (([x - x^2, y], x^3 + y), ([x^2 + y^2, x^3], x^2 + x*y), ([x^2 - y^3, x*y - y^4], x^2 + y^3), ([x], x*y + y), ([x^2 + y^2], x + y))])
    row("one", lambda: (R.ideal(x - 1, y).is_one(), R.ideal(x, y).is_one(), 1 in R.ideal((x - 1)*(y - 1), x*(x - 1))))
    row("elimination", lambda: [list(R.ideal(g).elimination_ideal(v).gens()) for g, v in (([x - 1, y], x), ([x*(y - 1), y^2], y))])
    row("intersection", lambda: (list(R.ideal(x*(y - 1)).intersection(R.ideal(y)).groebner_basis()), list(R.ideal(x*(y - 1)).quotient(R.ideal(x)).groebner_basis())))
    row("hash", lambda: hash(R.ideal(x - x^2)) == hash(R.ideal(x)))
R = PolynomialRing(GF(5), 'x,y,z', order='negdegrevlex'); x, y, z = R.gens()
row("GF(5)", lambda: [list(R.ideal(g).groebner_basis()) for g in ([x - x^2, y^2 + z^3, z^2], [x*y - z^3, x^2, y^2, z^4 + x*z^4], [x + y*z, y + x*z, z^3 - x*y])])
# blocks: only matrices, vectors (columns) and ring elements
A = matrix(QQ, [[1/2]]); B = matrix(ZZ, [[1]]); C = matrix(QQ, 3, 2, range(6))
def blk(*r):
    m = block_matrix([list(r)], subdivide=False)
    return m.list(), m.base_ring(), sorted(set(str(parent(v)) for v in m.list()))
for i, v in enumerate((Permutation([1]), Permutation([2, 1]), SymmetricGroup(3).gen(0), None, [1], (1,), {1: 2}, {1}, lambda t: t, Partition([1]))):
    row("no block %s" % i, lambda: blk(A, v)); row("no block first", lambda: blk(v, A))
v = vector(QQ, [7, 8, 9])
row("vectors", lambda: (blk(A, vector(ZZ, [2])), blk(C, v), blk(v, v, C), blk(v, 0*v)))
print(block_matrix([[C, v], [1, 0]]))
row("vector of another height", lambda: blk(A, v)); row("vector over GF(5)", lambda: blk(matrix(GF(5), [[2]]), vector(GF(5), [3])))
row("vector over GF(5) and QQ", lambda: blk(A, vector(GF(5), [3])))
# one parent for all entries
S = QQ['t']; t = S.gen(); g = GF(2)['t'].gen()
for r in ((A, g), (g, A), (A, t, g), (matrix(GF(2), [[1]]), t), (A, g, float(1)), (matrix(GF(2), [[1]]), pi), (matrix(SR, [[SR.var('w')]]), g)):
    row("no common parent", lambda: blk(*r))
row("symbolic", lambda: (blk(A, pi), blk(pi, A), blk(B, SR.var('u'), 3), blk(A, pi, t), blk(int(2), pi, A)))
m = block_matrix([[A, SR.var('u')], [pi, A]])
row("symbolic entries", lambda: (m[0, 0].parent(), m.row(0).base_ring(), m.column(1).base_ring(), m.det(), m.trace(), (m*m).base_ring(), (2*m).list()))
row("given ring", lambda: (block_matrix(QQ, [[A, B, 2, GF(5)(2)]]).list(), block_matrix(ZZ, [[B, 3]]).list(), block_matrix(ZZ, [[B, matrix(GF(5), [[3]])]]).list()))
row("given ring refuses", lambda: block_matrix(QQ, [[A, pi]])); row("given ring refuses 1/2", lambda: block_matrix(ZZ, [[B, A]])); row("given ring refuses complex", lambda: block_matrix(QQ, [[A, complex(1, 1)]]))
import numpy as np
for nm in ('float16', 'float32', 'float64', 'longdouble', 'complex64', 'complex128', 'clongdouble', 'int8', 'int64', 'uint8'):
    try:
        c = getattr(np, nm); c(1)
    except (AttributeError, NotImplementedError):  # (sagebrush's own NumPy lacks three of them)
        c = complex if nm[0] == 'c' else float
    row("NumPy %s" % nm, lambda: (blk(A, c(1.5)), blk(c(1.5), B)))
row("NumPy bool", lambda: blk(A, np.bool_(True))); row("NumPy array", lambda: blk(A, np.array([1.5]))); row("NumPy float32", lambda: blk(A, np.float32(1/3)))
# membership over a ring that isn't a field: 2*x reduces no x.  Each value is Sage's; a refusal counts as right, since
# there is no algorithm here yet for a basis with a leading coefficient that is no unit.
def right(f, value):
    try:
        return bool(f()) == value
    except NotImplementedError:
        return True
for n in (4, 6, 9):
    for o in ('negdegrevlex', 'negdeglex', 'neglex'):
        R = PolynomialRing(Zmod(n), 'x,y', order=o); x, y = R.gens(); a = 3 if n == 9 else 2
        for gens in ([a*x, y], [a*x + a*x*y, y]):
            I = R.ideal(gens)
            print(n, o, [right(lambda: f in I, v) for f, v in ((x, False), (a*x, True), (x^2, False), (y, True), (a*x*y, True), (x + y, False), (R(1), False), (R(a), False), (R(0), True))],
                  right(lambda: R.ideal(x) <= I, False), right(lambda: R.ideal(a*x) <= I, True))
        J = R.ideal(x, y)
        print(n, o, x in J, x + a*y in J, R(1) in J, R(a) in J)
# equality where the basis can't be made: decided by the images over GF(p)
for n in (4, 6):
    for o in ('negdegrevlex', 'neglex'):
        R = PolynomialRing(Zmod(n), 'x,y', order=o); x, y = R.gens()
        print(n, o, R.ideal([2*x, 2*y + x^2]) == R.ideal([x]), R.ideal([x]) != R.ideal([2*x, 2*y + x^2]),
              right(lambda: R.ideal([2*x, 2*y + x^2]) == R.ideal([2*x + 2*y + x^2, 2*x]), True), R.ideal([2*x, y]) == R.ideal([x, y]))
