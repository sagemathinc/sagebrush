# Univariate arithmetic and ring constructors, Sage 10.10.
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__ + ':', str(e))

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
