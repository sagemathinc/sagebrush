# Conversion of a rational element between unrelated number fields (Codex EN14-p2 F1):
# K(x) converts an element of another field when it is rational, as Sage; the
# coercions between the fields stay refused (no pushout, no canonical map).
x = polygen(QQ, "x")
K.<a> = NumberField(x^2 - 2)
L.<b> = NumberField(x^3 - 3)
F.<c> = NumberField(3*x^2 - 5)

for v in [3, 0, -3, 1/2, -7/3, (2^129 + 1)/17]:
    y = K(L(v))
    print(y, y.parent() is K, F(L(v)), L(F(v)), L(K(v)))
print(K(L(3)) + a, (K(L(1/2)) * a)^2)
print(QQ(L(3)), QQ(L(-7/3)), QQ(F(5/2)))
print(matrix(K, [[L(1), L(2)], [L(3), L(4)]]).det())
print(K['t']([L(3), L(2)])(K.gen()))
print(K.has_coerce_map_from(L), K.has_coerce_map_from(QQ), K.has_coerce_map_from(ZZ), K.has_coerce_map_from(K))

def refused(f):
    try:
        f()
        print("no error")
    except TypeError:
        print("TypeError")

refused(lambda: K.coerce(L(3)))
refused(lambda: a + L(3))
refused(lambda: K(b))
refused(lambda: QQ(b))
refused(lambda: K(F.gen()))
# mixed arithmetic stays coercion: K[t] with L's elements, and L(3)/a
R.<t> = K[]
refused(lambda: t + L(3))
refused(lambda: t * L(3))
refused(lambda: L(3) + t)
refused(lambda: L(3) / a)
refused(lambda: a / L(3))
print(t + 3, t * K(L(3)), K(L(3)) / a)
print([K.has_coerce_map_from(S) for S in (RR, CC, RDF, CDF, QQbar, AA, float, complex, bool, int)])
E.<r> = NumberField(x^2 - 2, embedding=1.4)
print([E.has_coerce_map_from(S) for S in (RR, CC, QQbar, AA, float, K, QQ)])
print(E(L(5)), E(K(2/3)))
print(K.coerce(3), K.coerce(2/3), K.coerce(a))
