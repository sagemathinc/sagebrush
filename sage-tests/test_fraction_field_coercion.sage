# the fraction field of polynomials in one variable meets numbers, polynomials and fractions where Sage's coercion has
# them meet, and nowhere else: x + 1/y read x as y, GF(7)(3) + 1/y was over GF(5), 1/y + 1.5 was exact
def R(A, v="y"): return PolynomialRing(A, v).gen()
K = GF(25, "b"); L = QuadraticField(2, "a")
F = {"5": 1/R(GF(5)), "7": 1/R(GF(7)), "Q": 1/R(QQ), "Z": 1/R(ZZ), "25": 1/R(K), "Qx": 1/R(QQ, "x"), "5x": 1/R(GF(5), "x"), "Q const": R(QQ)/R(QQ)*2}
X = {"int": 3, "GF5": GF(5)(2), "GF7": GF(7)(3), "GF25": K.gen(), "GF25(1)": K(1), "GF4(1)": GF(4, "w")(1), "Z/6": Zmod(6)(5), "Z/10": Zmod(10)(3), "L(1)": L(1), "AA(2)": AA(2), "RR": RR(1.5), "CC": CC(1, 2), "Qp": Qp(5)(3), "Zp": Zp(5)(3), "x/GF5": R(GF(5), "x"), "x/QQ": R(QQ, "x"), "2/QQ[x]": QQ["x"](2), "3/GF7[y]": GF(7)["y"](3), "'2'": "2"}
X.update(("y/%s" % A, R(A)) for A in (ZZ, QQ, GF(5), GF(7), K, Zmod(6))); X.update(("F" + n, f) for n, f in F.items())
def t(f):
    try: r = f(); return "%s in %s" % (r, parent(r)) if not isinstance(r, bool) else r
    except (TypeError, NotImplementedError): return "refused"
for n, f in F.items():
    for m, x in X.items():
        if n[0] in "QZ" and m in ("L(1)", "AA(2)", "CC", "Qp", "Zp") or n == "Z" and m[:2] == "GF" or n == "Q const" and m == "RR": continue  # (refused, or over a larger field)
        print("%s, %s:" % (n, m), "; ".join(str(t(g)) for g in (lambda: f + x, lambda: x - f, lambda: f*x, lambda: x/f, lambda: f == x)))
