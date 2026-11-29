from sage.categories.pushout import pushout
X = polygen(QQ,"X"); K = NumberField(X**2-2,"a"); E = NumberField(X**2-2,"c",embedding=RR(1.4))
for name, R in [("ZZ",ZZ),("QQ",QQ),("Zmod6",Zmod(6)),("GF5",GF(5)),("GF4",GF(4,"z")),("RR",RR),("RF100",RealField(100)),("CC",CC),("RDF",RDF),("CDF",CDF),("AA",AA),("QQbar",QQbar),("SR",SR),("K",K),("E",E),("ZZ[t]",ZZ["t"]),("QQ[t,u]",QQ["t,u"]),("ZZ[[s]]",PowerSeriesRing(ZZ,"s")),("Frac QQ[t]",QQ["t"].fraction_field()),("Mat QQ 2",MatrixSpace(QQ,2)),("Qp5",Qp(5)),("Zp5",Zp(5))]:
    try:
        c = R.construction()
        print("%-10s construction: %s | rank %s | base %s" % (name, c[0] if c else None, getattr(c[0],'rank',None) if c else None, c[1] if c else None))
    except Exception as e:
        print("%-10s construction: %s: %s" % (name, type(e).__name__, e))
for a, b in [(QQ, ZZ["t"]), (Zmod(6)["t"], Zmod(10)), (Zp(5), QQ), (K, QQ["t"]), (CC, SR), (AA, ZZ), (ComplexField(100), CC), (RealField(24), RealField(100)), (QQ["t,u"], RR), (QQ["t"].fraction_field(), RR), (PowerSeriesRing(ZZ,"s"), Zmod(6)), (ZZ["x"], QQ["y"]), (GF(5), QQ), (MatrixSpace(ZZ,2), QQ), (E, RR), (K, RR)]:
    try:
        print("pushout(%s, %s) = %s" % (a, b, pushout(a, b)))
    except Exception as e:
        print("pushout(%s, %s) -> %s: %s" % (a, b, type(e).__name__, str(e).split(chr(10))[0]))
print("float + ZZ['x'].gen():", parent(float(2.5) + ZZ['x'].gen()))
print("RDF.has_coerce_map_from(RR):", RDF.has_coerce_map_from(RR), " RR.has_coerce_map_from(RDF):", RR.has_coerce_map_from(RDF))
print("cm.get_action(MatrixSpace(ZZ,2), QQ, *):", cm.get_action(MatrixSpace(ZZ,2), QQ, operator.mul) if (cm:=sage.structure.element.get_coercion_model()) and (operator:=__import__('operator')) else None)
print("explain:"); cm.explain(ZZ['x'], QQ)
