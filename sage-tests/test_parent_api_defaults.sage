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
