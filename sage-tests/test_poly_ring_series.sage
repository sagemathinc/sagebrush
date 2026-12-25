# Power series convert into polynomial rings by their known coefficients, Laurent series never.
def val(f):
    try:
        v = f()
        return "%r in %r" % (v, v.parent())
    except Exception as e:
        return type(e).__name__

K = NumberField(polygen(QQ)^2 + 5, 'a')
Bs = (ZZ, QQ, GF(7), Zmod(8), GF(25, 'b'), K)
for S in (PowerSeriesRing(QQ, 's'), PowerSeriesRing(GF(7), 't'), LaurentSeriesRing(QQ, 's'), LaurentSeriesRing(GF(7), 't')):
    u = S.gen()
    for e in (S(0), S(3), u, u^2 + 1, 3 + u + O(u^4)):
        print(repr(S), '|', e)
        print('   ', [val(lambda: B['s'](e)) for B in Bs])

# The arithmetic of the two does not go through that conversion.
u = LaurentSeriesRing(QQ, 's').gen()
w = PowerSeriesRing(QQ, 's').gen()
for B in (ZZ, QQ, GF(7), K):
    g = B['s'].gen()
    for e in (u, w):
        print(repr(B), '|', [val(f) for f in (lambda: e + g, lambda: g * e, lambda: g - e, lambda: ZZ(g == e))])

# A real fraction over a constant is divided out first.
for A in (RR, RealField(100)):
    g = A['t'].gen()
    F = g.parent().fraction_field()
    for e in (F(g.parent()(1), g.parent()(2)), F(4*g + 6, g.parent()(2)), F(g^2 - 1, g.parent()(1/2)), F(g.parent()(1), g)):
        print(repr(A), '|', [val(lambda: B['s'](e)) for B in Bs])

# Converting is not coercing: quotients, rings of two levels and series over QQ['x'] take no power series.
R = ZZ['x']
u = QQ[['x']].gen()
q = R.quotient(R.gen()^2 + 1, 'w')
Y = QQ['x']['y']
P = PowerSeriesRing(QQ['x'], 'y')
L = LaurentSeriesRing(QQ[['x']], 'y')
print(val(lambda: q(u)), [val(f) for f in (lambda: q.gen() + u, lambda: u / q.gen(), lambda: ZZ(q.gen() == u), lambda: ZZ(q(1) == u^0))])
v = QQ[['t']].gen()
print([val(f) for f in (lambda: Y.gen() + v, lambda: v * Y.gen(), lambda: ZZ(Y(1) == v^0), lambda: P(L(1)), lambda: ZZ(L(1) in P))])

# Series into fraction fields: a Laurent series over a power of the variable.
for S in (LaurentSeriesRing(QQ, 'x'), LaurentSeriesRing(GF(7), 't'), PowerSeriesRing(QQ, 's'), P):
    u = S.gen()
    for e in (S(0), S(1), u^2, 1/u, 3/u^2 + u):
        print(repr(S), '|', e, '|', [val(lambda: B['x'].fraction_field()(e)) for B in (ZZ, QQ, GF(7))])
