# Generated from ../test_qqbar_select.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_10 = Integer(10); _sage_const_70 = Integer(70); _sage_const_1 = Integer(1); _sage_const_60 = Integer(60); _sage_const_305 = Integer(305); _sage_const_7 = Integer(7); _sage_const_40 = Integer(40); _sage_const_80 = Integer(80); _sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_8 = Integer(8); _sage_const_216307325945858258942629914044898578076315179 = Integer(216307325945858258942629914044898578076315179); _sage_const_320 = Integer(320)# Sage 10.10. Check the embedding as well as the minimal polynomial.
import math

def show(tag, f):
    try:
        print(tag, f())
    except Exception as e:
        print(type(e).__name__, str(e))

# An underflowed first operand used to select a degree-two factor instead
# of x - 1. Independent square roots force the cross-field operation.
def product(k):
    q = QQ(math.isqrt(_sage_const_2 *_sage_const_10 **(_sage_const_2 *k))) / _sage_const_10 **k
    a = (AA(_sage_const_2 ).sqrt() - q) / (_sage_const_10 **_sage_const_70 )
    b = (AA(_sage_const_2 ).sqrt() + q) * _sage_const_10 **_sage_const_70  / (_sage_const_2  - q*q)
    c = a*b
    return (c.minpoly(), c == _sage_const_1 )

for k in (_sage_const_60 , _sage_const_305 ):
    show(k, lambda: product(k))

def nearby(k):
    t = AA(_sage_const_2 ).sqrt() / _sage_const_10 **k
    u = (_sage_const_1  + t).sqrt()
    v = (_sage_const_1  - t).sqrt()
    bound = QQ(_sage_const_7 )/(_sage_const_10 **(k+_sage_const_1 ))
    return u.minpoly() == v.minpoly(), v < _sage_const_1  < u, u-_sage_const_1  > bound, _sage_const_1 -v > bound

for k in (_sage_const_40 , _sage_const_80 ):
    show(k, lambda: nearby(k))

def cut(sign):
    z = QQbar(-_sage_const_1 ) + sign*QQbar(-_sage_const_1 ).sqrt()/(_sage_const_10 **_sage_const_80 )
    w = z.sqrt()
    return w**_sage_const_2  == z, w.real() > _sage_const_0 , w.imag()*sign > _sage_const_0 , w.conjugate() == z.conjugate().sqrt()

for sign in (-_sage_const_1 , _sage_const_1 ):
    show(sign, lambda: cut(sign))

def nested(n):
    a = AA(_sage_const_2 ).sqrt()
    for j in range(n):
        b = a
        a = (_sage_const_3  + b).sqrt()
    return (a.minpoly(), a**_sage_const_2  == _sage_const_3 +b, a > _sage_const_0 )

for n in (_sage_const_1 , _sage_const_2 , _sage_const_3 ):
    show(n, lambda: nested(n))

def unity(n):
    z = QQbar(_sage_const_1 ).nth_root(n, all=True)[_sage_const_1 ]
    w = z + z.conjugate()
    return (w.minpoly(), w > _sage_const_0 , z.imag() > _sage_const_0 , z**n == _sage_const_1 )

for n in (_sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 ):
    show(n, lambda: unity(n))

def combine(k):
    a = AA(_sage_const_2 ).sqrt() + AA(k).sqrt()
    b = AA(_sage_const_2 ).sqrt() - AA(k).sqrt()
    return a.minpoly(), (a/b).minpoly(), a*b == _sage_const_2 -k, a+b == _sage_const_2 *AA(_sage_const_2 ).sqrt()

for k in (_sage_const_3 , _sage_const_8 ):
    show(k, lambda: combine(k))

# The competing factor D*x^2 - D*x + 1 has a root in (1/D, 2/D).
def close_factor(k):
    M = _sage_const_216307325945858258942629914044898578076315179   # amplifies the initial rounding error to 1
    D = _sage_const_10 **k
    q = QQ(math.isqrt(_sage_const_2 *(M*D)**_sage_const_2 ))/D
    a = AA(_sage_const_2 ).sqrt()*M - q
    p = a.minpoly()
    x = p.parent().gen()
    return _sage_const_0  < a < QQ(_sage_const_1 )/D, p == (x+q)**_sage_const_2  - _sage_const_2 *M*M

for k in (_sage_const_305 , _sage_const_320 ):
    show(k, lambda: close_factor(k))