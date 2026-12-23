# Ideals of ZZ[x, y, ...]: the strong Groebner basis, where groebner_basis() gave the basis over QQ ([1] for the ideal
# (2)) and normal forms, membership, equality and quotient rings were refused.
def T(n, f):
    try: print(n, '=>', f())
    except Exception as e: print(n, '=>', type(e).__name__)
R.<x,y> = ZZ[]
L = [[-2*x^2, -2, 0], [2], [2, 3], [4, 6], [2, x], [2*x, 3*y], [2*x, 2], [6, 4*x], [x^2 + 1, 5], [2*x + 1, 4], [x, y, 7], [-1], [0], [2*x, 3*x], [2*x + 3*y, x - y], [4*x, 6*y, 9],
     [x*y - 2, x + 3], [2*x + 4, 6*x], [R(12), 18*x + 6], [2*x^2, 3*x^3], [x + 1, 2*x]]
for g in L:
    I = R.ideal(g)
    T("%s basis" % (g,), lambda: list(I.groebner_basis()))
    T("%s contains 1, 2, x, 2x, 6xy" % (g,), lambda: (R(1) in I, R(2) in I, x in I, 2*x in I, 6*x*y in I))
    T("%s reduce" % (g,), lambda: [I.reduce(R(5)), I.reduce(3*x + 7), I.reduce(7*x^2*y - 5*y^2 + 11)])
    T("%s is_one, is_zero, ==" % (g,), lambda: (I.is_one(), I.is_zero(), I == R.ideal([1]), I == R.ideal([2]), I == R.ideal([-f for f in g[::-1]])))
    T("%s <=" % (g,), lambda: (I <= R.ideal([1]), R.ideal([1]) <= I, I + R.ideal(2) == R.ideal(list(g) + [2]), I*I <= I, I^2 == I*I))
for g in ([x^2 + 1, 5], [4], [x - 2], [2*x, 3*y]):
    Q = R.quo(R.ideal(g)); a, b = Q.gens()
    T("%s quotient" % (g,), lambda: (a*3, Q(x*y + 7), Q(6*x) == 0, a^2 + b, a*b - b*a))
    T("%s quotient 1/3" % (g,), lambda: Q(1)/Q(3))
for order in ('lex', 'deglex', 'degrevlex'):
    P = PolynomialRing(ZZ, 'x,y,z', order=order); u, v, w = P.gens()
    T(order, lambda: list(P.ideal(2*u*v - w, 3*v^2 + u).groebner_basis())); T(order + " 2", lambda: list(P.ideal(4*u + 2*v, 6*v*w, w^2 - 3).groebner_basis()))
