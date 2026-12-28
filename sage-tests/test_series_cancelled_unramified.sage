# Series over Qq and Zq with a cancelled coefficient O(p^n), used on: the coefficients asked for keep what is known.
# Every line of the .out file is Sage 10.10's own.
def t(n, f):
    try: r = f(); print(n, '|', ' '.join(str(r).split()))
    except Exception as e: print(n, '|', type(e).__name__)
def c(f): return [(f[i], f[i].precision_absolute()) for i in range(min(4, f.prec()))]
for n, K in (('Qq42', Qq(4, 2, names='a')), ('Zq42', Zq(4, 2, names='a')), ('Qq93', Qq(9, 3, names='a')), ('Zq94', Zq(9, 4, names='a')), ('Qq255', Qq(25, 5, names='a')), ('Zq83', Zq(8, 3, names='a'))):
    p = K.prime(); u = 1 + p^K.precision_cap(); z = PowerSeriesRing(K, 'z', default_prec=5).gen(); w = LaurentSeriesRing(K, 'z', default_prec=5).gen()
    e = 1 + z - 1; f = (u*z + z^2 + O(z^4)) - z; g = (u*z + z^2) - z; h = (e + O(z^4))/p
    t(n + ' e', lambda: (e, c(e))); t(n + ' e/p', lambda: (e/p, c(e/p))); t(n + ' h', lambda: (h, c(h), h.list(), h.valuation())); t(n + ' 1+h', lambda: (1 + h, c(1 + h))); t(n + ' h*p', lambda: (h*p, c(h*p)))
    t(n + ' ((1+z)^3-1)/p', lambda: ((1 + z + O(z^2))^3 - 1)/p)
    t(n + ' f', lambda: (f, c(f), f.valuation(), f.degree(), f.is_unit())); t(n + ' f(p*z+z^2)', lambda: c(f(p*z + z^2))); t(n + ' f(z+z^2)', lambda: c(f(z + z^2))); t(n + ' g(p*z+z^2)', lambda: c(g(p*z + z^2))); t(n + ' g(p)', lambda: g(K(p)))
    t(n + ' f\'', lambda: f.derivative()); t(n + ' f(2*z)', lambda: f(2*z)); t(n + ' e+f', lambda: (e + f, c(e + f))); t(n + ' f*(1+z)', lambda: f*(1 + z)); t(n + ' -f', lambda: -f)
    t(n + ' f/f', lambda: f/f); t(n + ' 1/f', lambda: 1/f); t(n + ' as L', lambda: c(z.parent()(u*w + w^2 + O(w^4)) - z)); t(n + ' == z^2', lambda: (f == z^2, f == z))
    v = vector([e, f]); t(n + ' v+v', lambda: c((v + v)[1])); t(n + ' p*v', lambda: c((p*v)[1]))
# over Zq all coefficients are integral, the unknown ones too
K = Zq(9, 4, names='a')
for n, S in (('P', PowerSeriesRing), ('L', LaurentSeriesRing)):
    z = S(K, 'z').gen(); f = 1+z-1+O(z^5); g = 1+z-z^2-1+O(z^3); h = 1+z-z+O(z^4)
    for m, q in (('f^2', lambda: f^2), ('g^2', lambda: g^2), ('f*g', lambda: f*g), ('f^3', lambda: f^3), ('h*f', lambda: h*f), ('f/h', lambda: f/h), ('g/h', lambda: g/h), ('f*f*g', lambda: f*f*g), ('h(f)', lambda: h(f)), ('f(z+O)', lambda: f(z+z^2+O(z^3))), ('g(f*z)', lambda: g(f*z)), ('1/h', lambda: 1/h), ('f^2+g', lambda: f^2+g), ('(f*z)^2', lambda: (f*z)^2)):
        t('Zq '+n+' '+m, q); t('Zq '+n+' '+m+' prec', lambda: q().prec())
# 1 + z - z is used as 1
for nm, K, M in (('Qq', Qq(9, 4, names='a'), Zq(9, 4, names='a')), ('Zq', Zq(9, 4, names='a'), Qq(9, 4, names='a'))):
    for n, S, T in (('P', PowerSeriesRing, LaurentSeriesRing), ('L', LaurentSeriesRing, PowerSeriesRing)):
        z = S(K, 'z').gen()
        for m, h in (('h', 1+z-z), ('hO', 1+z-z+O(z^4))):
            for w, q in (('is', lambda: (h[1] == 0, h.is_unit(), h.degree(), h.valuation())), ('str', lambda: h), ('1/h', lambda: 1/h), ('T(h)', lambda: T(K, 'z')(h)), ('S(M)(h)', lambda: S(M, 'z')(h)), ('h^2', lambda: h^2), ('h/3', lambda: h/3), ('h(z^2)', lambda: h(z^2)), ('h*z', lambda: h*z), ('h - 1', lambda: h - 1)): t(' '.join((nm, n, m, w)), q)
# what needs a first term takes an O(p^n) before it as 0
for n, K, S in (('Qq P', Qq(9, 4, names='a'), PowerSeriesRing), ('Qq L', Qq(9, 4, names='a'), LaurentSeriesRing), ('Zq L', Zq(9, 4, names='a'), LaurentSeriesRing)):
    z = S(K, 'z').gen(); e = 1+z-1; m = z^2+z-z
    def d(f): return (f, f.prec(), [(f[i], f[i].precision_absolute()) for i in range(3)])
    t(n+' reverse', lambda: d((e + O(z^4)).reverse())); t(n+' reverse pole', lambda: d((1/z + z - 1/z).reverse())); t(n+' g(e)', lambda: d((1+z+z^2+O(z^3))(e))); t(n+' m^(1/2)', lambda: d(m^(1/2))); t(n+' nth_root', lambda: d(m.nth_root(2))); t(n+' m^(-1/2)', lambda: d(m^(-1/2)))
# calls that change or lose nothing, values, and series over QQ or ZZ beside those over Qq and Zq
def q(c): return (c, c.precision_absolute())
for nm, K in (('Qq', Qq(9, 4, names='a')), ('Zq', Zq(9, 4, names='a'))):
    for n, S in (('P', PowerSeriesRing), ('L', LaurentSeriesRing)):
        z = S(K, 'z', default_prec=6).gen(); x = QQ[['z']].gen(); f = z^2-z^2+O(z^5); e = 1+z-1; g = (z+z^2+O(z^5))-z; r = e/z; d = 82*z-z+O(z^8); v = z^0-z^0+O(z^4); w = -(z-z)
        A = lambda m, h: t('%s %s %s' % (nm, n, m), h)
        A('nth_root prec=1', lambda: (1+z+z^2-z).nth_root(2, prec=1)); A('e/z', lambda: (r.integral(), r(0), r(K(0)), r(int(0)), r(z-z), r.log(3))); A('pole', lambda: ((1/z+z-1/z)(0), (1/z+z-1/z)(K(0)), (1/z+z-1/z)(z-z), (1/z+z-1/z)(K(0).add_bigoh(1)))); A('sin g', lambda: (g.sin(), q(g.sin()[1])))
        for m, h in (('x+f', lambda: x+f), ('x-f', lambda: x-f), ('x+g', lambda: x+g), ('x*g', lambda: x*g), ('g(x)', lambda: g(x)), ('x+w', lambda: x+w), ('x/(1+z*f)', lambda: x/(1+z*f)), ('ZZ+f', lambda: ZZ[['z']].gen()+f)): A(m, lambda: (h(), h().prec(), h().parent()))
        A('x*', lambda: (x*f, x*w)); A('at x', lambda: ((z^2-z^2)(x), f(x), v(x), w(x))); A('[2]', lambda: [q(h[2]) for h in (x+g, g(x), x+w, e(x), v(x))])
        A('e', lambda: (q(e.derivative()[0]), (e^2).prec()))
        if n == 'P':
            for m, u, k in (('g', g, 1), ('e', e, 0)): A(m + ' kept', lambda: [q(c) for c in (u.shift(1)[k+1], u.derivative()[0], (-u)[k], u.V(2)[2*k], (u*3)[k], (u/3)[k], u.add_bigoh(3)[k], u.shift(0)[k], u.change_ring(K)[k], u.nth_root(1)[k] if k else 0*u[k], (u/1)[k])])
            A('r[-1]', lambda: q(r[-1]))
            for y in (3, int(3), 9, 3/2, K(3)): A('e(%s)' % y, lambda: q(K(e(y))))
        else: A('map c+1', lambda: (g.map_coefficients(lambda c: c+1), g.map_coefficients(lambda c: c+1)[1]))
        if nm == 'Zq': A('^2 prec', lambda: [(u^2).prec() for u in (f, d, g, g.nth_root(1), g/1, g.change_ring(K), g*z/z, g.map_coefficients(lambda c: c))])
# sine and cosine at a constant term O(p^n)
for nm, K in (('Qq41', Qq(4, 1, names='a')), ('Zq41', Zq(4, 1, names='a')), ('Qq94', Qq(9, 4, names='a')), ('Zq94', Zq(9, 4, names='a'))):
    z = PowerSeriesRing(K, 'z', default_prec=6).gen(); e = 1+z-1
    for m, f in (('e', e), ('e+O', e+O(z^4))): t(nm+' sin, cos '+m, lambda: (q(f.sin(4)[0]), q(f.sin(4)[1]), q(f.cos(4)[0])))
# a series with a precision converted to Qp and Zp keeps it
for nm, K, B in (('Qq -> Qp', Qq(9, 4, names='a'), Qp(3, 4)), ('Zq -> Zp', Zq(9, 4, names='a'), Zp(3, 4))):
    for m, S in (('P', PowerSeriesRing), ('L', LaurentSeriesRing)):
        z = S(K, 'z').gen(); F = S(B, 'z', default_prec=3)
        for f in (1+z+O(z^5), z^2-z^2+O(z^5), 2+z^3+O(z^4)): t('%s %s %s' % (nm, m, f), lambda: (F(f), F(f).prec(), F(f).add_bigoh(2), F(f).add_bigoh(9)))
