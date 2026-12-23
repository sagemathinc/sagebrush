# the order of polynomials: by the sign of the leading coefficient of the difference over ZZ and QQ
# (x - 1 < x was False), by residues and signs elsewhere, in one ring and across two
def c(u, v):
    r = []
    for f in (lambda: u < v, lambda: u <= v, lambda: u > v, lambda: u >= v):
        try: r.append("T" if f() else "F")
        except TypeError: r.append("e")
    return "".join(r)
def polys(R):
    x, y = R.gens(); return [x, x - 1, x + 1, -x, -x - 1, R(0), R(1), R(-1), R(3), x*y, x*y - 1, -x*y + 2, x - y, x^2 - x, 2*x, -2*x, 4*x + 3, -y - 2]
P = [("ZZ", ZZ), ("QQ", QQ), ("GF(2)", GF(2)), ("GF(5)", GF(5)), ("GF(7)", GF(7)), ("GF(9)", GF(9, "z")), ("Zmod(4)", Zmod(4)), ("Zmod(6)", Zmod(6)), ("Zmod(7)", Zmod(7)), ("RR", RR), ("RDF", RDF), ("K", QuadraticField(2, "s")), ("AA", AA)]
W = [(n + " " + o, polys(PolynomialRing(B, "x,y", order=o))) for n, B in P for o in (("degrevlex", "lex", "neglex") if n in ("ZZ", "QQ", "GF(5)", "GF(9)") else ("degrevlex",))]
for n, L in W:
    for i, u in enumerate(L): print(n, "|", i, "|", " ".join(c(u, v) for v in L))
    if n[0] in "ZQGK" and "Zmod" not in n: print(n, "| sorted |", sorted(L), "|", min(L), "|", max(L))
D = dict(W)
for n, m in (("ZZ", "QQ"), ("QQ", "ZZ"), ("ZZ", "GF(5)"), ("GF(5)", "ZZ"), ("ZZ", "RR"), ("RDF", "QQ"), ("QQ", "K"), ("K", "ZZ"), ("GF(5)", "GF(2)"), ("ZZ", "Zmod(4)"), ("AA", "QQ")):
    for i, u in enumerate(D[n + " degrevlex"]): print(n, m, "|", i, "|", " ".join(c(u, v) for v in D[m + " degrevlex"]))
for n in ("ZZ degrevlex", "QQ lex", "GF(5) degrevlex", "RR degrevlex", "K degrevlex"):
    for s in (0, 1/2, -1/2, -3, 1): print(n, s, "|", " ".join(c(u, s) for u in D[n]), "|", " ".join(c(s, u) for u in D[n]))
def missing(B):
    x, y = PolynomialRing(B, "x,y").gens(); return " ".join(c(B(t)*x + y, y)[0] for t in (-1, 1, 2, 3))
for p in (32003, 65537, 536870909, 536870923, next_prime(2^40)): print(p, missing(GF(p)))
