# LLL over ZZ and QQ with its parameters and transformation, is_LLL_reduced, LLL_gram, and solves of exact systems over
# the ring where matrix and right-hand side meet (audits B80, B81), as Sage 10.10.  A lattice has many reduced bases, so
# the bases are checked, not printed, where they are not unique.
def show(label, f):
    try:
        print(label, "|", repr(f()).replace("\n", " / "))
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", e)

mats = [matrix(ZZ, [[1]]), matrix(ZZ, [[1, 2, 3], [4, 5, 6], [7, 8, 10]]), matrix(ZZ, [[1, 2], [2, 4], [3, 7]]), matrix(ZZ, 2, 2),
        matrix(ZZ, [[101, 0], [51, 101]]), matrix(ZZ, 4, 4, lambda i, j: (i + 2)^(j + 3) % 101), matrix(ZZ, 3, 5, lambda i, j: (7*i - 3*j)^3 + i*j),
        matrix(ZZ, 5, 3, lambda i, j: (7*i - 3*j)^2 + i), matrix(ZZ, [[10^20, 1], [3, 10^19]]),
        matrix(QQ, [[1/2]]), matrix(QQ, [[1/2, 1/3], [1/5, 3]]), matrix(QQ, [[1, 2], [1/2, 1]])]
for A in mats:
    for kw in ({}, dict(delta=0.75), dict(eta=0.501), dict(delta=0.99, eta=0.6), dict(delta=0.995)):
        L, U = A.LLL(transformation=True, **kw)
        r = A.rank()
        print(A.dimensions(), A.base_ring(), sorted(kw.items()), "|", L.base_ring(), U*A == L, U.det() in (1, -1), L.rank() == r,
              L[:A.nrows() - r].is_zero(), L.is_LLL_reduced(delta=kw.get("delta", 0.98), eta=max(kw.get("eta", 0.52), 0.502)))
show("parents", lambda: (matrix(QQ, [[1]]).LLL().base_ring(), matrix(QQ, [[1/2]]).LLL(), matrix(QQ, [[1/2, 1/3], [1/5, 3]]).LLL()))
show("eta", lambda: block_diagonal_matrix(matrix(ZZ, [[101, 0], [51, 101]]), 2^885*identity_matrix(ZZ, 2)).LLL(eta=0.501)[:2, :2])
A = matrix(ZZ, [[10, 1], [0, 10]])
show("algorithm", lambda: A.LLL(algorithm="bogus"))
show("delta 1/4", lambda: A.LLL(delta=0.25))
show("delta 1.2", lambda: A.LLL(delta=1.2))
show("eta 0.4", lambda: A.LLL(eta=0.4))
show("over GF(5)", lambda: hasattr(matrix(GF(5), [[1]]), "LLL"))
show("is_LLL_reduced", lambda: [M.is_LLL_reduced() for M in (matrix(ZZ, [[0, 0], [1, 0]]), matrix(ZZ, [[1, 0], [0, 0]]), matrix(ZZ, [[1, 0], [2, 0]]), matrix(ZZ, 0, 0), matrix(ZZ, 2, 2), matrix(ZZ, [[10, 0], [5, 10]]), matrix(ZZ, [[1000, 0], [502, 1000]]), matrix(QQ, [[1/2, 0], [0, 1]]))])
show("is_LLL_reduced(eta)", lambda: matrix(ZZ, [[1000, 0], [502, 1000]]).is_LLL_reduced(eta=0.6))
for G in (matrix(ZZ, [[1]]), matrix(ZZ, [[5, 3], [3, 2]]), matrix(ZZ, [[2, 1, 0], [1, 6, 3], [0, 3, 9]]), matrix(ZZ, [[1, 0], [0, 1]])):
    U = G.LLL_gram(); H = U.transpose()*G*U
    print("LLL_gram", G.list(), "|", U.det() in (1, -1), H[0, 0], H.det() == G.det())
show("LLL_gram, not square", lambda: matrix(ZZ, 1, 2, [1, 2]).LLL_gram())

# solves
A = matrix(ZZ, [[2, 3], [5, 7]]); Q = matrix(QQ, [[2, 3], [5, 7]])
for label, f in [("GF(7)", lambda: (A.solve_right(vector(GF(7), [1, 2])), A.solve_left(vector(GF(7), [1, 2])))),
                 ("GF(7) matrix", lambda: (A.solve_right(matrix(GF(7), [[1], [2]])), A.solve_left(matrix(GF(7), [[1, 2]])))),
                 ("GF(4)", lambda: A.solve_right(vector(GF(4), [1, GF(4).gen()]))),
                 ("QQ and GF(7)", lambda: Q.solve_right(vector(GF(7), [1, 2]))),
                 ("singular mod 7", lambda: matrix(ZZ, [[7]]).solve_right(vector(GF(7), [1]))),
                 ("wrong size", lambda: A.solve_right(vector(GF(7), [1]))),
                 ("extend=False", lambda: (A.solve_right(vector(ZZ, [4, 2]), extend=False), A.solve_right(vector(ZZ, [4, 2]), extend=False).base_ring())),
                 ("extend=False matrix", lambda: A.solve_right(matrix(ZZ, [[4, 1], [2, 0]]), extend=False)),
                 ("extend=False left", lambda: A.solve_left(vector(ZZ, [1, 1]), extend=False)),
                 ("extend=False none", lambda: matrix(ZZ, [[2]]).solve_right(vector(ZZ, [1]), extend=False)),
                 ("extend=False none, wide", lambda: matrix(ZZ, [[2, 4]]).solve_right(vector(ZZ, [1]), extend=False)),
                 ("extend=False QQ", lambda: matrix(ZZ, [[2]]).solve_right(vector(QQ, [1/2]), extend=False)),
                 ("extend=False dependent", lambda: matrix(ZZ, [[2, 3], [4, 6]])*matrix(ZZ, [[2, 3], [4, 6]]).solve_right(vector(ZZ, [1, 2]), extend=False)),
                 ("check=False", lambda: Q.solve_right(vector(QQ, [1, 1]), check=False)),
                 ("no right-hand sides", lambda: [M.dimensions() for M in (identity_matrix(QQ, 2).solve_right(matrix(QQ, 2, 0)), identity_matrix(QQ, 2).solve_left(matrix(QQ, 0, 2)), matrix(QQ, 2, 0).solve_right(matrix(QQ, 2, 3)))]),
                 ("charpoly algorithm", lambda: (A.charpoly(algorithm="flint"), A.charpoly(algorithm="bogus")))]:
    show(label, f)
# LLL's own output is reduced for is_LLL_reduced's defaults (0.99, 0.501): 20 x 20 with entries of 100 bits, dependent rows, and over QQ.
import random
def basis(seed, n, bits):
    r = random.Random(int(seed))
    return matrix(ZZ, [[r.getrandbits(int(bits)) for _ in range(n)] for _ in range(n)])
def own(A):
    L, U = A.LLL(transformation=True)
    return A.LLL().is_LLL_reduced() and L.is_LLL_reduced() and U*A == L and abs(U.det()) == 1
show("own output", lambda: [own(basis(s, 20, 100)) for s in range(4, 16)])
show("own output, dependent", lambda: own(basis(4, 20, 100).stack(basis(4, 20, 100)[:3])))
show("own output, QQ", lambda: (basis(5, 20, 100)/7).LLL().is_LLL_reduced())

# both sides of a system in one ring, or a TypeError
F = GF(5); z = GF(4).gen()
def solved(R, S, a=1, b=1):
    X, Y = matrix(R, [[a]]).solve_right(vector(S, [b])), matrix(R, [[a]]).solve_right(matrix(S, [[b]]))
    Z = matrix(R, [[a]]).solve_left(vector(S, [b]))
    return X, X.base_ring(), Y, Y.base_ring(), Z, Z.base_ring()
for R in (ZZ, QQ, F, GF(3), Zmod(6), Zmod(9), GF(4), GF(16), RR, RDF, AA):
    for S in (ZZ, QQ, F, GF(3), Zmod(6), Zmod(9), GF(4), GF(16), RR, RDF, AA):
        show("%s, %s" % (R, S), lambda: solved(R, S))
show("GF(5), GF(3)", lambda: matrix(F, [[2]]).solve_right(matrix(GF(3), [[2]])))
show("GF(5), QQ", lambda: matrix(F, [[2]]).solve_right(vector(QQ, [1/2])))
show("GF(2), z2", lambda: matrix(GF(2), [[1]]).solve_right(vector([z])))
show("GF(5), SR", lambda: matrix(F, [[1]]).solve_right(vector(SR, [1])))
show("the size comes first", lambda: matrix(F, [[2]]).solve_right(vector(GF(3), [1, 2])))
show("a complex right-hand side", lambda: (matrix(QQ, [[1, 2], [3, 4]]).solve_right(vector(CC, [1, I])), matrix(ZZ, [[2]]).solve_right(vector(CDF, [I]))))
var('x')
show("SR, RR", lambda: (matrix(SR, [[x]]).solve_right(vector(RR, [1])), matrix(SR, [[x]]).solve_right(matrix(RR, [[1]])), matrix(RR, [[2]]).solve_right(vector([x]))))
# modulo a composite number
Z6 = Zmod(6)
show("2 x = b mod 6", lambda: [matrix(Z6, [[2]]).solve_right(vector(Z6, [b])) for b in (0, 2, 4)])
show("2 x = 1 mod 6", lambda: matrix(Z6, [[2]]).solve_right(vector(Z6, [1])))
show("2 x = 1 mod 6, unchecked", lambda: matrix(Z6, [[2]]).solve_right(vector(Z6, [1]), check=False))
show("ZZ, Zmod(6)", lambda: (matrix(ZZ, [[2]]).solve_right(vector(Z6, [2])), matrix(ZZ, [[2]]).solve_right(matrix(Z6, [[2]])), matrix(ZZ, [[2]]).solve_left(vector(Z6, [2]))))
def modular(N, A, x):
    A = matrix(Zmod(N), A); b = A*vector(Zmod(N), x); X = A.solve_right(b)
    return A*X == b, X.base_ring()
for N, A, w in ((12, [[2, 3]], [1, 5]), (12, [[2, 3, 5], [4, 6, 1]], [7, 0, 3]), (15, [[1, 2, 3], [4, 5, 6], [7, 8, 9]], [2, 3, 4]), (8, [[2, 4], [6, 2], [4, 4]], [1, 3])):
    show("mod %d" % N, lambda: modular(N, A, w))
show("inconsistent mod 6", lambda: matrix(Z6, [[1], [1]]).solve_right(vector(Z6, [2, 5])))
# check=False: the first independent rows
show("QQ, unchecked", lambda: (matrix(QQ, [[1], [1]]).solve_right(vector([2, 3]), check=False), matrix(QQ, [[1, 2], [1, 2], [1, 0]]).solve_right(vector([2, 1, 3]), check=False), matrix(QQ, [[1, 1]]).solve_left(vector([2, 3]), check=False), matrix(QQ, [[0]]).solve_right(vector([1]), check=False)))
show("SR, unchecked", lambda: matrix(SR, [[1], [1]]).solve_right(vector([x, 2*x]), check=False))
show("other fields, unchecked", lambda: [matrix(R, [[0, 1], [0, 2], [1, 0]]).solve_right(vector(R, [1, 3, 5]), check=False) for R in (F, GF(7), GF(4), RR, SR, AA)])
# mutability, real parameters, empty dimensions
def changed():
    h = matrix(QQ, [[2]]).hermite_form(); h[0, 0] = 3
    return h, h.is_immutable()
show("hermite_form over QQ can be changed", changed)
show("the others cannot", lambda: ([t.is_immutable() for t in matrix(ZZ, [[2]]).hermite_form(transformation=True)], matrix(SR, [[x]]).echelon_form().is_immutable(), matrix(SR, [[x]]).rref().is_immutable()))
A = matrix(ZZ, [[10, 1], [0, 10]])
show("parameters", lambda: [A.LLL(delta=d) for d in (RealField(100)(999/1000), RR(0.999), AA(999/1000), SR(999/1000), sqrt(3)/2)] + [A.LLL(eta=RealField(100)(51/100)), A.is_LLL_reduced(delta=RealField(100)(999/1000))])
show("no columns", lambda: (matrix(ZZ, 2500, 0).LLL(transformation=True)[1].dimensions(), matrix(ZZ, 0, 2500).solve_right(matrix(ZZ, 0, 0), extend=False).dimensions(), matrix(ZZ, 3, 0).LLL(transformation=True)))
# eta and delta as symbolic or algebraic numbers are compared exactly: a double of 3/5 is below it, one of 256/257 above
half = [3/5, SR(3/5), AA(3/5), QQbar(3/5), RealField(100)(3/5)]
near = [256/257, SR(256/257), AA(256/257), QQbar(256/257), RealField(200)(256/257)]
show("eta = 3/5", lambda: [matrix(ZZ, [[5, 0], [3, 8]]).is_LLL_reduced(eta=e) for e in half] + [matrix(QQ, [[1/2, 0], [3/10, 4/5]]).is_LLL_reduced(eta=e) for e in half])
show("delta = 256/257", lambda: [matrix(ZZ, [[16, 1, 0], [0, 0, 16]]).is_LLL_reduced(delta=d) for d in near] + [matrix(ZZ, [[16, 1, 0], [0, 0, 16]]).LLL(delta=d).list() for d in near[:3]])
B = matrix(ZZ, [[10^20, 0], [6*10^19 + 1, 10^20]])
show("a basis just above eta = 3/5", lambda: [B.LLL(eta=e).is_LLL_reduced(eta=3/5) for e in half[:3]])
C = matrix(ZZ, [[10^30, 0], [isqrt(10^60//3) + 1, 10^30]])
show("eta = sqrt(3)/3", lambda: [C.is_LLL_reduced(eta=e) for e in (sqrt(3)/3, AA(sqrt(3)/3), 3/5)] + [C.LLL(eta=e).is_LLL_reduced(eta=e) for e in (sqrt(3)/3, AA(sqrt(3)/3))])
show("a transformation, delta = 3/4", lambda: matrix(ZZ, [[5, 0], [3, 8]]).LLL(delta=SR(3/4), transformation=True))
show("eta too small", lambda: A.LLL(eta=SR(499/1000)))
show("delta too large", lambda: A.is_LLL_reduced(delta=AA(sqrt(2))))
show("a variable as delta", lambda: A.LLL(delta=SR.var('t')))
