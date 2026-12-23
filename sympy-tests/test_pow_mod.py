# pow with a modulus, round of a Float, an Integer over a 0-d array, and a sum that cancels, as SymPy 1.14.
import numpy as np
from sympy import Float, Integer, Rational, sqrt
from sympy.abc import X, Y

SHOWN = {"Zero": "Integer", "One": "Integer", "NegativeOne": "Integer", "Half": "Rational"}


def show(label, f, *args):
    try:
        r = f(*args)
    except (TypeError, ZeroDivisionError) as e:
        print(label, type(e).__name__)
        return
    print(label, r)


def kind(x):
    return SHOWN.get(type(x).__name__, type(x).__name__)


# three integers: the modular power, a negative exponent by the inverse where there is one (#5181)
for b in (3, 2, 6, 0, 1, -3, 10):
    for x in (0, 1, 2, 5, -1, -2, -3):
        for m in (5, 4, 9, 1, 0, -1, -5, -7, -9):
            if b == 0 and x < 0:
                continue
            show("pow %d %d %d" % (b, x, m), pow, Integer(b), x, m)
print(pow(Integer(2), 10**30, 1000007), pow(Integer(2), -10**30, 1000007), pow(Integer(2), 10**30, 10**20 + 39))
print(kind(pow(Integer(3), -2, 5)), kind(pow(Integer(2), -1, 4)))
for b, x, m in ((3, -2, Integer(5)), (Integer(3), np.int64(2), 5), (Integer(3), 2, np.int64(5)), (Rational(4, 2), -1, 5),
                (Rational(1, 2), 2, 5), (Rational(1, 2), -2, 3), (Rational(1, 2), -1, 5), (Rational(-1, 2), 3, 5),
                (Rational(1, 2), 2, Rational(1, 3)), (Rational(1, 2), 2, 0), (Integer(3), 2, Rational(5, 2)),
                (sqrt(2), 2, 5), (Integer(3), 2.0, 5), (Float(3.0), 2, 5),
                (Float(2.5), 2, 5), (Float(2.0), -1, 5), (Integer(3), 2, 5.0), (Integer(3), 2, 5.5), (Integer(2), 0.5, 5),
                (Integer(3), "2", 5), (Integer(3), 2, "5"), (Integer(3), 2, None)):
    if type(b) is int and type(x) is int:
        print(pow(Integer(b), x, m))
    else:
        show("pow %r %r %r" % (b, x, str(m)), pow, b, x, m)

# an Integer from round (#5183)
for f in (2.5, 0.5, 1.5, -2.5, -0.4, 1234.5, 7.0):
    r = round(Float(f))
    print(f, r, kind(r), kind(round(Float(f), None)), round(Float(f), 1))
print(round(Float(1e-5), 5))

# a power modulo a Float: the exact power's remainder, not the power's double's
for b, x, m in ((Integer(3), 50, 7.0), (Integer(3), 100, 2.0), (Integer(10**30 + 1), 1, 7.0), (Integer(2**60 + 1), 1, 2.5),
                (Integer(3), 50, 0.7), (Rational(1, 3), 2, 0.5), (Integer(-3), 3, 0.7), (Float(-2.5), 3, 0.7),
                (Integer(3), 2, -0.7), (Float(1.1), 3, Float(0.3)), (Integer(3), 2, 0.0), (Integer(2), 0.5, -7)):
    show("pow %s %s %s" % (b, x, m), pow, b, x, m)

# an Integer over a 0-d array is exact (#8740)
for a in (np.array(2), np.array(-6), np.array(0.5), np.int64(2), np.float64(0.5)):
    print(repr(a), Integer(3)/a, kind(Integer(3)/a))

# numbers that cancel are 0 (#5726)
v = (X**Rational(1, 2) - Y**Rational(1, 2) + 0.5).subs([(X, -4), (Y, -4)]) - 0.5
print(v, v == 0, bool(v), kind(v))
