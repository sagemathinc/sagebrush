# radical of polynomials whose coefficients are polynomials or fractions
def show(f):
    try: print(radical(f()), end=' | ')
    except Exception as err: print(type(err).__name__, end=' | ')
K = QuadraticField(2, 'a'); x = K['t']['x'].gen(); t = K['t'].gen()
show(lambda: (x + 1)^2); show(lambda: (x + K.gen())^2*t); show(lambda: 3*t*(2*x + t)^3); show(lambda: x.parent()(4)); print()
for A in (RR, RDF, CC, RealField(100), ComplexField(100)):
    x = A['t']['x'].gen(); R = x.parent()
    for f in (lambda: x^2, lambda: (x + 1)^2, lambda: x, lambda: (2*x + 1)^2, lambda: 2*x + 2, lambda: (x^2 - 1)^2*(x + 2), lambda: (x^2 + 1)^2, lambda: R(0)): show(f)
    print()
for A in (QQ, K, RR, CC, AA):
    x = Frac(A['t'])['x,y'].gen(0); t = x.parent().base_ring().gen()
    for f in (lambda: x^2, lambda: (2*x + 1)^2, lambda: 2*x + 2, lambda: 3*x^2, lambda: x.parent()(4), lambda: x.parent()(0)): show(f)
    print()
for A in (QQ, K, GF(5)):
    x = A['x']['x'].gen(); R = x.parent(); b = R(A['x'].gen())
    for f in (lambda: x^2, lambda: (x + b)^2, lambda: b*(x + 1)^2, lambda: b^2*x^3, lambda: R(4), lambda: b^2): show(f)
    print()
for A in (AA, QQbar):
    x = A['t']['x'].gen(); t = A['t'].gen()
    for f in (lambda: 2*x + 2, lambda: x, lambda: (2*t + 1)^2*x, lambda: x + t, lambda: x.parent()(4)): show(f)
    print()
