# QQ['x']['y'] and a power series in x meet in the polynomials in y over QQ[['x']].
def show(f):
    try:
        v = f()
        return "%s in %s" % (v, v.parent()) if hasattr(v, 'parent') else repr(v)
    except Exception as e:
        return type(e).__name__

K = NumberField(polygen(QQ)^2 + 5, 'a')
bases = (ZZ, QQ, GF(7), GF(49, 'd'), K)
for A in (QQ['x'], ZZ['x'], GF(7)['x'], QQ['x'].fraction_field(), K['x']):
    y = A['y'].gen()
    x = A.gen()
    for B in bases:
        if A.base_ring() is K and B.characteristic():
            continue
        for t in (PowerSeriesRing(B, 'x').gen(), LaurentSeriesRing(B, 'x').gen()):
            print(repr(A), '|', repr(t.parent()))
            for f in (lambda: y + t, lambda: t*y, lambda: x*y - t^2 + O(t^4), lambda: ZZ(y == t), lambda: ZZ(A['y'](1 + x) == 1 + t), lambda: ZZ(A['y'](x^2) == O(t^2)), lambda: ZZ(A['y'](1) == 1 + O(t^2))):
                print('   ', show(f))

# Arithmetic in the ring.
y = QQ['x']['y'].gen()
x = y.parent().base_ring().gen()
t = QQ[['x']].gen()
u = y + t
P = u.parent()
for f in (lambda: u^3, lambda: u*(y - t), lambda: u - y, lambda: u/2, lambda: u + 1/y, lambda: 1/u, lambda: y/u, lambda: u*x, lambda: u + QQ['x,y'].gen(0), lambda: u(2), lambda: u(t), lambda: u.degree(), lambda: u.list(),
          lambda: u.derivative(), lambda: (u*y).quo_rem(u), lambda: u.resultant(y), lambda: (u^2 - 1).discriminant(), lambda: u.monic(), lambda: u[0], lambda: -u, lambda: ZZ(u == y + x), lambda: ZZ(u == y),
          lambda: ZZ(u + O(t^3) == u), lambda: u.leading_coefficient(), lambda: P(3), lambda: P(x), lambda: P(t^2 + O(t^4)), lambda: P(QQ['z'].gen()), lambda: P(1/t), lambda: P.fraction_field()(1/y), lambda: P.gen(),
          lambda: P.characteristic(), lambda: ZZ(P.is_exact()), lambda: u + QQ['z'].gen(), lambda: u + GF(7)(1)):
    print(show(f))

# Matrices and vectors.
for f in (lambda: matrix([[y, t], [1, 2]]), lambda: matrix([[u, 1], [1, u]]).determinant(), lambda: matrix([[u, y]])*vector([1, t]), lambda: vector([1, y])*u, lambda: vector([y, 1]) + vector([t, 1]), lambda: matrix([[u, 1/y]]).base_ring()(1)):
    print(show(f))

# What is in which ring, and which ring takes it.
rings = (y.parent(), P, QQ['x,y'], QQ['x,y,z'], y.parent().fraction_field(), QQ['x'], QQ[['x']], QQ, GF(7)['x']['y'])
for e in (u, P(3), P(0), P(t), u + O(t^3), 1/u):
    print(e, '|', [e in R for R in rings], [show(lambda: R(e)) for R in rings])

# A series in y, or in a third variable, has y as a coefficient, or meets it in the series over QQ['x'].
for A in (QQ, ZZ, GF(7)):
    y = A['x']['y'].gen()
    for s in (PowerSeriesRing(QQ, 'y').gen(), PowerSeriesRing(A, 'y').gen(), LaurentSeriesRing(A, 'y').gen(), PowerSeriesRing(A['x'], 'y').gen(), PowerSeriesRing(QQ['y'], 't').gen(), LaurentSeriesRing(QQ['y'], 'x').gen(),
              PowerSeriesRing(QQ['x,y'], 'x').gen(), PowerSeriesRing(A['x,y'], 't').gen(), PowerSeriesRing(A['x']['y'], 't').gen(), PowerSeriesRing(SR, 'x').gen(), PowerSeriesRing(A['z'], 't').gen()):
        print(repr(y.parent()), '|', repr(s.parent()), '|', [show(f) for f in (lambda: y + s, lambda: s*y, lambda: ZZ(y == s))])

# Orders and extensions into fraction fields over a finite field.
for O1 in (QuadraticField(-1, 'i').ring_of_integers(), ZZ):
    v = PowerSeriesRing(O1, 'x').gen()
    print([show(lambda: F(v + O(v^4))) for F in (GF(7)['x'].fraction_field(), CyclotomicField(5)['x'].fraction_field())])
