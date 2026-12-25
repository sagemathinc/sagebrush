# is_square of a polynomial or a constant is decided in its own ring, and the root is an element of it.
def t(label, f):
    try:
        v = f()
        print(label, '->', v)
    except Exception as e:
        print(label, '-> an error')

def u(label, f):
    # (of the two roots either is right)
    a = [is_square(f), f.is_square()]
    for ok, r in (is_square(f, root=True), f.is_square(root=True)):
        a.append((ok, r.parent() is f.parent() and r^2 == f) if ok else (ok, r))
    print(label, '->', *a)

K = QuadraticField(-1, 'i'); i = K.gen()
for B in (ZZ, QQ, GF(2), GF(7), GF(9, 'a'), GF(8, 'b'), K):
    for R in (B['x'], B['s,t'], PolynomialRing(B, 's,t', order='lex')):
        x, y = R.gen(0), R.gens()[-1]
        if B is GF(2) or B is GF(8, 'b'):
            L = [R(0), R(1), x, x^2, x^2 + 1, x^4 + y^2, x^2 + x, (x + y + 1)^6, (x^3 + x + 1)^2*(x + 1)]
        else:
            L = [R(0), R(1), R(2), R(4), R(-1), R(-4), x, x^2, 2*x^2, -x^2, 4*(x + 2*y + 1)^2, -(x + 1)^4, x^2 + 1, x^3,
                 (x^2 + 5)^2*(y + 2)^6, (x^2 + 5)^2*(y + 2)^5, (2*x + 2)^2 + 1]
        for f in L:
            u('%s %s' % (R, f), f)
x = K['x'].gen()
u('K', (i*x + 1)^2); u('K', i*x^2); u('K', 2*i*x^2)
x = QQ['x'].gen()
u('QQ', x^2/4); u('QQ', x^2/2)
for S in (RR['x'], CC['x'], RDF['x'], CDF['x'], RR['s,t']):
    for c in (0, 2, 4, -1, -4):
        t('%s %s' % (S, c), lambda: (is_square(S(c)), is_square(S(c), root=True)))
for c in (SR(2), SR(4), SR(-1), SR(0), SR(pi), SR(1/4), SR(2.5)):
    t('SR %s' % c, lambda: (is_square(c), is_square(c, root=True)))
var('z')
t('SR z', lambda: is_square(z^2))
for c in (CC(-2), CC(2), CDF(-1), ComplexField(100)(-4)):
    t('%s' % c, lambda: is_square(c, root=True))
t('None', lambda: is_square(None))
t('4 as a string', lambda: is_square('4'))
print(is_square(ZZ['x'](4), root=True)[1].parent())
