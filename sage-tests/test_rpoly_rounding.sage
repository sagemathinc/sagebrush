# Polynomials over the real and complex fields beside numbers and polynomials of another one: the common field, with the
# way it rounds; RDF(1.5) // t, CDF(3) == R(3), and substitute
import operator
def nm(P): return str(P).replace("Univariate Polynomial Ring in t", "[t]").replace("Multivariate Polynomial Ring in ", "").replace(" over ", " ").replace("Real Double Field", "RDF").replace("Complex Double Field", "CDF").replace("Real Field with ", "R").replace("Complex Field with ", "C").replace(" bits of precision", "").replace(" and rounding ", "")
def r(f):
    try: x = f(); return "%s: %s" % (x, nm(parent(x)))
    except (TypeError, NotImplementedError, ZeroDivisionError) as e: return type(e).__name__
def ring(f): return nm(f().base_ring())
Fs = [RR, RDF, CC, CDF, RealField(40), ComplexField(90)] + [RealField(p, rnd=m) for p, m in ((30, 'RNDD'), (30, 'RNDA'), (53, 'RNDU'), (53, 'RNDZ'), (53, 'RNDD'), (90, 'RNDZ'), (90, 'RNDA'))]
for F in Fs:
    t = polygen(F, 't'); p = t^2 + 1; x, y = F['x,y'].gens()
    for G in Fs:
        a, q, u, v = G(2), polygen(G, 't') + 1, G['x,y'].gen(1), G['x,y,z'].gen(2)
        print(nm(F), "|", nm(G), "|", *[ring(lambda: f(p, a)) for f in (operator.add, operator.mul, operator.mod)], *[ring(lambda: f(a, p)) for f in (operator.add, operator.sub, operator.mul, operator.floordiv)], "|",
              *[ring(lambda: f(p, q)) for f in (operator.add, operator.mul, operator.mod)], "|", *[ring(lambda: f) for f in (x + a, a*x, x + u, x*v)])
print()
D, U, Z, S = RealField(30, rnd='RNDD'), RealField(53, rnd='RNDU'), RealField(40, rnd='RNDZ'), [RR, RDF, RealField(90)]
for F in (D, U, Z):
    t = polygen(F, 't'); x, y = F['x,y'].gens(); p = t^2/3 + F(1)/7; m = x/3 + F(1)/7
    for G in S + [D, Z]:
        a = G(1)/3; s = polygen(G, 't')/3 + 1
        for f in (lambda: p + a, lambda: a - p, lambda: p*a, lambda: p*s, lambda: p - s, lambda: s*p, lambda: p.subs(t=1/7) + a, lambda: m + a, lambda: a*m, lambda: m*(G['x,y'].gen(1)/7), lambda: 1/(3*t) + a):
            print(nm(F), "|", nm(G), "|", r(f))
print()
for F in [RR, RDF, CC, CDF, RealField(40), D, U]:
    t = polygen(F, 't'); c = t.parent()(3)
    print(nm(F), "|", r(lambda: RDF(1.5)//t), "|", r(lambda: RDF(1.5)//t.parent()(2)), "|", r(lambda: RR(1.5)//t), "|", r(lambda: t.substitute(t=RR(2)) + 1), "|", r(lambda: (t + 1).substitute({t: 5})))
    print([(G(3) == c, c == G(3), G(3) != c, G(2) == c, G(3) == t, t == G(3), c in [G(3)], G(3) in [c]) for G in (RR, RDF, CC, CDF, RealField(40), D, U)])
for A, B in ((RR, U), (U, RR), (RealField(90), RealField(90, rnd='RNDZ')), (RealField(90, rnd='RNDZ'), RealField(90)), (D, RR), (RR, D)):
    print(nm(A), "|", nm(B), "|", r(lambda: (polygen(A, 't')/3 + 1)/(polygen(B, 't')/7 + 1)))
print()
# a number's inverse is taken in its own field; partly shared variables; a value by position is reached by F's rounding
for F in Fs:
    t = polygen(F, 't'); f = t^2/7 - t/3 + F(1)/3; x, y = F['x,y'].gens(); c = t.parent()(3)
    for G in Fs + [QQ]:
        a, b, z = G(5), G(1)/7, G['y,z'].gen(1)
        print(nm(F), "|", nm(G), "|", *[r(e) for e in (lambda: 5*t/a - t, lambda: (t/3 + 1)/b, lambda: 5*x/a - x, lambda: (x/3 + y)/b)], "|",
              *([r(e) for e in (lambda: (x + z)/3*3 - (x + z), lambda: x/3 - z/7)] if G is not QQ else []), "|",
              *[r(e) for e in (lambda: (t + F(1)/3)(G(0))*3, lambda: f(b), lambda: f.subs({t: b}), lambda: f.substitute({t: G(0)}), lambda: f(t=b), lambda: f.subs(b), lambda: f.subs(G(0)))])
    print(nm(F), "|", *[r(lambda: e(m)) for m in ((t + 1).subs, (t + 1).substitute, c.subs, t + 1) for e in (lambda m: m(0), lambda m: m(3, t=2), lambda m: m(0, t=2), lambda m: m(t=0), lambda m: m(x=2))],
          *[r(lambda: e(m)) for m in ((t + 1).subs, (t + 1).substitute, c.subs) for e in (lambda m: m({}), lambda m: m({}, t=2), lambda m: m({t: 0}), lambda m: m({t: 3}, t=2), lambda m: m(None, t=2), lambda m: m(3, 4))])
for A, B in ((RR, RDF), (U, RDF), (RR, U), (D, RR)):
    t, u = polygen(A, 't'), polygen(B, 't'); print(t/u, r(lambda: t/u.parent()(0)))
