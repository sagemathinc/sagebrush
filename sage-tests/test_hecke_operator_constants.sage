# Hecke operators beside constants: numbers, constant polynomials and series, scalar matrices (outputs from Sage 10.10)
from fractions import Fraction
import numpy as np
C = CuspForms(11); T = C.T(4); P = PolynomialRing(QQ, 'x'); S = ModularSymbols(11)
# a Python Fraction is no element of QQ
print([T == Fraction('2'), Fraction('2') == T, T != Fraction('2'), C.T(1) == Fraction(1), T == 2, T == QQ(2)])
print([T == int(2), bool(T == np.int64(2)), bool(T == np.float64(2)), T == float(2), T == 2.0, T == True, C.T(1) == True, T == 1/2])
# matrices: c*I is the constant c, any other matrix is unequal
W, U, O = S.cuspidal_submodule().T(4), S.T(4), S.T(1)
print([T == T.matrix(), T.matrix() == T, T != T.matrix(), T.matrix() != T, W == W.matrix(), W.matrix() == W, O == O.matrix()])
print([U == U.matrix(), U.matrix() == U, U != U.matrix(), U.matrix() != U, U == U.matrix().change_ring(ZZ), U.matrix().change_ring(ZZ) == U])
print([T == matrix(R, n, n, 2) for R in [ZZ, QQ, RR, QQbar, SR, GF(5)] for n in [1, 2]])
print([matrix(R, n, n, 2) == T for R in [ZZ, QQ, RR, GF(5)] for n in [1, 2]])
print([T == matrix(QQ, 1, 1, [3]), T == matrix(QQ, 1, 2, [2, 2]), W == matrix(QQ, 2, 2, [2, 0, 0, 3]), W == matrix(QQ, 2, 2, [2, 1, 0, 2]), W == matrix(QQ, 3, 3, 2)])
print([X == matrix(QQ, 0, 0, []) for X in [T, U, W]], T == matrix(QQ, 0, 3, []), T == matrix(GF(5), 0, 0, []))
print([T in [2], 2 in [T], T.matrix() in [T], [1, 2, T].index(T), T == matrix([[P(2)]]), matrix([[P(2)]]) == T, T == matrix([[P.gen()]])])
# constant polynomials and series
print([T == c for c in [P(2), P(3), P.gen(), ZZ['x'](2), QQ['y'](2), QQ['x,y'](2), GF(5)['x'](2), QQ[['q']](2), ZZ[['q']](2), QQ[['q']](3), QQ[['q']].gen(), LaurentSeriesRing(QQ, 'q')(2)]])
print([c == T for c in [P(2), P(3), P.gen(), QQ['x,y'](2), QQ[['q']](2), LaurentSeriesRing(QQ, 'q')(2)]], P(2) != T)
print([U == P(2), U == P.gen(), U == P.gen() + 1, C.T(1) == P(1), T == FractionField(P)(2), T == P(1/2)])
print([T == c for c in [RR(2), RDF(2), CC(2), GF(5)(2), Zmod(6)(2), QQbar(2), AA(2), SR(2), CyclotomicField(5)(2), Qp(5)(2), RIF(2), '2', None, [2], vector([2]), oo, I, C.0, C, T.charpoly()]])
# over a cyclotomic field, and on a space of dimension zero
D = ModularSymbols(DirichletGroup(5).gen(), 3); K = D.base_ring()
print([D.T(1) == c for c in [1, K(1), identity_matrix(K, 2), identity_matrix(QQ, 2), identity_matrix(ZZ, 2), K['x'](1), P(1), K['x'].gen(), CyclotomicField(12)(1), QuadraticField(5, 's')(1)]], identity_matrix(K, 2) == D.T(1))
Z = CuspForms(1).T(2)
print([Z == c for c in [0, 5, 1/2, P(3), P.gen(), matrix(QQ, 1, 1, [3]), matrix(QQ, 2, 2, [1, 2, 3, 4]), matrix(QQ, 0, 0, []), CuspForms(1).T(3), matrix(QQ, 1, 2, [1, 2]), GF(5)(1), RR(1), 'a', None]])
# the character of a space is over the space's own field
for chi in [DirichletGroup(5).gen()^2, DirichletGroup(13).gen()^2, DirichletGroup(13).gen()^6, DirichletGroup(5)[0]]:
    M = ModularSymbols(chi)
    print(M.character(), '|', M.character().parent(), '|', M.character().base_ring() == M.base_ring(), M.cuspidal_submodule().character() == chi)
M = ModularSymbols(DirichletGroup(5).gen()^2, 2, 0, QQ)
print(M.character().parent().base_ring() == QQ, M.character().values(), M.character()(2).parent())
# weight 1 on Gamma0(N): no forms
E1 = CuspForms(1, 1)
print([E1.hecke_polynomial(n) for n in [1, 4, 6]], E1.hecke_polynomial(4, 't').parent(), E1.hecke_matrix(4), E1.T(4).charpoly(), E1.T(4) == E1.T(3), E1.T(4) == 2)
print(E1.T(4).trace(), E1.T(4).det(), E1.T(4).fcp(), ModularForms(2, 1).hecke_matrix(4), ModularForms(2, 1).T(4).charpoly(), ModularForms(1, 1).hecke_polynomial(4))
for n in [0, -1]:
    try:
        print(E1.hecke_polynomial(n))
    except IndexError as e:
        print("IndexError")
