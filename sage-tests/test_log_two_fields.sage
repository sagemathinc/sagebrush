# The function log(z, b) for numbers of fields with different precisions: a number near 1 keeps its logarithm.
def show(label, f):
    try:
        v = f()
        print(label, "->", v, "|", v.parent() if hasattr(v, "parent") else type(v).__name__)
    except Exception as e:
        print(label, "!!", type(e).__name__)
C24 = ComplexField(24); R24 = RealField(24); C100 = ComplexField(100); R100 = RealField(100)
near = [("CC(1.00000001)", CC(1.00000001)), ("CC(1.000001)", CC(1.000001)), ("C100(1+2^-60)", C100(1 + 2^-60)), ("CC(1,1e-9)", CC(1, 1e-9)),
        ("CC(-1.00000001)", CC(-1.00000001)), ("CDF(1.00000001)", CDF(1.00000001)), ("C100(3,4)", C100(3, 4)), ("CC(1)", CC(1))]
coarse = [("C24(I)", C24(I)), ("R24(-2)", R24(-2)), ("C24(-2)", C24(-2)), ("C24(2)", C24(2)), ("R24(2)", R24(2)), ("C24(3,4)", C24(3, 4)), ("CC(0,1)", CC(0, 1)), ("RR(-7)", RR(-7)), ("RDF(-2)", RDF(-2))]
for zn, z in near:
    for bn, b in coarse:
        show("log(%s, %s)" % (zn, bn), lambda: log(z, b))
for zn, z in coarse:
    for bn, b in near[:5]:
        show("log(%s, %s)" % (zn, bn), lambda: log(z, b))
for zn, z in [("R24(2)", R24(2)), ("C24(2,1)", C24(2, 1)), ("R24(-2)", R24(-2)), ("RR(3)", RR(3))]:
    for bn, b in [("RR(1.00000001)", RR(1.00000001)), ("R100(1+2^-60)", R100(1 + 2^-60)), ("R100(-1-2^-60)", R100(-1 - 2^-60)), ("1+2^-60", 1 + 2^-60)]:
        show("log(%s, %s)" % (zn, bn), lambda: log(z, b))
