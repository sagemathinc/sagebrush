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

# A coefficient O(x^n) above the degree isn't printed, but stays: a later sum shows it.
for A in (QQ, GF(7)):
    S = A[['x']]; t = S.gen(); y = A['x']['y'].gen(); R = S['y']; Y = R.gen(); w = O(t^2)
    for f in (lambda: y + w*y, lambda: R([1, w]) + Y, lambda: R(1)*w + 1, lambda: R(t) - R(t + O(t^3)) + 1, lambda: (Y*(1 + w) - Y).list(), lambda: (w*y).list(), lambda: y*w + y,
              lambda: R([1, w]).degree(), lambda: R([1, w]).list(), lambda: R([1, w]).leading_coefficient(), lambda: R([1, w]).coefficients(), lambda: R([1, w]).dict(), lambda: ZZ(R([1, w]) == 1), lambda: ZZ(R([w]) == 0),
              lambda: ZZ(R([w, w]).is_zero()), lambda: R([w, w]).degree(), lambda: (R([1, w]) - 1).list(), lambda: R([w])*2 + 3, lambda: R([1, w])/2 + Y, lambda: R([1, w])/t + Y, lambda: R([1, w]).reverse(),
              lambda: (R([1, w])*t).list(), lambda: 0*R([1, w]), lambda: R([1, w]).resultant(Y + t), lambda: R([1, w]).quo_rem(Y + 1), lambda: (R([1, w])*Y + 1).list(), lambda: Y.quo_rem(R([w])), lambda: S(R([w])),
              lambda: R(w).list(), lambda: R([w]).list(), lambda: vector([1, Y])*w + vector([Y, Y]), lambda: (Y + w)*(Y - w), lambda: R([1, w])(Y).list(), lambda: 1/(Y + 1) + R([1, w])):
        print(show(f))

# The order: by degree, then by the lists of the series' coefficients.
for S in (QQ[['x']], ZZ[['x']], GF(7)[['x']], LaurentSeriesRing(QQ, 'x')):
    t = S.gen(); Y = S['y'].gen(); cs = [S(0), S(1), S(-1), t, -t, 2*t, 1 + t, t - t^2, t + t^2, t + O(t^2), 1 + O(t), 1 + O(t^3), t^3, -1 - t]
    for c in cs:
        print([ZZ(Y + c < Y + d) for d in cs], [ZZ(c*Y + 1 <= d*Y + t) for d in cs])
    print(sorted([Y - t, Y, Y + t, Y^2, S['y'](t), S['y'](1)]))

# Common divisors, and how often a value may be given.
t = QQ[['x']].gen(); Y = QQ[['x']]['y'].gen(); f = Y + t
for g in (f, f^2, 2*f, (1 + t)*f, f + 1, (f + 1)*f, t*Y + 1, (t*Y + 1)*f, Y^2 - t^2, Y^2):
    print(show(lambda: f.gcd(g)), show(lambda: g.gcd(f)), show(lambda: (t*Y + 1).gcd(g)))
for v in (vector([Y, 1]), vector([Y/(Y + 1), t]), Y, t*Y + 1, 1/f):
    print([show(e) for e in (lambda: v(3), lambda: v(3, 4), lambda: v(3, 4, 5), lambda: v(3, y=4), lambda: v(3, x=0), lambda: v(y=3), lambda: v(y=3, x=0), lambda: v(z=2), lambda: v(y=3, z=2))])

# A discriminant whose derivative is 0.
for S in (GF(2)[['x']], GF(3)[['x']], LaurentSeriesRing(GF(2), 'x'), GF(2)['x'], GF(3)['x'].fraction_field()):
    t = S.gen(); Y = S['y'].gen()
    print([show(lambda: f.discriminant()) for f in (Y^2 + t, Y^3 + t, Y^6 + t, Y^4 + t*Y^2 + 1, t*Y^2 + 1, Y^2 + Y + t)])
# … over Laurent series one that isn't known to be nonzero is an error, with poles, finite precision and in a high degree too.
for S in (LaurentSeriesRing(GF(2), 'x'), LaurentSeriesRing(GF(17), 'x')):
    t = S.gen(); Y = S['y'].gen(); n = 18 if S.characteristic() == 2 else 17
    print([show(lambda: f.discriminant()) for f in (Y^n + (t + O(t^3)), Y^n + 1/t, Y^n + O(t^3)*Y + t, Y^2 + 1/t, Y^2 + (t + O(t^3)), Y^2 + Y + 1/t)])
for S in (GF(2)[['x']], LaurentSeriesRing(GF(2), 'x'), QQ[['x']], LaurentSeriesRing(QQ, 'x'), LaurentSeriesRing(ZZ, 'x')):
    t = S.gen(); R = S['y']
    print([show(lambda: f.discriminant()) for f in (R(0), R(1), R(t), R(t + O(t^2)))])
# … and coefficients from a rational function field.
for S in (PowerSeriesRing(GF(2)['z'].fraction_field(), 'x'), LaurentSeriesRing(GF(2)['z'].fraction_field(), 'x'), PowerSeriesRing(QQ['z'].fraction_field(), 'x')):
    t = S.gen(); Y = S['y'].gen(); z = S(S.base_ring().gen())
    print([show(e) for e in (lambda: (Y^2 + t).discriminant(), lambda: (Y^2 + z*Y + t).discriminant(), lambda: (Y^3 + z*Y + t).discriminant(), lambda: (Y^2 + z*t).resultant(Y + t), lambda: (z*Y^2 + t).resultant(Y^2 + z), lambda: (Y/z + t).resultant(Y^2))])
# … and a resultant and a discriminant of a high degree with coefficients of finite precision.
for S in (LaurentSeriesRing(GF(7), 'x'),):
    t = S.gen(); Y = S['y'].gen()
    print([show(e) for e in (lambda: (Y^17 + (t + O(t^3))).resultant(Y^16 + 1), lambda: (Y^17 + Y + (1 + t + O(t^2))).resultant(Y^17 + t), lambda: (Y^17 + Y + (t + O(t^2))).discriminant())])
