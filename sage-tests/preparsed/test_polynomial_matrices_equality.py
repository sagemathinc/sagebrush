# Generated from ../test_polynomial_matrices_equality.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_7 = Integer(7); _sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_14 = Integer(14); _sage_const_8 = Integer(8); _sage_const_3 = Integer(3); _sage_const_9 = Integer(9); _sage_const_0p5 = RealNumber('0.5')# == between matrices and vectors over different rings of polynomials and
# their fractions: the images in the ring where the two meet.
R = QQ['x, y']; (x, y,) = R._first_ngens(2)
X = ZZ['x'].gen(); F = ZZ['x'].fraction_field(); q = QQ['x'].gen()
g = GF(_sage_const_7 )['x'].gen(); u, v = GF(_sage_const_7 )['x,y'].gens(); h = GF(_sage_const_5 )['x'].gen()
K = QuadraticField(_sage_const_2 , names=('s',)); (s,) = K._first_ngens(1)
k = K['x'].gen()
P = {'ZZ[x]': X, 'QQ[x]': q, 'Frac ZZ[x]': F(X), 'QQ[x,y]': x, 'y': y, 'QQ[y,z]': QQ['y,z'].gen(_sage_const_0 ),
     'Frac QQ[x,y]': R.fraction_field()(x), 'GF(7)[x]': g, 'GF(7)[x,y]': u, 'Frac GF(7)[x]': g/_sage_const_1 , 'GF(5)[x]': h,
     'GF(5)[x,y]': GF(_sage_const_5 )['x,y'].gen(_sage_const_0 ), 'GF(7)[u]': GF(_sage_const_7 )['u'].gen(), 'K[x]': k, 'RDF[x]': RDF['x'].gen(),
     'QQbar[x]': QQbar['x'].gen(), 'Z/14[x]': Zmod(_sage_const_14 )['x'].gen(), 'QQ[y,x]': QQ['y,x'].gen(_sage_const_1 ), 'QQ[x,z]': QQ['x,z'].gen(_sage_const_0 )}
N = list(P)
print(N)
for a in N:
    M = matrix([[P[a], _sage_const_1 ]]); w = vector([P[a], _sage_const_1 ])
    r = [M == matrix([[P[b], _sage_const_1 ]]) for b in N]
    assert r == [not M != matrix([[P[b], _sage_const_1 ]]) for b in N] == [w == vector([P[b], _sage_const_1 ]) for b in N]
    print(''.join('=' if e else '.' for e in r), a)
S = matrix([[SR.var('x'), _sage_const_1 ]])
print([(S == matrix([[P[a], _sage_const_1 ]]), matrix([[P[a], _sage_const_1 ]]) == S) for a in N if a not in ('K[x]', 'RDF[x]', 'QQbar[x]')])
# unequal entries stay unequal, and coefficients are compared in the common ring
print([matrix([[X, _sage_const_8 ]]) == matrix([[g, _sage_const_1 ]]), matrix([[X, _sage_const_2 ]]) == matrix([[g, _sage_const_1 ]]), matrix([[X, _sage_const_7 *X]]) == matrix([[u, _sage_const_0 ]]), matrix([[X, X]]) == matrix([[u, v]])])
print([matrix([[_sage_const_1 /F(X), _sage_const_1 ]]) == matrix([[_sage_const_1 /g, _sage_const_1 ]]), matrix([[F(X)/(_sage_const_7 *X + _sage_const_1 ), _sage_const_1 ]]) == matrix([[g, _sage_const_1 ]]), matrix([[F(X)/(_sage_const_7 *X + _sage_const_1 ), _sage_const_1 ]]) == matrix([[x, _sage_const_1 ]])])
print([matrix([[(_sage_const_1  + F(X))/(_sage_const_2  + F(X)), _sage_const_1 ]]) == matrix([[(_sage_const_1  + x)/(_sage_const_2  + x), _sage_const_1 ]]), matrix([[(_sage_const_1  + x)/(_sage_const_2  + x), _sage_const_1 ]]) == matrix([[(_sage_const_1  + q)/(_sage_const_3  + q), _sage_const_1 ]])])
print([matrix(GF(_sage_const_7 ), [[_sage_const_1 , _sage_const_2 ]]) == matrix([[ZZ['x'](_sage_const_8 ), ZZ['x'](_sage_const_9 )]]), matrix(GF(_sage_const_7 ), [[_sage_const_1 , _sage_const_2 ]]) == matrix([[x**_sage_const_0 , _sage_const_2 *x**_sage_const_0 ]])])
print([matrix([[X, _sage_const_0 ], [_sage_const_0 , X]]) == b for b in (u, g, x, y, k, SR.var('x'), _sage_const_1 )])
print([matrix([[s*k, _sage_const_1 ]]) == matrix([[x, _sage_const_1 ]]), matrix([[QQ['x'](_sage_const_1 /_sage_const_2 ), _sage_const_1 ]]) == matrix([[RDF['x'](_sage_const_0p5 ), _sage_const_1 ]])])
# several variables meet when the two lists interleave in one way
L = ['x,y', 'y,x', 'y,z', 'x,z', 'z,w', 'x,y,z', 'x,w,y', 'w']
for A in L:
    print(''.join('=' if matrix([[QQ[A](_sage_const_1 ), QQ[A](_sage_const_2 )]]) == matrix([[QQ[B](_sage_const_1 ), QQ[B](_sage_const_2 )]]) else '.' for B in L), A)