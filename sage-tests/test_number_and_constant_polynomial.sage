# An element of a number field beside a constant of a polynomial ring or its fraction field: the ring of the result.
import operator
x = polygen(QQ, 'x')
for K in [QuadraticField(2, 'a'), NumberField(x^3 - 2, 'b'), CyclotomicField(5)]:
    g = K.gen(); print(K)
    for R in [K['X,Y'], K['x'], QQ['X,Y'], QQ['x'], ZZ['X,Y'], K['X,Y'].fraction_field(), K['x'].fraction_field()]:
        P = parent(g + R.gen()); c = R(2)
        r = [op(g, c) for op in [operator.add, operator.sub, operator.mul, operator.truediv]] + [op(c, g) for op in [operator.add, operator.sub, operator.mul]]
        print(R.ngens(), P, [str(v) for v in r], [parent(v) is P or parent(v) == P for v in r], parent(c/g) == P)
    R.<X,Y> = K[]
    p = g*R(1); q = g*(X - X + 1)
    print(p.degree(), q.coefficients(), p(1, 2), (g + R(0)).is_constant(), g*R(1) == g, (X + g - X).parent() is R)
# constants into a relative field, and symbolic numbers beside polynomials over SR
L = NumberField([x^2 - 2, x^2 - 3], 'u,v'); X = SR['x,y'].gen(0)
print(L(SR['x,y'](1)), L(AA['x,y'](1)), L(QQ['x,y'](1/2)))
print(SR.characteristic(), SR['x,y'].characteristic(), pi == X, X == sqrt(2), I == X, X == X)
print(ZZ['x'].quotient(x^2 + 1, 'w').gen() == PowerSeriesRing(SR, 'x').gen())
