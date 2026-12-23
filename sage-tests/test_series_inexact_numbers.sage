# A series or a vector over a number field, or over a fraction field, beside a real or complex number.
# The number became the simplest fraction that rounds to it, so the result was exact: g*RealField(100).pi() had the
# coefficient 4422001152019829/1407566683404023*a
def show(name, f):
    try: r = f(); print(name, "|", r, "|", parent(r))
    except NotImplementedError: print(name, "| refused")
    except Exception as e: print(name, "|", type(e).__name__)
p = RealField(100).pi(); near = 4422001152019829/1407566683404023; S = QQ[['x']]; s = S.gen()
show("QQ", lambda: 1 + s*p); show("QQ", lambda: s + p); show("QQ", lambda: vector([1 + s, 1])*p)
show("QQ", lambda: [S(near) == p, p == S(near), S(near + 10^-40) == p, S(3) == p, S(3) == RR(3), S(3) == CC(3), S(0) == RR(0), s == RR(1)])
K = QuadraticField(2, 'a'); a = K.gen(); T = K[['x']]; g = a*T.gen(); C = NumberField(x^3 - 2, 'c'); c = C.gen()*C[['x']].gen()
show("K, ==", lambda: [T(near) == p, p == T(near), T(3) == RR(3), T(22/7) == p, T(near + 10^-40) == p, T(a) == RR(1), T(a) != RR(1), g == RR(1), T(0) == RR(0), T(3) == float(3), T(3) == CC(3), C[['x']](3) == RR(3)])
for f in [lambda: c*p, lambda: p + c, lambda: c/RDF(2), lambda: c*float(2), lambda: vector([c, 1])*RR(2)]: show("no embedding", f)
h = a*Frac(K['x']).gen(); y = Frac(QQ['x']).gen(); w = vector([p, 0])
for f in [lambda: g*p, lambda: p*g, lambda: g + p, lambda: p - g, lambda: g/p, lambda: p/(1 + g), lambda: g*RDF(0.1), lambda: g*float(0.1), lambda: g*CC(0.1, 1), lambda: vector([g, 1])*p, lambda: p*vector([g, 1]), lambda: vector([g, 1])/p, lambda: vector([g, 1]) + w, lambda: w - vector([g, 1]), lambda: vector([g, 1])*w]: show("series over K", f)
for v in [vector([h, 1]), vector([y, 1])]:
    for f in [lambda: v*RDF(0.1), lambda: RDF(0.1)*v, lambda: v/RDF(0.1), lambda: v*float(0.1), lambda: v*vector([RDF(0.1), 0]), lambda: v + vector([RDF(0.1), 0]), lambda: vector([RDF(0.1), 0]) - v, lambda: v*matrix([[RDF(0.1), 0], [0, 1]])]: show("fractions over %s" % v.base_ring().base_ring(), f)
    show("exact", lambda: [v*2, v/3, v == 1*v, v*vector([1/2, 1])])
