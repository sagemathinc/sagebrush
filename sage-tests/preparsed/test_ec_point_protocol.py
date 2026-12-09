# Generated from ../test_ec_point_protocol.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_7 = Integer(7); _sage_const_11 = Integer(11); _sage_const_13 = Integer(13); _sage_const_3 = Integer(3); _sage_const_101 = Integer(101); _sage_const_6 = Integer(6); _sage_const_2p0 = RealNumber('2.0'); _sage_const_0p0 = RealNumber('0.0'); _sage_const_100 = Integer(100); _sage_const_20000 = Integer(20000); _sage_const_4 = Integer(4)# Elliptic-curve points as Sage's group elements: truth value, parent, the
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

# torsion elements in the group's basis: tuple(g), building from the
# generators' coefficients, iteration, membership; no xy() or len()
for lab in ['11a1', '15a1', '14a1', '37a1']:
    U = EllipticCurve(lab).torsion_subgroup()
    print(lab, [tuple(h) for h in U.gens()], [tuple(x) for x in U], all(parent(x) == U for x in U))
U = EllipticCurve('15a1').torsion_subgroup()
print(U([_sage_const_1 , _sage_const_0 ]), U([_sage_const_0 , _sage_const_1 ]), U([_sage_const_1 , _sage_const_3 ]), U([_sage_const_5 , _sage_const_6 ]), U((_sage_const_1 , _sage_const_1 )), parent(U([_sage_const_1 , _sage_const_3 ])) == U)
show(lambda: U([_sage_const_1 ]))
V = EllipticCurve('37a1').torsion_subgroup()
print(V(V(_sage_const_0 )), V([]), tuple(V(_sage_const_0 )), parent(next(iter(T))) == T)
show(lambda: g.xy())
print(g[_sage_const_0 ], list(g), g in g.parent(), g.element().xy())
show(lambda: len(g))
print(P in parent(P), P in D(_sage_const_0 ).parent(), _sage_const_0  in parent(P), P.parent().base_ring(), F(_sage_const_0 ).parent().base_ring())
for n in [True, QQ(_sage_const_2 ), _sage_const_2p0 , Mod(_sage_const_2 , _sage_const_7 )]:
    print(F.count_points(n))
show(lambda: F.count_points(QQ(_sage_const_3 ) / _sage_const_2 ))

# a torsion element converted into its curve's group is its own point;
# membership of torsion elements, points and 0; one point group per curve;
# torsion elements in group-coordinate order; rational multipliers and text
# coefficients; float(0) as the identity; no curve() or height() on a
# torsion element; point counts from text and non-finite floats
A = EllipticCurve([-_sage_const_1 , _sage_const_0 ]); H = A.torsion_subgroup(); h = H.gen(_sage_const_0 ); G = A(_sage_const_0 ).parent()
T = EllipticCurve('11a1').torsion_subgroup(); g = T.gen(_sage_const_0 ); P = EllipticCurve('37a1')(_sage_const_0 , _sage_const_0 )
F5 = EllipticCurve(GF(_sage_const_5 ), [_sage_const_1 , _sage_const_1 ]); Q = F5(_sage_const_0 , _sage_const_1 )
print(G(h), A(h), G(H.gen(_sage_const_1 )), A(h) == h.element())
print((h in G, h.element() in H, _sage_const_0  in T, T(_sage_const_0 ) in T, g in T, g.element() in T, A(_sage_const_0 ) in H, P in T))
print(P.parent() is P.parent(), Q.parent() is Q.parent(), P.parent() == EllipticCurve('37a1')(_sage_const_0 ).parent())
print([tuple(x) for x in sorted(T)], [tuple(x) for x in T], g < _sage_const_2 *g, T(_sage_const_0 ) < g)
for f in [lambda: g * QQ(_sage_const_2 ), lambda: QQ(_sage_const_2 ) * g, lambda: T(["2.5"])]:
    show(f)
print(T(["2"]), T([QQ(_sage_const_2 )]), g * _sage_const_2 , _sage_const_2  * g)
print(P + float(_sage_const_0 ), float(_sage_const_0 ) - Q, float(_sage_const_0 ) + P, Q - float(_sage_const_0 ))
for f in [lambda: P + float(_sage_const_1 ), lambda: P - _sage_const_0p0 , lambda: g.curve(), lambda: g.height()]:
    show(f)
print(F5.count_points("2"), F5.count_points(_sage_const_2p0 ))
for n in [float("inf"), float("nan"), "2.5"]:
    show(lambda: F5.count_points(n))
# conversion onto the curve asked; a torsion element ordered against the
# point it equals as points; membership as Sage answers it; integer text as
# ZZ reads it; the torsion element's missing attributes; RR's infinities
D = EllipticCurve('11a1'); D2 = EllipticCurve(D.a_invariants()); p = D(_sage_const_5 , _sage_const_5 )
TD = D.torsion_subgroup(); gd = TD.gen(_sage_const_0 ); U = EllipticCurve('37a1').torsion_subgroup(); E37 = EllipticCurve('37a1')
print(D2(p).curve() is D2, D(gd).curve() is D, D2(gd) == p, D(p) == p)
print((gd == p, gd < p, gd >= p, gd > p, gd <= p, p < gd, p >= gd), (_sage_const_2 *gd < p, p < _sage_const_2 *gd, gd < _sage_const_2 *gd))
print((E37(_sage_const_0 ) in U, E37(_sage_const_0 ) in TD, False in TD, QQ(_sage_const_0 ) in TD, _sage_const_0p0  in TD, True in TD, _sage_const_1  in TD, '0' in TD, None in TD))
print((D(_sage_const_0 ) in U, U(_sage_const_0 ) in U, U(_sage_const_0 ) in TD, gd in U, [] in U, [_sage_const_0 ] in TD, [] in TD, ['0x2'] in TD, [_sage_const_1 /_sage_const_2 ] in TD, E37(_sage_const_0 , _sage_const_0 ) in TD, _sage_const_2 *p in TD))
print(F5.count_points('0x2'), F5.count_points(b'2'), F5.count_points('_2'), TD(['0x2']), TD([b'2']), TD(['0o2']))
for n in ['0 x2', '2/1', RR('inf'), RR('nan'), RR('-inf'), RealField(_sage_const_100 )('inf'), RDF('inf'), RDF('nan')]:
    show(lambda: F5.count_points(n))
print([hasattr(gd, n) for n in ['curve', 'height', 'xy', 'has_finite_order', 'order', 'element', 'parent', 'is_zero']], [hasattr(p, n) for n in ['curve', 'height', 'xy', 'has_finite_order']])
# a long blank text is read in one pass
for f in [lambda: F5.count_points(' ' * _sage_const_20000  + '!'), lambda: F5.count_points(' ' * _sage_const_20000  + '2'), lambda: TD([' ' * _sage_const_20000  + '!'])]:
    show(f)
# another torsion group's element converts by its coordinates; another
# curve's identity into a trivial group; bytes up to a NUL, no bytearrays;
# a float subclass's infinity; a non-finite coefficient in a membership test
S4 = EllipticCurve([_sage_const_2 , _sage_const_0 ]).torsion_subgroup(); T4 = EllipticCurve([_sage_const_4 , _sage_const_0 ]).torsion_subgroup(); q4 = S4.gen(_sage_const_0 )
print((q4 in T4, T4(q4), T4(list(q4))), (TD.gen(_sage_const_0 ) in TD, TD(TD.gen(_sage_const_0 )) == TD.gen(_sage_const_0 )))
z11 = D(_sage_const_0 )
print(z11 in U, U(z11))
print(F5.count_points(b'2\x00\xff'), TD([b'2\x00\xff']))
for f in [lambda: F5.count_points(bytearray(b'2')), lambda: TD([bytearray(b'2')])]:
    show(f)
class MyFloat(float):
    pass
for f in [lambda: F5.count_points(MyFloat('inf')), lambda: F5.count_points(MyFloat('nan')), lambda: [float('inf')] in TD, lambda: [float('nan')] in TD]:
    show(f)
# RR's infinities by their class: no coefficient; a float subclass named as RR's is a float
for x in [RR('inf'), RR('-inf')]:
    show(lambda: [x] in TD)
    show(lambda: TD([x]))
class RealNumber(float):
    pass
for f in [lambda: F5.count_points(RealNumber('inf')), lambda: F5.count_points(RealNumber('nan'))]:
    show(f)