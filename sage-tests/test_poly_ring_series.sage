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

# Series with an error term: the fraction of least recurrence that agrees with it to its precision.
for S in (LaurentSeriesRing(QQ, 'u'), LaurentSeriesRing(GF(7), 'u')):
    u = S.gen()
    for e in (1 + O(u^3), u + u^3 + O(u^4), 1/u + O(u^4), 1/(1 - u - u^2) + O(u^8), 2/u^2 + 3 + u^2 + O(u^3), (1 + u)/(1 + 3*u^2) + O(u^12), O(u^2)):
        print(repr(S), '|', [val(lambda: B['x'].fraction_field()(e)) for B in (QQ, GF(7))])

# Which coefficient rings a fraction field takes: with a negative power, with an error term, constant to its precision.
Cs = (ZZ, QQ, GF(5), GF(7), GF(25, 'b'), GF(4, 'c'), Zmod(6), Zmod(8), K, AA, QQbar, RR, RDF, Qp(5), Qp(7), SR, ZZ['x'], QQ['x'], GF(7)['x'], K['x'],
      QQ['t'], QQ['x,y'], QQ['x']['y'], QQ['x'].fraction_field(), QQ[['x']])
Fs = [B['x'].fraction_field() for B in (ZZ, QQ, GF(7), GF(2), GF(4, 'c'), GF(25, 'b'), K, AA)]
def show(f):
    try:
        return repr(f())
    except Exception as e:
        return type(e).__name__

for B in Cs:
    u = LaurentSeriesRing(B, 'u').gen()
    for e in (0*u, u^-1, u + O(u^4), 1 + O(u^3), u^2):
        print(repr(B), '|', e, '|', [show(lambda: F(e)) for F in Fs])
F = Fs[1]
print(show(lambda: F(PowerSeriesRing(F, 't').gen())))

# A coefficient ring with no way into the ring's own.
for B in (GF(5), GF(25, 'b'), Zmod(6), Qp(5, 4), SR, RR, K):
    t = PowerSeriesRing(B, 't').gen()
    print(repr(B), '|', [show(lambda: C['x'](e)) for C in (AA, QQbar, GF(4, 'c'), GF(25, 'b')) for e in (t, 0*t)])

# Two levels: a series over the innermost ring, in the inner variable, is a coefficient; others go by their coefficients.
T = GF(7)['x']['y']
y = T.gen()
for B in (ZZ, QQ, GF(7), GF(5), GF(49, 'd'), GF(7)['x'], CC):
    for v in ('x', 't'):
        u = PowerSeriesRing(B, v).gen()
        print(repr(B), v, '|', [show(f) for f in (lambda: T(u + 3), lambda: T(1 + O(u^3)), lambda: Y(u + 1), lambda: y + u, lambda: u * y, lambda: y - u, lambda: ZZ(T(1) == u^0))])
u = GF(7)[['y']].gen()
print([show(f) for f in (lambda: y + u, lambda: y * u, lambda: y - u^2, lambda: ZZ(y == u), lambda: y + O(u^2))])
print(show(lambda: P(LaurentSeriesRing(QQ[['x']], 'y')(0))), show(lambda: P(PowerSeriesRing(QQ[['x']], 'y')(1))))

# Quotients: a series over polynomials in the same variable has its coefficients in the quotient; no other is an element.
q7 = GF(7)['x'].quotient(GF(7)['x'].gen()^2 + 1, 'w')
w = q7.gen()
z = GF(7)['x'][['z']].gen()
print([show(f) for f in (lambda: w + z, lambda: z * w, lambda: z - w, lambda: w - z, lambda: w + ZZ['x'][['z']].gen(), lambda: w * O(z^3))])
print([ZZ(f()) for f in (lambda: q7(1) == z^0, lambda: z^0 == q7(1), lambda: w == GF(7)[['y']].gen(), lambda: w == GF(5)['x'][['z']].gen())])
print([ZZ(s in Q) for Q in (q, q7) for s in (QQ[['x']].gen(), GF(7)[['x']].gen(), z^0, z, O(z^3))])
