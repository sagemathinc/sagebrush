# Sage's generic parent methods on the common parents: whether each ring is
# exact, its zero and one, its cardinality, whether it is finite, its
# generators, its base ring, whether it is an integral domain, and coercion
# from ZZ and QQ (has_coerce_map_from, coerce, convert_map_from).
def show(label, f):
    try:
        r = repr(f())
    except Exception as e:
        r = "!" + type(e).__name__
    print(label, r)

rings = [ZZ, QQ, GF(5), GF(9, 'a'), Zmod(8), RR, RealField(100), RDF, CC,
         ComplexField(80), CDF, QQbar, AA, QuadraticField(2, 'a'),
         QQ['x'], ZZ['x'], GF(5)['x'], Zmod(6)['x'], QQ['x,y'],
         PowerSeriesRing(QQ, 't'), QQ['x'].fraction_field()]
for R in rings:
    print("--", R)
    for m in ["is_exact", "zero", "one", "cardinality", "is_finite", "gens",
              "base_ring", "is_integral_domain"]:
        show(m, lambda: getattr(R, m)())
    show("has_coerce_map_from(ZZ)", lambda: R.has_coerce_map_from(ZZ))
    show("has_coerce_map_from(QQ)", lambda: R.has_coerce_map_from(QQ))
    show("has_coerce_map_from(itself)", lambda: R.has_coerce_map_from(R))
    show("coerce(ZZ(2))", lambda: R.coerce(ZZ(2)))
    show("convert_map_from(ZZ)(3)", lambda: R.convert_map_from(ZZ)(3))
# a parent with a generator but no polynomial variables is not a polynomial ring
print("--", "coercion of fields with a generator into polynomial rings")
show("QQ['x,y'].has_coerce_map_from(GF(9, 'a'))", lambda: QQ['x,y'].has_coerce_map_from(GF(9, 'a')))
show("GF(3)['a,b'].has_coerce_map_from(GF(9, 'a'))", lambda: GF(3)['a,b'].has_coerce_map_from(GF(9, 'a')))
show("QQ['x,y'].has_coerce_map_from(CC)", lambda: QQ['x,y'].has_coerce_map_from(CC))
print("--", "coercion between parents not yet on the model")
S5 = PowerSeriesRing(GF(5), 't')
show("~PowerSeriesRing(S5, 'u')(2)", lambda: ~PowerSeriesRing(S5, 'u')(2))
show("QQ['a,b'].has_coerce_map_from(QuadraticField(2, 'a'))", lambda: QQ['a,b'].has_coerce_map_from(QuadraticField(2, 'a')))
show("GF(5)['x'].has_coerce_map_from(GF(3))", lambda: GF(5)['x'].has_coerce_map_from(GF(3)))
show("GF(5)['x'].coerce(GF(3)(2))", lambda: GF(5)['x'].coerce(GF(3)(2)))
show("PowerSeriesRing(QQ, 'x').coerce(QQ['y'].gen())", lambda: PowerSeriesRing(QQ, 'x').coerce(QQ['y'].gen()))
show("QQ['x'].fraction_field().coerce(QQ['y'].gen())", lambda: QQ['x'].fraction_field().coerce(QQ['y'].gen()))
show("CC.coerce('2')", lambda: CC.coerce('2'))
show("QQ['x'].fraction_field().coerce(RR(2))", lambda: QQ['x'].fraction_field().coerce(RR(2)))
show("GF(5)['x'].coerce(ZZ['x'].gen() + 7)", lambda: GF(5)['x'].coerce(ZZ['x'].gen() + 7))
show("QQ['x'].has_coerce_map_from(ZZ['x'])", lambda: QQ['x'].has_coerce_map_from(ZZ['x']))
show("ZZ['x'].has_coerce_map_from(QQ['x'])", lambda: ZZ['x'].has_coerce_map_from(QQ['x']))
show("PowerSeriesRing(QQ, 'x').has_coerce_map_from(QQ['x'])", lambda: PowerSeriesRing(QQ, 'x').has_coerce_map_from(QQ['x']))
show("QQ['x'].fraction_field().has_coerce_map_from(QQ['x'])", lambda: QQ['x'].fraction_field().has_coerce_map_from(QQ['x']))
show("GF(9, 'a').has_coerce_map_from(GF(3)['a'])", lambda: GF(9, 'a').has_coerce_map_from(GF(3)['a']))
show("GF(9, 'a').has_coerce_map_from(GF(3))", lambda: GF(9, 'a').has_coerce_map_from(GF(3)))
show("QQbar.has_coerce_map_from(QuadraticField(2, 'a'))", lambda: QQbar.has_coerce_map_from(QuadraticField(2, 'a')))
show("CC.has_coerce_map_from(QQbar)", lambda: CC.has_coerce_map_from(QQbar))
show("RR.has_coerce_map_from(float), QQ['x'].has_coerce_map_from(float)", lambda: (RR.has_coerce_map_from(float), QQ['x'].has_coerce_map_from(float)))
show("CDF.has_coerce_map_from(complex), RR.has_coerce_map_from(complex)", lambda: (CDF.has_coerce_map_from(complex), RR.has_coerce_map_from(complex)))
print("--", "characteristic 0 into characteristic p, fields into non-fields, Laurent series")
K2 = QuadraticField(2, 'a')
for R in [GF(5)['x'], Zmod(6)['x'], PowerSeriesRing(GF(5), 't')]:
    for S in [QQbar, AA, K2, RR, RDF, QQ['x'].fraction_field(), ZZ['x']]:
        show("%s from %s" % (R, S), lambda: R.has_coerce_map_from(S))
for R in [PowerSeriesRing(QQ, 't'), LaurentSeriesRing(QQ, 't')]:
    show("%s from Frac(QQ[x])" % R, lambda: R.has_coerce_map_from(QQ['x'].fraction_field()))
for R in [QQ['x,y'], GF(3)['a,b'], ZZ['x,y']]:
    show("%s from LaurentSeriesRing(QQ)" % R, lambda: R.has_coerce_map_from(LaurentSeriesRing(QQ, 't')))
# (two deliberate divergences are pinned in lib/_parents.py, not here: Frac(GF(5)[x]) from QQ, and
# Zmod(5) and GF(5), one parent in Sagebrush)
print("--", "exact algebraic fields into the floating-point fields; Python floats by precision")
KL = [AA, QQbar, QuadraticField(2, 'a'), QuadraticField(-1, 'i'), NumberField(x^2 - 2, 'b'), CyclotomicField(5)]
for R in [RR, CC, RDF, CDF, RealField(100)]:
    show("%s from %s" % (R, ", ".join(str(S)[:20] for S in KL)), lambda: [R.has_coerce_map_from(S) for S in KL])
show("RealField(100), ComplexField(100) from float, complex", lambda: (RealField(100).has_coerce_map_from(float), ComplexField(100).has_coerce_map_from(complex)))
show("GF(5)['x'].has_coerce_map_from(Zmod(10))", lambda: GF(5)['x'].has_coerce_map_from(Zmod(10)))
show("LaurentSeriesRing(QQ, 'x') from QQ['x'], PowerSeriesRing(QQ, 'x')", lambda: (LaurentSeriesRing(QQ, 'x').has_coerce_map_from(QQ['x']), LaurentSeriesRing(QQ, 'x').has_coerce_map_from(PowerSeriesRing(QQ, 'x'))))
print("--", "series rings into polynomial and fraction rings with the same variable names; exactness of polynomial rings over floating-point fields")
show("QQ['x,y'], GF(5)['x,y'] from LaurentSeriesRing in x", lambda: (QQ['x,y'].has_coerce_map_from(LaurentSeriesRing(QQ, 'x')), GF(5)['x,y'].has_coerce_map_from(LaurentSeriesRing(GF(5), 'x'))))
show("QQ['x,y'], QQ['x'], Frac(QQ['x']) from PowerSeriesRing(QQ, 'x')", lambda: (QQ['x,y'].has_coerce_map_from(PowerSeriesRing(QQ, 'x')), QQ['x'].has_coerce_map_from(PowerSeriesRing(QQ, 'x')), QQ['x'].fraction_field().has_coerce_map_from(PowerSeriesRing(QQ, 'x'))))
show("PowerSeriesRing(QQ, 'x') from LaurentSeriesRing(QQ, 'x')", lambda: PowerSeriesRing(QQ, 'x').has_coerce_map_from(LaurentSeriesRing(QQ, 'x')))
show("is_exact of RR['x,y'], CC['x,y'], RR['x'], CDF['x'], RealField(100)['x,y'], QQ['x,y'], GF(5)['x,y']", lambda: [R.is_exact() for R in [RR['x,y'], CC['x,y'], RR['x'], CDF['x'], RealField(100)['x,y'], QQ['x,y'], GF(5)['x,y']]])
print("--", "coercion between floating-point fields: precision, real into complex, intervals")
FS = [RR, RealField(100), RealField(30), RDF, CC, ComplexField(100), ComplexField(30), CDF, RIF, RealIntervalField(100)]
for R in FS[:8]:
    show("%s from RR, RF100, RF30, RDF, CC, CF100, CF30, CDF, RIF, RIF100" % R, lambda: "".join("1" if R.has_coerce_map_from(S) else "0" for S in FS))
show("RR.coerce(RealField(100)(1)), CC.coerce(RDF(2)), CDF.coerce(RR(3))", lambda: (RR.coerce(RealField(100)(1)), CC.coerce(RDF(2)), CDF.coerce(RR(3))))
show("RealField(100).coerce(RR(1))", lambda: RealField(100).coerce(RR(1)))
show("RR.coerce(CC(1))", lambda: RR.coerce(CC(1)))
print("--", "rings in variables, series, fraction fields and the symbolic ring into floating-point fields")
SV = [QQ['x'], ZZ['x'], RR['x'], CC['x'], QQ['x,y'], RR['x,y'], GF(5)['x'], PowerSeriesRing(QQ, 't'), LaurentSeriesRing(RR, 't'), QQ['x'].fraction_field(), SR]
for R in [RR, RealField(100), RDF, CC, ComplexField(100), CDF]:
    show("%s from QQ[x], ZZ[x], RR[x], CC[x], QQ[x,y], RR[x,y], GF(5)[x], QQ[[t]], RR((t)), QQ(x), SR" % R, lambda: "".join("1" if R.has_coerce_map_from(S) else "0" for S in SV))
show("RR.coerce(QQ['x'](3))", lambda: RR.coerce(QQ['x'](3)))
show("CC.coerce(SR(2))", lambda: CC.coerce(SR(2)))
MF = [QQ['x,y'].fraction_field(), GF(5)['x,y'].fraction_field(), PolynomialRing(QQ, 1, 'x').fraction_field()]
for R in [RR, RealField(100), RDF, CC, ComplexField(100), CDF]:
    show("%s from Frac(QQ[x,y]), Frac(GF(5)[x,y]), Frac(QQ[x]) (multivariate)" % R, lambda: "".join("1" if R.has_coerce_map_from(S) else "0" for S in MF))
show("CC.coerce(Frac(QQ[x,y])(3))", lambda: CC.coerce(MF[0](3)))
print("--", "real interval fields: from the floating-point fields, other interval fields, exact rings and Python types")
FP = [RR, RealField(20), RealField(100), RDF, CC, ComplexField(20), ComplexField(100), CDF, RIF]
show("RIF from RR, RF20, RF100, RDF, CC, CF20, CF100, CDF, RIF", lambda: "".join("1" if RIF.has_coerce_map_from(S) else "0" for S in FP))
# (number fields into the interval fields are refused in sagebrush, a documented deviation pinned in
# lib/_sage_real.py: Sage says True for QuadraticField(2, 'a'))
SI = [ZZ, QQ, int, bool, float, complex, AA, QQbar, SR, QQ['x'], GF(5), RealIntervalField(30), RealIntervalField(100)]
for R in [RIF, RealIntervalField(100)]:
    show("%s from ZZ, QQ, int, bool, float, complex, AA, QQbar, SR, QQ[x], GF(5), RIF30, RIF100" % R, lambda: "".join("1" if R.has_coerce_map_from(S) else "0" for S in SI))
show("RIF.coerce(2), RIF.coerce(1/3), RealIntervalField(30).coerce(RIF(1/3))", lambda: (RIF.coerce(2), RIF.coerce(1/3), RealIntervalField(30).coerce(RIF(1/3))))
show("RIF.coerce(RR(1))", lambda: RIF.coerce(RR(1)))
show("RealIntervalField(100).coerce(RIF(1))", lambda: RealIntervalField(100).coerce(RIF(1)))
print("--", "coerce between floating-point fields: values rounded to nearest whatever the source's rounding mode, and past the doubles' range")
a, b = RealField(100, rnd='RNDD')('0.1'), RealField(100, rnd='RNDU')('0.1')
show("RR.coerce of 0.1 rounded down and up at 100 bits (as floats)", lambda: (float(RR.coerce(a)), float(RR.coerce(b))))
show("CC.coerce of 0.1 rounded down and up at 100 bits (real parts as floats)", lambda: (float(CC.coerce(a).real()), float(CC.coerce(b).real())))
show("RDF.coerce, CDF.coerce of 0.1 rounded down at 100 bits (the source's rounding, as Sage)", lambda: (RDF.coerce(a), CDF.coerce(a)))
show("RR.coerce(RealField(100, rnd='RNDD')('1e400'))", lambda: RR.coerce(RealField(100, rnd='RNDD')('1e400')))
show("RR.coerce(RealField(100)('1e-320'))", lambda: RR.coerce(RealField(100)('1e-320')))
show("RR.coerce(RealField(100)(1/3)), CC.coerce(ComplexField(100)(1/3, -2/7))", lambda: (RR.coerce(RealField(100)(1/3)), CC.coerce(ComplexField(100)(1/3, -2/7))))
print("--", "decimal literals of more than 15 digits into CC: rounded once from their digits, both parts")
show("float(CC(0.3333333333333333).real()), 3*CC(0.3333333333333333) == 1", lambda: (float(CC(0.3333333333333333).real()), 3*CC(0.3333333333333333) == 1))
show("float(CC.coerce(0.3333333333333333).real()), float(CC(0, 0.3333333333333333).imag())", lambda: (float(CC.coerce(0.3333333333333333).real()), float(CC(0, 0.3333333333333333).imag())))
show("float parts of CC(0.6666666666666666, 0.1000000000000000055511151231257827)", lambda: (float(CC(0.6666666666666666, 0.1000000000000000055511151231257827).real()), float(CC(0.6666666666666666, 0.1000000000000000055511151231257827).imag())))
show("CC(RealField(100)(2^-1074)) == CC(2^-1074)", lambda: CC(RealField(100)(2^-1074)) == CC(2^-1074))
print("--", "real interval fields: actual coercion of real algebraic numbers")
show("RIF.coerce(AA(2).sqrt()), RealIntervalField(100).coerce(AA(2).sqrt()), RIF.coerce(AA(1/3))", lambda: (RIF.coerce(AA(2).sqrt()), RealIntervalField(100).coerce(AA(2).sqrt()), RIF.coerce(AA(1/3))))
