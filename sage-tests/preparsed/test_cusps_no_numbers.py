# Generated from ../test_cusps_no_numbers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_12 = Integer(12); _sage_const_3 = Integer(3); _sage_const_0p5 = RealNumber('0.5'); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6); _sage_const_0 = Integer(0); _sage_const_9 = Integer(9); _sage_const_7 = Integer(7); _sage_const_1p0 = RealNumber('1.0'); _sage_const_11 = Integer(11); _sage_const_10 = Integer(10); _sage_const_25 = Integer(25)# A cusp converts to a number only where that is asked for: it is in no ring, and no coefficient or entry. Hecke operators
# beside values of other rings, characters over finite fields (outputs from Sage 10.10)
from fractions import Fraction
import numpy as np
def kind(f):
    try:
        return f()
    except (TypeError, ValueError, ZeroDivisionError, ArithmeticError) as e:
        return type(e).__name__
c, q, X = Cusp(_sage_const_1 /_sage_const_2 ), QQ[['q']].gen(), QQ['x'].gen()
f = EllipticCurve('11a1').modular_symbol()
# NumPy's integers are integers; Python's Fraction is no element of QQ
print([Cusp(_sage_const_1 ) == np.int64(_sage_const_1 ), np.int64(_sage_const_1 ) == Cusp(_sage_const_1 ), np.int64(_sage_const_1 ) in Cusps, Cusp(_sage_const_1 ) == np.uint8(_sage_const_1 ), Cusp(_sage_const_1 ) == np.int8(-_sage_const_1 ), Cusp(_sage_const_1 ) == np.float64(_sage_const_1 ), Cusp(_sage_const_1 ) != np.int64(_sage_const_1 )])
print([Cusp(_sage_const_1 ) < np.int64(_sage_const_2 ), Cusp(_sage_const_1 ) >= np.int64(_sage_const_2 ), Cusp(_sage_const_1 ) == np.bool_(True), np.bool_(True) in Cusps, Cusp(np.int64(_sage_const_2 )), f(np.int64(_sage_const_2 ))])
r = Fraction('1/2')
print([r in Cusps, Cusp(_sage_const_1 /_sage_const_2 ) == r, r == Cusp(_sage_const_1 /_sage_const_2 ), Cusp(r), f(r)], [kind(lambda: Cusp(_sage_const_1 ) < r), kind(lambda: Cusp(_sage_const_1 ) > r), kind(lambda: r < Cusp(_sage_const_1 ))])
# oo is a cusp, SR(oo) is not
print([oo in Cusps, -oo in Cusps, SR(oo) in Cusps, Cusp(oo) == SR(oo), SR(oo) == Cusp(oo)], [kind(lambda: g(SR(oo))) for g in [Cusp, f, Gamma0(_sage_const_12 ).cusp_width, Gamma0(_sage_const_12 ).reduce_cusp]])
print([a in Cusps for a in [_sage_const_1 /_sage_const_2 , _sage_const_3 , True, _sage_const_0p5 , RR(_sage_const_2 ), QQbar(_sage_const_1 /_sage_const_2 ), GF(_sage_const_5 )(_sage_const_2 ), SR(_sage_const_1 /_sage_const_2 ), pi, (_sage_const_1 , _sage_const_2 ), '1/2', None, QQ['x'](_sage_const_1 /_sage_const_2 ), QQ[['q']](_sage_const_1 ), q, X, vector([_sage_const_1 , _sage_const_2 ]), matrix([[_sage_const_1 ]]), I]])
print([kind(lambda: Cusp(a)) for a in [QQ[['q']](_sage_const_1 ), q, X, QQ['x'](_sage_const_1 /_sage_const_2 ), vector([_sage_const_1 , _sage_const_2 ]), matrix([[_sage_const_1 ]]), np.bool_(True)]])
# series, polynomials, vectors and matrices
print([kind(g) for g in [lambda: q + c, lambda: q*c, lambda: q/c, lambda: c + q, lambda: c*q, lambda: q - c, lambda: X + c, lambda: X*c, lambda: X/c, lambda: QQ['x']['y'](_sage_const_1 ) + c, lambda: LaurentSeriesRing(QQ, 'q')(_sage_const_1 )*c, lambda: GF(_sage_const_5 )(_sage_const_1 ) + Cusp(_sage_const_1 ), lambda: GF(_sage_const_5 )['x'](_sage_const_1 ) + Cusp(_sage_const_1 ), lambda: vector([_sage_const_1 , _sage_const_2 ])*c, lambda: matrix([[_sage_const_1 ]])*c]])
R = [QQ[['q']], LaurentSeriesRing(QQ, 'q'), QQ['x'], QQ['x,y'], QQ['x']['y'], QQ['x'].fraction_field(), QQ['x,y'].fraction_field(), GF(_sage_const_5 )['x'], GF(_sage_const_5 )[['q']], CyclotomicField(_sage_const_4 )['x'], GF(_sage_const_5 ), Zmod(_sage_const_6 )]
print([S(_sage_const_1 ) == Cusp(_sage_const_1 ) for S in R], [Cusp(_sage_const_1 ) == S(_sage_const_1 ) for S in R], matrix([[_sage_const_1 ]]) == Cusp(_sage_const_1 ))
print([Cusp(_sage_const_1 ) in S for S in R[:-_sage_const_2 ]])
print([kind(lambda: vector(v)) for v in [[Cusp(oo)], [c], [_sage_const_1 , c], [c, _sage_const_1 /_sage_const_2 ]]], [kind(lambda: matrix(v)) for v in [[[c]], [[_sage_const_1 , c]]]], kind(lambda: diagonal_matrix([c])))
print(vector(QQ, [c, _sage_const_1 ]), vector(QQ, [c]).base_ring(), vector(ZZ, [Cusp(_sage_const_3 )]), matrix(QQ, _sage_const_1 , _sage_const_1 , [c])[_sage_const_0 , _sage_const_0 ].parent(), matrix(QQ, [[c, _sage_const_1 ]]), matrix(ZZ, _sage_const_1 , _sage_const_1 , [Cusp(_sage_const_3 )]), matrix(QQ, _sage_const_1 , _sage_const_1 , lambda i, j: c))
print([kind(g) for g in [lambda: vector(QQ, [Cusp(oo)]), lambda: matrix(QQ, _sage_const_1 , _sage_const_1 , [Cusp(oo)]), lambda: matrix(ZZ, _sage_const_1 , _sage_const_1 , [c]), lambda: GF(_sage_const_5 )(Cusp(oo)), lambda: GF(_sage_const_2 )(c)]])
print(GF(_sage_const_5 )(c), Zmod(_sage_const_6 )(Cusp(_sage_const_1 /_sage_const_5 )), vector(GF(_sage_const_5 ), [c]), matrix(GF(_sage_const_5 ), _sage_const_1 , _sage_const_1 , [c]), QQ['x'](c), QQ[['q']](c), QQ(c), ZZ(Cusp(_sage_const_3 )))
# the Galois action at level 1, where all cusps are one
print([Cusp(a/b).galois_action(t, _sage_const_1 ) for a in [_sage_const_0 , _sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_9 , -_sage_const_1 , -_sage_const_5 ] for b in [_sage_const_1 , _sage_const_2 , _sage_const_7 ] for t in [_sage_const_1 , _sage_const_2 ]], Cusp(oo).galois_action(_sage_const_3 , _sage_const_1 ))
# Hecke operators: no common ring is unequal, not an error
T = ModularSymbols(DirichletGroup(_sage_const_5 ).gen(), _sage_const_3 ).T(_sage_const_1 ); K = CyclotomicField(_sage_const_4 )
V = [GF(_sage_const_5 )(_sage_const_1 ), GF(_sage_const_3 )(_sage_const_1 ), Zmod(_sage_const_6 )(_sage_const_1 ), QuadraticField(_sage_const_2 , 'b')(_sage_const_1 ), RR(_sage_const_1 ), QQbar(_sage_const_1 ), SR(_sage_const_1 ), _sage_const_1p0 , '1', None, GF(_sage_const_5 )['x'](_sage_const_1 ), matrix(GF(_sage_const_5 ), _sage_const_1 , _sage_const_1 , _sage_const_1 ), GF(_sage_const_5 )[['q']](_sage_const_1 ), QQ['x'].fraction_field()(_sage_const_1 ), RIF(_sage_const_1 ), CC(_sage_const_1 ), Qp(_sage_const_5 )(_sage_const_1 ), Cusp(_sage_const_1 )]
print([T == a for a in V].count(True), [a == T for a in V].count(True), [T != a for a in V].count(True))
print([a == T for a in [K(_sage_const_1 ), K.gen(), CyclotomicField(_sage_const_2 )(_sage_const_1 ), QQ['x']['y'](_sage_const_1 ), K['x'](_sage_const_1 ), K['x,y'](_sage_const_1 ), K[['q']](_sage_const_1 ), matrix(K, _sage_const_1 , _sage_const_1 , [_sage_const_1 ])]])
C = CuspForms(_sage_const_11 ); T, U = C.T(_sage_const_4 ), ModularSymbols(_sage_const_11 ).T(_sage_const_4 ); p = QQ['x']['y'](_sage_const_2 )
print([T == p, p == T, C.T(_sage_const_1 ) == np.bool_(True), np.bool_(True) == C.T(_sage_const_1 ), T == np.bool_(True), np.int64(_sage_const_2 ) == T])
# to the precision of a series: O(q^0) equals every constant
L = LaurentSeriesRing(QQ, 'q'); s = QQ[['q']](_sage_const_0 ).add_bigoh(_sage_const_0 )
print([T == s, s == T, U == s, s == U, T == QQ[['q']](_sage_const_3 ).add_bigoh(_sage_const_1 ), T == QQ[['q']](_sage_const_2 ).add_bigoh(_sage_const_1 ), T == L(_sage_const_0 ).add_bigoh(-_sage_const_1 ), T == L(_sage_const_0 ).add_bigoh(_sage_const_0 ), U == L(_sage_const_0 ).add_bigoh(-_sage_const_2 ), T == L.gen()**-_sage_const_1 ])
# the coefficients go to the operator's field first
W = CuspForms(_sage_const_11 , _sage_const_2 , base_ring=GF(_sage_const_5 )).T(_sage_const_1 ); y = ZZ['x,y'].gen(_sage_const_0 )
A = [matrix(ZZ, _sage_const_2 , _sage_const_2 , [_sage_const_1 , _sage_const_5 , _sage_const_0 , _sage_const_6 ]), _sage_const_1  + _sage_const_5 *ZZ['x'].gen(), _sage_const_1  + _sage_const_5 *ZZ[['q']].gen(), _sage_const_6  + _sage_const_5 *y, ZZ['x']['y'](_sage_const_6 ), _sage_const_6 , GF(_sage_const_5 )(_sage_const_1 ), Zmod(_sage_const_10 )(_sage_const_1 ), Zmod(_sage_const_25 )(_sage_const_1 ), GF(_sage_const_5 )['x'](_sage_const_1 )]
print([W == a for a in A], [a == W for a in A])
print([W == a for a in [GF(_sage_const_25 , 'a')(_sage_const_1 ), QQ(_sage_const_1 ), QQ['x'](_sage_const_1 ), _sage_const_2 , _sage_const_2  + _sage_const_5 *y, _sage_const_1  + _sage_const_4 *y]])
# characters over a finite field and its prime field
k = GF(_sage_const_25 , 'a'); chi = DirichletGroup(_sage_const_5 , k).gen(); M = ModularSymbols(chi, _sage_const_3 )
print([M.character() == chi, chi == M.character(), M.cuspidal_submodule().character() == chi, M.character() != chi, hash(M.character()) == hash(chi)], M.character().parent())
print([[[a == b for a in DirichletGroup(N, GF(p))].count(True) for b in DirichletGroup(N, GF(p**_sage_const_2 , 'a'))] for N, p in [(_sage_const_5 , _sage_const_5 ), (_sage_const_7 , _sage_const_7 ), (_sage_const_5 , _sage_const_3 )]], DirichletGroup(_sage_const_5 , GF(_sage_const_5 )).gen() == DirichletGroup(_sage_const_5 ).gen())