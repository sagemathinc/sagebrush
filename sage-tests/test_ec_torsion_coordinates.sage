# Elliptic-curve torsion subgroup coordinates, pinned against Sage 10.10.
def show(n, f):
    try:
        print('S%02d %s' % (n, f()))
    except Exception as e:
        print('S%02d ERR %s: %s' % (n, type(e).__name__, str(e)))

E = EllipticCurve([0, 1])
T = E.torsion_subgroup()
g = T.gen(0)
show(1, lambda: (g[0], tuple(g), g))
show(2, lambda: (g[-1], g[:], g[0].parent() is ZZ))
show(3, lambda: g[1])
show(4, lambda: g[QQ(1)/2])
show(5, lambda: (g.parent() is T, tuple(g.vector()), tuple(g.element()), tuple(E(g))))
show(6, lambda: (tuple(T.gens()[0]), tuple(T(E(2, 3))), tuple(T.points()[1])))
show(7, lambda: (tuple(g + g), tuple(-g), tuple(6*g), (2*g).order()))
show(8, lambda: (tuple(g + g.element()), tuple(g.element() - g)))
show(9, lambda: [tuple(x) for x in T])

U = EllipticCurve([-1, 0]).torsion_subgroup()
u, v = U.gens()
show(10, lambda: (tuple(u), tuple(v), tuple(u + v), tuple(u - u)))

V = EllipticCurve([0, -1, 0, -4, 4]).torsion_subgroup()
a, b = V.gens()
show(11, lambda: (tuple(a), tuple(b), tuple(a + b), a.order(), b.order()))
show(12, lambda: [(tuple(x), tuple(x.element())) for x in V])

W = EllipticCurve([0, 0, 1, -1, 0]).torsion_subgroup()
show(13, lambda: [(tuple(x), tuple(x.element())) for x in W])
show(14, lambda: (g is T.gen(0), g is T.gens()[0]))
