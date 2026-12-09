# Inputs and expected output pinned from Sage 10.10. Canonicalize Sage's
# lcm by its leading coefficient to test the monic representative.
import sys
sys.tracebacklimit = 0

def monic(f):
    if f:
        return f * (f.lc() ** (-1))
    return f

def emit(label, call):
    try:
        print(label, call())
    except Exception as e:
        print(label, type(e).__name__, str(e))

def pair(p, order):
    R = PolynomialRing(GF(p), names=('x', 'y'), order=order)
    x, y = R.gens()
    h = 2*x + 3*y^2 + 1
    f = h*(x + 1)
    g = h*(y + 1)
    emit((p, order, 'gcd'), lambda: f.gcd(g))
    emit((p, order, 'lcm'), lambda: monic(f.lcm(g)))
    emit((p, order, 'coprime'), lambda: (x + y).gcd(x + y + 1))
    emit((p, order, 'zero lcm'), lambda: R.zero().lcm(f))

pair(7, 'degrevlex')
pair(32003, 'lex')
pair(536870909, 'degrevlex')

R = PolynomialRing(GF(3), names=('x', 'y'))
x, y = R.gens()
h = (x + y + 1)^3
emit('inseparable gcd', lambda: (h*(x + 1)).gcd(h*(y + 1)))
emit('inseparable lcm', lambda: monic((h*(x + 1)).lcm(h*(y + 1))))

R = PolynomialRing(GF(7), names=('x', 'y'))
x, y = R.gens()
h = x^2 + y + 1
f = h*(x + y + 1)
g = h*(x + 2*y + 2)
emit('dense lift gcd', lambda: f.gcd(g))
emit('dense lift lcm', lambda: monic(f.lcm(g)))

R = PolynomialRing(GF(32003), 10, 'x')
x, y = R.gen(0), R.gen(7)
h = x^126 + y
f = x^3*h*(x + 1)
g = x^2*y*h*(y + 1)
emit('high-degree gcd', lambda: f.gcd(g))
emit('high-degree lcm divides test', lambda: monic(f.lcm(g)) == x^3*y*h*(x + 1)*(y + 1))

R = PolynomialRing(GF(7), 70, 'x')
x, y = R.gen(3), R.gen(69)
f = x*(x + y)
g = y*(x + y)
emit('many-variable gcd', lambda: f.gcd(g))
emit('many-variable lcm', lambda: monic(f.lcm(g)))

K = GF(9, 'a')
a = K.gen()
R = PolynomialRing(K, names=('x', 'y'))
x, y = R.gens()
h = x + a*y + 1
f = h*(x + 1)
g = h*(y + a)
emit('extension-field gcd', lambda: f.gcd(g))
emit('extension-field lcm', lambda: monic(f.lcm(g)))

# 65 active variables: past the engine's exponent packing, so the general route answers
R = PolynomialRing(GF(7), 65, 'x')
x0, x1 = R.gen(0), R.gen(1)
h = sum(R.gens())
f = h*(x0 + 1)
g = h*(x1 + 1)
emit('packing gcd', lambda: f.gcd(g) == h)
emit('packing lcm', lambda: monic(f.lcm(g)) == monic(h*(x0 + 1)*(x1 + 1)))

# single-term operands, answered without the engine's dense arithmetic
R = PolynomialRing(GF(7), 30, 'x')
m = prod(R.gens())
emit('monomial gcd', lambda: m.gcd(2*m) == m)
emit('monomial lcm', lambda: monic(m.lcm(2*m)) == m)
R = PolynomialRing(GF(7), names=('x', 'y'))
x, y = R.gens()
a = x^(2^24)
emit('high power gcd', lambda: a.gcd(a) == a)
