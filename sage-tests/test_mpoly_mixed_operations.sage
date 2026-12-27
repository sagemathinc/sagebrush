# Polynomials in several variables, their fractions, quotients and ideals with an operand over another ring:
# the value, the ring it is in, or the type of the error.
import operator as op


def t(name, f):
    try:
        a = f()
        print(name, "|", a, "|", "bool" if isinstance(a, bool) else a.parent() if hasattr(a, "parent") else type(a).__name__)
    except Exception as e:
        print(name, "|", type(e).__name__)


OPS = (("==", op.eq), ("+", op.add), ("-", op.sub), ("*", op.mul), ("/", op.truediv))
R = QQ['x,y']; x, y = R.gens()
S = GF(7)['x,y']; u, v = S.gens()
Z = ZZ['x,y']; p, q = Z.gens()
print("--- extension fields")
for A, B in ((GF(16), GF(4)), (GF(4), GF(64)), (GF(2), GF(4)), (GF(49, 'a'), GF(7))):
    a, b = A['x,y'].gen(), B['x,y'].gen(1)
    for n, f in OPS:
        t(n, lambda: f(a, b)); t(n + " el", lambda: f(a + 1, B.gen())); t(n + " le", lambda: f(B.gen(), a))
    t("sub", lambda: (a^2 + a)(B.gen(), 1)); t("gcd", lambda: (a*(a + 1)).gcd(b))
print("--- symbolic")
X, Y = SR.var('x'), SR.var('y')
for a in (x/2, p, p + 1, x/y):
    for b in (X, X + 1, 1/X, SR(2), Y + X):
        for n, f in OPS[1:]:
            t("%s %s %s" % (a, n, b), lambda: f(a, b)); t("%s %s %s" % (b, n, a), lambda: f(b, a))
for e in (pi, 1/2, X, SR(2), 2.0r, RR(2)):
    t("^%s" % e, lambda: (p + 1)^e)
print("--- substitution")
PT = (u, v + 1, x, p, GF(7)(3), 1/2, x/y, p/q, 0, 10)
for g in (x^2 + 10*x + 5, u + v, p^2 + 10*q + 5, R(10), Z(10), S(3), x/(y + 1), u/(v + 1)):
    for b in PT:
        t("%s sub %s" % (g, b), lambda: g.subs(x=b)); t("%s(%s)" % (g, b), lambda: g(b, b))
print("--- residues with rational polynomials")
for c in (GF(7)(3), GF(49, 'a').gen(), Zmod(6)(5)):
    for g in (x/2, x + 1, p + 3, x/y, p/q, QQ['x'].gen()/2, ZZ['x'].gen() + 1):
        for n, f in OPS[:4]:
            t("%s %s %s" % (c, n, g), lambda: f(c, g)); t("%s %s %s" % (g, n, c), lambda: f(g, c))
print("--- fraction fields")
for F in (Z.fraction_field(), R.fraction_field(), S.fraction_field(), ZZ['x'].fraction_field(), QQ['x'].fraction_field()):
    for g in (x/2, p, x/y, (x/2 + 1/3)/(y + 1/5), QQ['x'].gen()/2, ZZ['x'].gen(), 1/(QQ['x'].gen()/2 + 1/3), 1/2, 3):
        t("F(%s)" % g, lambda: F(g) if F.base_ring() != GF(7) else F(g)(3, 5))
        if F.base_ring() != GF(7):
            t("%s in F" % g, lambda: g in F)
for a in (1/y, x/y, p/q, u/v):
    for b in (x, p, u, p/q, 3, 1/2):
        for m in ("gcd", "lcm"):
            t("(%s).%s(%s)" % (a, m, b), lambda: getattr(a, m)(b))
print("--- quotients")
w = lambda B: B['x'].quotient(B['x'].gen()^3 + 2, 'w').gen()
W = lambda B: B['x,y'].quotient([B['x,y'].gen()^2 + 1, B['x,y'].gen(1)], 'u,v').gen()
RR_ = (GF(7), ZZ, QQ, GF(49, 'c'), Zmod(35))
for A in RR_:
    for B in RR_:  # (the value: Sage's is in the left operand's ring, ours in the ring where the two meet)
        for n, f in OPS[:4]:
            t("%s %s" % (A, n), lambda: str(f(w(A), w(B))))
        t("in", lambda: w(A) in w(B).parent())
for A in (GF(7), QQ, GF(49, 'c')):
    for B in (GF(7), QQ, GF(49, 'c')):
        for n, f in OPS[:4]:
            t("%s %s" % (A, n), lambda: str(f(W(A), W(B))))
print("--- ideals")
for g in ((x, 1/2), (p, 1/2), (p, x/2), (u, p), (p, u), (u, 3), (x, y/2), (p, GF(7)(3)), (1, p)):
    t("ideal%s" % (g,), lambda: str(ideal(*g)))
I, J, K = R.ideal(x, y), S.ideal(u, v), Z.ideal(p, q)
for a in (I, J, K):
    for b in (I, J, K):
        for n, f in (("<=", op.le), (">=", op.ge)):
            t(n, lambda: f(a, b))
