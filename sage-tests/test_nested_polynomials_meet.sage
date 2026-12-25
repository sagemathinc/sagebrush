# Nested polynomials (QQ[x][y]) with polynomials and fractions over other rings, multivariate polynomials in one
# variable with quotients and fraction fields, and gcd and lcm of fractions: where Sage 10.10's answers are right (the
# others are in design/sage-deviations.md, "Polynomials over two rings").
def t(label, f):
    try:
        r = f()
        print(label, r, "::", parent(r))
    except Exception as e:
        print(label, type(e).__name__)

K.<s> = NumberField(polygen(QQ, 'x')^2 - 2)
B = {"z": ZZ, "q": QQ, "f": GF(7), "k": K}
P = {}
for n in B:
    b = B[n]
    P[n + "T"] = b['x']['y']; P[n + "2"] = b['x,y']; P[n + "r"] = b['y,x']; P[n + "3"] = b['x,y,z']; P[n + "w"] = b['x,z']
    P[n + "1"] = b['x']; P[n + "y"] = b['y']
E = {n: sum(P[n].gens()) + (P[n].base_ring().gen() if n[1] == "T" else 0) + 1 for n in P}
D = {n: E[n]/P[n].gens()[-1] for n in P}
no = [("q", "f"), ("f", "q"), ("f", "k"), ("k", "f")]      # no common ring
print("--- a nested polynomial and another polynomial or fraction")
for a in B:
    for b in B:
        for v in "2r3w1y":
            T, o = E[a + "T"], E[b + v]; m = a + "T " + b + v
            if (a, b) in no:
                if (a, b) != ("k", "f") and (a, b) != ("q", "f"):
                    t(m, lambda: T + o)
                continue
            if v != "r":
                t(m + " +", lambda: T + o); t(m + " *", lambda: o*T); t(m + " ==", lambda: T == o); t(m + " in", lambda: T in P[b + v])
            f = D[b + v]
            t(m + " f-", lambda: f - T); t(m + " -f", lambda: T - f); t(m + " f/", lambda: f/T); t(m + " /f", lambda: T/f); t(m + " f==", lambda: (f == T, T == f, f*T == T*f if v in "231y" else 0))
print("--- fractions of two variables and QQ[x][y]")
R.<x,y> = QQ[]; u = QQ['x'].gen(); v = QQ['x']['y'].gen(); h = 1/(2*y)
for f in (lambda: x/y + v, lambda: x/y - v, lambda: v - x/y, lambda: (x/y)*(v + u), lambda: (x/y)/(v + u), lambda: (v + u)/(x/y), lambda: 1/x - v,
          lambda: h + v, lambda: v*h, lambda: h == 1/(2*v), lambda: x/y == v, lambda: (x*y)/x == v, lambda: v == (x*y)/x, lambda: R.fraction_field()(v),
          lambda: v + u in ZZ['x,y'], lambda: v + u in K['x,y'], lambda: v/2 in ZZ['x,y'], lambda: v + u in R.fraction_field(), lambda: v in GF(7)['x,y']):
    t("", f)
print("--- a multivariate polynomial or fraction in one variable")
for a in "zqf":
    Q = P[a + "1"].quotient(P[a + "1"].gen()^2 + 1, 'w'); w = Q.gen()
    for b in B:
        for c in "23w":
            g, l = P[b + c].gens()[:2]
            t(a + " " + b + c, lambda: [g in Q, l in Q, g^3 + 3 in Q, w == g, w^2 == -1 + 0*g, g == w + 1])
            if (a, b) not in no and b != "k":
                t("   map", lambda: Q(g^3 + 2))
for a in B:
    for b in B:
        for c in "2r3w":
            F = P[a + "1"].fraction_field(); g = P[b + c].gens()[1 if c == "r" else 0]; l = P[b + c].gens()[0 if c == "r" else 1]
            t(a + " " + b + c, lambda: [1/g in F, 1/l in F, (g + 1)/(g + 2) in F, g/2 in F, g in F, F(1/F.gen()) == 1/g])
            if (a, b) not in no and b != "k":
                t("   map", lambda: (F(1/g), F((g + 1)/(g + 2))))
print("--- gcd and lcm of fractions")
for S in (R, ZZ['x,y'], K['x,y'], GF(7)['x,y']):
    x, y = S.gens()
    L = [x/y, 1/(2*y), x/(3*y), 1/(4*x*y), 2*x/(3*(x + 1)), (x + 2)/(6*y), S.fraction_field()(3), S.fraction_field()(x*y)]
    for f in L:
        print([f.gcd(g) for g in L])
        print([bool(f.gcd(g)*f.lcm(g) == f*g) for g in L])
    print(x.gcd(1/(2*y)), (2*x).gcd(1/(2*y)), (1/(2*y)).gcd(0*x), x.lcm(1/(2*y)))
print("--- K[x]")
R = K['x']
print([a in R for a in (P["q1"].gen(), P["qy"].gen(), s, 1/2, 1/R.gen(), P["k2"].gen(0) + s, P["k2"].gen(1), P["f1"].gen(), v, "a")])
for f in (lambda: P["qy"].gen()/(s*R.gen()), lambda: P["zy"].gen()/R.gen(), lambda: P["q1"].gen()/(s*R.gen()), lambda: R.gen()/P["qy"].gen(), lambda: 3/R.gen()):
    t("", f)
print("--- two nested rings")
for a in B:
    for b in B:
        if a != b and (a, b) not in no:
            T, o = E[a + "T"], E[b + "T"]; g = P[a + "T"].gen()/P[a + "1"].gen()
            t(a + " " + b, lambda: T*o + 1); t("   ", lambda: (T == o, g == P[b + "T"].gen(), g*P[b + "1"].gen() == P[b + "T"].gen())); t("   ", lambda: g + o)
        elif a != b and "k" not in (a, b):
            t(a + " " + b, lambda: E[a + "T"] + E[b + "T"]); t("   ", lambda: E[a + "T"] == E[b + "T"])
