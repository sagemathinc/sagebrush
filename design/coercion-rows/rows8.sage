for label, f in [("RIF.has_coerce_map_from(RR)", lambda: RIF.has_coerce_map_from(RR)), ("RR.has_coerce_map_from(RIF)", lambda: RR.has_coerce_map_from(RIF)), ("vector(RR,[1,2])*RIF(1)", lambda: vector(RR,[1,2])*RIF(1)), ("RR['t'].gen()*RIF(1)", lambda: RR['t'].gen()*RIF(1)), ("RIF(1)*Mat(RR,2)", lambda: RIF(1)*matrix(RR,2,[1,2,3,4])), ("Mat(RR,2)+RIF(1)", lambda: matrix(RR,2,[1,2,3,4])+RIF(1)), ("Mat(GF(5),2)*ZZ(2)", lambda: matrix(GF(5),2,[1,2,3,4])*ZZ(2)), ("GF(5).has_coerce_map_from(QQ)", lambda: GF(5).has_coerce_map_from(QQ))]:
    try:
        r = f(); print(label, "=>", repr(r).replace(chr(10), " / "), "|", (r.parent() if hasattr(r,'parent') else type(r)))
    except Exception as e:
        print(label, "=>", type(e).__name__ + ":", str(e).split(chr(10))[0])
import operator
cm = sage.structure.element.get_coercion_model()
print("explain Mat(RR,2)*RIF:"); cm.explain(MatrixSpace(RR,2), RIF, operator.mul)
