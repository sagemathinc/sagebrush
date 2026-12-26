# a fraction of polynomials in one variable beside real numbers, real polynomials and real fractions: they meet over the
# real field of lower precision (1/y/RR(3) was 1/3/y, 1/RR["y"].gen() took x as y and GF(5)(2) as 2)
def k(f):
    try: r = f(); return r if isinstance(r, bool) else "%s in %s" % (r, str(parent(r)).replace("Univariate Polynomial Ring", "ring"))
    except (TypeError, ZeroDivisionError) as e: return type(e).__name__
R200 = RealField(200); R30 = RealField(30)
F = {"R": 1/RR["y"].gen(), "R200": 1/R200["y"].gen(), "Rx": 1/RR["x"].gen(), "Q": 1/QQ["y"].gen(), "Z": 1/ZZ["y"].gen(), "Qx": 1/QQ["x"].gen(), "F5": 1/GF(5)["y"].gen()}
X = {"RR": RR(3), "R30": R30(3), "R200": R200(3), "1.5": 1.5, "0": RR(0), "y/R": RR["y"].gen(), "x/R": RR["x"].gen(), "2/R[x]": RR["x"](2), "y/R30": R30["y"].gen(), "y/R200": R200["y"].gen()}
Y = {"int": 3, "QQ": 2/3, "int0": 0, "GF5": GF(5)(2), "Z6": Zmod(6)(5), "'2'": "2", "y/Z": ZZ["y"].gen(), "y/Q": QQ["y"].gen(), "x/Q": QQ["x"].gen(), "y/F5": GF(5)["y"].gen()}
for n, f in F.items():
    for m, x in (X | F | Y if n[0] == "R" else X | {t: F[t] for t in ("R", "R200", "Rx")}).items():
        print("%s, %s:" % (n, m), "; ".join(str(k(g)) for g in (lambda: f + x, lambda: x - f, lambda: f*x, lambda: f/x, lambda: x/f, lambda: f == x, lambda: x == f)))
# exact values: numerator and denominator are rounded, a result's denominator is made monic, and nothing is cancelled
def ex(p): return [c.exact_rational() for c in p.list()]
def d(g): return (ex(g.numerator()), ex(g.denominator()))
y = QQ["y"].gen(); h = (2*y + 1)/(3*y + 7); r = RR(1)/7; Y = RR["y"].gen(); G = (2*Y + 1)/(3*Y + 7); w = RR["w"].gen()
z = ZZ['y'].gen(); H = (2*z + 1)/(3*z + 7)
for u in (h, G, H):
    for f in (u + r, r - u, u*r, u/r, r/u, u*RR(0), u - u + r, u/RR(3), RR(3)/u): print(d(f), f)
print(1/(2*w), 1/w + 1/w, (1/w)/(1/w), (w^2 - 1)/(w - 1), (0*w)/(w + 1), 1/w - 1/w, (0*w)/w + 1/w, (0*w/(w + 1)).denominator())
f = 1/y
print((f/RR(3))(11), parent((f/RR(3))(11)), f/RR(3) == 1/y/3, f*y == RR(1), f == 1/Y, 1/Y == f, f == 1/w, sum([f, 1.5]), 1.5*f + 2, (f + .5)^2, bool(f*RR(0)))
a = 1/(2*Y); C = {"G": G, "h": h, "H": H, "a": a, "49z": 1/(49*z), "1/2y": 1/(2*y), "Y/1": Y/1, "c": (Y - 1)/(5*Y^2 + 3*Y)}
for n, p in C.items():
    for m, q in C.items():
        if n in "GaY/1c" or m in "GaY/1c": print(n, m, p + q, p - q, p*q, p/q, p == q)
for u in (a, G): print(u, -u, u^1, u^2, u^-1, ~u, u.derivative(), sum([u, u]), u(Y + 1), u.partial_fraction_decomposition(), u*1, u + 0, SR(2)*(1/Y))
print(1/(49*Y) == 1/(49*z), 1/(49*z)*RR(1) == 1/(49*z), matrix(1, [1/Y]).rank(), (matrix(1, [1/Y])^-1)[0][0](y=3))
for F, g in ((QQ["y"], 1.5/y), (QQ["x"], 1.5/y), (ZZ["y"], 2/Y), (ZZ["y"], 1.5/y), (QQ["y"], (0.1*Y + 1.5)/(3*Y + 1))): print(k(lambda: F.fraction_field()(g)))
print((1/R200["y"].gen() + RealField(53, rnd="RNDD")(3)).parent())
Y3 = 1/Y; D = RealField(53, rnd="RNDD")["y"].gen()
print(Y3/49*49 == Y3, Y3/RR(49)*49 == Y3, Y3*49/49 == Y3, f*1e-10, 1e-10*Y/(Y + 1), (1e-10*Y + 1)/Y, -1e-10*f, hash((Y + 1)/RR(2)) == hash((Y + 1)/2))
print([str(parent(v))[-40:] for v in (1/D + 1.5, 1/D + Y3, Y3 + 1/D, 1/D*Y, 1/D + 1/R200["y"].gen(), f + D.base_ring()(3))])
a = 1/(3*Y); b = RR(1/3)/Y  # (equal by rounding, with different values: two keys)
print(a == b, a(11) == b(11), len({a, b}), {a: 1, b: 2}[a], {a: 1, b: 2}[b], len({1/(2*y), (1/2)/y}))
# a conversion from ZZ or QQ rounds numerator and denominator and divides nothing (its denominator was made monic,
# which rounds again: two keys were one, a pole was a number, and q was not in F)
z = ZZ["x"].gen(); x = RR["x"].gen(); F = RR["x"].fraction_field(); a = F(1/(3*z)); b = RR(1/3)/x; d = {a: 1, b: 2}
print(a == b, a(11) == b(11), hash(a) == hash(b), len(d), d[a], d[b])
print(F(1/(3*z - 5))(RR(5)/3), F(1/(3*QQ["x"].gen() - 5))(RR(5)/3))
for q in (3/(5*z + 1), 3/(5*QQ["x"].gen() + 1), (z/2 + 1)/(7*z - 3)): print(q == F(q), F(q) == q, q != F(q), q in F, F(q), F(q).denominator())
X = ZZ["x,y"].gen(0); q = 1/(3*X - 5); print(F(q), F(q)(RR(5)/3), q == F(q), q in F)
