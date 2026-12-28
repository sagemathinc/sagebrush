# Series over unramified p-adic extensions in which a coefficient cancels, and four more points of the same
# change: every line of the .out file is Sage 10.10's own.
def show(t, f):
    try: r = f()
    except Exception as e: r = type(e).__name__
    print(t, '|', r)

for n, B in (('Zq9', Zq(9, 4, names='t')), ('Qq9', Qq(9, 3, names='t')), ('Zq4', Zq(4, 5, names='t')), ('Qq25', Qq(25, 3, names='t'))):
    t = B.gen()
    for k, mk in (('power', PowerSeriesRing), ('Laurent', LaurentSeriesRing)):
        z = mk(B, 'z', default_prec=5).gen()
        for fn, f in (('(1+z)-(1+t*z)', (1+z)-(1+t*z)), ('(1+z+z^2)-z^2', (1+z+z^2)-z^2), ('1+z-1', 1+z-1), ('(1+z)-(1+z)', (1+z)-(1+z)), ('1+z-z', 1+z-z)):
            for q, g in (('f', lambda: f), ('valuation', lambda: f.valuation()), ('is_unit', lambda: bool(f.is_unit())), ('degree', lambda: f.degree()), ('f/f', lambda: f/f), ('z/f', lambda: z/f), ('1/f', lambda: 1/f), ('f/z', lambda: f/z), ('f^2', lambda: f^2), ('prec 1/f', lambda: (1/f).prec()), ('parent f/z', lambda: (f/z).parent())):
                show('%s %s %s: %s' % (n, k, fn, q), g)

P = CC['a']
for k, mk in (('power', PowerSeriesRing), ('Laurent', LaurentSeriesRing)):
    q = mk(P, 'q').gen()
    for c in (I, 2*I, 1/2+I/3, I^2, 1/(1+I)):
        show('%s over CC[a], q(%s)' % (k, c), lambda: (q(c), q(c).parent() is P))
        show('%s over CC[a], (q^2+3*q)(%s)' % (k, c), lambda: ((q^2+3*q)(c), (q^2+3*q)(c).parent() is P))

for K in (QQ, Frac(QQ['t']), CC, QuadraticField(-1, 'i')):
    q = PowerSeriesRing(K, 'q').gen()
    for c in (2*I, 1+I, I-I):
        show('%s == O(q^0) over %s' % (c, K), lambda: (bool(c == O(q^0)), bool(O(q^0) == c)))

x = QQ['z'].gen()
for n, K in (('Qq9', Qq(9, 3, names='a')), ('Zq9', Zq(9, 3, names='a')), ('Qq25', Qq(25, 3, names='a'))):
    z = PowerSeriesRing(K, 'z', default_prec=4).gen(); p = K.prime()
    for fn, f in (('(1+p*x)/(p+x)', (1+p*x)/(p+x)), ('(p+x)/(1+p*x)', (p+x)/(1+p*x)), ('1/(p+x)', 1/(p+x)), ('p/(1+x)', p/(1+x)), ('x/(p^2+x)', x/(p^2+x))):
        for on, op in (('z*', lambda: z*f), ('z/', lambda: z/f), ('z+', lambda: z+f), ('/z', lambda: f/z)):
            show('%s %s %s' % (n, on, fn), op)
        show('%s precisions of z/ %s' % (n, fn), lambda: [c.precision_absolute() for c in (z/f).list()])

z = LaurentSeriesRing(QQ, 'z').gen()
for d in (-3, -1, 0, 1, 2, 5):
    show('QQ[[z]](1+z+O(z^3), prec=%s)' % d, lambda: QQ[['z']](1+z+O(z^3), prec=d))
    show('QQ[[w]](O(z^3), prec=%s)' % d, lambda: QQ[['w']](O(z^3), prec=d))

for a in (5, 8):
    for b in (5, 8):
        z = LaurentSeriesRing(PowerSeriesRing(QQ, 'x', default_prec=a), 'z').gen(); D = PowerSeriesRing(QQ, 'x', default_prec=b)
        show('coefficients cut at %s into %s' % (a, b), lambda: PowerSeriesRing(D, 'z')(1+z+O(z^3)))
