# Sage 10.10. Check the embedding as well as the minimal polynomial.
import math

def show(tag, f):
    try:
        print(tag, f())
    except Exception as e:
        print(type(e).__name__, str(e))

# An underflowed first operand used to select a degree-two factor instead
# of x - 1. Independent square roots force the cross-field operation.
def product(k):
    q = QQ(math.isqrt(2*10**(2*k))) / 10**k
    a = (AA(2).sqrt() - q) / (10**70)
    b = (AA(2).sqrt() + q) * 10**70 / (2 - q*q)
    c = a*b
    return (c.minpoly(), c == 1)

for k in (60, 305):
    show(k, lambda: product(k))

def nearby(k):
    t = AA(2).sqrt() / 10**k
    u = (1 + t).sqrt()
    v = (1 - t).sqrt()
    bound = QQ(7)/(10**(k+1))
    return u.minpoly() == v.minpoly(), v < 1 < u, u-1 > bound, 1-v > bound

for k in (40, 80):
    show(k, lambda: nearby(k))

def cut(sign):
    z = QQbar(-1) + sign*QQbar(-1).sqrt()/(10**80)
    w = z.sqrt()
    return w**2 == z, w.real() > 0, w.imag()*sign > 0, w.conjugate() == z.conjugate().sqrt()

for sign in (-1, 1):
    show(sign, lambda: cut(sign))

def nested(n):
    a = AA(2).sqrt()
    for j in range(n):
        b = a
        a = (3 + b).sqrt()
    return (a.minpoly(), a**2 == 3+b, a > 0)

for n in (1, 2, 3):
    show(n, lambda: nested(n))

def unity(n):
    z = QQbar(1).nth_root(n, all=True)[1]
    w = z + z.conjugate()
    return (w.minpoly(), w > 0, z.imag() > 0, z**n == 1)

for n in (3, 4, 5, 6):
    show(n, lambda: unity(n))

def combine(k):
    a = AA(2).sqrt() + AA(k).sqrt()
    b = AA(2).sqrt() - AA(k).sqrt()
    return a.minpoly(), (a/b).minpoly(), a*b == 2-k, a+b == 2*AA(2).sqrt()

for k in (3, 8):
    show(k, lambda: combine(k))

# The competing factor D*x^2 - D*x + 1 has a root in (1/D, 2/D).
def close_factor(k):
    M = 216307325945858258942629914044898578076315179  # amplifies the initial rounding error to 1
    D = 10**k
    q = QQ(math.isqrt(2*(M*D)**2))/D
    a = AA(2).sqrt()*M - q
    p = a.minpoly()
    x = p.parent().gen()
    return 0 < a < QQ(1)/D, p == (x+q)**2 - 2*M*M

for k in (305, 320):
    show(k, lambda: close_factor(k))
