# Generated from ../test_hecke_operator_constants.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_11 = Integer(11); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_2p0 = RealNumber('2.0'); _sage_const_5 = Integer(5); _sage_const_3 = Integer(3); _sage_const_0 = Integer(0); _sage_const_6 = Integer(6); _sage_const_12 = Integer(12); _sage_const_13 = Integer(13)# Hecke operators beside constants: numbers, constant polynomials and series, scalar matrices (outputs from Sage 10.10)
from fractions import Fraction
import numpy as np
C = CuspForms(_sage_const_11 ); T = C.T(_sage_const_4 ); P = PolynomialRing(QQ, 'x'); S = ModularSymbols(_sage_const_11 )
# a Python Fraction is no element of QQ
print([T == Fraction('2'), Fraction('2') == T, T != Fraction('2'), C.T(_sage_const_1 ) == Fraction(_sage_const_1 ), T == _sage_const_2 , T == QQ(_sage_const_2 )])
print([T == int(_sage_const_2 ), bool(T == np.int64(_sage_const_2 )), bool(T == np.float64(_sage_const_2 )), T == float(_sage_const_2 ), T == _sage_const_2p0 , T == True, C.T(_sage_const_1 ) == True, T == _sage_const_1 /_sage_const_2 ])
# matrices: c*I is the constant c, any other matrix is unequal
W, U, O = S.cuspidal_submodule().T(_sage_const_4 ), S.T(_sage_const_4 ), S.T(_sage_const_1 )
print([T == T.matrix(), T.matrix() == T, T != T.matrix(), T.matrix() != T, W == W.matrix(), W.matrix() == W, O == O.matrix()])
print([U == U.matrix(), U.matrix() == U, U != U.matrix(), U.matrix() != U, U == U.matrix().change_ring(ZZ), U.matrix().change_ring(ZZ) == U])
print([T == matrix(R, n, n, _sage_const_2 ) for R in [ZZ, QQ, RR, QQbar, SR, GF(_sage_const_5 )] for n in [_sage_const_1 , _sage_const_2 ]])
print([matrix(R, n, n, _sage_const_2 ) == T for R in [ZZ, QQ, RR, GF(_sage_const_5 )] for n in [_sage_const_1 , _sage_const_2 ]])
print([T == matrix(QQ, _sage_const_1 , _sage_const_1 , [_sage_const_3 ]), T == matrix(QQ, _sage_const_1 , _sage_const_2 , [_sage_const_2 , _sage_const_2 ]), W == matrix(QQ, _sage_const_2 , _sage_const_2 , [_sage_const_2 , _sage_const_0 , _sage_const_0 , _sage_const_3 ]), W == matrix(QQ, _sage_const_2 , _sage_const_2 , [_sage_const_2 , _sage_const_1 , _sage_const_0 , _sage_const_2 ]), W == matrix(QQ, _sage_const_3 , _sage_const_3 , _sage_const_2 )])
print([X == matrix(QQ, _sage_const_0 , _sage_const_0 , []) for X in [T, U, W]], T == matrix(QQ, _sage_const_0 , _sage_const_3 , []), T == matrix(GF(_sage_const_5 ), _sage_const_0 , _sage_const_0 , []))
print([T in [_sage_const_2 ], _sage_const_2  in [T], T.matrix() in [T], [_sage_const_1 , _sage_const_2 , T].index(T), T == matrix([[P(_sage_const_2 )]]), matrix([[P(_sage_const_2 )]]) == T, T == matrix([[P.gen()]])])
# constant polynomials and series
print([T == c for c in [P(_sage_const_2 ), P(_sage_const_3 ), P.gen(), ZZ['x'](_sage_const_2 ), QQ['y'](_sage_const_2 ), QQ['x,y'](_sage_const_2 ), GF(_sage_const_5 )['x'](_sage_const_2 ), QQ[['q']](_sage_const_2 ), ZZ[['q']](_sage_const_2 ), QQ[['q']](_sage_const_3 ), QQ[['q']].gen(), LaurentSeriesRing(QQ, 'q')(_sage_const_2 )]])
print([c == T for c in [P(_sage_const_2 ), P(_sage_const_3 ), P.gen(), QQ['x,y'](_sage_const_2 ), QQ[['q']](_sage_const_2 ), LaurentSeriesRing(QQ, 'q')(_sage_const_2 )]], P(_sage_const_2 ) != T)
print([U == P(_sage_const_2 ), U == P.gen(), U == P.gen() + _sage_const_1 , C.T(_sage_const_1 ) == P(_sage_const_1 ), T == FractionField(P)(_sage_const_2 ), T == P(_sage_const_1 /_sage_const_2 )])
print([T == c for c in [RR(_sage_const_2 ), RDF(_sage_const_2 ), CC(_sage_const_2 ), GF(_sage_const_5 )(_sage_const_2 ), Zmod(_sage_const_6 )(_sage_const_2 ), QQbar(_sage_const_2 ), AA(_sage_const_2 ), SR(_sage_const_2 ), CyclotomicField(_sage_const_5 )(_sage_const_2 ), Qp(_sage_const_5 )(_sage_const_2 ), RIF(_sage_const_2 ), '2', None, [_sage_const_2 ], vector([_sage_const_2 ]), oo, I, C.gen(0), C, T.charpoly()]])
# over a cyclotomic field, and on a space of dimension zero
D = ModularSymbols(DirichletGroup(_sage_const_5 ).gen(), _sage_const_3 ); K = D.base_ring()
print([D.T(_sage_const_1 ) == c for c in [_sage_const_1 , K(_sage_const_1 ), identity_matrix(K, _sage_const_2 ), identity_matrix(QQ, _sage_const_2 ), identity_matrix(ZZ, _sage_const_2 ), K['x'](_sage_const_1 ), P(_sage_const_1 ), K['x'].gen(), CyclotomicField(_sage_const_12 )(_sage_const_1 ), QuadraticField(_sage_const_5 , 's')(_sage_const_1 )]], identity_matrix(K, _sage_const_2 ) == D.T(_sage_const_1 ))
Z = CuspForms(_sage_const_1 ).T(_sage_const_2 )
print([Z == c for c in [_sage_const_0 , _sage_const_5 , _sage_const_1 /_sage_const_2 , P(_sage_const_3 ), P.gen(), matrix(QQ, _sage_const_1 , _sage_const_1 , [_sage_const_3 ]), matrix(QQ, _sage_const_2 , _sage_const_2 , [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ]), matrix(QQ, _sage_const_0 , _sage_const_0 , []), CuspForms(_sage_const_1 ).T(_sage_const_3 ), matrix(QQ, _sage_const_1 , _sage_const_2 , [_sage_const_1 , _sage_const_2 ]), GF(_sage_const_5 )(_sage_const_1 ), RR(_sage_const_1 ), 'a', None]])
# the character of a space is over the space's own field
for chi in [DirichletGroup(_sage_const_5 ).gen()**_sage_const_2 , DirichletGroup(_sage_const_13 ).gen()**_sage_const_2 , DirichletGroup(_sage_const_13 ).gen()**_sage_const_6 , DirichletGroup(_sage_const_5 )[_sage_const_0 ]]:
    M = ModularSymbols(chi)
    print(M.character(), '|', M.character().parent(), '|', M.character().base_ring() == M.base_ring(), M.cuspidal_submodule().character() == chi)
M = ModularSymbols(DirichletGroup(_sage_const_5 ).gen()**_sage_const_2 , _sage_const_2 , _sage_const_0 , QQ)
print(M.character().parent().base_ring() == QQ, M.character().values(), M.character()(_sage_const_2 ).parent())
# weight 1 on Gamma0(N): no forms
E1 = CuspForms(_sage_const_1 , _sage_const_1 )
print([E1.hecke_polynomial(n) for n in [_sage_const_1 , _sage_const_4 , _sage_const_6 ]], E1.hecke_polynomial(_sage_const_4 , 't').parent(), E1.hecke_matrix(_sage_const_4 ), E1.T(_sage_const_4 ).charpoly(), E1.T(_sage_const_4 ) == E1.T(_sage_const_3 ), E1.T(_sage_const_4 ) == _sage_const_2 )
print(E1.T(_sage_const_4 ).trace(), E1.T(_sage_const_4 ).det(), E1.T(_sage_const_4 ).fcp(), ModularForms(_sage_const_2 , _sage_const_1 ).hecke_matrix(_sage_const_4 ), ModularForms(_sage_const_2 , _sage_const_1 ).T(_sage_const_4 ).charpoly(), ModularForms(_sage_const_1 , _sage_const_1 ).hecke_polynomial(_sage_const_4 ))
for n in [_sage_const_0 , -_sage_const_1 ]:
    try:
        print(E1.hecke_polynomial(n))
    except IndexError as e:
        print("IndexError")