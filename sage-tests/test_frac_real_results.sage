# What one asks of the results of + - * / between fractions and polynomials of nested rings over real and complex fields
def show(f):
    try: r = f()
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError) as e: r = type(e).__name__
    print(r, end=' | ')
half = 0.5
# a polynomial stays a polynomial beside a fraction in the variables of its coefficients
for A, K in (QQ, RR), (RR, RR), (QQ, CC), (ZZ, RealField(100)), (AA, RR), (QQbar, CC):
    x = A['x'].gen(); y = K['x']['y'].gen()
    for make in (lambda: 1/x + y), (lambda: y - 1/x), (lambda: y*(1/x)), (lambda: (1/x + y)^2), (lambda: y/x + y^2):
        try: f = make()
        except TypeError: print('TypeError'); continue
        print(f, f.parent(), sep=' : ')
        for g in (lambda: f.degree(), lambda: f.list(), lambda: f[0], lambda: f[1], lambda: f.leading_coefficient(), lambda: f.monic(), lambda: f.quo_rem(y), lambda: f.derivative(), lambda: f(2), lambda: f.is_constant(), lambda: f in f.parent()): show(g)
        print('.')
# numbers among the products
def questions(f):
    print(f, end=' : ')
    for K in RR, CC, RDF, CDF, QQ, ZZ, RealField(100): show(lambda: f in K)
    for K in RR, CC, RDF, CDF, QQ, ZZ, RealField(100): show(lambda: K(f))
    for g in (lambda: f == 1/2, lambda: f == half, lambda: half == f, lambda: f == CDF(half), lambda: CDF(half) == f, lambda: f == 0, lambda: bool(f), lambda: f == f, lambda: f != f, lambda: f.parent()(f) == f): show(g)
    print('.')
def terms(y, Y, a):
    h = Y.base_ring().base_ring()(1/2)
    return (lambda: (h*Y)*(1/y)), (lambda: (1/y)*(h*Y)), (lambda: (h*Y + h)*(1/(y + 1))), (lambda: (h*Y + a)*(1/(y + a))), (lambda: 1/y - 1/Y), (lambda: (h*Y)*(1/y^2)), (lambda: (Y/y)*h)
for A, B in (('x,z', 'z,w'), ('x,z', 'x,z'), ('x', 'x'), ('x', 'x,w'), ('x,z', 'x')):
    for K in RR, CC, RealField(100):
        R = QQ[A]['y']; S = K[B]['y']
        for make in terms(R.gen(), S.gen(), S(S.base_ring().gen(0))):
            try: f = make()
            except TypeError: print('TypeError'); continue
            questions(f)
# the parts of the fractions, and what is made of them
def parts(f):
    print(f, f.parent(), sep=' : ')
    P = f.numerator().parent()
    for g in (lambda: f.numerator(), lambda: f.denominator(), lambda: f.numerator().parent() is f.denominator().parent(), lambda: f.numerator()/f.denominator() == f, lambda: 1/f.numerator(), lambda: f.numerator().degree(), lambda: 1/f, lambda: f^2, lambda: -f, lambda: f + 1, lambda: 2*f,
              lambda: matrix([[f, 1], [1, f]]), lambda: matrix([[f, 1], [1, f]]).det() == f^2 - 1, lambda: vector([f, 1])*vector([1, f]) == 2*f, lambda: sum([f, f]) == 2*f, lambda: prod([f, f]) == f^2, lambda: f.partial_fraction_decomposition(), lambda: f.valuation(P.gen()), lambda: f.derivative(), lambda: f(2), lambda: str(latex(f)), lambda: f in RR): show(g)
    print('.')
y = RR['x']['y'].gen(); x = y.parent()('x'); Y = QQ['x']['y'].gen()
for f in 1/y, x/y, (y + 1)/y, 1/(y + x), y/(y^2 + 1), 1/Y + y, 1/y + Y, half/Y, (half*Y + 1)/Y, 1/Y*(half*y), 1/y*Y: parts(f)
R = y.parent(); print(R.is_integral_domain(), R.fraction_field(), R.fraction_field()(1/2), RDF['x']['y'].is_integral_domain(), CC['x']['y'].is_integral_domain())
# reduce() leaves a number, not a quotient of two
for K in RR, CC, RDF, CDF:
    y = K['x,z']['y'].gen()
    for f in y/(2*y), (y*K(1/2))/y, (y + 1)/(K(1/2)*y + K(1/2)): f.reduce(); print(f, f.denominator() == 1, end=' | ')
    print('.')
# the main variable of one is a coefficient variable of the other, and the algebraic numbers
def meet(a, b):
    for g in (lambda: a + b, lambda: b + a, lambda: a - b, lambda: a*b, lambda: b*a, lambda: a/b, lambda: b/a):
        try: r = g(); print(r, end=' | ')
        except TypeError: print('TypeError', end=' | ')
    print('.')
t = QQ['x']['y'].gen(); X = RR['z']['x'].gen(); print((1/t)*X, 1/t + X, 1/t - X)
for K in RR, CC, AA, QQbar, RDF:
    print(K)
    X = K['z']['x'].gen(); z = X.parent()('z'); Z = K['y']['x'].gen(); W = K['x'].gen()
    for a, b in (t, X), (1/t, X), (t, 1/X), (t, z), (1/t, z), (t, Z), (1/t, Z), (t, 1/Z), (1/t, 1/Z), (1/t, W), (t, 1/W), (1/t, 1/W): meet(a, b)
