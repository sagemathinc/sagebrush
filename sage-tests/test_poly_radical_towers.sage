# radical of polynomials whose coefficients are polynomials or fractions
def show(f):
    try: print(radical(f()), end=' | ')
    except Exception as err: print(type(err).__name__, end=' | ')
K = QuadraticField(2, 'a'); x = K['t']['x'].gen(); t = K['t'].gen()
show(lambda: (x + 1)^2); show(lambda: (x + K.gen())^2*t); show(lambda: 3*t*(2*x + t)^3); show(lambda: x.parent()(4)); print('.')
for A in (RR, RDF, CC, RealField(100), ComplexField(100)):
    x = A['t']['x'].gen(); R = x.parent()
    for f in (lambda: x^2, lambda: (x + 1)^2, lambda: x, lambda: (2*x + 1)^2, lambda: 2*x + 2, lambda: (x^2 - 1)^2*(x + 2), lambda: (x^2 + 1)^2, lambda: R(0)): show(f)
    print('.')
for A in (QQ, K, RR, CC, AA):
    x = Frac(A['t'])['x,y'].gen(0); t = x.parent().base_ring().gen()
    for f in (lambda: x^2, lambda: (2*x + 1)^2, lambda: 2*x + 2, lambda: 3*x^2, lambda: x.parent()(4), lambda: x.parent()(0)): show(f)
    print('.')
for A in (QQ, K, GF(5)):
    x = A['x']['x'].gen(); R = x.parent(); b = R(A['x'].gen())
    for f in (lambda: x^2, lambda: (x + b)^2, lambda: b*(x + 1)^2, lambda: b^2*x^3, lambda: R(4), lambda: b^2): show(f)
    print('.')
for A in (AA, QQbar):
    x = A['t']['x'].gen(); t = A['t'].gen()
    for f in (lambda: 2*x + 2, lambda: x, lambda: (2*t + 1)^2*x, lambda: x + t, lambda: x.parent()(4)): show(f)
    print('.')
# fractions in characteristic p, no perfect field: x^p + t has no repeated factor
def monic(r):
    return r/r.leading_coefficient() if r.degree() > 0 else r.degree()
for p in (2, 3, 5):
    for A in (Frac(GF(p)['t']), Frac(GF(p)['t,s'])):
        S = PolynomialRing(A, 'u,v'); u, v = S.gens(); t = A.gen(0); w = A.gen(1) if A.ring().ngens() > 1 else t + 1
        for f in (u^p + t, (u^p + t)^2*v, t^p*u^p + v^p, (u/t + v)^2, (2*w*u + t*v/w)^p*(u + 1), (u + t)^p*(u + v)):
            print(radical(f).degree(), monic(radical(f)), f.is_squarefree(), end='; ')
        T = A['x']; x = T.gen()
        for f in (x^p + t, t^p*x^p + 1, x^2*(t*x + 1)^3, (t*x + w)^2*(x + 1)):
            print(monic(f.radical()), end='; ')
        print('.')
    x = GF(p)['t']['x'].gen(); t = x.parent().base_ring().gen()
    f = ((x + 2*t)^3*(t*x + 1)).radical()
    print(((2*x + t)^2*(x + 1)).radical().degree(), (t*x + 1).radical(), (t^2*x^p + t).radical(), f/f.leading_coefficient())
