# 0, an infinity or NaN to the power of an element of an imaginary field: Sagebrush's own answers (design/sage-deviations.md)
K = QuadraticField(-1, 'i'); L = CyclotomicField(3)
for b in ("0", "inf", "-inf", "nan"):
    for e in ("-2", "-1/2", "0", "1/2", "2"):
        if (b, e) not in (("0", "0"), ("0", "2")):
            print("float(%s) ** K(%s), L(%s) -> %s, %s" % (b, e, e, float(b) ** K(QQ(e)), float(b) ** L(QQ(e))))
    print("float(%s) ** i, i - 1 -> %s, %s" % (b, float(b) ** K.gen(), float(b) ** (K.gen() - 1)))
