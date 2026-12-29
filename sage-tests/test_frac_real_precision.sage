# The field of a result between nested rings over real and complex fields, and quotients of constants in their rings
def numbers(f):
    B = f.parent()
    while B.base_ring() is not B: B = B.base_ring()
    return B
def show(f):
    try: r = f()
    except (TypeError, ValueError, ArithmeticError, NotImplementedError) as e: r = type(e).__name__
    print(r, end=' | ')
# no more bits than the less precise operand has, and complex where one of the two is
R100, C100 = RealField(100), ComplexField(100)
third = lambda K: K(1)/3 if K is not ZZ else K(3)
for K, others in (R100, (RR, CC, RDF, CDF, C100, RealField(200), QQ, ZZ, AA, QQbar)), (C100, (RR, CC, AA)), (RR, (CC, RealField(20), R100, QQbar)), (QQ, (RR, CC, R100)), (AA, (RR, CC)):
    for inner in 'x', 'x,z':
        y = K[inner]['y'].gen(); x = y.parent()('x'); a = x/y
        for L in others:
            for names in ('t', 'x'), ('t,s', 'x'), ('t', 'x,y'):
                b = L[names[0]][names[1]](third(L))
                print(K, inner, L, names, sep=' : ')
                for g in ((lambda: a + b), (lambda: a - b), (lambda: a*b), (lambda: a/b)) + (((lambda: b + a), (lambda: b - a), (lambda: b*a), (lambda: b/a)) if names[1] == 'x,y' else ()):
                    show(lambda: numbers(g()) if names[1] == 'x,y' else (g(), numbers(g())))  # (the order of x and y in a sum is another)
                show(lambda: a == b); show(lambda: b == a); show(lambda: a*b/a == b); print('.')
# a number with an imaginary part, and 1/3 of 100 bits beside 1/3 of 53
y = R100['x']['y'].gen(); x = y.parent()('x'); i = CC['t']['x'](CC(1/3, 1)); u = R100(1)/3
print((x/y)*i, x/y + i, x/y/i, numbers((x/y)*i), sep=' | ')
for L in RR, CC, RDF, R100, QQ: b = L['t']['x'](1/3); print(u*y/y == b, b == u*y/y, u*y/y != b, x*u/x == b)
# a quotient of constants is in every ring that has its value
for K in RR, CC, RDF, CDF, R100:
    for A in 'z,w', 'z':
        R = K[A]['y']; B = R.base_ring(); z = R(B.gen(0))
        for f in (lambda: R(2)/R(4)), (lambda: R(4)/R(2)), (lambda: z/R(2)), (lambda: (2*z + 2)/(z + 1)), (lambda: R(0)/R(2)), (lambda: R(2)/z):
            f = f(); print(f, end=' : ')
            for S in B, R, K, CC, RR, QQ, ZZ, K['z,w,t'], K['w,z'], K['z'], K['t'], K['z']['w'], QQ['z,w'], R.fraction_field(): show(lambda: f in S)
            show(lambda: B(f)); show(lambda: K(f)); print('.')
