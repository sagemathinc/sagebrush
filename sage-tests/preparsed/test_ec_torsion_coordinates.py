# Generated from ../test_ec_torsion_coordinates.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_10 = Integer(10); _sage_const_11 = Integer(11); _sage_const_12 = Integer(12); _sage_const_13 = Integer(13); _sage_const_14 = Integer(14)# Elliptic-curve torsion subgroup coordinates, pinned against Sage 10.10.
def show(n, f):
    try:
        print('S%02d %s' % (n, f()))
    except Exception as e:
        print('S%02d ERR %s: %s' % (n, type(e).__name__, str(e)))

E = EllipticCurve([_sage_const_0 , _sage_const_1 ])
T = E.torsion_subgroup()
g = T.gen(_sage_const_0 )
show(_sage_const_1 , lambda: (g[_sage_const_0 ], tuple(g), g))
show(_sage_const_2 , lambda: (g[-_sage_const_1 ], g[:], g[_sage_const_0 ].parent() is ZZ))
show(_sage_const_3 , lambda: g[_sage_const_1 ])
show(_sage_const_4 , lambda: g[QQ(_sage_const_1 )/_sage_const_2 ])
show(_sage_const_5 , lambda: (g.parent() is T, tuple(g.vector()), tuple(g.element()), tuple(E(g))))
show(_sage_const_6 , lambda: (tuple(T.gens()[_sage_const_0 ]), tuple(T(E(_sage_const_2 , _sage_const_3 ))), tuple(T.points()[_sage_const_1 ])))
show(_sage_const_7 , lambda: (tuple(g + g), tuple(-g), tuple(_sage_const_6 *g), (_sage_const_2 *g).order()))
show(_sage_const_8 , lambda: (tuple(g + g.element()), tuple(g.element() - g)))
show(_sage_const_9 , lambda: [tuple(x) for x in T])

U = EllipticCurve([-_sage_const_1 , _sage_const_0 ]).torsion_subgroup()
u, v = U.gens()
show(_sage_const_10 , lambda: (tuple(u), tuple(v), tuple(u + v), tuple(u - u)))

V = EllipticCurve([_sage_const_0 , -_sage_const_1 , _sage_const_0 , -_sage_const_4 , _sage_const_4 ]).torsion_subgroup()
a, b = V.gens()
show(_sage_const_11 , lambda: (tuple(a), tuple(b), tuple(a + b), a.order(), b.order()))
show(_sage_const_12 , lambda: [(tuple(x), tuple(x.element())) for x in V])

W = EllipticCurve([_sage_const_0 , _sage_const_0 , _sage_const_1 , -_sage_const_1 , _sage_const_0 ]).torsion_subgroup()
show(_sage_const_13 , lambda: [(tuple(x), tuple(x.element())) for x in W])
show(_sage_const_14 , lambda: (g is T.gen(_sage_const_0 ), g is T.gens()[_sage_const_0 ]))
