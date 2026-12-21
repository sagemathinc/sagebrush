# Univariate arithmetic and ring constructors, Sage 10.10.
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print((type(e).__name__ + ': ' + str(e)).rstrip())

def augment(x, y, op):
    if op == '+':
        x += y
    elif op == '-':
        x -= y
    else:
        x *= y
    return x

# Explicit conversion and implicit coercion have different domains.
R.<x> = GF(5)[]
show(lambda: x + 1/2)
show(lambda: x + GF(5)(1/2))
show(lambda: (R(3) == 1/2, R(1) == QQ(1), QQ(0) == R(0)))
for c in (1/2, RR(1), GF(7)(1), GF(25,'b').gen()):
    show(lambda: c - x)
    show(lambda: x * c)
    show(lambda: c * x)
    show(lambda: R(1) == c)
    for op in '+-*':
        show(lambda: augment(x, c, op))
show(lambda: (x + GF(25,'b').gen()).parent())
show(lambda: (Zmod(8)['x'].gen() - Zmod(10)(1)).parent())
show(lambda: (GF(4)['x'].gen() + GF(8).gen()).parent())
show(lambda: (1/2) / x)
show(lambda: x / (1/2))

for B in (GF(5), GF(9,'a'), Zmod(8), GF(2)):
    R = B['x']
    x = R.gen()
    show(lambda: x + QQ(2))
    show(lambda: x^(1/2))
    show(lambda: (x^(2/2), x^(3/1), x^(0/3)))
    show(lambda: x^(-1/2))
    show(lambda: x^(-1/1))
    show(lambda: pow(x, 3/2, x^2+1))

# Check both the values and the parents of slices, including empty prefixes.
for B in (ZZ, QQ, GF(5), GF(9,'a'), Zmod(8), QuadraticField(2,'a'), RR, CC, RDF, CDF, Qp(5,5), Zp(5,5)):
    R = B['x']
    x = R.gen()
    show(lambda: (R.gen(0), R.gens()))
    show(lambda: R.gen(1))
    show(lambda: R.gen(-1))
    show(lambda: x[:])
    f = x^3 + 2*x + 1
    show(lambda: (f[:2], f[:-1], f[:0].parent() is R, f[:].parent() is R))
    show(lambda: f[0:2])
    show(lambda: f[::1])
show(lambda: x[:1/2])
show(lambda: x[:5/2])
show(lambda: x[:(-1.0)])

# Quotients by a polynomial or its principal ideal.
R.<x> = QQ[]
show(lambda: R.quotient(2*x+1, 'a'))
for B in (QQ, GF(5), GF(9,'a'), Zmod(5), ZZ, Zmod(8)):
    R = B['x']
    x = R.gen()
    show(lambda: R.quotient(R.ideal(2*x+1)).modulus())
    show(lambda: R.quotient(-x+1).modulus())
    show(lambda: R.quotient(0))
    show(lambda: R.quotient(R.ideal(0), 'z') is R)
R.<x> = ZZ[]
show(lambda: R.quotient(2*x))
show(lambda: R.quotient(2))
show(lambda: R.quotient(0) is R)

# An explicit list of names versus a prefix expanded to a given arity.
show(lambda: QQ['x,x'])
show(lambda: GF(5)['x', 'x'])
show(lambda: PolynomialRing(QQ, names=['u', 'v', 'u']))
show(lambda: PolynomialRing(ZZ, 1, 'x,x'))
show(lambda: PolynomialRing(QQ, names=('u,u',)))
show(lambda: PolynomialRing(QQ, names=('u',)))
show(lambda: PolynomialRing(QQ, 2, 'xx'))
show(lambda: PolynomialRing(QQ, 2, 'xy'))
show(lambda: PolynomialRing(QQ, 2, ('xy',)))
show(lambda: PolynomialRing(QQ, names=('u', ' u')))

# Scalar actions, polynomial pushouts, and fraction parents.
R = Zmod(8)['t']
t = R.gen()
z = Zmod(1)(0)
show(lambda: (R(1) == z, z == R(1), hash(z) == hash(R(1))))
show(lambda: t + z)
show(lambda: GF(2)(1) / t)
show(lambda: t / Zmod(4)(1))
show(lambda: (t / Zmod(6)(1)).parent())
show(lambda: t / R(2))
show(lambda: (t + ZZ['t'].gen(), t == ZZ['t'].gen()))
u = Zmod(6)['t'].gen()
show(lambda: (t + u, t == u, hash(t) == hash(u)))
show(lambda: (t + Zmod(1)['t'].gen()).parent())
v = Zmod(1)['t'].gen()
show(lambda: (v, v == 0, v*0, v/1, v^1, v[:]))
R = GF(3)['t']
t = R.gen()
show(lambda: (t / GF(9).gen()).parent())
show(lambda: (t / GF(9,'a').gen()).parent())
show(lambda: R.quotient(GF(4)['t'].gen()+1).modulus())

# Initial reduction and a power that vanishes later are distinct.
show(lambda: pow(t, -2, t))
show(lambda: pow(t, -2, t^2))
show(lambda: pow(t, -1, 1/2))
show(lambda: pow(t, -1, ZZ['t'].gen()+1))
show(lambda: pow(t, -1, GF(9)['t'].gen()+1).parent())
show(lambda: pow(R(0), -1, R(0)))
R = GF(2)['t']
t = R.gen()
show(lambda: pow(t, -1, t))
show(lambda: (pow(t, 0, R(1)), pow(R(0), 0, R(0))))
show(lambda: pow(t, -1, GF(4)(1)))
R = Zmod(8)['t']
t = R.gen()
show(lambda: pow(t+1, -1, t+1))
show(lambda: pow(t, -1, 2*t+1))

# Brackets parse a list of names. A positional string can be a count.
for B in (QQ, GF(7), RR, CC, RDF, CDF, RealField(80), ComplexField(80), QuadraticField(2,'a'), Qp(3,4)):
    show(lambda: B[' t '] is B['t'])
show(lambda: QQ['1'])
show(lambda: PolynomialRing(QQ, 2, '1'))
show(lambda: PolynomialRing(QQ, names=[]))
show(lambda: GF(7)[[]])
show(lambda: (GF(5)(GF(4)(1)), Zmod(4)(GF(9)(2))))
show(lambda: GF(5)(GF(4).gen()))
show(lambda: pow(GF(4)['y'].gen(), -1, 0))
show(lambda: PolynomialRing(QQ, '2', 'v'))
show(lambda: PolynomialRing(QQ, 2))
show(lambda: PolynomialRing(QQ, -1, 'u'))
show(lambda: PolynomialRing(QQ, 'u', 'v'))
show(lambda: PolynomialRing(QQ, 'u', names='v'))
show(lambda: PolynomialRing(QQ, 'u', names=('u',)))

# Polynomial division needs an embedding. Scalar division and addition
# can still meet in a larger extension.
x = GF(4)['x'].gen()
y = GF(8)['x'].gen()
show(lambda: x / y)
show(lambda: y / x)
show(lambda: (x / GF(16)['x'].gen()).parent())
show(lambda: (x + y).parent())
show(lambda: (x / GF(8)(1)).parent())

# Validate a zero modulus in the original extension before coercion.
for B in (GF(4), GF(9)):
    x = B['x'].gen()
    show(lambda: pow(x, 2, QQ(0)))
    show(lambda: pow(x, 0, GF(5)['x'](0)))

# After coercion, GF2X distinguishes a zero base from a zero remainder.
x = Zmod(8)['x'].gen()
for A in (GF(2), Zmod(2), Zmod(6)):
    R = A['x']
    show(lambda: pow(x, 0, R(1)))
    show(lambda: pow(x, -1, R.gen()))
    show(lambda: pow(2*x, -1, R.gen()))
    show(lambda: pow(2*x, 0, R(0)))
v = Zmod(1)['x'].gen()
show(lambda: (pow(x, 2, v), pow(x, -1, v).parent()))

# Name validation precedes the zero ideal shortcut.
for B in (QQ, ZZ, GF(5), GF(4), Zmod(8)):
    R = B['x']
    show(lambda: R.quotient(0, '_x'))
    show(lambda: R.quotient(0, ()))
    show(lambda: R.quotient(R.gen(), ('a', 'b')))
    show(lambda: R.quotient(R.ideal(0), [' a ']) is R)
    show(lambda: R.quotient([R.gen()]).modulus())
R = QQ['x']
show(lambda: R.quotient([2, 1]).modulus())
show(lambda: R.quotient([R.gen()^2, R.gen()]).modulus())
show(lambda: R.quotient(GF(5)['x'].gen() + 1).modulus())
show(lambda: ZZ['x'].quotient(Zmod(6)['x'].gen() + 5).modulus())

# Keep trailing exact zeros, without changing the mathematical degree.
for B in (Qp(5,5), Zp(5,5)):
    x = B['x'].gen()
    f = (x^3)[:2]
    show(lambda: (f.list(), f, f.degree(secure=True), bool(f), f[:].list()))
    show(lambda: ((x^4 + 1)[:3], (x^4 + 1)[:3].list()))

# Positional counts use exact integer conversion, in either position.
show(lambda: PolynomialRing(QQ, Zmod(3)(2)))
show(lambda: PolynomialRing(QQ, Zmod(3)(2), 't'))
show(lambda: PolynomialRing(QQ, 2.0, 't'))
show(lambda: PolynomialRing(QQ, '0x2', 't'))
show(lambda: PolynomialRing(QQ, True, 't'))
show(lambda: PolynomialRing(ZZ, 'u', False))
show(lambda: PolynomialRing(GF(5), 'u', GF(3)(2)))
show(lambda: PolynomialRing(QQ, 't', 2.5))
show(lambda: PolynomialRing(QQ, name='a', names='b'))
show(lambda: PolynomialRing(ZZ, name='a', names='a'))
show(lambda: PolynomialRing(QQ, 'x', n=2))
show(lambda: PolynomialRing(QQ, 2, 'x', n=2))

# Strings require explicit conversion. Constants in differently named
# polynomial rings do not compare equal.
for B in (GF(3), GF(4), Zmod(8)):
    R = B['x']
    show(lambda: (R(1) == B['y'](1), R(0) == B['y'](0), R(1) == '1'))
    show(lambda: R.gen() + '1')
    show(lambda: '1' * R.gen())
    show(lambda: R.gen() + R('1'))

# Integer quotients and fractions meet the polynomial in its characteristic.
R = ZZ['x']
x = R.gen()
a = R.quotient(x^2 + 1, 'a').gen()
p = GF(5)['x'].gen()
show(lambda: (4*a + p, p + 4*a, (4*a + p).parent()))
show(lambda: ((5/x)*p, p*(5/x), ((5/x)*p).parent()))
show(lambda: (p - 6*a, 6*a - p, a*p, p*a, a/p, p/a))
show(lambda: (p - 5/x, 5/x - p, (1/x)/p, p/(1/x)))
show(lambda: (6*a == p, p == 6*a, 6*x^2/x == p, p == 6*x^2/x))
show(lambda: p/(5/x))
show(lambda: p/(a+2))
q = GF(4)['x'].gen() + GF(4).gen()
show(lambda: (a + q, q + a, q/(1/x), (1/x)*q))
r = Zmod(8)['x'].gen()
show(lambda: (7*a + r, (r+1)/(2*a+1), (r*a).parent()))
show(lambda: a/r)
show(lambda: (1/x) + r)

# An explicit lift does not establish a common parent.
Q = QQ['x']
t = Q.gen()
u = Q.fraction_field().gen()
b = Q.quotient(t^2 + 1, 'b').gen()
show(lambda: (Q(p), p in Q, p in b.parent(), p in R, p in a.parent()))
show(lambda: (u == p, p == u, u != p, p != u))
show(lambda: (b == p, p == b, b != p, p != b))
show(lambda: (GF(4)['x'](0) in Q, r in Q, r == u, b == r))
show(lambda: u + p)
show(lambda: p - b)
s = Zmod(5)['y'].gen()
show(lambda: (s in R, s in a.parent(), a == s, s == 1/x, s - s in R))
show(lambda: p in Q.ideal(t))
show(lambda: (p + 1 in R.ideal(x + 6), r in R.ideal(2*x + 1), r in R.ideal(2*x)))
