import numpy
R.<x> = ZZ[]
S.<y> = QQ[]
vals = [("int64", numpy.int64(3)), ("int32", numpy.int32(3)), ("uint64", numpy.uint64(3)), ("bool_", numpy.bool_(True)), ("float64", numpy.float64(1.5))]
others = [("ZZ(2)", ZZ(2)), ("QQ(1/2)", QQ(1)/2), ("RR(1)", RR(1)), ("x", x), ("y", y)]
def show(r):
    p = r.parent() if hasattr(r, 'parent') else type(r)
    return "%r | %s" % (r, p)
for vn, v in vals:
    for on, o in others:
        for label, f in [("%s + %s" % (vn, on), lambda: v + o), ("%s + %s" % (on, vn), lambda: o + v)]:
            try: print(label, "=>", show(f()))
            except Exception as e: print(label, "=>", type(e).__name__ + ":", str(e).split(chr(10))[0])
    for label, f in [("ZZ(%s)" % vn, lambda: ZZ(v)), ("parent(%s)" % vn, lambda: parent(v)), ("ZZ.has_coerce_map_from(type(%s))" % vn, lambda: ZZ.has_coerce_map_from(type(v))), ("%s == ZZ(3)" % vn, lambda: v == ZZ(3))]:
        try: print(label, "=>", f())
        except Exception as e: print(label, "=>", type(e).__name__ + ":", str(e).split(chr(10))[0])
