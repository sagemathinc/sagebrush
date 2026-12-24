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
