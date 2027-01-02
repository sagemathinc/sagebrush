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
# back to the ring of the numerator: a fraction over a number is one of its elements, and stays the fraction that it is
for K in RR, CC, RDF, RealField(100):
    for inner in 'x,z', 'x':
        A = K[inner]['y']; y = A.gen(); x = A(A.base_ring().gen(0)); F = A.fraction_field(); Y = QQ[inner]['y'].gen(); X = Y.parent()('x')
        for f in F(y)/2, y/A(2), F(y)/2 + F(y)/2, K(3/2)*Y/Y.parent()(3), A(1)/A(2), (7*y + x + 1)/A(-49), x/A(2), K(3/2)*X*Y/Y.parent()(3), y/x, 1/y, (y + 1)/(y + 1), F(y):
            show(lambda: A(f)); show(lambda: A(f).parent() is A); show(lambda: f in A); show(lambda: Y.parent()(f)); show(lambda: Frac(K[inner])['y'](f)); print(f)
# reduce() leaves a fraction as it is where there is no gcd
X, Y = QQ['x']['y']('x'), QQ['x']['y'].gen()
for K in RR, CC, RealField(100):
    f = (K(1)*X*Y^2 - K(3/2)*Y)/((-3*X^2 + 1/10)*Y^2 + 1/10*X^2); n, d = f.numerator(), f.denominator()
    print(f.reduce(), f.numerator() == n, f.denominator() == d); f = K(1)*Y/Y.parent()(4); print(f.reduce(), f, f.denominator())
# the quotient by a fraction that is a number
R = QQ['x']['y']; y = R.gen();
for f in 0.5 + 1/R(-3), 0.5 + 1/R(-4), 0.5*y/y, y/y*1.5, 0.5 + 1/y, 0.5*y/X, 1/y:
    for p in R(-3), y^2 + 1, 3*y: show(lambda: p//f); show(lambda: (p//f).parent() is R)
print('.')
# the order at a polynomial of another ring that has a place in the fraction's
for v in y, 2*y, y + 1, ZZ['x']['y'].gen(), QQ['y'].gen(), QQ['x']['t'].gen(), CC['x']['y'].gen():
    for g in 1/y + 0.5, 0.5*y^2 + y, (0.5*y + 1)/y^3, (0.5*y)/y: show(lambda: g.valuation(v))
    print('.')
for w in y, 0.5*y^2 + y, 1/y + 0.5, 0.5*y/y: show(lambda: w.valuation(RR['y'].gen()))
print('.')
# a quotient of two rings of three variables, and a fraction that is a number in another field of fractions
def numbers(B):  # (the field itself: the base ring of CC is RR)
    while B not in (QQ, RR, CC, RealField(100)): B = B.base_ring()
    return B
X = QQ['t']['x'].gen()
for f in 1/y*(0.5/X), 1/y + 0.5/X, (0.5/X)/(1/y), 1/y - 0.5/X, 1/X*((y^2 + 0.3)/y): print(numbers(f.parent()), sage_eval(str(f), locals=dict(x=2, y=4)))
for r in 1.5*y/y, y/y, 0*y/y: show(lambda: Frac(RR['t'])(r)); show(lambda: Frac(RDF['x,w'])(r)); show(lambda: Frac(CC['x','z'])(r))
z = RealField(100)['x','y']['z'].gen(); f = 1/QQ['x','w']['y'].gen(); print(f*z, z/f, numbers((z + f).parent()))
# `in` and conversion for fractions over a field of fractions, whose coefficients are fractions themselves: such a fraction is a number or it isn't
def value(S, f):
    try: return S(f)
    except (TypeError, ValueError, ArithmeticError): return '-'
i5 = QuadraticField(5, 'a')
for K in QQ, RR, CC, RDF, RealField(100):
    for deep, y in (2, Frac(K['x'])['y'].gen()), (2, Frac(K['x,z'])['y'].gen()), (3, Frac(Frac(K['x'])['w'])['y'].gen()):
        x = y.parent()(K['x'].gen()); print(y.parent())
        rings = (RR['x'], K['x'], Frac(K['x']), Frac(RR['x']), QQ['x']['y'], Frac(RR['x'])['y']) if deep == 2 else ()
        for c in RR(1/3), CC(0, 1), RealField(100)(5/2):
            for f in (x + y)/(c*x + y), (x + 2*y)/(x + y)*c, (c*x + c*y)/(x + y), (y + c*x)/(y + 1/x):
                print(''.join('01'[f in S] for S in (RR, CC, RealField(100), RDF, CDF, QQ, ZZ, AA, QQbar, SR, GF(5), i5, *rings)), *[value(S, f) for S in (RR, CC, RDF, QQ, ZZ, float)], end=' | ')
            print('.')
# none of these is a number: numerator and denominator of one degree and not proportional, also where they are but for the denominators of the coefficients
for K in QQ, RR, CC, RDF, RealField(100):
    c = RR(1/2); y = Frac(K['x'])['y'].gen(); x = y.parent()(K['x'].gen())
    for f in *((v + 1)/(v + 4*c) for v in (K['x'].gen(), K['x,z'].gen(0), K['x']['y'].gen(), y)), (y + 1/x)/(c*y + c), (c*y + c/x)/(y + 1), (y/x + c)/(y + c):
        print(''.join('01'[f in S] for S in (RR, CC, RealField(100), RDF, CDF, QQ, ZZ, K['x'], K['x']['y'])), *[value(S, f) for S in (RR, CC, QQ, float)], end=' | ')
    print('.')
