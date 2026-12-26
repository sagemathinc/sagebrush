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
# a negative number with either zero as its imaginary part: beside a positive real base the zero's sign decides, beside a complex base it doesn't
for zn, z in [("-C24(2)", -C24(2)), ("C24(-2)", C24(-2)), ("-C24(1)", -C24(1)), ("C24(-1)", C24(-1)), ("-CC(2)", -CC(2)), ("CC(-2)", CC(-2)), ("-CC(1)", -CC(1)), ("-CC(0,1)*CC(0,1)", -CC(0, 1)*CC(0, 1))]:
    for bn, b in [("2.0", 2.0), ("R100(3)", R100(3)), ("R24(2)", R24(2)), ("CC(2)", CC(2)), ("C100(3)", C100(3)), ("CC(2,1)", CC(2, 1)), ("C100(0,3)", C100(0, 3)), ("CC(-3)", CC(-3)), ("RR(-3)", RR(-3)), ("C24(0,2)", C24(0, 2)), ("RDF(2)", RDF(2)), ("2", 2)]:
        show("log(%s, %s)" % (zn, bn), lambda: log(z, b))
# a base in RDF or CDF near 1 beside a coarser field, as a function and as a method
for zn, z in [("R24(2)", R24(2)), ("C24(2)", C24(2)), ("-C24(2)", -C24(2)), ("C24(2,1)", C24(2, 1)), ("R24(-2)", R24(-2)), ("RealField(10)(5)", RealField(10)(5))]:
    for bn, b in [("RDF(1.000001)", RDF(1.000001)), ("RDF(1.00000001)", RDF(1.00000001)), ("RDF(0.999999)", RDF(0.999999)), ("RDF(-1.000001)", RDF(-1.000001)), ("CDF(1.000001)", CDF(1.000001)), ("CDF(1,1e-9)", CDF(1, 1e-9)), ("float(1.000001)", float(1.000001)), ("RDF(3)", RDF(3)), ("RDF(1)", RDF(1)), ("RDF(0)", RDF(0)), ("RDF(oo)", RDF(oo))]:
        show("log(%s, %s)" % (zn, bn), lambda: log(z, b))
        show("%s.log(%s)" % (zn, bn), lambda: z.log(b))
