# Sage 10.10. Compare exact coefficients with the polynomial after
# conversion, in particular the last digit of roots over Q_2.
def probe(label, expression):
    try:
        value = expression()
    except Exception as error:
        value = type(error).__name__
    print(label, value)

x = polygen(QQ)
for p, f in ((7, x**2-2), (3, x**2-2), (5, x**2-5), (5, x**2+1),
             (2, x**2-17), (5, x**3-2), (3, x**3-x-1), (5, x**4-1),
             (3, x**5-x+1), (7, x**6-3), (2, 2*x**2-x-1),
             (5, x**2+x+1/5), (5, x**3+5*x+25), (5, x**2-25),
             (5, x**4+1), (5, 2*x**3+3*x+1)):
    K = Qp(p, 5)
    g = f.change_ring(K)
    print(f, p, f.roots(K), g.roots())
    F = g.factor()
    print(F)
    print(F.unit(), F.value() == g, [h.degree() for h, e in F])

K = Qp(3, 5)
R = K["x"]
for f in (x*(x-1)**2, (x-1)**2, x**2):
    print(f.roots(K), R(f).roots(), R(f).roots(multiplicities=False))
    probe("separation", lambda: R(f).factor())
    probe("secure", lambda: R(f).roots(secure=True))
t = polygen(ZZ)
print((t**2+1).roots(Qp(5, 4), multiplicities=False))
print((5*t-1).roots(Zp(5, 4)), (5*t-1).roots(Qp(5, 4)))
print((x**2-2).roots(Zp(7, 5)))
print(R([K(1, 2), 0, 1]).roots())
probe("different prime", lambda: R(x**2-1).roots(Qp(7, 5)))
probe("zero polynomial", lambda: R(0).roots())
probe("exact zero polynomial", lambda: (0*x).roots(K))

# A unit leading term after reversal, a residual primary power and
# separation of the component at infinity from a finite factor.
for p, n, f in ((2, 7, 2*x**3-41*x**2-89*x+88), (5, 5, 5*x**3+x+1),
                (5, 5, ((x-1)**2+5)*(x-2)), (5, 5, (x**2+2)**2+5),
                (5, 7, 5*x**5-30*x**4-36*x**3+38*x**2-49*x+80)):
    K = Qp(p, n, print_mode="terse")
    g = K["x"](f)
    print(g.roots(), g.factor(), g.factor().value() == g)
B = Qp(2, 3)["x"]
probe("primitive discriminant", lambda: B(2*x**2-1).factor())
probe("quartic precision", lambda: B(5*x**4-80*x**3+18*x**2-84*x+82).factor())
print((9*x**2+17*x-2).roots(Qp(3, 2)))

# After rescaling, distinct unit roots can be separated even when the
# original discriminant vanishes at the common absolute precision.
for f in (x**3+125, x**4-625):
    K = Qp(5, 5, print_mode="terse")
    print(f.roots(K), K["x"](f).roots())
    probe("scaled", lambda: K["x"](f).factor())
