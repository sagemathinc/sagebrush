for label, f in [("RR(1)+RDF(1)", lambda: RR(1)+RDF(1)), ("RDF(1)+RR(1)", lambda: RDF(1)+RR(1)), ("CC(1)+CDF(1)", lambda: CC(1)+CDF(1)), ("CDF(1)+RR(1)", lambda: CDF(1)+RR(1)), ("RealField(100)(1)+RDF(1)", lambda: RealField(100)(1)+RDF(1)), ("float(1)+RR(1)", lambda: float(1)+RR(1)), ("float(1)+QQ(1)", lambda: float(1)+QQ(1)), ("int(1)+QQ(1)", lambda: int(1)+QQ(1)), ("complex(1)+RR(1)", lambda: complex(1)+RR(1)), ("True+ZZ(1)", lambda: True+ZZ(1)), ("ZZ(1)+GF(5)(1)", lambda: ZZ(1)+GF(5)(1)), ("QQ(1)+GF(5)(1)", lambda: QQ(1)+GF(5)(1)), ("GF(5)(1) == QQ(1)", lambda: GF(5)(1) == QQ(1)), ("GF(5)(1) == 1/2", lambda: GF(5)(3) == 1/2), ("ZZ['x'](1) == QQ(1)", lambda: ZZ['x'](1) == QQ(1))]:
    try:
        r = f(); print("%s => %r | %s" % (label, r, parent(r)))
    except Exception as e:
        print("%s => %s: %s" % (label, type(e).__name__, str(e).split(chr(10))[0]))
