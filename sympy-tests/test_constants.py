# A constant as a Python number, and the order of two constants.
import math
from sympy import Integer, N, Rational, pi, sqrt, symbols

x = symbols("x")
R = Rational
values = [pi, 2*pi, -pi, pi/7, pi**2, pi**3 - 31, 1/pi, sqrt(2), -sqrt(2), sqrt(2)/2, sqrt(2) + sqrt(3), sqrt(pi), pi*sqrt(5),
          R(1, 3)**R(1, 2), R(2, 3)**R(1, 3), 10**20*pi, pi/10**20, 5 - 3*sqrt(2), 355*pi/113, R(22, 7), R(-7, 2), Integer(3),
          (sqrt(2) - R(14142135, 10**7))*10**7, (pi - R(314159265, 10**8))*10**8]


def show(f):
    try:
        r = f()
        print(type(r).__name__, r)
    except Exception as e:
        print(type(e).__name__)


for i, v in enumerate(values):
    print(i)
    show(lambda: float(v))
    show(lambda: float(v).hex())
    show(lambda: complex(v))
    show(lambda: int(v))
for f in (math.sin, math.exp, math.sqrt, math.floor):
    show(lambda: float(f(float(pi/6))))
show(lambda: math.cos(pi))
show(lambda: math.sqrt(sqrt(2)))
show(lambda: "%.3f %.5e" % (pi, sqrt(2)))
show(lambda: "%d" % float(pi))
show(lambda: [round(float(k*pi), 4) for k in range(4)])
for f in (float, complex, int):
    show(lambda: f(x))
    show(lambda: f(x + pi))
for a in (pi, sqrt(2), R(22, 7), Integer(3), 3, 1.5, -pi, pi**2, sqrt(10), 2*sqrt(2), sqrt(8), R(1, 3)):
    row = []
    for b in (pi, sqrt(2), R(355, 113), Integer(4), 3, 1.5, pi/2, sqrt(3)*sqrt(5), sqrt(2)/2):
        row.append("".join("01"[bool(c)] for c in (a < b, a <= b, a > b, a >= b)))
    print(a, *row)
print(max(pi, 3, sqrt(10)), min(pi, 3, sqrt(2)), sorted([pi, 2, sqrt(3), Integer(4), sqrt(2)]))
print(pi > 3, pi < R(314159265358979323846, 10**20), pi > R(314159265358979323846, 10**20))
print([k for k in range(8) if k < 2*pi], 0 < sqrt(2) < 2)
print(int(10**400*pi) % 10**40, int(-10**60*sqrt(2)), float(pi/10**400))
for v in values:
    show(lambda: abs(float(abs(v))) == abs(float(v)))
    show(lambda: format(v, ".3f"))
    show(lambda: f"{v:.9f}|{v:12.2f}|{v:+.1f}")
for q in (R(5, 1000), R(15, 1000), R(1, 8), R(-1, 8), R(5, 2), pi - 3, pi/10**5):
    show(lambda: f"{q:.2f} {q:8.3f}")
show(lambda: f"{pi} {pi!s:>5}|")
show(lambda: f"{pi:.3e}")
show(lambda: f"{x:.3f}")
show(lambda: abs(R(-7, 2)))
for q in (R(10**30, 3), R(-1, 1000), -pi/10**5, 10**40*pi, 10**30*sqrt(2) + R(1, 3), R(7, 4), R(9, 4), R(1, 20), R(3, 20)):
    show(lambda: f"{q:.2f} {q:.1f} {q:+.3f} {q:.0f}")
import math
for c in ("f'{pi:.120f}'", "f'{pi:.400f}'", "format(10**20*pi, '.100f')", "format(-sqrt(2)/10**50, '.130f')", "f'{pi**50:.0f}'",
          "math.trunc(10**20*pi)", "math.trunc(3 - pi/10**20)", "math.trunc(sqrt(10**40 - 1))", "math.floor(-pi)",
          "math.ceil(-pi)", "math.floor(R(-7, 2))", "math.ceil(R(-7, 2))", "10**20000*pi > 1", "2**(10**6)*pi > 1",
          "sqrt(2)**(sqrt(2)*10**9) > 1", "float(pi**(-10**8))", "float((sqrt(2) - 1)**(10**7))", "float(10**400*pi)",
          "float(-10**400*pi)", "float(pi/10**320)", "float(sqrt(2)*2**1023)", "float(sqrt(3)*R(2)**1023)",
          "int((sqrt(2) - R(14142135623730950488, 10**19))*10**60)", "sqrt(2) - R(14142135623730950488, 10**19) > 0",
          "round((1 + sqrt(2))**(-10**6))", "sqrt(1 - pi) > 0", "sqrt(1 - pi) >= sqrt(1 - pi)", "int(sqrt(1 - pi))", "float(sqrt(1 - pi))"):
    show(lambda: str(eval(c)))
for v in (sqrt(2)/2**1000, -sqrt(2)/2**1000, sqrt(2)/10**30, -sqrt(2)/10**30):
    print(int(v), round(v), f"{v:.2f}".replace("-", ""), f"{v:.31f}")
# (a constant from a replaced positive symbol, compared and rounded as any other)
t = symbols("t", positive=True)
for c in ("sqrt(t).subs(t, 2) < 2", "float(sqrt(t).subs(t, 2))", "int(sqrt(t).subs(t, 10))", "(t*pi).subs(t, 2) > 6",
          "abs(sqrt(t).subs(t, 3) - 2)", "f'{(t*pi).subs(t, 2):.4f}'", "round(sqrt(t).subs(t, 200), 2)", "abs(sqrt(t))",
          "sqrt(t**2*pi**2).subs(t, 3) > 9", "(x/pi).subs(pi**2, 4)", "abs(-2*t)", "abs(1/t - 0*t)", "abs(-3*sqrt(t))", "pow(sqrt(t).subs(t, 2), 2, 3)"):
    show(lambda: str(eval(c)))
for c in ("pi > True", "sqrt(2) < False", "True < pi", "R(1, 2) >= True", "math.trunc(pi)/2", "math.trunc(R(7, 2))/2",
          "math.floor(R(7, 2))/2", "math.ceil(R(7, 3))/2", "f'{pi + 0.1:.3f}'", "f'{pi*2.0:.14f}'"):
    show(lambda: str(eval(c)))
