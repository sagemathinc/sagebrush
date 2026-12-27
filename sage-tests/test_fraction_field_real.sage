# A fraction of polynomials and a real or complex number, polynomial or
# fraction: over the coarser field, with a monic denominator.
y = QQ["y"].gen(); z = ZZ["y"].gen(); g = (y + 1)/(y - 2); w = RealField(100)["y"].gen(); v = RR["y"].gen()
def show(n, h):
    try: r = h(); print(n, "|", r, "|", parent(r))
    except Exception as e: print(n, "|", type(e).__name__)
for m, c in (("RR", RR(3)), ("RR.1", RR(1/10)), ("RDF", RDF(3)), ("RF", RealField(100)(3)), ("CC", CC(1, 2)), ("float", float(3)), ("lit", 1.5), ("CDF", CDF(3)), ("complex", complex(1, 2)), ("CF", ComplexField(70)(1, 2)), ("RR0", RR(0)), ("yRR", v), ("fRR", 1/v), ("xRR", RR["x"].gen())):
    for n, u in (("1/y", 1/y), ("g", g), ("1/z", 1/z), ("1/w", 1/w)):
        for o, h in (("+", lambda: u + c), ("r-", lambda: c - u), ("*", lambda: u*c), ("/", lambda: u/c), ("r/", lambda: c/u), ("==", lambda: u == c), ("at", lambda: (u*c)(5))):
            show(f"{n} {o} {m}", h)
print(((1/y)/RR(3))(11) == RR(1)/33, y/y == RR(1), (3*y)/y == RR(3), RR(1) == y/y)
a = 1/(3*v); b = (v + 1)/(7*v + 2)
for f in (a, b):
    print(f, -f, f^2, f^-1, f*1, f + 0, f/49, f + 1/3, 0*f)
print(a + b, a - b, a*b, a/b, [float(((5/y)/RR(49)).numerator()[0]).hex()])
print(parent((1/y)*RealField(30)(1)))
show("GF", lambda: (1/GF(7)["y"].gen())*RR(3))
