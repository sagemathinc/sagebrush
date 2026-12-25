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
q = QQ['q'].gen()
C = NumberField(q^3 - 2, 'a'); D = NumberField(q^4 - 10*q^2 + 1, 'd')
for B in (C, D, CyclotomicField(5), CyclotomicField(12), QuadraticField(5, 'w')):
    a = B.gen()
    u('%s' % B, a^2); u('%s' % B, a); u('%s' % B, (a + 1)^2/9); u('%s' % B, B(-1)); u('%s' % B, B(5))
    for R in (B['x'], B['x,y']):
        x, y = R.gen(0), R.gens()[-1]
        for f in (R(a^2), R(a), (a*x + 1)^2, (a*x + y + 2)^2, a*x^2, a^2*x^2, (x^2 + a)^2*(y - a)^4, (x^2 + a)^2*(y - a)^3, 5*(x + a)^2):
            u('%s %s' % (R, f), f)
t('a relation', lambda: is_square(SR(1) == SR(2)))
t('a relation, root', lambda: is_square(SR(1) == SR(2), root=True))

# I as typed is in QQ(I), where I and 1 + I are no squares; SR(I) is in SR; an infinity is refused
from sage.all import I, i
for z in [I, 1+I, 2*I, -2*I, I^2, I*I, 2+0*I, 4+0*I, -4+0*I, 0*I, 3+4*I, I/2, 3/4+I, (1+I)^2, i, -I, SR(I), SR(1+I), SR(2*I), SR(3+4*I), sqrt(-1), sqrt(-4), sqrt(2)*I, sqrt(2)+I, SR(-1), SR(1/2)]:
    print(z, is_square(z), is_square(z, root=True))
for z in [oo, -oo]:
    for root in [False, True]:
        try: print(is_square(z, root=root))
        except NotImplementedError: print('refused')
import random; rng = random.Random(int(5)); randrange = lambda *a: rng.randrange(*map(int, a))
def q(): return QQ(randrange(-9,10))/randrange(1,6)
for k in range(60):
    z = q() + q()*I
    if k % 3: z = z^2
    if k % 3 == 2: z = z*[1,-1,2,I,-4,9,2*I][randrange(7)]
    ok, r = is_square(z, root=True)
    print(z, ok, r, is_square(z), r is None or bool(r^2 == z), bool(parent(r) == parent(z)) if ok else '')
