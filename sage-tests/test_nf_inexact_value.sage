# values and substitutions between number fields with an embedding and inexact fields: no digits lost where the terms
# cancel; a field without a place beside a real field is refused in a substitution as in arithmetic; divmod and quo_rem
def r(n, f):
    try:
        z = f(); print(n, "|", z, "|", parent(z[0]) if isinstance(z, tuple) else parent(z))
    except Exception as e:
        print(n, "|", type(e).__name__)
x = polygen(QQ, 'x'); K = QuadraticField(2, 'w'); w = K.gen(); B = NumberField(x^3 - 2, 'b', embedding=1.26); C = NumberField(x^3 - 2, 'c', embedding=CC(-0.63, 1.09)); J = QuadraticField(-1, 'j')
t = RR['t'].gen(); d = RealField(40, rnd='RNDD')['t'].gen(); rd = RDF['t'].gen(); c = CC['t'].gen()
for k in (K, B, C, J, CyclotomicField(5)):
    y = k['t'].gen(); f = 10^20*y^2 - 10^20*y + 1; n = "%s " % k.gen()
    for F in (RR, CC, RDF, CDF, RealField(30), ComplexField(100)): r(n + "f(1)", lambda: f(F(1))); r(n + "f.subs(t=1)", lambda: f.subs(t=F(1))); r(n + "0", lambda: (0*y)(F(1))); r(n + "7/2", lambda: k['t'](7/2)(F(1)))
    r(n + "f(1.0r)", lambda: f(1.0r)); r(n + "p(t)", lambda: (y^2 + 1)(t)); r(n + "p(d)", lambda: (y + 1/2)(d)); r(n + "t(y)", lambda: (t^2 + 1)(y)); r(n + "large", lambda: (y^2)(RR(2)^10000)); r(n + "larger", lambda: (y^2 + 1)(RR(2)^(10^6))); r(n + "1/3", lambda: (3*y - 1)(RealField(100)(1/4)))
a = (w - 1)^50; r("(a*u)(t) + t", lambda: (a*K['t'].gen())(t) + t)
r("J at CC(1,1)", lambda: (J['t'].gen()^2 - 2*J.gen())(CC(1, 1))); r("J at CC(0,1)", lambda: (J['t'].gen() - J.gen())(CC(0, 1)))
# embedded in the complex numbers with a real image
for k in (NumberField(x^2 - 3, 'a', embedding=CC(1.73)), CyclotomicField(1), CyclotomicField(2)):
    s = k['t'].gen(); a = k.gen(); n = str(k.degree()) + " "
    for nm, z in (("t", t), ("d", d), ("rd", rd), ("c", c), ("x", RR['x,y'].gen()), ("matrix", matrix(RR, [[2]])), ("RR", RR(2)), ("CC", CC(2)), ("RDF", RDF(2)), ("CDF", CDF(2)), ("1/c", 1/c)):
        r(n + "s(%s)" % nm, lambda: s(z)); r(n + "s.subs(t=%s)" % nm, lambda: s.subs(t=z)); r(n + "1 at " + nm, lambda: k['t'](1)(z))
        if nm in ("t", "d", "rd", "c"): r(n + nm + "(s)", lambda: z(s)); r(n + nm + "(a)", lambda: z(a)); r(n + nm + "*s", lambda: z*s); r(n + nm + "+s", lambda: s + z); r(n + "1(s) " + nm, lambda: z.parent()(1)(s)); r(n + nm + "(1/s)", lambda: z(1/s)); r(n + nm + "(matrix)", lambda: z(matrix(k, [[2]])))
# quo_rem and divmod of numbers, fractions of sparse polynomials
n = NumberField(x^2 - 7, 'n').gen()
for nm, f in {'w,w+1': lambda: w.quo_rem(w + 1), 'w,2': lambda: w.quo_rem(2), 'w,1/2': lambda: w.quo_rem(1/2), 'w,0': lambda: w.quo_rem(0), 'w,RR': lambda: w.quo_rem(RR(2)), 'w,u': lambda: w.quo_rem(K['t'].gen()), 'n,n+1': lambda: n.quo_rem(n + 1), 'w,T(2)': lambda: w.quo_rem(t.parent()(2)),
              'RR,RR': lambda: RR(2).quo_rem(RR(3)), 'RR,3': lambda: RR(2).quo_rem(3), 'RR,0': lambda: RR(2).quo_rem(RR(0)), 'RDF,RDF': lambda: RDF(2).quo_rem(RDF(3)), 'RR,j': lambda: RR(2).quo_rem(J.gen()), 'divmod RR,j': lambda: divmod(RR(2), J.gen()), 'RR,K(3)': lambda: divmod(RR(2), K(3)), 'RR,K(0)': lambda: divmod(RR(2), K(0)), 'R30,w': lambda: divmod(RealField(30)(2), w), 'CC,K(4)': lambda: divmod(CC(2), K(4)), 'RDF,K(4)': lambda: divmod(RDF(2), K(4)), 'CDF,K(4)': lambda: divmod(CDF(2), K(4)), 'RR,n': lambda: divmod(RR(2), n)}.items(): r(nm, f)
z = PolynomialRing(RR, 't', sparse=True).gen(); u = K['t'].gen(); s = PolynomialRing(K, 't', sparse=True).gen()
for nm, f in {'u/z': lambda: u/z, 'z/u': lambda: z/u, '(u^2-2)/z': lambda: (u^2 - 2)/z, 's/t': lambda: s/t, 't/s': lambda: t/s, 'u/t': lambda: u/t, 's/u': lambda: s/u, 'z/K(2)': lambda: z/K(2), 's/RR(2)': lambda: s/RR(2)}.items(): r(nm, f)
# A real root selected in CC, evaluated off the real axis: (1 + sqrt(3)) + 2*sqrt(3)*I.
L = NumberField(x^2 - 3, 'r', embedding=CC(1.73))
h = L.gen()*L['t'].gen() + 1
r("real root in CC", lambda: h(CC(1, 2)))
r("real root in CC, subs", lambda: h.subs(t=CC(1, 2)))
