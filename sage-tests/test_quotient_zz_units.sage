# Quotients of ZZ[x, y]: units, inverses and exact division are those over ZZ (2 was a unit of ZZ[x, y]/(x^2 + 1),
# with inverse 1/2), and nothing over QQ maps into ZZ (1/2 became 0).
def T(n, f):
    try: print(n, '=>', f())
    except Exception as e: print(n, '=>', type(e).__name__)
R.<x,y> = ZZ[]
Q = R.quotient([x^2 + 1])
T("Q(2).is_unit()", lambda: Q(2).is_unit())
T("~Q(2)", lambda: ~Q(2))
T("Q((x+1)*y)/Q(x+1)", lambda: Q((x + 1)*y)/Q(x + 1))
T("~2 modulo 5", lambda: ~R.quotient([R(5)])(2))
for g in ([x^2 + 1], [x^2 + 1, R(5)], [R(4)], [R(6)], [x - 2], [2*x, 3*y], [2*x - 1], [x^2 - 2, y - x], [x*y - 1], [3*x, y^2, R(9)]):
    Q = R.quotient(g); a, b = Q.gens()
    for n, f in (("0", Q(0)), ("1", Q(1)), ("-1", Q(-1)), ("2", Q(2)), ("3", Q(3)), ("x", a), ("x+1", a + 1), ("2x+1", 2*a + 1), ("3x+1", 3*a + 1), ("y+1", b + 1)):
        T("%s: %s unit, inverse" % (g, n), lambda: f.is_unit())
        T("%s: 1/(%s)" % (g, n), lambda: ~f*f == 1)
    for n, u, v in (("6/2", 6, 2), ("5/2", 5, 2), ("2x/2", 2*x, 2), ("x/2", x, 2), ("xy/x", x*y, x), ("(xy+y)/(x+1)", x*y + y, x + 1), ("(4x+6)/(2)", 4*x + 6, 2), ("2/4", 2, 4), ("0/3", 0, 3)):
        # (a quotient is not unique; it times the divisor is)
        def d():
            c = Q(u)/Q(v)
            return c*Q(v) == Q(u)
        T("%s: %s" % (g, n), d)
print("--- ideals of the quotient")
Q = R.quotient([x^2 + 1]); a, b = Q.gens()
I, J = Q.ideal(2*b), Q.ideal(b)
T("in", lambda: (b in I, -b in I, 2*b in I, 2*a*b in I, b in J, Q(0) in I))
T("==", lambda: (I == J, I == Q.ideal(-2*b), I == Q.ideal(2*a*b)))
T("in 2", lambda: (Q(-1) in Q.ideal(Q(2)), Q(1) in Q.ideal(Q(2), Q(3)), a in Q.ideal(a + 1), Q(2) in Q.ideal(a + 1)))
print("--- over QQ")
S = PolynomialRing(QQ, 'x,y'); s, t = S.gens()
for n, K in (("s+1/2", S.ideal(s + 1/2)), ("1/2", S.ideal(S(1/2))), ("s/2, t", S.ideal(s/2, t)), ("2s", S.ideal(2*s)), ("s/3+t", S.ideal(s/3 + t))):
    T(n + " to R", lambda: K.change_ring(R))
    T(n + " to GF(5)", lambda: K.change_ring(PolynomialRing(GF(5), 'x,y')).groebner_basis())
T("1/2 to ZZ", lambda: S.ideal(s + 1/2).change_ring(ZZ))
Qs = dict(A=R.quo(R.ideal(2*x)), B=S.quo(S.ideal(2*s)), D=R.quo(R.ideal(x)), H=S.quo(S.ideal(s^2)))
X = dict(A=x, B=s, D=x, H=s); Y = dict(A=y, B=t/2, D=y, H=t/2)
for m, n in (('A', 'B'), ('B', 'A'), ('A', 'D'), ('D', 'A'), ('D', 'B'), ('B', 'D'), ('D', 'H'), ('H', 'D'), ('A', 'H'), ('H', 'A')):
    p, q, r, w = Qs[m](X[m]), Qs[n](Y[n]), Qs[n](0), Qs[m](Y[m])
    for o, f in (("+", lambda: p + q), ("+ 0", lambda: p + r), ("*", lambda: p*q), ("-", lambda: w - r), ("== 0", lambda: p == r), ("y == y", lambda: w == q)):
        T("%s %s %s" % (m, o, n), f)
print("--- term orders: in a local one 1 + x is a unit")
for o in ("lex", "degrevlex", "neglex", "negdegrevlex", "negdeglex"):
    R = PolynomialRing(ZZ, 'x,y', order=o); x, y = R.gens()
    for g in ([2*x], [x*y], [x^2, y^2], [R(6)], [R(4), x*y]):
        Q = R.quotient(g); a, b = Q.gens()
        for n, f in (("1+x", 1 + a), ("1-y+xy", 1 - b + a*b), ("2", Q(2)), ("2+x", 2 + a), ("3+2y", 3 + 2*b), ("5", Q(5)), ("x", a), ("-1", Q(-1)), ("0", Q(0))):
            T("%s %s: %s" % (o, g, n), lambda: f.is_unit())
        T("%s %s: (1+x)" % (o, g), lambda: (Q(1) in Q.ideal(1 + a), Q.ideal(1 + a) == Q.ideal(1)))
        T("%s %s: x/y, 1/x, x/2" % (o, g), lambda: a/b); T("%s %s: 1/x" % (o, g), lambda: ~a); T("%s %s: (x+xy)/x" % (o, g), lambda: (a + a*b)/a*a == a + a*b)
print("--- local term orders: a quotient is in normal form, as every element")
for o in ("lex", "neglex", "negdegrevlex", "negdeglex"):
    R = PolynomialRing(ZZ, 'x,y', order=o); x, y = R.gens()
    for g in ([x - y], [x^2 - y^2], [x*y], [x^2 + x*y - y^2]):
        Q = R.quotient(g); a = Q(x); b = Q(y)
        for n, f in (("2x/2", lambda: Q(2*x)/Q(2)), ("x/1", lambda: a/Q(1)), ("~(-1)*x", lambda: ~Q(-1)*a), ("(x*(1-y))/(1-y)", lambda: Q(x*(1 - y))/Q(1 - y)), ("y/(-1)", lambda: b/Q(-1))):
            T("%s %s: %s" % (o, g, n), lambda: (lambda c: (c, c == a or c == b or c == -a or c == -b, c == c + Q(0), c - (c + Q(0))))(f()))
