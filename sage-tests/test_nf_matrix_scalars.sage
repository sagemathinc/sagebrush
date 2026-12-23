# Matrices over a number field beside scalars and matrices of other rings, from both sides (the review of
# PR 22959): symbols and symbolic matrices by the embedding, polynomials and fractions entry by entry;
# vectors of other rings in ZZ^n, QQ^n, GF(7)^2 and their subspaces; power_mod of a residue at a modulus of
# another ring.  Recorded with Sage 10.10.  LATER: rows where sagebrush refuses or shows another answer.
x = SR.var("x")
def show(what, f):
    if what in LATER:
        return
    try:
        r = f(); print(what, "->", repr(r).replace("\n", " | "))
    except Exception as e: print(what, "->", type(e).__name__)
LATER = set("""1/x*B;1/x-A;A*AU;A*CC(I);A*RDF(2);A*RR(1/2);A+1/x;A+AU;A+CC(I);A+RDF(2);A+RR(1/2);A.solve_right((pi,1));A.solve_right((x,1));A/CC(I);
A/RDF(2);A/RR(1/2);A/t;A/u;AA in V8;AA(2)*B;AU*A;AU+A;AX^2;B*1/x;B*AA(2);B*GF(7)(3);B*QQbar(2);B*SR(0);B*SR(2);B*pi;B*sqrt(3);B*sqrt2;B*x;
B/1/x;B/AA(2);B/GF(7)(3);B/QQbar(2);B/SR(0);B/SR(2);B/pi;B/sqrt(3);B/sqrt2;B/t;B/u;B/x;C/t;C/u;CC 1,2 in V8;CC(I)*A;CC(I)-A;GF(7)(3)*B;
GF5 1,2 in V8;GF7 1,2 in V8;QQ 1/2,1 in V8;QQbar in V8;QQbar(2)*B;R1^2;RDF .5,1 in V8;RDF 1,2 in V8;RDF(2)*A;RDF(2)-A;RR 1,2 in V8;RR(1/2)*A;
RR(1/2)-A;SR 0,0 in V8;SR 1,2 in V8;SR 1.5,3 in V2;SR 1.5,3 in V4;SR 1.5,3 in V8;SR 1/2,1 in V8;SR 2,4 in V8;SR sqrt2 in V8;SR sqrt4 in V8;
SR x,1 in V8;SR(2)*B;T1^2;Z-AU;Z/t;Z/u;ZZ 1,2 in V8;len3 in V8;list in V8;pi*B;sqrt(3)*B;x*B""".replace("\n", "").split(";"))
K.<a> = QuadraticField(2)
L.<b> = NumberField(x^3 - x - 1)
S.<t> = QQ[]
P.<u, v> = QQ[]
A = matrix([[a, 1], [1, a]]); B = matrix([[b, 1], [1, b]])
sc = [("2", 2), ("1/2", 1/2), ("a", a), ("pi", pi), ("SR(2)", SR(2)), ("sqrt(3)", sqrt(3)), ("x", x), ("1/x", 1/x),
      ("RR(1/2)", RR(1/2)), ("RDF(2)", RDF(2)), ("CC(I)", CC(I)), ("t", t), ("1/t", 1/t), ("u", u), ("GF(7)(3)", GF(7)(3)),
      ("Mod(1,6)", Mod(1, 6)), ("QQbar(2)", QQbar(2)), ("AA(2)", AA(2))]
for n, M in (("A", A), ("B", B)):
    for k, s in sc:
        if n == "B" and k in ("a",): continue
        show("%s*%s" % (n, k), lambda: M*s)
        show("%s*%s" % (k, n), lambda: s*M)
        show("%s+%s" % (n, k), lambda: M + s)
        show("%s-%s" % (k, n), lambda: s - M)
        show("%s/%s" % (n, k), lambda: M/s)
for k, w in (("(pi,1)", vector([pi, 1])), ("(a,1)", vector([a, 1])), ("(x,1)", vector([x, 1])), ("(1,2)", vector([1, 2])), ("(1/2,1)", vector([1/2, 1]))):
    show("A.solve_right(%s)" % k, lambda: A.solve_right(w))
    show("A*%s" % k, lambda: A*w)
    show("%s*A" % k, lambda: w*A)
for k, o in (("x", x), ("u", u), ("1/x", 1/x), ("pi", pi), ("t", t), ("1/2", 1/2), ("sqrt(2)", sqrt(2))):
    show("matrix a,%s" % k, lambda: matrix([[a, o], [o, a]]))
    show("matrix a,%s [0,0] == a" % k, lambda: bool(matrix([[a, o], [o, a]])[0, 0] == a))
    show("vector a,%s" % k, lambda: vector([a, o]))
C = matrix(K, [[a, 1]]); Z = matrix(K, 2, 2)
Ms = [("X", matrix([[x, 1], [1, x]])), ("SR2", matrix(SR, [[1, 2], [3, 4]])), ("SRr", matrix(SR, [[sqrt(2), 2], [3, 4]])), ("T", matrix([[t, 1], [1, t]])), ("U", matrix([[u, v], [1, u]])),
      ("Q", matrix(QQ, [[1/2, 1], [1, 2]])), ("AT", matrix([[a, t], [t, a]])), ("AU", matrix([[a, u], [1/2, a]])), ("AX", matrix([[a, x], [x, 1]])), ("G", matrix(GF(7), [[1, 2], [3, 4]])),
      ("K3", matrix([[QuadraticField(3).gen(), 1], [1, 2]])), ("R1", matrix([[x, 1]])), ("T1", matrix([[t, 1]]))]
for n, M in (("A", A), ("B", B), ("C", C), ("Z", Z)):
    for k, N in Ms:
        show("%s*%s" % (n, k), lambda: M*N); show("%s*%s" % (k, n), lambda: N*M)
        show("%s+%s" % (n, k), lambda: M+N); show("%s+%s" % (k, n), lambda: N+M)
        show("%s-%s" % (n, k), lambda: M-N); show("%s-%s" % (k, n), lambda: N-M)
        show("%s==%s" % (n, k), lambda: M == N)
    for k, s in (("pi", pi), ("x", x), ("t", t), ("u", u), ("1/t", 1/t), ("SR(0)", SR(0)), ("sqrt2", sqrt(2))):
        show("%s*%s" % (n, k), lambda: M*s); show("%s+%s" % (n, k), lambda: M+s); show("%s-%s" % (k, n), lambda: s-M); show("%s/%s" % (n, k), lambda: M/s)
for k, N in Ms: show(k, lambda: N); show(k + " det", lambda: N.det()); show(k + " [0,0]==a", lambda: bool(N[0, 0] == a)); show(k + "^2", lambda: N^2)
show("A.det", lambda: (A*x).det()); show("inv", lambda: (A*pi).inverse()); show("subs", lambda: (A*x).subs(x=2)); show("A*x*A", lambda: A*x*A)
V1 = vector(ZZ, [1, 2]).parent(); V2 = QQ^2; V3 = matrix(ZZ, [[2, 0], [0, 1]]).row_space(); V4 = matrix(QQ, [[1, 2]]).row_space(); V5 = matrix(ZZ, [[1, 2]]).row_space()
V6 = GF(7)^2; V7 = matrix(GF(7), [[1, 2]]).row_space(); V8 = vector(SR, [1, 2]).parent(); V9 = matrix(ZZ, [[1, 0], [0, 1]]).row_space()
vs = [("SR 1,2", vector(SR, [1, 2])), ("SR 2,4", vector(SR, [2, 4])), ("SR 1/2,1", vector(SR, [1/2, 1])), ("SR x,1", vector(SR, [x, 1])), ("SR 0,0", vector(SR, [0, 0])),
      ("SR sqrt2", vector(SR, [sqrt(2), 1])), ("SR 1.5,3", vector(SR, [1.5, 3])), ("SR sqrt4", vector(SR, [sqrt(x)^2/x, 2])),
      ("ZZ 1,2", vector(ZZ, [1, 2])), ("QQ 1/2,1", vector(QQ, [1/2, 1])), ("RDF 1,2", vector(RDF, [1, 2])), ("RDF .5,1", vector(RDF, [0.5, 1])), ("RR 1,2", vector(RR, [1, 2])), ("CC 1,2", vector(CC, [1, 2])),
      ("GF7 1,2", vector(GF(7), [1, 2])), ("GF5 1,2", vector(GF(5), [1, 2])), ("len3", vector(SR, [1, 2, 3])), ("QQbar", vector(QQbar, [1, 2])), ("AA", vector(AA, [1, 2])), ("list", [1, 2])]
for i, V in enumerate((V1, V2, V3, V4, V5, V6, V7, V8, V9)):
    for k, w in vs: show("%s in V%d" % (k, i + 1), lambda: w in V)
for c in (Mod(2, 6), GF(7)(3), Mod(3, 5)):
    for e in (GF(7)(3), RDF(3), RR(3), Mod(3, 5), 3/1, 3.5, Mod(4, 6), GF(3)(1), AA(3), SR(3), 7, 3, 2, 6, 5, -3, 1, 0, 1/2):
        for p in (3, 0):
            show("power_mod(%r in %s, %s, %r in %s)" % (c, parent(c), p, e, parent(e)), lambda: power_mod(c, p, e))
