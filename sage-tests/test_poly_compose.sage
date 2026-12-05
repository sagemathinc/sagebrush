# Composition over ZZ and QQ, with coefficients and parents from Sage 10.10.
import sys
sys.tracebacklimit = 0

Z = PolynomialRing(ZZ, 'x')
Q = PolynomialRing(QQ, 'x')
W = PolynomialRing(ZZ, 'y')
T = PolynomialRing(QQ, 'y')
x, q, y, t = Z.gen(), Q.gen(), W.gen(), T.gen()

rows = [
    lambda: Z([3, 0, -2, 4, -1])(W([-2, 3, 0, -1])),
    lambda: (x**8 - 3*x**5 + x - 1)(1 - y - y**2),
    lambda: (x**9 - x**2)(-y**2),
    lambda: (q**2 + 1/2)(t/3 - 1/2),
    lambda: (q**5/6 - q**3/4 + q/3 + 1/2)(t**2/3 - t/2 - 1/5),
    lambda: (q**4/9 + q/3 - 2)(y + 1),
    lambda: (x**5 + 3*x**2 - 7)(t/6 + 2),
    lambda: (q**3 - 1)(T(1)),
    lambda: (q**2 - 2*q + 1)(T(5/3)),
    lambda: (q**3 - 1/3)(W(0)),
    lambda: Z(0)(t),
    lambda: Q(0)(y),
    lambda: Q(3)(W(0)),
    lambda: Z(-5)(T(0)),
    lambda: (q/7)(y),
    lambda: (x**3 - 2*x + 5)(x=y+2),
    lambda: (q**2 + 1)(QQ(1)/3),
    # a constant outer polynomial ignores its argument's coefficients
    lambda: Z(1)(W(1 << (1 << 25))),
    # a sparse outer polynomial at a constant
    lambda: Z([0] * 20000 + [1])(W(1)),
    lambda: Z([0] * 20000 + [3])(W(-2)) - W(3 * 2**20000),
]

for row in rows:
    try:
        result = row()
        print(result, parent(result))
    except Exception as exc:
        print(type(exc).__name__, str(exc))
