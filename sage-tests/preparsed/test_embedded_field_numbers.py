# Generated from ../test_embedded_field_numbers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_2p2 = RealNumber('2.2'); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_100 = Integer(100); _sage_const_20 = Integer(20); _sage_const_30 = Integer(30); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0 = Integer(0); _sage_const_2p5 = RealNumber('2.5'); _sage_const_1p0 = RealNumber('1.0'); _sage_const_0p0 = RealNumber('0.0')# The numerical value of an element of a number field with an embedding, and its arithmetic with inexact numbers.
def p(s, f):
    try:
        r = f()
        print(s, '->', r, '|', parent(r))
    except Exception as e:
        print(s, '->', type(e).__name__)

K = QuadraticField(_sage_const_5 , names=('a',)); (a,) = K._first_ngens(1); J = QuadraticField(-_sage_const_5 , names=('j',)); (j,) = J._first_ngens(1); C = CyclotomicField(_sage_const_5 , names=('z',)); (z,) = C._first_ngens(1)
M = QuadraticField(_sage_const_5 , embedding=-_sage_const_2p2 , names=('b',)); (b,) = M._first_ngens(1); N3 = NumberField(polygen(QQ)**_sage_const_3  - _sage_const_2 , names=('c',)); (c,) = N3._first_ngens(1)
xs = [('a', a), ('b', b), ('j', j), ('1/2-j', _sage_const_1 /_sage_const_2  - j), ('z', z), ('c', c), ('K(2)', K(_sage_const_2 )), ('J(1/3)', J(_sage_const_1 /_sage_const_3 )), ('C(2)', C(_sage_const_2 ))]
for s, u in xs:
    for R in (RR, RDF, CC, CDF, RealField(_sage_const_100 ), ComplexField(_sage_const_100 ), RealField(_sage_const_20 ), float, complex, AA):
        if R is not AA or u is not c:
            p('%s(%s)' % (R, s), lambda: R(u))
    p('%s.n()' % s, lambda: u.n())
    p('%s.n(100)' % s, lambda: u.n(_sage_const_100 ))
    p('n(%s, digits=30)' % s, lambda: n(u, digits=_sage_const_30 ))
    for t in (_sage_const_0p5 , RDF(_sage_const_0p5 ), CC(_sage_const_1 , _sage_const_0p5 ), CDF(_sage_const_1 , _sage_const_0p5 ), float(_sage_const_0p5 ), complex(_sage_const_0 , _sage_const_1 )):
        k = '%s, %s of %s' % (s, t, parent(t))
        p('+ ' + k, lambda: u + t)
        p('r+ ' + k, lambda: t + u)
        p('- ' + k, lambda: u - t)
        p('r- ' + k, lambda: t - u)
        p('* ' + k, lambda: u*t)
        p('r* ' + k, lambda: t*u)
        p('/ ' + k, lambda: u/t)
        p('r/ ' + k, lambda: t/u)
        p('== ' + k, lambda: u == t)
for s, u in (('a', a), ('a/3-1', a/_sage_const_3  - _sage_const_1 ), ('b', b), ('K(2)', K(_sage_const_2 ))):
    for t in (_sage_const_0p5 , _sage_const_2p5 , RDF(-_sage_const_2p5 ), RealField(_sage_const_100 )(_sage_const_1 /_sage_const_3 ), float(_sage_const_2 )):
        p('< %s %s' % (s, t), lambda: (u < t, u <= t, u > t, u >= t, t < u, t <= u, t > u, t >= u))
    print(u == RR(u), u == RDF(u), u == RealField(_sage_const_100 )(u), RR(u) == u, u < RR(u), u >= RR(u), u != RR(u))
print(sorted([a, _sage_const_2p5 , _sage_const_2p2 , K(_sage_const_1 )]), max(a, _sage_const_2p5 ), min(a, _sage_const_2p5 ), round(a, _sage_const_3 ), sum([a, _sage_const_0p5 , _sage_const_1 ]))
p('exp', lambda: exp(_sage_const_1p0 )*a)
p('0/a', lambda: _sage_const_0p0 /a)
p('a/0', lambda: a/_sage_const_0p0 )