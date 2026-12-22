# f(None) is f itself in every univariate polynomial ring, a constant or not (Sage's answers; the
# number-field ring raised on None ** 0, and the others on c * None).
K.<a> = NumberField(QQ['t']('t^2-2'))
def show(label, f):
    try:
        v = f(); print(label, "|", v, "|", v.parent())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
for B in [K, QQ, ZZ, GF(7), GF(9,'b'), RR, CC]:
    R.<x> = PolynomialRing(B)
    show("%s R(0)(None)" % B, lambda: R(0)(None))
    show("%s R(3)(None)" % B, lambda: R(3)(None))
    show("%s x(None)" % B, lambda: x(None))
    show("%s (x^2+1)(None)" % B, lambda: (x^2+1)(None))
