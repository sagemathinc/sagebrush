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

def refused(f, what=""):
    try:
        f()
        print(what, "no error")
    except TypeError:
        print(what, "TypeError")

refused(lambda: K.coerce(L(3)), 'K.coerce(L(3))')
refused(lambda: a + L(3), 'a + L(3)')
refused(lambda: K(b), 'K(b)')
refused(lambda: QQ(b), 'QQ(b)')
refused(lambda: K(F.gen()), 'K(F.gen())')
# mixed arithmetic stays coercion: K[t] with L's elements, and L(3)/a
R.<t> = K[]
refused(lambda: t + L(3), 't + L(3)')
refused(lambda: t * L(3), 't * L(3)')
refused(lambda: L(3) + t, 'L(3) + t')
refused(lambda: L(3) / a, 'L(3) / a')
refused(lambda: a / L(3), 'a / L(3)')
refused(lambda: t - L(3), 't - L(3)')
refused(lambda: L(3) - t, 'L(3) - t')
refused(lambda: t / L(3), 't / L(3)')
refused(lambda: L(3) / t, 'L(3) / t')
refused(lambda: t // L(3), 't // L(3)')
print(t // L(3), (t^2 + 1) // L(2))
refused(lambda: t % L(3), 't % L(3)')
# K[t]'s named methods with another field's element: Sage's TypeError, except
# inverse_mod, which converts (and t // L(3) above); integers still work
for what, f in [("t.quo_rem(L(3))", lambda: t.quo_rem(L(3))), ("t.gcd(L(3))", lambda: t.gcd(L(3))),
                ("t.xgcd(L(3))", lambda: t.xgcd(L(3))), ("t.lcm(L(3))", lambda: t.lcm(L(3))),
                ("t.divides(L(3))", lambda: t.divides(L(3))), ("pow(t, 2, L(3))", lambda: pow(t, 2, L(3))),
                ("divmod(t, L(3))", lambda: divmod(t, L(3)))]:
    refused(f, what)
print(t.inverse_mod(L(3)), t == L(3), R(3) == L(3), t.gcd(3), t.xgcd(3), t.inverse_mod(3))
# conversions into K[t] stay explicit and work
print(R(L(3)), R([L(3), L(2)]))
# a plain Python Fraction has no canonical map (QQ's elements do)
from fractions import Fraction
refused(lambda: K.coerce(Fraction(int(3), int(2))), 'K.coerce(Fraction(int(3), int(2)))')
print(K.has_coerce_map_from(Fraction), K.coerce(QQ(3/2)), K(Fraction(int(3), int(2))))
print(t + 3, t * K(L(3)), K(L(3)) / a)
print([K.has_coerce_map_from(S) for S in (RR, CC, RDF, CDF, QQbar, AA, float, complex, bool, int)])
E.<r> = NumberField(x^2 - 2, embedding=1.4)
print([E.has_coerce_map_from(S) for S in (RR, CC, QQbar, AA, float, K, QQ)])
print(E(L(5)), E(K(2/3)))
print(K.coerce(3), K.coerce(2/3), K.coerce(a))
# power series over K: mixed arithmetic with L's elements is refused too (the
# series ring converts through K, which now takes a rational element of L);
# K's own elements and the explicit conversion work
u = PowerSeriesRing(K, 'u').gen()
refused(lambda: u + L(3), 'u + L(3)')
refused(lambda: u * L(3), 'u * L(3)')
refused(lambda: u / L(3), 'u / L(3)')
refused(lambda: L(3) + u, 'L(3) + u')
print(u + K(3), u / K(3), u.parent()(L(3)))
# a series over L meets one over K, and L's element a p-adic series: refused too, as Sage
S = PowerSeriesRing(L, 'u')
refused(lambda: u + S(3), 'u + S(3)')
refused(lambda: u + S.gen(), 'u + S.gen()')
refused(lambda: PowerSeriesRing(Qp(5), 'u').gen() + L(3), 'Qp(5)[[u]] + L(3)')
# a polynomial over K meets a series over QQ: refused, as Sage (its coefficients convert when rational)
refused(lambda: PowerSeriesRing(QQ, 'u').gen() + K['x'].gen(), "QQ[[u]] + K['x'].gen()")
# a zero series or polynomial over L still divides into ZeroDivisionError, as Sage
P = L['u']
for what, f in [("u / S(0)", lambda: PowerSeriesRing(QQ, 'u').gen() / S(0)), ("u / P(0)", lambda: PowerSeriesRing(QQ, 'u').gen() / P(0))]:
    try:
        f()
        print(what, "no error")
    except ZeroDivisionError:
        print(what, "ZeroDivisionError")
# a series over K divided by a polynomial over L: refused, as Sage
uK = PowerSeriesRing(K, 'u').gen()
refused(lambda: uK / P.gen(), 'uK / P.gen()')
refused(lambda: uK / P(3), 'uK / P(3)')
# a zero vector over a number field is no scalar, and a p-adic series divided by L's element is refused, as Sage
E = NumberField(x^2 - 2, 'e', embedding=AA(2).sqrt()); zv = vector(E, [0, 0])
refused(lambda: PowerSeriesRing(QQ, 'u').gen() + zv, 'u + zv')
refused(lambda: S(3) / zv, 'S(3) / zv')
refused(lambda: zv / K['t'].gen(), "zv / K['t'].gen()")
refused(lambda: PowerSeriesRing(Qp(5), 'u').gen() / L(3), 'Qp(5)[[u]] / L(3)')
