# matrices and vectors over a number field beside polynomials, whose entries stay polynomials (x was read as the
# generator), and stack and augment of a matrix over QQ, ZZ or SR with one over another ring
x = polygen(QQ, "x"); X = polygen(ZZ, "X"); s = var("s")
def t(n, f):
    try: print(n, "|", str(f()).replace("\n", ";"))
    except (TypeError, ValueError): print(n, "| refused")
for l in (QuadraticField(2, "a").gen(), NumberField(x^3 - 2, "c").gen(), CyclotomicField(5).gen()):
    K = l.parent(); A = matrix(K, 1, 2, [1, l]); S = matrix(K, 2, 2, [1, l, 0, 1]); V = vector(K, [1, l]); print(K)
    for e in (x, X, x^2 + 1/2, QQ["x"](3)):
        B = matrix([[e, e.parent()(1)]]); T = matrix([[e, 1], [0, 1]]); W = vector([e, 1])
        for n, f in (("+", lambda: (A + B, B + A, V + W, W + V)), ("-", lambda: (A - B, B - A, V - W, W - V)), ("sum", lambda: sum([A, B])), ("*", lambda: (S*T, T*S, A*T, B*S)),
                     ("*v", lambda: (S*W, W*S, T*V, V*T, V*W, W*V)), ("stack", lambda: (A.stack(B), B.stack(A), A.stack(W), B.stack(V))), ("augment", lambda: (A.augment(B), B.augment(A), S.augment(W), T.augment(V))),
                     ("==", lambda: (A == B, B == A, matrix(K, [[l, 1]]) == B, B == matrix(K, [[l, 1]]), vector(K, [l, 1]) == W))): t("%s %s" % (e, n), f)
L = QuadraticField(2, "a"); a = L.gen(); y = SR.var("y")
R = {"QQ": matrix(QQ, 1, 2, [1, 1/2]), "ZZ": matrix(ZZ, 1, 2, [1, 2]), "SR": matrix(SR, 1, 2, [1, y]), "SR2": matrix(SR, 1, 2, [1, sqrt(2)])}
for n, A in R.items():
    for B in (matrix(L, 1, 2, [1, a]), matrix(CyclotomicField(5), 1, 2, [1, 3]), matrix(AA, 1, 2, [1, 2]), matrix(QQbar, 1, 2, [1, 2]), matrix(GF(5), 1, 2, [1, 2]), matrix(GF(4, "z"), 1, 2, [1, GF(4, "z").gen()]), matrix(RDF, 1, 2, [0.1, 2.5]), matrix(RR, 1, 2, [0.1, 2.5])):
        if n[0] == "S" and B.base_ring() in (RDF, RR): t("%s %s" % (n, B.base_ring()), lambda: (A.stack(B)[1, 1], A.augment(B)[0, 3])); continue
        for m, f in (("stack", lambda: A.stack(B)), ("augment", lambda: A.augment(B)), ("stack v", lambda: A.stack(B[0])), ("augment v", lambda: A.T.augment(B[0]))):
            if n == "ZZ" and m[0] == "a": continue  # (Sage converts B's entries to ZZ, or refuses; here as stack, see _joined)
            t("%s %s %s" % (n, B.base_ring(), m), lambda: (f(), f().base_ring()))
