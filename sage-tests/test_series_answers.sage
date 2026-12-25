# Series: precision in the coefficients, operands of other rings, exp and log over Zmod(n), poles
# at 0, values by name, double brackets.  Each line's answer is Sage 10.10's.
def show(label, f):
    try:
        r = f()
    except Exception as e:
        r = type(e).__name__
    print(label, '->', r)
def ring(e):
    return (e, e.parent())
Q.<t> = PowerSeriesRing(QQ); L.<w> = LaurentSeriesRing(QQ); P.<z> = QQ[]
B.<s> = PowerSeriesRing(QQ); S.<y> = PowerSeriesRing(B)

print("p-adic polynomials and series")
Z.<c> = PowerSeriesRing(Zp(5, 4)); p = Zp(5, 4)['c'].0; Qc = PowerSeriesRing(Qp(5, 4), 'c')
f = 1 + c + O(c^3)
show("p + f", lambda: ring(p + f))
show("f + p", lambda: ring(f + p))
show("p - f", lambda: p - f)
show("p * f", lambda: p*f)
show("(p^2 + 1) * f", lambda: (p^2 + 1)*f)
show("over Qp", lambda: ring(p + Qc([1, 2], 3)))
show("Qp left", lambda: ring(Qp(5, 4)['c'].0*f))
show("p + g, g over QQ", lambda: ring(p + QQ[['c']]([1, 1], 3)))
show("p + g, another prime", lambda: c + Zp(7, 4)['c'].0)
show("p + g, another variable", lambda: p + PowerSeriesRing(Zp(5, 4), 'q').0)
show("p == c", lambda: (p == c, c == p, p != c, p == c^2))

print("coefficients known to a precision")
show("difference", lambda: S([s + O(s^3), 1]) - S([s]))
show("coefficient", lambda: S([O(s^3), 1])[0])
show("sum", lambda: S([1, s]) + S([1, s + O(s^2)]))
show("product", lambda: S([1, s])*S([1, s + O(s^2)]))
show("O(s^3) first", lambda: S([O(s^3), 1]))
show("composition", lambda: S([s, 1 + O(s^3)], 3)(y^2))
show("exact composition", lambda: S([0, 1], 3)(y^2))

print("a series in the coefficients' variable")
show("converted", lambda: (S(s), S(-s^2)[0], S(s + O(s^2)), S(s, 3)))
show("equal", lambda: (s == S(s), S(s) == s, s == y, S(2) == B(2), s != y))
show("sum", lambda: (s + y, y - s, s - y, O(s^2) + y))
show("product", lambda: (s*y, y*s, O(s^3)*y, y/s))
show("quotient", lambda: s/(1 + y) + O(y^3))
show("rings", lambda: ((LaurentSeriesRing(QQ, 's').0^-1*y).parent(), (ZZ[['s']].0*y).parent()))
show("value", lambda: (1 + s + O(s^3))(s*y))
show("at the coefficients' variable", lambda: (ring(S([s, 1, 1])(s)), S([s, 1], 3)(s), S([s, 1], 3)(s + O(s^2))))
show("at 0", lambda: (S([s, 1], 3)(0), S([s, 1], 3)(S(0)), S([s, 1])(0)))
show("without precision", lambda: S([s, 1], 0)(0))
show("over GF(5)[[s]]", lambda: (PowerSeriesRing(GF(5)[['s']], 'y')([0, 1], 4).exp(), PowerSeriesRing(GF(5)[['s']], 'y')([1, 1], 4).log()))
show("ZZ and GF(5)", lambda: ring(PowerSeriesRing(ZZ[['s']], 'y')([1, 7], 3) + PowerSeriesRing(GF(5)[['s']], 'y')([1, 1])))
show("reversion", lambda: S([0, 1, s], 4).reverse())
show("another variable", lambda: QQ[['q']].0 + y)

print("operands of other rings")
A.<a> = QQ[]
for label, g in (("QQ['s']", lambda: QQ['s'].0), ("QQ['y']", lambda: QQ['y'].0), ("QQ['z']", lambda: z),
                 ("1/s", lambda: 1/QQ['s'].0), ("0.5", lambda: 0.5), ("1/2", lambda: 1/2),
                 ("Qp", lambda: Qp(5, 4)(1/5)), ("series in q", lambda: PowerSeriesRing(QQ[['q']], 'y')([1], 3)),
                 ("series over ZZ[[s]]", lambda: PowerSeriesRing(ZZ[['s']], 'y')([1], 3)),
                 ("series over QQ['z']", lambda: PowerSeriesRing(P, 'y')([z], 3))):
    show("+ " + label, lambda: ring(S([1 + s, 1], 3) + g()))
    show("* " + label, lambda: ring(S([1 + s, 1], 3)*g()))

print("exp and log")
M.<m> = PowerSeriesRing(Zmod(8)); U.<v> = PowerSeriesRing(ZZ['u'])
show("log mod 8", lambda: (1 + m).log(3))
show("exp mod 8", lambda: m.exp(3))
show("log mod 9", lambda: PowerSeriesRing(Zmod(9), 'm')([1, 1]).log(3))
show("log mod 6", lambda: PowerSeriesRing(Zmod(6), 'm')([1, 6, 3]).log(5))
show("log mod 5", lambda: PowerSeriesRing(GF(5), 'm')([1, 1]).log(4))
show("log mod 15", lambda: PowerSeriesRing(Zmod(15), 'm')([1, 1]).log(3))
show("exp over QQ[[s]]", lambda: S([0, s, 1], 4).exp())
show("log over QQ[[s]]", lambda: S([1, s, 1], 4).log())
show("log over QQ", lambda: (1 + t).log(4))

G = PowerSeriesRing(GF(7)['u'], 'v'); u = GF(7)['u'].0
show("over GF(7)['u'], past the characteristic", lambda: G([0, 1], 9).exp())
show("over GF(7)['u']", lambda: (G([0, u, 1], 4).exp(), G([1, u], 4).log()))

print("values")
show("pole at 0", lambda: (1/w + 3 + O(w^3))(0))
show("only a pole", lambda: (w^-1 + O(w^0))(0))
show("exact pole", lambda: (1/w + 3)(0))
show("no pole", lambda: (3 + w + O(w^3))(0))
show("by its name", lambda: ((1 + t)(t=2), (1 + t)(t=t^2)))
show("by another name", lambda: ((1 + t)(x=2), (1 + t)(q=2)))
show("both", lambda: (1 + t)(1, t=2))
W.<b> = PowerSeriesRing(A)
show("a coefficient's name", lambda: (W([a, a])(a=2), W([a, a])(b=2), W([a, a])(c=2)))
show("polynomial at a pole", lambda: (z^2 + 1)(w^-2 + O(w^-1)))
show("polynomial at a multiple", lambda: (1 - 4*z)(3*w^-2 + O(w^-1)))
show("over GF(5)", lambda: (GF(5)['g'].0^2 + 1)(LaurentSeriesRing(GF(5), 'h')([1], -2, -1)))
show("polynomial at a series", lambda: (z^2/2 + 1/3)(t + O(t^3)))

show("over QQ at a series over ZZ", lambda: ring((4*z - 2)(ZZ[['t']]([3, 1], 6))))
show("over ZZ", lambda: ring((4*ZZ['z'].0 - 2)(ZZ[['t']]([3, 1], 6))))

print("matrices")
N = matrix(2, [1 + O(t), 0, 0, t + O(t^5)])
show("N^2", lambda: (N^2, N*N))
show("N^3", lambda: N^3)
show("N^0", lambda: N^0)
show("unipotent", lambda: matrix(2, [1, t, 0, 1 + O(t^3)])^5)

print("rings")
show("default_prec", lambda: (PowerSeriesRing(QQ, 't', default_prec=5) == Q, PowerSeriesRing(QQ, 't') == Q))
show("elements", lambda: PowerSeriesRing(QQ, 't', default_prec=5).0 == t)
for label, K in (("SR", SR), ("RR", RR), ("CC", CC), ("RDF", RDF), ("AA", AA), ("QQbar", QQbar), ("GF(5)", GF(5)),
                 ("QQ['a']", QQ['a']), ("ZZ['a']", ZZ['a']), ("RR['a']", RR['a']), ("GF(5)['a']", GF(5)['a']),
                 ("QQ['a,b']", QQ['a,b']), ("Frac(QQ['a'])", Frac(QQ['a'])), ("Frac(QQ['a,b'])", Frac(QQ['a,b'])),
                 ("QuadraticField(5)['z']", QuadraticField(5)['z'])):
    show(label, lambda: (K[['y']], K['y']))
    show("  1/(1 - y)", lambda: 1/(1 - K[['y']].gen()) + O(K[['y']].gen()^3))

print("a series ring over a series ring over a series ring")
D.<d> = PowerSeriesRing(S); E.<e> = LaurentSeriesRing(B); H.<h> = PowerSeriesRing(GF(5)); f = S([s, 1], 3)
show("entries of no common ring", lambda: matrix(1, [h])*matrix(1, [1/2]))
show("a vector", lambda: matrix(1, [h])*vector([1/2]))
show("zeros", lambda: matrix(2, [y, 0, 0, 1 + O(y^2)])*matrix(2, [1/2, 0, 0, s]))
show("zeros over ZZ and QQ", lambda: matrix(2, [1 + O(t), 0, 0, ZZ[['t']].0])^2)
show("a constant", lambda: [ring(GF(5)['x'](c)(h + O(h^3))) for c in (0, 1, 3)])
show("a constant at a Laurent series", lambda: ring(GF(5)['x'](1)(LaurentSeriesRing(GF(5), 'h').0^-1)))
for K in (QuadraticField(5, 'r')['u'], QQ['u'], RR['u'], GF(5)['u']):
    show("exp over %s" % K, lambda: ring((K.0*PowerSeriesRing(K, 'v').0 + O(PowerSeriesRing(K, 'v').0^3)).exp()))
show("exp over Zmod(9)['u']", lambda: ring((2*PowerSeriesRing(Zmod(9)['u'], 'v').0).exp(3)))
for label, x in (("t", t), ("t + O(t^2)", t + O(t^2)), ("y over QQ", QQ[['y']].0), ("w", w), ("Q(0)", Q(0)), ("1 + t", 1 + t), ("y^2", y^2),
                 ("d", d), ("B(0)", B(0)), ("S(0)", S(0)), ("s", s), ("1 + s", 1 + s), ("2", 2)):
    show("s + y at " + label, lambda: ring(S([s, 1])(x)))
    show("s + y + O(y^3) at " + label, lambda: ring(f(x)))
for label, k in (("y=s, s=s^2", dict(y=s, s=s^2)), ("s=2, y=s", dict(s=2, y=s)), ("s=2, y=3", dict(s=2, y=3)), ("s=y, y=s", dict(s=y, y=s)),
                 ("s=s^2", dict(s=s^2)), ("y=S([0, s]), s=2*s", dict(y=S([0, s]), s=2*s)), ("x=2, y=y^2", dict(x=2, y=y^2))):
    show("s + y at " + label, lambda: ring(S([s, 1])(**k)))
    show("s + y + O(y^3) at " + label, lambda: ring(f(**k)))
show("positional and by name", lambda: (f(y, s=s^2), W([a, 1])(a, a=3), W([a, 1])(b=a, a=a^2)))
show("three deep", lambda: ring(D([y, S([s]), 1])(s=2, y=3, d=4)))
show("own name, then the value's", lambda: (1 + t)(t=s, s=y))
show("coefficients that are fractions", lambda: PowerSeriesRing(Frac(A), 'v')([1/a, 1])(a=a + 1))
show("a variable called self", lambda: PowerSeriesRing(QQ, 'self').0(self=3))
show("exact at s", lambda: ring(D([y, 1])(s)))
show("at y", lambda: ring(D([y, 1], 4)(y)))
show("quotient by s", lambda: ring(y/s))
show("exp of it", lambda: (y/s).exp(3))
show("quotients", lambda: [ring(q) for q in (y/B(2), f/(s + O(s^3)), D([y, 1])/s, D([y, 1], 2)/y, y/ZZ[['s']].0)])
show("by zero", lambda: y/B(0))
for label, x in (("B(1)", B(1)), ("1 + s + O(s^3)", 1 + s + O(s^3)), ("s", s), ("1/s", LaurentSeriesRing(QQ, 's').0^-1), ("B(0)", B(0)),
                 ("O(s^2)", O(s^2)), ("e^2", e^2), ("1/2", 1/2)):
    show("1/e at " + label, lambda: ring((1/e)(x)))
show("at the integer 2", lambda: (1/e)(2) == 1/2)
show("1 + e + O(e^3) at s", lambda: ring(E([1, 1], 0, 3)(s)))
s5 = PowerSeriesRing(QQ, 's', default_prec=5).0; S5 = PowerSeriesRing(s5.parent(), 'y')
show("the outer operand's default precision", lambda: [(1/(1 - g[0])).prec() for g in (s5 + y, y + s5, s5*(1 + y), s5 - y, s5/(1 + y), s*S5([1, 1]))])
show("its ring", lambda: ((s5 + y).parent() == S, (y + s5).parent() == S))
for label, g in (("O(s^4) + O(y)", S([O(s^4), 1], 1)), ("O(s^4) + y", S([O(s^4), 1])), ("O(s^4)", S([O(s^4)])), ("O(s^4)*y^2 + O(y^3)", S([0, 0, O(s^4)], 3)),
                 ("1 + O(s^4) + y + O(y^3)", S([1 + O(s^4), 1], 3)), ("y^2 + O(y^3)", S([0, 0, 1], 3))):
    show("sqrt of " + label, lambda: g.sqrt())
show("roots", lambda: (S([1 + O(s^3)])^(1/2), S([1 + s + O(s^3)])^(1/2), S([1 + O(s^3), 1], 2)^(1/3), S([4 + s + O(s^2)])^(-1/2)))
show("the root's coefficient", lambda: (S([1 + O(s^3)])^(1/2))[0][3])
for label, g in (("s*y", S([0, s], 3)), ("s*y + y^2", S([0, s, 1], 4)), ("(s + O(s^3))*y", S([0, s + O(s^3), 1], 3)), ("O(s^2)*y + y^2", S([0, O(s^2), 1], 4)),
                 ("(1 + O(s^2))*y + y^2", S([0, 1 + O(s^2), 1], 3)),
                 ("2*y over ZZ[[s]]", PowerSeriesRing(ZZ[['s']], 'y')([0, 2, 1], 4)), ("2*t over ZZ", ZZ[['t']]([0, 2, 1], 4)), ("a*b", W([0, a, 1], 4))):
    show("reversion of " + label, lambda: ring(g.reverse()))
show("to a precision", lambda: ring(S([0, s], 3).reverse(precision=2)))
show("power and Laurent", lambda: ring(PowerSeriesRing(PowerSeriesRing(A, 's'), 'y')([a, 1]) + LaurentSeriesRing(B, 'y').0))
