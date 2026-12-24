# Vectors over fractions, polynomials and quotient rings, those rebuilt from their entries too, with vectors and matrices
# over other rings: value and ring, or the kind of error, as in Sage 10.10.
def sh(name, f):
    try:
        r = f()
    except Exception as e:
        print(name, "::", type(e).__name__)
        return
    P = parent(r)
    if isinstance(P, type):
        print(name, "::", r)
    else:
        print(name, "::", r, "|", r.base_ring() if str(P).startswith(("Ambient", "Vector")) else P)

x = QQ['x'].gen(); F = GF(5)['x'].gen(); r = RR['x'].gen(); K = QuadraticField(2, 'w')
t = QQ['x'].quotient(x^2 + 1, 't').gen(); e = GF(5)['x'].quotient(F^2 + 2, 'e').gen(); h = ZZ['x'].quotient(ZZ['x'].gen()^2 + 3, 'h').gen()
scalars = [("x over GF(5)", F), ("1/x over GF(5)", 1/F), ("e", e), ("t", t), ("h", h), ("1/x over RR", 1/r)]
rings = [("ZZ", ZZ), ("QQ", QQ), ("GF(5)", GF(5)), ("GF(7)", GF(7)), ("K", K), ("Q(i)", QuadraticField(-1)), ("AA", AA), ("QQbar", QQbar), ("SR", SR), ("RDF", RDF)]
for ns, s in scalars:
    print("# " + ns)
    u = s*vector(ZZ, [1, 2]); c = vector([s, 2*s])
    for l, f in [("w == vector(w)", lambda: (u == vector(u), vector(u) == u, u == vector(list(u)))), ("w == c", lambda: (u == c, c == u, u != c)), ("w + w", lambda: (u + u == vector([2*s, 4*s]), vector([2*s, 4*s]) == u + u, c + c == u + u)),
            ("w - w", lambda: [u - u == vector(R, [0, 0]) for _, R in rings]), ("c - c", lambda: [vector(R, [0, 0]) == c - c for _, R in rings]), ("zero", lambda: (u == 0, u - u == 0, c - c == 0)),
            ("c + c", lambda: c + c), ("c - c", lambda: c - c), ("-c", lambda: -c), ("c*c", lambda: c*c), ("c.c", lambda: c.dot_product(c)), ("s*c", lambda: s*c), ("c*s", lambda: c*s), ("2*c", lambda: 2*c), ("c*2", lambda: c*2), ("c", lambda: vector(c))] + ([] if ns == "h" else [("c/s", lambda: c/s)]):
        sh(l, f)
    for nr, R in rings:
        for nl, l in [("2", [1, 2]), ("0", [])]:
            if nl == "0" and nr in ("K", "Q(i)") and ns == "1/x over GF(5)" or nr == "RDF" and ns in ("t", "h"):
                continue  # (Sagebrush has no ring there)
            if nr == "Q(i)" and ns == "t":
                continue  # (Sage takes the field's i for the variable t: design/sage-deviations.md)
            a, w, v = s*vector(ZZ, l), vector([s*i for i in l]) if l else s*vector(ZZ, []), vector(R, l)
            for op, f in [("+", lambda: a + v), ("r+", lambda: v + w), ("-", lambda: w - v), ("r-", lambda: v - a), ("*", lambda: a*v), ("r*", lambda: v*w), ("==", lambda: (a == v, v == w, w != v)), ("dot", lambda: w.dot_product(v)), ("rdot", lambda: v.dot_product(a)), ("u*M", lambda: a*matrix(R, len(l), 2, [1, 2, 3, 4][:2*len(l)])), ("M*u", lambda: matrix(R, 2, len(l), [1, 3, 2, 4][:2*len(l)])*w)]:
                if nr != "SR" or not (nl == "0" and "dot" in op or nl == "2" and ns == "1/x over RR" and op in ("+", "r+", "-", "r-", "u*M", "M*u")):
                    sh("%s %s^%s" % (op, nr, nl), f)
        if not (nr == "SR" and ns == "1/x over RR" or nr == "RDF" and ns in ("t", "h") or nr == "Q(i)" and ns == "t"):
            sh("cross " + nr, lambda: (s*vector(ZZ, [1, 2, 3])).cross_product(vector(R, [3, 2, 1])))
    sh("wrong length", lambda: u + vector(ZZ, [1])); sh("wrong length *", lambda: u*vector(QQ, [1, 2, 3])); sh("wrong length M", lambda: u*matrix(GF(5), 3, 3)); sh("wrong length rM", lambda: matrix(GF(5), 3, 3)*u)
print("# two such rings")
z = ZZ['x'].gen(); g = GF(25, 'c').gen(); scalars = [("x", x), ("z", z), ("t", t), ("h", h), ("F", F), ("1/F", 1/F), ("e", e), ("b", Zmod(6)['x'].gen()), ("cF", g*GF(25, 'c')['x'].gen()), ("1/r", 1/r)]
for n, s in scalars:
    for m, u in scalars:
        if n + m in ("xx", "xz", "zx", "zz"):
            continue
        a, c, p, q = s*vector(ZZ, [1, 2]), vector([s, 2*s]), u*vector(ZZ, [1, 2]), vector([u, 2*u])
        for op, f in [("+", lambda: a + p), ("l+", lambda: c + q), ("l-", lambda: c - q), ("*", lambda: a*p), ("l*", lambda: c*q), ("==", lambda: (a == p, c == q, a == q, c == p)), ("dot", lambda: c.dot_product(p)), ("mix4", lambda: vector([s, u])*vector([u, s]))] + ([] if n in ("1/F", "1/r") and m in "the" else [("s*", lambda: (u*a, a*u)), ("ls*", lambda: (u*c, c*u)), ("/", lambda: a/u), ("l/", lambda: c/u)]):
            sh("%s %s %s" % (n, op, m), f)
v = x*vector(QQ, [1, 1/2])
for m, u in scalars[3:-1]:
    sh("QQ[x]^2 * " + m, lambda: v*u)
print("# review lines")
u = vector(ZZ, [1, 2]); v = vector(QQ, [1, 2]); a = vector(AA, [1, 2]); p = vector([x, 2*x]); b = vector([1, x])
U = QQbar['x']; T = U.quotient(U.gen()^2 + 1, 't').gen(); g = vector([T, 2*T]); ra = vector([AA(2).sqrt(), 1])
Y = SR.var('x'); y = SR.var('y'); w = v*(1/r); s = vector(SR, [1/Y, 2/Y]); z = vector(SR, [0, 0]); X = QQ['X,Y'].gen(0)
for n, f in [("p*a", lambda: p*a), ("a*p", lambda: a*p), ("p + a", lambda: p + a), ("[1/x, 2/x]*a", lambda: vector([1/x, 2/x])*a), ("p.a", lambda: p.dot_product(a)), ("(x*v)*a", lambda: (x*v)*a), ("p*ra", lambda: p*ra), ("p - ra", lambda: p - ra), ("[t, 1] + ra", lambda: vector([t, 1]) + ra),
        ("g + a", lambda: g + a), ("g - g == 0", lambda: g - g == vector(AA, [0, 0])), ("g*a", lambda: g*a), ("a*g", lambda: a*g), ("(T*v) + a", lambda: (T*v) + a), ("U*v + a", lambda: (U.gen()*v) + a), ("a - [1/U, 1]", lambda: a - vector([1/U.gen(), 1])),
        ("b*e", lambda: b*e), ("e*b", lambda: e*b), ("b/e", lambda: b/e), ("b*F", lambda: b*F), ("b/F", lambda: b/F), ("[1/2, x]*F", lambda: vector([1/2, x])*F), ("-[1, F]", lambda: -vector([1, F])), ("[F, 4] + [F, 1]", lambda: vector([F, 4]) + vector([F, 1])), ("[1, t]/2", lambda: vector([1, t])/2), ("[1, 1/F]/2", lambda: vector([1, 1/F])/2), ("[1, x]/r", lambda: vector([1, x])*(1/r)),
        ("w + z == s", lambda: (w + z == s, s == w + z, w == s, s == w, w*SR(2) == 2*s)), ("ring of w + z", lambda: ((w + z).base_ring() == SR, parent((w + z)[0]) == SR)), ("w - s", lambda: w - s), ("z - w", lambda: z - w), ("w*z", lambda: w*z), ("w*[y, 2]", lambda: w*vector(SR, [y, 2])), ("w*M", lambda: w*matrix(SR, [[1, y], [0, 1]])), ("M*w", lambda: matrix(SR, [[1, y], [0, 1]])*w), ("w*SR(2)", lambda: w*SR(2)), ("w*y", lambda: w*y), ("y*w", lambda: y*w), ("w/y", lambda: w/y), ("[r, 1] + z", lambda: vector([r, 1]) + z), ("s/r", lambda: s*(1/r)), ("w*s", lambda: w*s),
        ("wxw", lambda: w.cross_product(w)), ("aa*M", lambda: vector([AA['x'].gen(), 1])*matrix([[K.gen(), 1], [1, 1]])), ("X + RR", lambda: list(vector([X, 1]) + vector([1.5, 2.5])))]:
    sh(n, f)
sh("r*I", lambda: vector([RR["r"].gen(), 1])*I)
sh("I*r", lambda: I*vector([RR["r"].gen(), 1]))
T = GF(5)['t'].gen(); m = matrix([[T, 1], [1, 1]]); v = vector([T, 1]); u = vector([1/T, T]); q = QQ['x'].quotient(x^2 - 2, 'q').gen(); V = vector([X, 1]); W = vector([1.5, 2.5])
for n, f in [("v*m", lambda: v*m), ("m*v", lambda: m*v), ("u*m", lambda: u*m), ("u/2", lambda: u/2), ("u/(-1)", lambda: u/(-1)), ("u*M(QQ)", lambda: u*matrix(QQ, [[1, 2], [3, 4]])), ("[q, 1]*M", lambda: vector([q, 1])*matrix([[x, 1], [0, 1]])),
        ("V + W", lambda: list(V + W)), ("W + V", lambda: list(W + V)), ("V - W", lambda: list(V - W)), ("W - V", lambda: list(W - V)), ("V*W", lambda: [V*W]), ("W*V", lambda: [W*V]), ("V.W", lambda: [V.dot_product(W)]), ("W.V", lambda: [W.dot_product(V)])]:
    sh(n, f)
print("# matrices made from such elements")
scalars = [("x", x), ("t", t), ("h", h), ("F", F), ("1/F", 1/F), ("e", e), ("1/r", 1/r), ("Kx", K['x'].gen()), ("GF(5)", GF(5)(2)), ("GF(7)", GF(7)(3)), ("1/2", 1/2), ("RR", RR(1.5))]
for n, s in scalars[1:-5]:
    for m, c in scalars:
        for l, f in [("[a, 1]", lambda: vector([s, 1])), ("[1/2, a]", lambda: vector([1/2, s])), ("a*", lambda: s*vector(ZZ, [1, 2]))]:
            if l == "[1/2, a]" and n in ("F", "e", "h"):
                continue
            for op, k in [("v*M", lambda: f()*matrix([[c, 1], [1, 1]])), ("M*v", lambda: matrix([[c, 1], [1, 1]])*f()), ("v*M3", lambda: f()*matrix([[c, 0, 1], [1/2, 1, c]])), ("v/2", lambda: f()/2)]:
                sh("%s %s %s %s" % (n, l, op, m), k)
