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
            ("c + c", lambda: c + c), ("c - c", lambda: c - c), ("-c", lambda: -c), ("c*c", lambda: c*c), ("c.c", lambda: c.dot_product(c)), ("s*c", lambda: s*c), ("c*s", lambda: c*s), ("2*c", lambda: 2*c), ("c*2", lambda: c*2), ("c", lambda: vector(c))] + ([] if ns == "h" else [("c/s", lambda: c/s), ("w/w", lambda: u/u), ("2*w/w", lambda: 2*u/u), ("w/0", lambda: u/(u - u))]):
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
