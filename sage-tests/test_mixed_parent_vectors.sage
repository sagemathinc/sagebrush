# Vectors and scalars with different parents: entries and base ring (a vector with no entries keeps its ring too), or
# the kind of error, as in Sage 10.10.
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

x = QQ['x'].gen(); F = GF(5)['x'].gen(); e = GF(5)['x'].quotient(F^2 + 2, 'e').gen(); t = QQ['x'].quotient(x^2 + 1, 't').gen()
print("# a product with a polynomial, a fraction or a quotient ring's element, used again")
vectors = [("GF(5)^0", vector(GF(5), [])), ("GF(5)^2", vector(GF(5), [1, 2])), ("ZZ^0", vector(ZZ, [])), ("ZZ^2", vector(ZZ, [1, 2])), ("QQ^2", vector(QQ, [1, 2]))]
for no, o in [("x", F), ("1/x", 1/F), ("e", e)]:
    for nv, v in vectors:
        w, n = o*v, no + "*" + nv
        sh(n, lambda: w)
        sh("-" + n, lambda: -w)
        for nc, c in [("GF(7)(2)", GF(7)(2)), ("GF(5)(2)", GF(5)(2)), ("3", 3), ("1/2", 1/2), ("QQ x", x), ("t", t)] + ([("x", F), ("1/x", 1/F)] if no != "e" else [("x", F), ("e", e)]):
            sh("(%s)*(%s)" % (n, nc), lambda: w*c)
            sh("(%s)*(%s)" % (nc, n), lambda: c*w)
            sh("(%s)/(%s)" % (n, nc), lambda: w/c)
        for nc, c in vectors + [("GF(7)^2", vector(GF(7), [1, 2])), ("GF(7)^0", vector(GF(7), [])), (n, w)]:
            sh("%s + %s" % (n, nc), lambda: w + c)
            sh("%s - %s" % (n, nc), lambda: w - c)
            sh("%s - %s" % (nc, n), lambda: c - w)
            sh("%s * %s" % (n, nc), lambda: w*c)
            sh("%s == %s" % (n, nc), lambda: (w == c, c == w, w != c))
        if len(v):
            m = matrix(ZZ, 2, 2, [1, 2, 3, 4])
            sh(n + " * matrix", lambda: w*m)
            sh("matrix * " + n, lambda: m*w)
print("# vectors over a number field, AA and QQbar")
fields = [("Q(e)", NumberField(x^2 - 2, 'e', embedding=AA(2).sqrt())), ("Q(k)", NumberField(x^2 - 2, 'k')), ("Q(sqrt3)", QuadraticField(3)), ("Q(i)", QuadraticField(-1)), ("Q(zeta5)", CyclotomicField(5)), ("AA", AA), ("QQbar", QQbar)]
for na, A in fields:
    g = A.gen() if na[0] == "Q" and na != "QQbar" else A(2).sqrt()
    for nb, B in fields + [("GF(5)", GF(5)), ("GF(3)", GF(3)), ("GF(25)", GF(25, 'b')), ("QQ", QQ)]:
        if na == "Q(k)" and nb in ("AA", "QQbar", "GF(25)") or na == "QQbar" and B.characteristic():
            continue  # (Sagebrush refuses, having no field where the two meet)
        y = B['y'].gen()
        for nv, v in [("[]", vector(A, [])), ("[0, 0]", vector(A, [0, 0])), ("[g, 1]", vector(A, [g, 1]))]:
            for no, o in [("y", y), ("1/y", 1/y)] + ([] if nb.startswith("Q(") or na.startswith("Q(") and B.characteristic() else [("s", B['y'].quotient(y^2 + y + 2, 's').gen())]):
                n = "%s %s, %s %s" % (na, nv, nb, no)
                sh(n + " *", lambda: v*o)
                sh(n + " r*", lambda: o*v)
                sh(n + " /", lambda: v/o)
print("# no scalar is added to a vector, whatever its variable")
K = QuadraticField(2, 'w')
vectors = [("ZZ", vector(ZZ, [1, 2])), ("QQ", vector(QQ, [1, 1/2])), ("GF(5)", vector(GF(5), [1, 2])), ("K", vector(K, [1, K.gen()])), ("SR", vector(SR, [1, 2])), ("QQ[x]", x*vector(QQ, [1, 2])), ("GF(5)[x]", F*vector(GF(5), [1, 2]))]
scalars = [("QQ[[x]]", PowerSeriesRing(QQ, 'x').gen()), ("QQ((x))", LaurentSeriesRing(QQ, 'x').gen()), ("ZZ[[x]]", PowerSeriesRing(ZZ, 'x').gen()), ("GF(5)[[x]]", PowerSeriesRing(GF(5), 'x').gen()), ("RR[[x]]", PowerSeriesRing(RR, 'x').gen()),
    ("x", x), ("GF(5) x", F), ("AA x", AA['x'].gen()), ("RR x", RR['x'].gen()), ("K x", K['x'].gen()), ("QQ[x][y]", QQ['x']['y'].gen()), ("1/x", 1/x), ("GF(5) 1/x", 1/F), ("t", t), ("e", e), ("RR", RR(2)), ("K", K.gen()), ("AA", AA(2).sqrt()), ("QQ", 1/2), ("ZZ", 1)]
for nv, v in vectors:
    for ns, s in scalars:
        for op, f in [("+", lambda: v + s), ("r+", lambda: s + v), ("-", lambda: v - s), ("r-", lambda: s - v), ("==", lambda: (v == s, s == v))]:
            sh("%s vector %s %s" % (nv, op, ns), f)
