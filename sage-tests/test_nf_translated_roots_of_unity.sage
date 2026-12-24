# Roots of unity and signatures of number fields whose generator is translated
# far, (x + M) for M = 2^1024 + 3: the roots past the doubles (their bits
# were u32::MAX, and w came out 0), against the same fields untranslated
x = polygen(QQ, 'x')
M = 2^1024 + 3
for name, f in [("x^2-2", x^2 - 2), ("x^2+1", x^2 + 1), ("x^3-2", x^3 - 2), ("x^3-x-1", x^3 - x - 1), ("x^4-x-1", x^4 - x - 1), ("x^2+3", x^2 + 3), ("x^4+1", x^4 + 1)]:
    for tn, g in [("", f), ("(x+M)", f(x + M)), ("(x-5)", f(x - 5))]:
        K = NumberField(g, 'a')
        print(name, tn, "|", K.number_of_roots_of_unity(), K.signature(), K.discriminant() == NumberField(f, 'b').discriminant())
# generators scaled by 2^1024 and 2^3000: the order's denominator is past the
# doubles, and dividing by it as a double gave NaN for every embedding
for name, f in [("x^2-5", x^2 - 5), ("x^2+1", x^2 + 1), ("x^2+3", x^2 + 3), ("x^3-2", x^3 - 2), ("x^4+1", x^4 + 1)]:
    for e in [1024, 3000]:
        s = 2^e
        K = NumberField((s^f.degree() * f(x / s)).change_ring(ZZ).change_ring(QQ), 'a')
        print(name, "scaled 2^%s" % e, "|", K.number_of_roots_of_unity(), K.signature(), K.discriminant() == NumberField(f, 'b').discriminant())
