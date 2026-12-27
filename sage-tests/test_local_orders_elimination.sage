# Elimination, equality and large exponents in local term orders, and
# block_matrix of floating-point fields and Python floats (#20831, #19635)
def row(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
R = PolynomialRing(QQ, 'x,y', order='neglex'); x, y = R.gens()
def el(gens, v):
    return list(v.parent().ideal(gens).elimination_ideal(v).gens())
for g in ([x^32, y^32], [x + y^2], [y*(y - 1)], [x*(y - 1)], [x - y, y*(y - 1)], [x - y^2, y^3 - y^2], [x^2 - y, x*y - y^2],
          [x + y + x*y], [(x - 1)*y^2, y^3], [x + x^2*y, y^2*(1 + x)], [x*(1 + x + y)], [(x + y^2)*(y - 1)], [x^2 + x^3, y^3 - x],
          [(x^2 - y)*(x + y^2)*(y + 1), (x^2 - y)*x], [R(0)], [y - 1]):
    row("eliminate from %s" % g, lambda: (el(g, x), el(g, y)))
P = PolynomialRing(QQ, 'x,y,z', order='neglex'); a, b, c = P.gens()
for g in ([a - b, b*(c - 1)], [a - b^2, b^3 - c + a*b*c], [a + b*c + a*b, c*(b - 1)], [a^2 - b^3, c - a*b], [a - b - c^2, (b - 1)*c]):
    row("eliminate from %s" % g, lambda: [el(g, v) for v in (a, b, c)])
for v in (x + y, 2*x, x^2, R(3), x*y):
    row("not a variable: %s" % v, lambda: [list(R.ideal(I).elimination_ideal(v).gens()) for I in ([R(1)], [x^2, y^3])])
for K in (ZZ, Zmod(4), Zmod(6)):
    for order in ('neglex', 'degrevlex'):
        S = PolynomialRing(K, 'x,y', order=order); u, v = S.gens()
        if K is not ZZ:
            row("basis_is_groebner over %s" % K, lambda: S.ideal(u, v).basis_is_groebner())
S = PolynomialRing(ZZ, 'x,y', order='neglex'); u, v = S.gens()
row("equal over ZZ", lambda: [S.ideal(f) == S.ideal(g) for f, g in ((u + v, (1 + u)*(u + v)), (u + v, (2 + u)*(u + v)), (2*u + 2*v, u + v),
    (u + v, -u - v), (u + 2, (u + 2)*(1 - v)), (u + 2, u + 4), (1 + u, S(1)), (S(0), u), (3*u, 2*u))])
row("equal over ZZ", lambda: (S.ideal(u) == S.ideal(u, 2*u*v), S.ideal(u^2, 2*u) == S.ideal(2*u, u^2), S.ideal(u, v) == S.ideal(u, 2*v)))
row("hash", lambda: hash(S.ideal(u + v)) == hash(S.ideal((1 + u)*(u + v))))
row("large exponents", lambda: (R.ideal(x^20000, y^20000).groebner_basis(), R.ideal(x^20000, y^20000).vector_space_dimension(),
    R.ideal(x^10000, y^10000, x*y).vector_space_dimension(), R.ideal(x^3000 + x^3001, y^3000).groebner_basis(), R.ideal(x^20000, y^20000).reduce(x^3 + y^20001)))
row("dimensions", lambda: [R.ideal(g).vector_space_dimension() for g in ([x^5 + y^7, x^3*y^2], [x^2*y^3, x^4, y^7], [x*y, x^2 + y^3], [x, y])])
# floating-point fields and Python numbers fold from the left
L = [RDF, CDF, RR, CC, RealField(100), RealField(20), ComplexField(100), ComplexField(20)]
f = float(1.5); z = complex(1.5, 1); h = matrix(QQ, [[1/2]])
def blk(*r):
    m = block_matrix([list(r)]); return m.base_ring(), m.list()
for F in L:
    m = matrix(F, [[1]])
    row("%s" % F, lambda: [blk(*r) for r in ((f, m), (m, f), (z, m), (m, z), (f, h, m), (h, m, z), (f, z, m), (m, z, f))])
    row("%s, two fields" % F, lambda: [blk(m, matrix(G, [[1]]))[0] for G in L] + [blk(f, m, matrix(G, [[1]]))[0] for G in L])
