# The numerical value of an element of a number field with an embedding, and its arithmetic with inexact numbers.
def p(s, f):
    try:
        r = f()
        print(s, '->', r, '|', parent(r))
    except Exception as e:
        print(s, '->', type(e).__name__)

K.<a> = QuadraticField(5); J.<j> = QuadraticField(-5); C.<z> = CyclotomicField(5)
M.<b> = QuadraticField(5, embedding=-2.2); N3.<c> = NumberField(polygen(QQ)^3 - 2)
xs = [('a', a), ('b', b), ('j', j), ('1/2-j', 1/2 - j), ('z', z), ('c', c), ('K(2)', K(2)), ('J(1/3)', J(1/3)), ('C(2)', C(2))]
for s, u in xs:
    for R in (RR, RDF, CC, CDF, RealField(100), ComplexField(100), RealField(20), float, complex, AA):
        if R is not AA or u is not c:
            p('%s(%s)' % (R, s), lambda: R(u))
    p('%s.n()' % s, lambda: u.n())
    p('%s.n(100)' % s, lambda: u.n(100))
    p('n(%s, digits=30)' % s, lambda: n(u, digits=30))
    for t in (0.5, RDF(0.5), CC(1, 0.5), CDF(1, 0.5), float(0.5), complex(0, 1)):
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
for s, u in (('a', a), ('a/3-1', a/3 - 1), ('b', b), ('K(2)', K(2))):
    for t in (0.5, 2.5, RDF(-2.5), RealField(100)(1/3), float(2)):
        p('< %s %s' % (s, t), lambda: (u < t, u <= t, u > t, u >= t, t < u, t <= u, t > u, t >= u))
    print(u == RR(u), u == RDF(u), u == RealField(100)(u), RR(u) == u, u < RR(u), u >= RR(u), u != RR(u))
print(sorted([a, 2.5, 2.2, K(1)]), max(a, 2.5), min(a, 2.5), round(a, 3), sum([a, 0.5, 1]))
p('exp', lambda: exp(1.0)*a)
p('0/a', lambda: 0.0/a)
p('a/0', lambda: a/0.0)
