# polynomials over GF(q), Z/n, Qp and Zp beside other operands: a value only where the operand coerces
x = SR.var("x")
def show(f):
    try:
        r = f()
        return str(r) if r is True or r is False else "%s in %s" % (r, r.parent())
    except (TypeError, ValueError, ArithmeticError):
        return "refused"
y = lambda R: R["y"].gen()
L.<a> = NumberField(x^3 - 2)
P = {"GF(5)[y]": y(GF(5)), "2 in GF(5)[y]": GF(5)["y"](2), "GF(7)[y]": y(GF(7)), "GF(25)[y]": y(GF(25, "t")) + 1, "Z/25[y]": y(Zmod(25)) + 2, "Z/6[y]": y(Zmod(6)) + 2,
     "Qp(5)[y]": y(Qp(5, 3)) + 1, "Zp(5)[y]": y(Zp(5, 3)) + 1}
S = {"7": 7, "1/2": 1/2, "AA(2)": AA(2), "sqrt(2)": AA(2).sqrt(), "QQbar(2)": QQbar(2), "L(1)": L(1), "a": a, "CyclotomicField(5)(2)": CyclotomicField(5)(2),
     "Qp(5)(3)": Qp(5, 3)(3), "Qp(5)(1/5)": Qp(5, 3)(1/5), "Qp(7)(3)": Qp(7, 3)(3), "RR(2)": RR(2),
     "GF(5)(2)": GF(5)(2), "GF(7)(2)": GF(7)(2), "GF(25).gen": GF(25, "t").gen(), "Z/25(2)": Zmod(25)(2), "Z/10(3)": Zmod(10)(3),
     "ZZ[y]": y(ZZ), "QQ[y]": y(QQ), "ZZ[t]": ZZ["t"].gen(), "L[y]": y(L), "2 in L[y]": L["y"](2), "GF(5)[y]": y(GF(5)), "GF(25)[y]": y(GF(25, "t")), "Z/25[y]": y(Zmod(25)), "QQ[y,z]": QQ["y,z"].gen(0),
     "list": [1, 2], "str": "2", "None": None}
for m, p in P.items():
    for n, s in S.items():
        if m[0] in "QZ" and m[1] == "p" and "/" not in n and n[0] in "QZ" and n[2:3] != "(" and "y" in n: continue
        print("%s, %s: %s" % (m, n, "; ".join(show(f) for f in (lambda: p + s, lambda: s + p, lambda: p - s, lambda: p*s, lambda: s*p, lambda: p == s, lambda: s == p))))
        if m[1] != "p":
            if m[:3] != "Z/6" and m[:3] != "Z/2":
                print("    ", "; ".join(show(f) for f in (lambda: p/s, lambda: p // s, lambda: p % s)))
            print("    ", show(lambda: p.gcd(s)) if m[0] != "Z" else "")
print(y(GF(5)) == SR(2), GF(5)["y"](2) == SR(2), show(lambda: y(GF(5)) + SR(2)), show(lambda: y(GF(5)) + Zp(5)(3)), show(lambda: Zp(7)(3)*(y(Zmod(6)) + 2)))
# both orders with a symbolic number; Python, NumPy and rational operands; series in the same variable
import numpy as np
from decimal import Decimal
from fractions import Fraction
F2 = GF(5)["y"](2); K = Qp(5, 3); u = y(K); z = y(Zp(5, 3)); w = GF(25, "t")["y"](2)
print([bool(c) for c in (F2 == SR(2), SR(2) == F2, SR(2) != F2, SR(0) == GF(5)["y"](0), AA["y"](2) == SR(2), SR(2) == QQbar["y"](2))])
for c in (Decimal("2.5"), np.float32("2.5"), b"2", Fraction(int(1), int(2)), 2.5r):
    print([show(f) for f in (lambda: y(GF(5)) + c, lambda: y(GF(5)) % c, lambda: u + c, lambda: z*c)])
print(F2 == np.int64(2), K["y"](2) == np.int64(2), Zp(5, 3)["y"](2) == np.int64(2), F2 + np.int64(2), u*np.int64(2))
print(u == K[["y"]].gen(), w == ZZ[["y"]](2), show(lambda: (u + 1)/GF(5)[["y"]].gen()), (u/2 + ZZ[["y"]].gen())[1])
for c in (y(ZZ), y(QQ), y(QQ)/5, QQ["y"](1/2), 1/2):
    print([show(f) for f in (lambda: z + c, lambda: c + z, lambda: z*c, lambda: u - c, lambda: z == c)])
# a series in another variable, and one whose coefficients are the polynomials
for t in (ZZ[["t"]].gen(), GF(5)[["t"]].gen(), GF(25, "t")[["t"]](2), Qp(5, 3)[["t"]].gen(), LaurentSeriesRing(GF(5), "t").gen()):
    for p in (y(GF(5)), GF(25, "t")["y"].gen(), u, z):
        print([show(f) for f in (lambda: p + t, lambda: p - t, lambda: p*t, lambda: p/t, lambda: p == t, lambda: p != t)])
t = GF(5)["y"][["t"]].gen()
print(y(GF(5)) + t == t + y(GF(5)), y(GF(5))*t, y(GF(5)) == t)
# a class with its own reflected operators is asked
class U:
    def __rtruediv__(self, o): return "U /"
    def __radd__(self, o): return "U +"
    def __rmul__(self, o): return "U *"
    def __rsub__(self, o): return "U -"
for p in (u, z, y(GF(5)), GF(25, "t")["y"].gen()):
    print(p/U(), p + U(), p*U(), p - U())
print([show(lambda: p/GF(5)["y"][["t"]].gen()) for p in (u, z)])
