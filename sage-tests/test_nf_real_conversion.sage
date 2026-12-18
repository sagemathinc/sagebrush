# Number field elements from real numbers: Sage converts through QQ, the simplest rational at the
# number's precision (QQ(0.1) is 1/10), whether the real is a Python float, an RR number, a
# higher-precision real, or a coefficient in a list.
x = polygen(QQ, 'x')
K.<a> = QuadraticField(2)
L.<z> = CyclotomicField(5)
M.<b> = NumberField(x^3 - x - 1)
def show(label, f):
    try:
        r = repr(f())
    except Exception as e:
        r = "!" + type(e).__name__
    print(label, r)
show("K(0.1)", lambda: K(0.1))
show("K(RR(0.1))", lambda: K(RR(0.1)))
show("K(float(1/3))", lambda: K(float(1/3)))
show("K(RealField(100)(1/3))", lambda: K(RealField(100)(1/3)))
show("K(0.5)", lambda: K(0.5))
show("K(-2.75)", lambda: K(-2.75))
show("K([0.1, 0.25])", lambda: K([0.1, 0.25]))
show("L(0.2)", lambda: L(0.2))
show("M([1.5, 0.1, 0.3])", lambda: M([1.5, 0.1, 0.3]))
show("K(RDF(0.1))", lambda: K(RDF(0.1)))
show("K(1e-30)", lambda: K(1e-30))
show("K(0.1) == K(1/10)", lambda: K(0.1) == K(1/10))
show("K(sum([0.5]))", lambda: K(sum([0.5])))
show("K(0.5 * 1)", lambda: K(0.5 * 1))
show("K([0.5 + 0, 1])", lambda: K([0.5 + 0, 1]))
show("K(0.1 + 0)", lambda: K(0.1 + 0))
show("K(-2.75 * 1)", lambda: K(-2.75 * 1))
show("K(1.23456789)", lambda: K(1.23456789))
show("K(RR(1.00000001))", lambda: K(RR(1.00000001)))
show("K(RealField(100)(1.23456789))", lambda: K(RealField(100)(1.23456789)))
show("K(RealField(100)(1/3) + 0)", lambda: K(RealField(100)(1/3) + 0))
