import operator
for label, f in [("Mat(GF(5),2)*QQ(1/2)", lambda: matrix(GF(5),2,[1,2,3,4])*(QQ(1)/2)), ("QQ(1/2)*Mat(GF(5),2)", lambda: (QQ(1)/2)*matrix(GF(5),2,[1,2,3,4])), ("GF(5)[t]*QQ(1/2)", lambda: GF(5)['t'].gen()*(QQ(1)/2)), ("vector(GF(5),[1,2])*QQ(1/2)", lambda: vector(GF(5),[1,2])*(QQ(1)/2)), ("Zmod(6)[t]*QQ(1/2)", lambda: Zmod(6)['t'].gen()*(QQ(1)/2)), ("Mat(ZZ,2)*RR(0.5)", lambda: matrix(ZZ,2,[1,2,3,4])*RR(0.5)), ("Mat(RR,2)*QQ(1/3)", lambda: matrix(RR,2,[1,2,3,4])*(QQ(1)/3)), ("RIF(1)*RR(1)", lambda: RIF(1)*RR(1)), ("Mat(ZZ,2)*RIF(1)", lambda: matrix(ZZ,2,[1,2,3,4])*RIF(1)), ("Mat(RR,2)*RIF(1)", lambda: matrix(RR,2,[1,2,3,4])*RIF(1)), ("GF(5)(SR(1/2))", lambda: GF(5)(SR(QQ(1)/2))), ("MatrixSpace(QQ,2)(QQ['t,u'](2))", lambda: MatrixSpace(QQ,2)(PolynomialRing(QQ,2,names=('t','u'))(2))), ("MatrixSpace(QQ,2)([1,2,3,4])", lambda: MatrixSpace(QQ,2)([1,2,3,4])), ("MatrixSpace(QQ,2)(QQ['t'](3))", lambda: MatrixSpace(QQ,2)(QQ['t'](3)))]:
    try:
        r = f(); print(label, "=>", repr(r).replace(chr(10), " / "), "|", r.parent())
    except Exception as e:
        print(label, "=>", type(e).__name__ + ":", str(e).split(chr(10))[0])
