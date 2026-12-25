# Generated from ../test_local_orders_elimination.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_32 = Integer(32); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_0 = Integer(0); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6); _sage_const_20000 = Integer(20000); _sage_const_10000 = Integer(10000); _sage_const_3000 = Integer(3000); _sage_const_3001 = Integer(3001); _sage_const_20001 = Integer(20001); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_100 = Integer(100); _sage_const_20 = Integer(20); _sage_const_1p5 = RealNumber('1.5')# Elimination, equality and large exponents in local term orders, and
# block_matrix of floating-point fields and Python floats (#20831, #19635)
def row(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
R = PolynomialRing(QQ, 'x,y', order='neglex'); x, y = R.gens()
def el(gens, v):
    return list(v.parent().ideal(gens).elimination_ideal(v).gens())
for g in ([x**_sage_const_32 , y**_sage_const_32 ], [x + y**_sage_const_2 ], [y*(y - _sage_const_1 )], [x*(y - _sage_const_1 )], [x - y, y*(y - _sage_const_1 )], [x - y**_sage_const_2 , y**_sage_const_3  - y**_sage_const_2 ], [x**_sage_const_2  - y, x*y - y**_sage_const_2 ],
          [x + y + x*y], [(x - _sage_const_1 )*y**_sage_const_2 , y**_sage_const_3 ], [x + x**_sage_const_2 *y, y**_sage_const_2 *(_sage_const_1  + x)], [x*(_sage_const_1  + x + y)], [(x + y**_sage_const_2 )*(y - _sage_const_1 )], [x**_sage_const_2  + x**_sage_const_3 , y**_sage_const_3  - x],
          [(x**_sage_const_2  - y)*(x + y**_sage_const_2 )*(y + _sage_const_1 ), (x**_sage_const_2  - y)*x], [R(_sage_const_0 )], [y - _sage_const_1 ]):
    row("eliminate from %s" % g, lambda: (el(g, x), el(g, y)))
P = PolynomialRing(QQ, 'x,y,z', order='neglex'); a, b, c = P.gens()
for g in ([a - b, b*(c - _sage_const_1 )], [a - b**_sage_const_2 , b**_sage_const_3  - c + a*b*c], [a + b*c + a*b, c*(b - _sage_const_1 )], [a**_sage_const_2  - b**_sage_const_3 , c - a*b], [a - b - c**_sage_const_2 , (b - _sage_const_1 )*c]):
    row("eliminate from %s" % g, lambda: [el(g, v) for v in (a, b, c)])
for v in (x + y, _sage_const_2 *x, x**_sage_const_2 , R(_sage_const_3 ), x*y):
    row("not a variable: %s" % v, lambda: [list(R.ideal(I).elimination_ideal(v).gens()) for I in ([R(_sage_const_1 )], [x**_sage_const_2 , y**_sage_const_3 ])])
for K in (ZZ, Zmod(_sage_const_4 ), Zmod(_sage_const_6 )):
    for order in ('neglex', 'degrevlex'):
        S = PolynomialRing(K, 'x,y', order=order); u, v = S.gens()
        if K is not ZZ:
            row("basis_is_groebner over %s" % K, lambda: S.ideal(u, v).basis_is_groebner())
S = PolynomialRing(ZZ, 'x,y', order='neglex'); u, v = S.gens()
row("equal over ZZ", lambda: [S.ideal(f) == S.ideal(g) for f, g in ((u + v, (_sage_const_1  + u)*(u + v)), (u + v, (_sage_const_2  + u)*(u + v)), (_sage_const_2 *u + _sage_const_2 *v, u + v),
    (u + v, -u - v), (u + _sage_const_2 , (u + _sage_const_2 )*(_sage_const_1  - v)), (u + _sage_const_2 , u + _sage_const_4 ), (_sage_const_1  + u, S(_sage_const_1 )), (S(_sage_const_0 ), u), (_sage_const_3 *u, _sage_const_2 *u))])
row("equal over ZZ", lambda: (S.ideal(u) == S.ideal(u, _sage_const_2 *u*v), S.ideal(u**_sage_const_2 , _sage_const_2 *u) == S.ideal(_sage_const_2 *u, u**_sage_const_2 ), S.ideal(u, v) == S.ideal(u, _sage_const_2 *v)))
row("hash", lambda: hash(S.ideal(u + v)) == hash(S.ideal((_sage_const_1  + u)*(u + v))))
row("large exponents", lambda: (R.ideal(x**_sage_const_20000 , y**_sage_const_20000 ).groebner_basis(), R.ideal(x**_sage_const_20000 , y**_sage_const_20000 ).vector_space_dimension(),
    R.ideal(x**_sage_const_10000 , y**_sage_const_10000 , x*y).vector_space_dimension(), R.ideal(x**_sage_const_3000  + x**_sage_const_3001 , y**_sage_const_3000 ).groebner_basis(), R.ideal(x**_sage_const_20000 , y**_sage_const_20000 ).reduce(x**_sage_const_3  + y**_sage_const_20001 )))
row("dimensions", lambda: [R.ideal(g).vector_space_dimension() for g in ([x**_sage_const_5  + y**_sage_const_7 , x**_sage_const_3 *y**_sage_const_2 ], [x**_sage_const_2 *y**_sage_const_3 , x**_sage_const_4 , y**_sage_const_7 ], [x*y, x**_sage_const_2  + y**_sage_const_3 ], [x, y])])
# floating-point fields and Python numbers fold from the left
L = [RDF, CDF, RR, CC, RealField(_sage_const_100 ), RealField(_sage_const_20 ), ComplexField(_sage_const_100 ), ComplexField(_sage_const_20 )]
f = float(_sage_const_1p5 ); z = complex(_sage_const_1p5 , _sage_const_1 ); h = matrix(QQ, [[_sage_const_1 /_sage_const_2 ]])
def blk(*r):
    m = block_matrix([list(r)]); return m.base_ring(), m.list()
for F in L:
    m = matrix(F, [[_sage_const_1 ]])
    row("%s" % F, lambda: [blk(*r) for r in ((f, m), (m, f), (z, m), (m, z), (f, h, m), (h, m, z), (f, z, m), (m, z, f))])
    row("%s, two fields" % F, lambda: [blk(m, matrix(G, [[_sage_const_1 ]]))[_sage_const_0 ] for G in L] + [blk(f, m, matrix(G, [[_sage_const_1 ]]))[_sage_const_0 ] for G in L])