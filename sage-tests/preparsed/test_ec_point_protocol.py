# Generated from ../test_ec_point_protocol.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_7 = Integer(7); _sage_const_11 = Integer(11); _sage_const_13 = Integer(13); _sage_const_3 = Integer(3); _sage_const_101 = Integer(101)# Elliptic-curve points as Sage's group elements: truth value, parent, the
# integer 0 as the identity in sums and differences, torsion-group
# elements and their zero, a rational curve's base ring, and the Frobenius
# polynomial and point counts over extensions from the trace, against Sage.

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

E = EllipticCurve('37a1')
D = EllipticCurve('11a1')
P = E(_sage_const_0 , _sage_const_0 )

# the identity is false, every other point true
print(bool(E(_sage_const_0 )), bool(P), bool(D(_sage_const_0 )), bool(D(_sage_const_5 , _sage_const_5 )), [Q for Q in [E(_sage_const_0 ), P, _sage_const_2  * P, P - P] if Q])

# each curve's own group of points
print(parent(P))
print(parent(E(_sage_const_0 )) == parent(D(_sage_const_0 )), parent(P) == E(_sage_const_0 ).parent(), parent(P) == parent(_sage_const_2  * P), P.parent() == parent(P))
print(parent(P)(_sage_const_0 ), parent(P)(_sage_const_0 , _sage_const_0 ), parent(P)(_sage_const_1 , _sage_const_0 ), parent(D(_sage_const_5 , _sage_const_5 ))(_sage_const_0 ))

# the integer 0 is the identity
print(P + _sage_const_0 , _sage_const_0  + P, P - _sage_const_0 , _sage_const_0  - P, sum([P, P]), sum([P, P, -P]), P + ZZ(_sage_const_0 ), P + False, sum([E(_sage_const_0 )]))
show(lambda: P + _sage_const_1 )
show(lambda: P + QQ(_sage_const_0 ))
show(lambda: _sage_const_1  - P)

# torsion: the group's elements, and its zero
T = D.torsion_subgroup()
g = T.gens()[_sage_const_0 ]
print(T(_sage_const_0 ), bool(T(_sage_const_0 )), parent(T(_sage_const_0 )) == T, parent(g) == T, parent(T.points()[_sage_const_1 ]) == D(_sage_const_0 ).parent())
print(_sage_const_2  * g, parent(_sage_const_2  * g) == T, parent(g + g) == T, parent(-g) == T, parent(g + D(_sage_const_5 , _sage_const_5 )) == T, parent(g.element()) == T)
print(g == D(_sage_const_5 , _sage_const_5 ), T(D(_sage_const_5 , _sage_const_5 )), parent(T(D(_sage_const_5 , _sage_const_5 ))) == T, g.order())
for lab in ['14a1', '15a1', '37a1', '11a3']:
    U = EllipticCurve(lab).torsion_subgroup()
    print(lab, U(_sage_const_0 ), len(U.points()), [parent(h) == U for h in U.gens()])
show(lambda: EllipticCurve('37a1').torsion_subgroup()(EllipticCurve('37a1')(_sage_const_0 , _sage_const_0 )))
# (a trivial torsion group takes the integer 0 but refuses the point E(0))
show(lambda: EllipticCurve('37a1').torsion_subgroup()(EllipticCurve('37a1')(_sage_const_0 )))
print(D.torsion_subgroup()(D(_sage_const_0 )), EllipticCurve('37a1').torsion_subgroup()(_sage_const_0 ))

# a rational curve's base ring
print(E.base_ring(), EllipticCurve([_sage_const_1 , _sage_const_2 ]).base_ring(), E.base_field())

# finite fields: the Frobenius polynomial and the counts over GF(p^k)
for p, a in [(_sage_const_5 , [_sage_const_1 , _sage_const_1 ]), (_sage_const_7 , [_sage_const_0 , _sage_const_1 ]), (_sage_const_11 , [_sage_const_1 , _sage_const_0 ]), (_sage_const_13 , [_sage_const_2 , _sage_const_3 ]), (_sage_const_101 , [_sage_const_1 , _sage_const_7 ]), (_sage_const_2 , [_sage_const_1 , _sage_const_1 , _sage_const_0 , _sage_const_0 , _sage_const_1 ]), (_sage_const_3 , [_sage_const_0 , _sage_const_1 , _sage_const_0 , _sage_const_1 , _sage_const_1 ])]:
    F = EllipticCurve(GF(p), a)
    print(p, a, F.frobenius_polynomial(), F.count_points(), F.count_points(_sage_const_1 ), F.count_points(_sage_const_5 ), F.trace_of_frobenius())
show(lambda: EllipticCurve(GF(_sage_const_5 ), [_sage_const_1 , _sage_const_1 ]).count_points(_sage_const_0 ))
F = EllipticCurve(GF(_sage_const_5 ), [_sage_const_1 , _sage_const_1 ])
Q = F(_sage_const_0 , _sage_const_1 )
print(Q - _sage_const_0 , _sage_const_0  - Q, Q + _sage_const_0 , _sage_const_0  + Q, sum([Q, Q]), bool(F(_sage_const_0 )))