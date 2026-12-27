# A cusp converts to a number only where that is asked for: it is in no ring, and no coefficient or entry. Hecke operators
# beside values of other rings, characters over finite fields (outputs from Sage 10.10)
from fractions import Fraction
import numpy as np
def kind(f):
    try:
        return f()
    except (TypeError, ValueError, ZeroDivisionError, ArithmeticError) as e:
        return type(e).__name__
c, q, X = Cusp(1/2), QQ[['q']].gen(), QQ['x'].gen()
f = EllipticCurve('11a1').modular_symbol()
# NumPy's integers are integers; Python's Fraction is no element of QQ
print([Cusp(1) == np.int64(1), np.int64(1) == Cusp(1), np.int64(1) in Cusps, Cusp(1) == np.uint8(1), Cusp(1) == np.int8(-1), Cusp(1) == np.float64(1), Cusp(1) != np.int64(1)])
print([Cusp(1) < np.int64(2), Cusp(1) >= np.int64(2), Cusp(1) == np.bool_(True), np.bool_(True) in Cusps, Cusp(np.int64(2)), f(np.int64(2))])
r = Fraction('1/2')
print([r in Cusps, Cusp(1/2) == r, r == Cusp(1/2), Cusp(r), f(r)], [kind(lambda: Cusp(1) < r), kind(lambda: Cusp(1) > r), kind(lambda: r < Cusp(1))])
# oo is a cusp, SR(oo) is not
print([oo in Cusps, -oo in Cusps, SR(oo) in Cusps, Cusp(oo) == SR(oo), SR(oo) == Cusp(oo)], [kind(lambda: g(SR(oo))) for g in [Cusp, f, Gamma0(12).cusp_width, Gamma0(12).reduce_cusp]])
print([a in Cusps for a in [1/2, 3, True, 0.5, RR(2), QQbar(1/2), GF(5)(2), SR(1/2), pi, (1, 2), '1/2', None, QQ['x'](1/2), QQ[['q']](1), q, X, vector([1, 2]), matrix([[1]]), I]])
print([kind(lambda: Cusp(a)) for a in [QQ[['q']](1), q, X, QQ['x'](1/2), vector([1, 2]), matrix([[1]]), np.bool_(True)]])
# series, polynomials, vectors and matrices
print([kind(g) for g in [lambda: q + c, lambda: q*c, lambda: q/c, lambda: c + q, lambda: c*q, lambda: q - c, lambda: X + c, lambda: X*c, lambda: X/c, lambda: QQ['x']['y'](1) + c, lambda: LaurentSeriesRing(QQ, 'q')(1)*c, lambda: GF(5)(1) + Cusp(1), lambda: GF(5)['x'](1) + Cusp(1), lambda: vector([1, 2])*c, lambda: matrix([[1]])*c]])
R = [QQ[['q']], LaurentSeriesRing(QQ, 'q'), QQ['x'], QQ['x,y'], QQ['x']['y'], QQ['x'].fraction_field(), QQ['x,y'].fraction_field(), GF(5)['x'], GF(5)[['q']], CyclotomicField(4)['x'], GF(5), Zmod(6)]
print([S(1) == Cusp(1) for S in R], [Cusp(1) == S(1) for S in R], matrix([[1]]) == Cusp(1))
print([Cusp(1) in S for S in R[:-2]])
print([kind(lambda: vector(v)) for v in [[Cusp(oo)], [c], [1, c], [c, 1/2]]], [kind(lambda: matrix(v)) for v in [[[c]], [[1, c]]]], kind(lambda: diagonal_matrix([c])))
print(vector(QQ, [c, 1]), vector(QQ, [c]).base_ring(), vector(ZZ, [Cusp(3)]), matrix(QQ, 1, 1, [c])[0, 0].parent(), matrix(QQ, [[c, 1]]), matrix(ZZ, 1, 1, [Cusp(3)]), matrix(QQ, 1, 1, lambda i, j: c))
print([kind(g) for g in [lambda: vector(QQ, [Cusp(oo)]), lambda: matrix(QQ, 1, 1, [Cusp(oo)]), lambda: matrix(ZZ, 1, 1, [c]), lambda: GF(5)(Cusp(oo)), lambda: GF(2)(c)]])
print(GF(5)(c), Zmod(6)(Cusp(1/5)), vector(GF(5), [c]), matrix(GF(5), 1, 1, [c]), QQ['x'](c), QQ[['q']](c), QQ(c), ZZ(Cusp(3)))
# the Galois action at level 1, where all cusps are one
print([Cusp(a/b).galois_action(t, 1) for a in [0, 1, 2, 3, 9, -1, -5] for b in [1, 2, 7] for t in [1, 2]], Cusp(oo).galois_action(3, 1))
# Hecke operators: no common ring is unequal, not an error
T = ModularSymbols(DirichletGroup(5).gen(), 3).T(1); K = CyclotomicField(4)
V = [GF(5)(1), GF(3)(1), Zmod(6)(1), QuadraticField(2, 'b')(1), RR(1), QQbar(1), SR(1), 1.0, '1', None, GF(5)['x'](1), matrix(GF(5), 1, 1, 1), GF(5)[['q']](1), QQ['x'].fraction_field()(1), RIF(1), CC(1), Qp(5)(1), Cusp(1)]
print([T == a for a in V].count(True), [a == T for a in V].count(True), [T != a for a in V].count(True))
print([a == T for a in [K(1), K.gen(), CyclotomicField(2)(1), QQ['x']['y'](1), K['x'](1), K['x,y'](1), K[['q']](1), matrix(K, 1, 1, [1])]])
C = CuspForms(11); T, U = C.T(4), ModularSymbols(11).T(4); p = QQ['x']['y'](2)
print([T == p, p == T, C.T(1) == np.bool_(True), np.bool_(True) == C.T(1), T == np.bool_(True), np.int64(2) == T])
# to the precision of a series: O(q^0) equals every constant
L = LaurentSeriesRing(QQ, 'q'); s = QQ[['q']](0).add_bigoh(0)
print([T == s, s == T, U == s, s == U, T == QQ[['q']](3).add_bigoh(1), T == QQ[['q']](2).add_bigoh(1), T == L(0).add_bigoh(-1), T == L(0).add_bigoh(0), U == L(0).add_bigoh(-2), T == L.gen()^-1])
# the coefficients go to the operator's field first
W = CuspForms(11, 2, base_ring=GF(5)).T(1); y = ZZ['x,y'].gen(0)
A = [matrix(ZZ, 2, 2, [1, 5, 0, 6]), 1 + 5*ZZ['x'].gen(), 1 + 5*ZZ[['q']].gen(), 6 + 5*y, ZZ['x']['y'](6), 6, GF(5)(1), Zmod(10)(1), Zmod(25)(1), GF(5)['x'](1)]
print([W == a for a in A], [a == W for a in A])
print([W == a for a in [GF(25, 'a')(1), QQ(1), QQ['x'](1), 2, 2 + 5*y, 1 + 4*y]])
# characters over a finite field and its prime field
k = GF(25, 'a'); chi = DirichletGroup(5, k).gen(); M = ModularSymbols(chi, 3)
print([M.character() == chi, chi == M.character(), M.cuspidal_submodule().character() == chi, M.character() != chi, hash(M.character()) == hash(chi)], M.character().parent())
print([[[a == b for a in DirichletGroup(N, GF(p))].count(True) for b in DirichletGroup(N, GF(p^2, 'a'))] for N, p in [(5, 5), (7, 7), (5, 3)]], DirichletGroup(5, GF(5)).gen() == DirichletGroup(5).gen())
