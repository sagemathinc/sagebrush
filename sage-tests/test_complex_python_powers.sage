# Python numbers to complex powers, powers to I, the logarithm to base 10 in
# fields of 1 and 2 bits and to a negative base, floor and ceil on the real axis.
def show(label, f):
    try:
        v = f()
        print(label, "->", v, "|", v.parent() if hasattr(v, "parent") else type(v).__name__)
    except Exception as e:
        print(label, "!!", type(e).__name__)
class F(float):
    pass
for p in (2, 20, 53, 64, 100):
    C = ComplexField(p)
    z = C(1/3, 2/7)
    for a in (float(.3), float(-.3), float(0), float('nan'), complex(.3, .1), complex(-2, 0), complex(-1, -0.0), F(.3)):
        show("%s %s^z" % (p, a), lambda: a^z)
    show("%s z^complex" % p, lambda: z^complex(.3, .1))
    for a in (1.6, 2.5, -1.6, 7, 0):
        show("%s floor, ceil of %s" % (p, a), lambda: (floor(C(a)), ceil(C(a)), parent(floor(C(a))), parent(ceil(C(a)))))
for p in (1, 2, 3):
    for rnd in ("RNDN", "RNDU", "RNDD", "RNDZ"):
        R = RealField(p, rnd=rnd)
        for a in (1/2, 3/8, 4, 96, 0):
            show("%s %s log10 of %s" % (p, rnd, a), lambda: [R(a).log10()] + [R(a).log(b) for b in (10, 10.0, 10/1, RDF(10), RealField(100)(10), SR(10), 10 + 10^-30, 9, 7/3)])
    show("%s log10 of -1/2" % p, lambda: [RealField(p)(-1/2).log10(), ComplexField(p)(1/2, 1).log(10)])
for z in (CC(-2, 5), ComplexField(100)(-2, 5), ComplexField(30)(1/3, 2/7), CC(-3), CC(0)):
    show("%s^I" % z, lambda: [z^I, z^(2*I + 1), z^(1/3 - I/7)])
for z in (CC(-7, -33/10), ComplexField(3)(35.63526140508429, -9753/6984), ComplexField(100)(2, 1), CC(-5), ComplexField(100)(-5), CC(5)):
    for b in (RealField(150)(-1 + 2^-52), RDF(-2), RR(-7), RealField(30)(-3), RealField(100)(-1/3), RR(-1)):
        show("log(%s, %s)" % (z, b), lambda: log(z, b))
